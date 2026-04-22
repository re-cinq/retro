import * as Y from 'yjs';
import { BACKUP_MAGIC, BACKUP_VERSION, BackupHeader } from './format';

export type ImportError =
  | 'malformed'
  | 'not-a-backup'
  | 'unsupported-version'
  | 'wrong-board'
  | 'wrong-password';

export type ImportResult = { ok: true; header: BackupHeader } | { ok: false; reason: ImportError };

export async function importBackup(params: {
  doc: Y.Doc;
  slug: string;
  key: CryptoKey;
  bytes: Uint8Array;
}): Promise<ImportResult> {
  const { doc, slug, key, bytes } = params;

  if (bytes.length < 4 + 12 + 16) return { ok: false, reason: 'malformed' };

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = view.getUint32(0, false);
  if (headerLen < 2 || headerLen > 4096 || 4 + headerLen + 12 > bytes.length) {
    return { ok: false, reason: 'malformed' };
  }

  let header: BackupHeader;
  try {
    const headerJson = new TextDecoder().decode(bytes.slice(4, 4 + headerLen));
    header = JSON.parse(headerJson) as BackupHeader;
  } catch {
    return { ok: false, reason: 'malformed' };
  }

  if (header.magic !== BACKUP_MAGIC) return { ok: false, reason: 'not-a-backup' };
  if (header.version !== BACKUP_VERSION) return { ok: false, reason: 'unsupported-version' };
  if (header.slug !== slug) return { ok: false, reason: 'wrong-board' };

  const iv = bytes.slice(4 + headerLen, 4 + headerLen + 12);
  const ciphertext = bytes.slice(4 + headerLen + 12);

  let plaintext: Uint8Array;
  try {
    plaintext = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext),
    );
  } catch {
    // AES-GCM auth tag failure.
    return { ok: false, reason: 'wrong-password' };
  }

  // Apply as a Yjs update. Merges with any existing state — the CRDT handles
  // both "restore on empty" and "merge with live edits" identically.
  Y.applyUpdate(doc, plaintext);
  return { ok: true, header };
}
