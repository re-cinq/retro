import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { WebrtcProvider } from 'y-webrtc';
import { decryptCanary, encryptCanary } from '../crypto/canary';
import { deriveKey, exportRawKey } from '../crypto/key';
import { bucketKey, roomId, toBase64Url } from '../crypto/room';
import { getMeta } from '../crdt/doc';
import { exportBackup } from '../backup/export';
import { startPresenceProbe } from './presence';

import type { PresenceProbe } from './presence';

export type BoardSession = {
  doc: Y.Doc;
  persistence: IndexeddbPersistence;
  webrtc: WebrtcProvider;
  presence: PresenceProbe;
  key: CryptoKey;
  slug: string;
  bucket: string;
  room: string;
};

export type OpenError = 'wrong-password' | 'connection-trouble' | 'error';

export type OpenResult =
  | { ok: true; session: BoardSession }
  | { ok: false; reason: OpenError; message: string };

export type OpenParams = {
  slug: string;
  password: string;
  signaling: string[];
  canaryTimeoutMs?: number;
};

const DEFAULT_CANARY_TIMEOUT = 5000;

export async function openSession(params: OpenParams): Promise<OpenResult> {
  const { slug, password, signaling } = params;
  const timeoutMs = params.canaryTimeoutMs ?? DEFAULT_CANARY_TIMEOUT;

  const key = await deriveKey(password, slug);
  const rawKey = await exportRawKey(key);
  const room = await roomId(slug);
  const bucket = await bucketKey(slug, rawKey);

  // A3: if this device has previously opened this slug successfully, we know
  // the expected bucket for it. A different bucket here means the user typed a
  // different password. Fail fast before touching IndexedDB or webrtc so that
  // A3's "no peers online required" guarantee holds.
  const fingerprintKey = `retro:known:${slug}`;
  const knownFingerprint = localStorage.getItem(fingerprintKey);
  if (knownFingerprint !== null && knownFingerprint !== bucket) {
    return { ok: false, reason: 'wrong-password', message: 'Wrong password for this board.' };
  }

  const doc = new Y.Doc();
  const persistence = new IndexeddbPersistence(bucket, doc);
  await persistence.whenSynced;

  const meta = getMeta(doc);
  const localCanary = meta.get('canary');

  if (localCanary instanceof Uint8Array) {
    const ok = await decryptCanary(key, localCanary);
    if (!ok) {
      persistence.destroy();
      doc.destroy();
      return { ok: false, reason: 'wrong-password', message: 'Wrong password for this board.' };
    }
    const webrtc = startWebrtc(room, doc, signaling, rawKey);
    const presence = startPresenceProbe(signaling[0], slug);
    presence.setLocalCanaryStatus(true);
    localStorage.setItem(fingerprintKey, bucket);
    return { ok: true, session: { doc, persistence, webrtc, presence, key, slug, bucket, room } };
  }

  // No local canary. Start webrtc and race: (a) canary arrives via sync,
  // (b) peers present but no decryptable canary after the timeout → wrong password,
  // (c) timeout with no peers → this client is the creator; materialize canary.
  //
  // We cannot rely on y-webrtc's own peer events when the password is wrong,
  // because its signaling messages are password-encrypted. A parallel probe
  // on an unencrypted slug-scoped topic tells us whether anyone else is active
  // on this slug regardless of their password. The probe is kept open for the
  // whole session so other clients (in any open flow) can detect us too.
  const webrtc = startWebrtc(room, doc, signaling, rawKey);
  const presence = startPresenceProbe(signaling[0], slug);
  exposeDebug({ doc, webrtc, presence, slug, bucket, room });
  const outcome = await raceForCanary(doc, webrtc, presence, timeoutMs);

  if (outcome === 'canary') {
    const arrived = meta.get('canary');
    if (!(arrived instanceof Uint8Array)) {
      destroy(webrtc, persistence, doc, presence);
      return { ok: false, reason: 'error', message: 'Canary arrived but was not a byte array.' };
    }
    const ok = await decryptCanary(key, arrived);
    if (!ok) {
      destroy(webrtc, persistence, doc, presence);
      return { ok: false, reason: 'wrong-password', message: 'Wrong password for this board.' };
    }
    presence.setLocalCanaryStatus(true);
    localStorage.setItem(fingerprintKey, bucket);
    return { ok: true, session: { doc, persistence, webrtc, presence, key, slug, bucket, room } };
  }

  if (outcome === 'wrong-password' || outcome === 'connection-trouble') {
    if (typeof window !== 'undefined') {
      const webrtcConns = webrtc.room?.webrtcConns?.size ?? 0;
      console.warn(
        `[retro] ${outcome}: peer advertised a canary but we couldn't decrypt one. ` +
          `webrtcConns=${webrtcConns} awareness=${webrtc.awareness.getStates().size}`,
      );
    }
    // Keep providers alive briefly so DevTools can still inspect live state.
    setTimeout(() => destroy(webrtc, persistence, doc, presence), 30_000);
    return {
      ok: false,
      reason: outcome,
      message:
        outcome === 'wrong-password'
          ? 'Wrong password for this board.'
          : "Couldn't reach other users on this board. Check your network and try again.",
    };
  }

  // outcome === 'creator-path' → no peer is advertising a canary, so either
  // we are alone or the other peer(s) are still initialising. Materialize our
  // own canary. If another peer materialises theirs too, LWW resolves and
  // both decrypt to the same magic, so no conflict.
  //
  // currentRetroId is materialized lazily by addItem() — not here — so that a
  // backup imported before the first write can contribute its own value
  // without losing an LWW race against an eagerly-set placeholder.
  const newCanary = await encryptCanary(key);
  meta.set('canary', newCanary);
  presence.setLocalCanaryStatus(true);
  localStorage.setItem(fingerprintKey, bucket);
  return { ok: true, session: { doc, persistence, webrtc, presence, key, slug, bucket, room } };
}

