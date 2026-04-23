# NAT traversal for real-world deployments

## Context

The retro-board app is currently pure WebRTC-over-signaling: clients introduce each other through a WebSocket signaling server, then exchange ICE candidates and open a peer-to-peer DataChannel for Yjs sync. This works cleanly on the open internet with symmetric-shaped NAT behaviour, but fails silently in a handful of real network shapes we are going to hit as soon as this leaves your laptop:

1. **Carrier-Grade NAT (CGNAT)** — most mobile carriers, many rural ISPs, some European apartment-block ISPs. Multiple customers share public IPv4 via NAT at the ISP, typically *symmetric* NAT (destination-dependent mappings). STUN reports a public address but that address is only valid towards the STUN server, not towards any other peer. Hole punching fails.
2. **Enterprise firewalls** — common patterns: outbound UDP blocked entirely; only TCP/443 allowed; HTTP(S) proxy interposed; deep-packet-inspection boxes that actively recognise and break WebRTC. The WebSocket signaling connection will usually survive (it's TLS on 443), so the app *looks* like it's connecting. ICE will fail.
3. **Both peers behind the same NAT** (hairpin / hairpinning). Some home routers don't loop traffic back to themselves. STUN candidates resolve to the public IP, which the NAT refuses to route back inward. Two phones in one office can fail even though they're three feet apart.
4. **VPN tunnels with strict egress filtering** — a customer on a corporate VPN may have the VPN gateway filter WebRTC's ephemeral UDP ports.
5. **IPv6-only hosts talking to IPv4-only hosts** without happy-eyeballs getting the right candidate pair.

The failure mode is identical across all of these: signaling succeeds (we think we've introduced the peers), SDP crosses successfully, then the ICE agent on each side tries candidate pairs, none work, and the DataChannel never opens. From the application's point of view, the peer is "present but silent." Before commit `de1ba9c` the app surfaced this as "Wrong password"; it now surfaces it as "Couldn't reach other users on this board — check your network." That's honest, but it's still not **working**.

The point of this document is to design the fix.

## Why STUN alone doesn't solve this

STUN (Session Traversal Utilities for NAT, RFC 5389) lets a client ask a public server "what public IP and port do you see me coming from?" The server replies with that address, the client includes it as an ICE candidate, and the peer tries to punch a UDP hole to it.

STUN works when both peers are behind *cone* NATs — the mapping to the public address is the same regardless of destination. Hole-punching is feasible because the peer can send an outbound packet to open a pinhole that the remote peer's probe then traverses.

STUN fails when either peer is behind a symmetric NAT. Symmetric NATs assign a *different* public port per destination. The STUN server saw one port; the peer probes that port, but the NAT has a different mapping for traffic from the peer, and drops it. No pinhole opens. Pure STUN gives us zero recourse — the only way to exchange data with a symmetric-NAT'd peer is to relay everything through a third party whose address both sides can reliably reach.

That third party is TURN.

## TURN, concretely

TURN (Traversal Using Relays around NAT, RFC 5766/8656) is a STUN extension. A TURN server does two things beyond what STUN does:

1. **Allocates a relay address.** A client asks the TURN server for a public address; the server gives back `(relay_ip, relay_port)` that belongs to the server but is uniquely bound to that client for the session.
2. **Forwards traffic in both directions.** Packets a peer sends to the relay address get forwarded to the client over the client's existing TURN session; packets the client sends to the TURN server with a `SendIndication` get sprayed out to the specified peer.

For our app that means: if peer A and peer B can't reach each other directly, they can *both* talk to the TURN server, and the server acts as an application-unaware byte pipe. The end-to-end encryption of y-webrtc's DataChannel (DTLS + our AES-GCM wrapper) still protects the bytes from the TURN operator.

ICE integrates TURN natively: a TURN-allocated relay address becomes another ICE candidate (type `relay`), and the ICE agent will pick it if no direct candidate pair works. We don't need to write anything — we configure ICE servers and let it negotiate.

### What actually goes through TURN

All the end-to-end payload. The TURN operator sees:
- How much traffic flows between which allocations (metadata).
- The outer DTLS handshake of the DataChannel.
- Encrypted DataChannel payload (opaque bytes).

They do **not** see:
- The password, the AES-GCM-encrypted Yjs payload, or anything about items/retros. y-webrtc encrypts payload with the password-derived key before DTLS even sees it.
- The signaling messages (those go through our own signaling WebSocket, not TURN).

This is strictly better than sending the same data over a hosted Yjs WebSocket relay, where the operator could at least observe the encrypted-but-routable Yjs protocol envelope. With TURN over TLS, they see an opaque TLS stream destined for a specific IP.

## Operational options for TURN

Broadly three ways to get a TURN server:

### (a) Hosted TURN-as-a-service

Plug-and-play providers:

- **Twilio's Network Traversal Service**. Battle-tested, per-minute pricing. Tokens are generated via a small signed-request endpoint so clients don't see long-lived credentials.
- **Cloudflare Calls TURN**. Free tier (1 TB/month as of 2026-ish), anycast for low latency, TURN over TCP/443 with TLS supported. API returns short-lived credentials.
- **metered.ca TURN**. Cheap, single-region deployments, unfussy setup. Good for staging.
- **Xirsys**. Enterprise, older.

Trade-offs: simplest to integrate (literally an `iceServers: [{ urls, username, credential }]` entry). You pay per byte relayed. Typical cost for a small team running a couple of retros a week: pennies. You depend on a third party being up.

### (b) Self-hosted coturn

`coturn` is the reference open-source TURN/STUN implementation. A single-VM deployment on a $5/month cloud host can handle dozens of simultaneous retros. Config for our use case:

```conf
# coturn minimum for retro use
listening-port=3478
tls-listening-port=5349
fingerprint
lt-cred-mech
realm=retro.example.com

# Ephemeral user credentials — see "Credential hygiene" below
use-auth-secret
static-auth-secret=<random 32+ bytes>

# We only need relay; disable STUN-only responses if we've got a STUN
# upstream.
# no-stun-backward-compatibility

# TLS on 443 for enterprise-friendly egress
listening-ip=<public ip>
external-ip=<public ip>
cert=/etc/letsencrypt/live/turn.retro.example.com/fullchain.pem
pkey=/etc/letsencrypt/live/turn.retro.example.com/privkey.pem

# Block abuse by capping bandwidth per allocation and restricting relay
# ranges so the server can't be used as an open proxy.
min-port=49160
max-port=49200
user-quota=12
total-quota=400
no-loopback-peers
no-multicast-peers
```

Trade-offs: control + privacy (no third-party operator), but you now run a service with a security and uptime story. coturn is well-behaved but the *ops* load is non-zero — you have to rotate TLS certificates, keep the host patched, watch for abuse, resize when traffic grows. This is appropriate once we know the app is getting real usage; premature as a first step.

### (c) Hybrid: STUN only in dev, hosted TURN in prod

- Dev defaults to the `y-webrtc` built-in STUN list. Fast, nothing to configure.
- Prod builds inject a TURN provider's credentials via env var (`VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`, or a short-lived-token endpoint URL).

This is what I recommend. It defers the self-hosted decision until volume justifies it, and it keeps the static-hosting story intact (our server is still just static assets + a signaling WebSocket).

## Credential hygiene

Embedding long-lived TURN credentials in a static bundle is bad — anyone who loads the page can rip them out and use your TURN allocation to relay their own traffic. Two standard mitigations:

### Ephemeral REST-based credentials (RFC-ish)

coturn's `use-auth-secret` mode accepts `username=<expiry-timestamp>` and `credential=HMAC-SHA1(static-auth-secret, username)`. A tiny auth endpoint on your side produces these on demand: client hits `/turn-token`, server replies with `{ urls, username, credential, ttl }`, client hands that to the browser's `RTCPeerConnection`. Credentials are valid for, say, 10 minutes; enough to start a session, not enough to be worth exfiltrating.

This does introduce a server-side endpoint, breaking our "static hosting only" constraint in the mildest possible way: a single 20-line function on Cloudflare Workers or similar, no database. It is the right place to add that endpoint.

### Provider-managed short-lived tokens

Both Twilio and Cloudflare Calls offer APIs that return short-lived credentials from a server-side API call. Same shape as the REST-based approach, just the provider is doing the HMAC. Lets you hide your account's master secret entirely behind a tiny proxy endpoint.

## Integration into our code

Specific, small changes:

### 1. Read ICE server config from env + a fetch endpoint

`src/board/session.ts`:

```ts
async function resolveIceServers(): Promise<RTCIceServer[]> {
  const staticConfig = import.meta.env.VITE_ICE_SERVERS;
  if (staticConfig) return JSON.parse(staticConfig);

  const tokenUrl = import.meta.env.VITE_TURN_TOKEN_URL;
  if (tokenUrl) {
    const r = await fetch(tokenUrl, { credentials: 'omit' });
    if (r.ok) return (await r.json()).iceServers;
  }

  // Dev default: Google's public STUN. Works locally and for simple NATs.
  return [{ urls: 'stun:stun.l.google.com:19302' }];
}
```

### 2. Pass them to y-webrtc

`y-webrtc`'s `WebrtcProvider` constructor accepts a `peerOpts` option that is forwarded to `simple-peer`, which accepts `config.iceServers`:

```ts
const provider = new WebrtcProvider(room, doc, {
  signaling,
  password: toBase64Url(rawKey),
  peerOpts: {
    config: {
      iceServers: await resolveIceServers(),
      // Force relay when we want to exercise TURN (testing / mobile-on-mobile).
      iceTransportPolicy: 'all',
    },
  },
});
```

(The `await` means we need to resolve ICE config before constructing the provider. That's a small refactor in `openSession` but not structural — we already await several things in sequence.)

### 3. Prefer TURN over TCP/443 for enterprise reach

Configure the TURN URL list in this order: UDP first, TCP fallback, TLS-TCP last. ICE will try in order. The `turns:` (TLS) URL on port 443 is the one that gets through nearly any enterprise firewall because it looks like HTTPS:

```json
{
  "iceServers": [
    { "urls": "stun:stun.l.google.com:19302" },
    { "urls": "turn:turn.retro.example.com:3478?transport=udp", "username": "...", "credential": "..." },
    { "urls": "turn:turn.retro.example.com:3478?transport=tcp", "username": "...", "credential": "..." },
    { "urls": "turns:turn.retro.example.com:443?transport=tcp", "username": "...", "credential": "..." }
  ]
}
```

### 4. Detect that the relay candidate was chosen

Useful for telemetry / user messaging. After connection:

```ts
peer.on('iceStateChange', (state) => {
  if (state === 'connected' || state === 'completed') {
    peer._pc.getStats().then(stats => {
      for (const s of stats.values()) {
        if (s.type === 'candidate-pair' && s.state === 'succeeded') {
          console.log(`relay=${s.localCandidateType === 'relay' || s.remoteCandidateType === 'relay'}`);
        }
      }
    });
  }
});
```

We could surface a subtle "via relay" badge in the footer. Not essential, but it gives the user the right mental model when something goes wrong later.

## The fallback chain

Even with TURN, there are networks that block *everything* — e.g., an air-gapped corporate LAN that allows outbound HTTPS only to an allow-list that doesn't include our TURN host. For those, the escape hatch is to run Yjs sync over the signaling WebSocket itself, i.e., swap `y-webrtc` for `y-websocket` for that session.

A pragmatic order:

1. **Direct WebRTC** (STUN discovered candidates): works on the open internet. No byte cost.
2. **TURN relay** (hosted or self-hosted): works behind symmetric NATs, enterprise firewalls, mobile carriers. Costs bytes, all relayed.
3. **WebSocket relay via y-websocket**: works anywhere HTTPS works. Centralises trust in your WebSocket server for the session (it sees the encrypted Yjs stream, not plaintext — password-layer encryption still applies). Scales worse because the server has to hold every document in memory.

For our scale, the realistic setup is (1)+(2). (3) is worth having as a break-glass fallback for the 0.1% of networks where TURN still can't get through, but it shouldn't be the first choice, and it's a different architectural commitment. If we implement (3), do it behind a user-triggered "Try relay mode" button rather than an automatic fallback, so that users understand they've opted into a mode where the sync path is centralised.

## Recommended first step

In order of impact / effort:

1. **Add ICE server configuration plumbing** (the three-line additions above) and ship with Cloudflare Calls TURN or metered.ca TURN on a free tier. Total time: a couple of hours plus sign-up. Fixes CGNAT, most enterprise, hairpin NAT.
2. **Build the short-lived-credential endpoint.** The static-bundle story stays intact if this lives on a single serverless function (Cloudflare Workers, Vercel, Netlify Functions). Without it, TURN credentials are scraped from the bundle. Time: another couple of hours.
3. **Telemetry: a simple "peers connected via: direct / relay / never" counter** so we learn what fraction of real sessions need the relay. This tells us whether (ii) self-hosted coturn is worth it later, or whether we're fine on the free tier of a hosted provider indefinitely.
4. **Defer self-hosted coturn** until either (a) hosted costs become annoying, which for a retro app would mean thousands of regular users, or (b) we have a privacy-sensitive customer who needs the relay to be on infrastructure they can audit.

Open questions I'd want answers to before committing to a provider:

- Is there a known requirement to keep all infrastructure on a specific cloud / in a specific region?
- Do we expect enterprise retros, where `turns:` on 443 is probably load-bearing?
- Do we need the board to work offline-between-peers-on-the-same-LAN when the internet is out? (If yes, we'd want to keep local-network ICE candidates alive even when a relay is configured, which is the default — just worth verifying with a test.)
