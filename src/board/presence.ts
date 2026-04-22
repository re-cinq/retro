// A lightweight presence probe that bypasses y-webrtc's password-encrypted
// signaling so we can detect peers across password boundaries.
//
// Why this exists: y-webrtc encrypts signaling-layer messages with the
// password-derived key, which means a wrong-password client never sees any
// peer announcements from legitimate users. Without an external signal, they
// cannot tell the difference between "I am alone" and "there are real users I
// cannot decrypt" — which breaks feature A2.
//
// This probe subscribes to a slug-derived topic on the same signaling server
// with no encryption. Every client publishes its peer id periodically and
// advertises whether it currently holds a decryptable canary. The canary
// flag lets a joiner distinguish "someone is here and has a canary I should
// be receiving over webrtc" from "someone is here but hasn't materialised a
// canary yet" — the former is the wrong-password/network-trouble signature.
//
// Privacy cost: any passive observer of the signaling server can infer how
// many clients are active on a slug and whether any of them has materialised
// a canary. The slug-derived WebRTC room id already exposes the peer count,
// so the additional leak is one bit per peer.

export type PresenceProbe = {
  stop: () => void;
  seenAnyPeer: () => boolean;
  seenPeerWithCanary: () => boolean;
  setLocalCanaryStatus: (hasCanary: boolean) => void;
};

type PeerInfo = { hasCanary: boolean };

export function startPresenceProbe(signalingUrl: string, slug: string): PresenceProbe {
  const topic = `retro-presence:${slug}`;
  const selfId = crypto.randomUUID();
  const seen = new Map<string, PeerInfo>();
  let selfHasCanary = false;
  let stopped = false;
  let announceTimer: ReturnType<typeof setInterval> | null = null;

  const ws = new WebSocket(signalingUrl);

  const announce = () => {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'publish',
        topic,
        data: { peerId: selfId, hasCanary: selfHasCanary },
      }),
    );
  };

  ws.addEventListener('open', () => {
    if (stopped) {
      ws.close();
      return;
    }
    ws.send(JSON.stringify({ type: 'subscribe', topics: [topic] }));
    announce();
    announceTimer = setInterval(announce, 1000);
  });

  ws.addEventListener('message', (ev) => {
    try {
      const m = JSON.parse(String(ev.data)) as {
        type?: string;
        topic?: string;
        data?: { peerId?: string; hasCanary?: boolean };
      };
      if (
        m.type === 'publish' &&
        m.topic === topic &&
        m.data?.peerId &&
        m.data.peerId !== selfId
      ) {
        const isNew = !seen.has(m.data.peerId);
        seen.set(m.data.peerId, { hasCanary: !!m.data.hasCanary });
        // The signaling server does not replay past publishes to new
        // subscribers, so a newcomer only sees us on our next periodic tick.
        // Re-announce immediately when we spot someone new so the discovery
        // is bidirectional within a round-trip instead of up to a tick.
        if (isNew) announce();
      }
    } catch {
      // ignore malformed signaling payloads
    }
  });

  return {
    stop: () => {
      stopped = true;
      if (announceTimer) clearInterval(announceTimer);
      try {
        ws.close();
      } catch {
        // ignore
      }
    },
    seenAnyPeer: () => seen.size > 0,
    seenPeerWithCanary: () => {
      for (const info of seen.values()) if (info.hasCanary) return true;
      return false;
    },
    setLocalCanaryStatus: (hasCanary) => {
      if (selfHasCanary === hasCanary) return;
      selfHasCanary = hasCanary;
      // Push the updated state out immediately so joiners mid-tick see it.
      announce();
    },
  };
}