export function closeSession(session: BoardSession): void {
  session.presence.stop();
  session.webrtc.destroy();
  session.persistence.destroy();
  session.doc.destroy();
}

function startWebrtc(
  room: string,
  doc: Y.Doc,
  signaling: string[],
  rawKey: Uint8Array,
): WebrtcProvider {
  const provider = new WebrtcProvider(room, doc, {
    signaling,
    password: toBase64Url(rawKey),
  });
  // Publish a minimal local awareness state so we appear in peer counts.
  provider.awareness.setLocalState({ joinedAt: Date.now() });
  return provider;
}

type CanaryOutcome = 'canary' | 'creator-path' | 'wrong-password' | 'connection-trouble';

// Decide the session's fate after the canary race window expires.
//
// Signals we use:
//   presence.seenPeerWithCanary() — another client on this slug has advertised
//     over the unencrypted probe that they hold a decryptable canary.
//   webrtcConns.size              — y-webrtc signaling decryption succeeded
//     against at least one remote (same password at y-webrtc level).
//
// If a peer claims to have a canary but we never got one:
//   webrtcConns = 0  → y-webrtc couldn't even exchange signaling with them,
//                       meaning their y-webrtc password differs from ours.
//                       That's the wrong-password signature.
//   webrtcConns > 0  → signaling succeeded (same y-webrtc password) but the
//                       DataChannel never carried a canary. Almost always a
//                       NAT/firewall/mDNS problem rather than a password one.
//
// If nobody advertises a canary, we treat ourselves as the creator — either
// we're alone, or everyone is still initialising; concurrent creators with
// the same password reconcile via Yjs LWW on meta.canary.
function raceForCanary(
  doc: Y.Doc,
  webrtc: WebrtcProvider,
  presence: { seenAnyPeer: () => boolean; seenPeerWithCanary: () => boolean },
  timeoutMs: number,
): Promise<CanaryOutcome> {
  const meta = getMeta(doc);
  return new Promise((resolve) => {
    let settled = false;

    const done = (outcome: CanaryOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      meta.unobserve(observer);
      resolve(outcome);
    };

    const observer = () => {
      if (meta.get('canary') instanceof Uint8Array) done('canary');
    };
    meta.observe(observer);

    const timer = setTimeout(() => {
      if (!presence.seenPeerWithCanary()) {
        done('creator-path');
        return;
      }
      const webrtcConns = webrtc.room?.webrtcConns?.size ?? 0;
      done(webrtcConns > 0 ? 'connection-trouble' : 'wrong-password');
    }, timeoutMs);
  });
}

function destroy(
  webrtc: WebrtcProvider,
  persistence: IndexeddbPersistence,
  doc: Y.Doc,
  presence: PresenceProbe,
): void {
  presence.stop();
  webrtc.destroy();
  persistence.destroy();
  doc.destroy();
}

// Exposed even before openSession returns, so diagnostics work while the
// board is still in its "wait for canary" window or after a wrong-password
// error. Does not include the CryptoKey — tests use __retroSession for that.
function exposeDebug(partial: {
  doc: Y.Doc;
  webrtc: WebrtcProvider;
  presence: PresenceProbe;
  slug: string;
  bucket: string;
  room: string;
}): void {
  if (typeof window === 'undefined') return;
  (window as unknown as { __retroDebug?: typeof partial }).__retroDebug = partial;
}

export function exposeTestHooks(session: BoardSession): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as {
    __retroFlush?: () => Promise<void>;
    __retroSession?: BoardSession;
    __retroExport?: () => Promise<{ filename: string; bytes: number[] }>;
  };
  w.__retroSession = session;
  w.__retroFlush = () =>
    new Promise<void>((resolve, reject) => {
      const db = (session.persistence as unknown as { db: IDBDatabase | null }).db;
      if (!db) return resolve();
      const tx = db.transaction(['updates'], 'readonly');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.objectStore('updates').count();
    });
  // Chromium won't expose downloads triggered from post-await clicks as
  // user-gesture navigations, so we can't reliably use `waitForEvent('download')`
  // from tests. This hook returns the exact same bytes that the UI Export
  // button would have written to disk, so tests can round-trip through a temp
  // file without fighting the browser's download heuristics.
  w.__retroExport = async () => {
    const { blob, filename } = await exportBackup({
      doc: session.doc,
      slug: session.slug,
      key: session.key,
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { filename, bytes: Array.from(bytes) };
  };
}
