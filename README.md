retro-board

## Deployment

Deploys to Cloudflare as a single Worker with a static-assets binding and a
Durable Object for the y-webrtc signaling server. Production hostname is
`retro.re-cinq.com` (declared in `wrangler.toml`).

```bash
npx wrangler login        # one-time, OAuth in a browser
npm run deploy            # builds dist/ and pushes the Worker
```

First deploy creates the Worker, applies the `v1` Durable Object migration,
uploads `dist/` to the assets binding, and attaches the custom domain
automatically (the parent zone is already on the same Cloudflare account).

To stream live Worker logs while debugging:

```bash
npx wrangler tail
```

The TURN relay for users behind symmetric NAT / strict firewalls is not yet
wired up; see `plans/cloudflare-bringup.md` for the second-cut plan.

## Local development: cross-profile Chrome on one machine

When testing the P2P sync features across two Chrome *profiles* on the same machine, each profile's WebRTC offer carries anonymised `*.local` mDNS hostnames instead of your real local IP. The profiles can't resolve each other's mDNS names, so ICE never picks a candidate pair and the WebRTC data channel never opens — the app will show "Wrong password" after the 5 s canary timeout even when the password is correct.

To work around it for local dev, in each profile visit `chrome://flags/#enable-webrtc-hide-local-ips-with-mdns` and set it to **Disabled**, then restart Chrome. Two tabs within a single profile don't need this — they sync via the shared IndexedDB broadcast channel.

Doesn't affect real deployments: this only bites when two Chrome profiles on the same host are trying to WebRTC to each other on localhost.
