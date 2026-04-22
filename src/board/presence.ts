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
// with no encryption. Every client publishes its peer id periodically.
// Anyone can count peers on the slug, regardless of their board password.
//
// Privacy cost: any passive observer of the signaling server can infer how
// many clients are active on a slug. The slug-derived WebRTC room id already
// exposes this, so the probe adds no new leak.

export type PresenceProbe = {
  stop: () => void;
  seenAnyPeer: () => boolean;
};

export function startPresenceProbe(signalingUrl: string, slug: string): PresenceProbe {
  const topic = `retro-presence:${slug}`;
  const selfId = crypto.randomUUID();
  const seen = new Set<string>();
  let stopped = false;
  let announceTimer: ReturnType<typeof setInterval> | null = null;

  const ws = new WebSocket(signalingUrl);

  const announce = () => {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'publish', topic, data: { peerId: selfId } }));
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
        data?: { peerId?: string };
      };
      if (
        m.type === 'publish' &&
        m.topic === topic &&
        m.data?.peerId &&
        m.data.peerId !== selfId
      ) {
        const isNew = !seen.has(m.data.peerId);
        seen.add(m.data.peerId);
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
  };
}
