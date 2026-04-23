# Plan: Shipping retro-board to a real deployment

## Context

The board works end-to-end on a developer machine: `npm run dev` runs Vite, `scripts/signaling.mjs` boots a y-webrtc signaling server on `:4444`, and cross-profile browsing is documented as a local-only caveat in `README.md`. Nothing about the CRDT/P2P design (`plans/data.md`) or the test model (`plans/testing-approach.md`) needs to change to ship this app publicly; what's missing is the surrounding *deployment* infrastructure.

This plan captures what's currently in place, what extra pieces need to exist for the app to be usable over the open internet (including behind CGNAT / enterprise firewalls), and how those pieces map cleanly onto a single Cloudflare project. Deeper reasoning about the NAT-traversal side — why we need a TURN relay, how TURN integrates with ICE, alternative providers — lives in `plans/nat-traversal.md`; this plan assumes those conclusions and focuses on the deploy shape.

## Current state

- **Static bundle.** `vite build` produces `dist/`. It's not deployed anywhere; developers run `npm run dev`.
- **Signaling.** `scripts/signaling.mjs` runs the y-webrtc reference server locally. The app reads `VITE_SIGNALING_URL` at build time. If unset, it falls back to `wss://signaling.yjs.dev`, which is a public best-effort signalling service provided by the y-webrtc maintainers and not something we want to depend on in production — it is rate-limited, has no SLA, and its operator can correlate board usage by room id.
- **TURN.** Not configured. `y-webrtc`'s default ICE servers are Google's public STUN servers only. Peers behind symmetric NAT cannot reach each other; as of commit `de1ba9c` such sessions surface as a "connection trouble" error rather than silently failing, but nothing makes them work.
- **Persistence.** Per-browser `y-indexeddb`. No server-side state anywhere — that's a design property of the app, not a gap.

## The gaps between "runs locally" and "runs on the internet"

Three things are genuinely missing:

1. **A public home for the static bundle** on a real domain with HTTPS.
2. **A public, stateful signaling server** that the bundle can point `VITE_SIGNALING_URL` at. Not signaling.yjs.dev.
3. **A TURN relay** so that peers whose networks prevent direct WebRTC can still sync. Without it, ~15–20 % of sessions on consumer networks and close to 100 % of sessions on corporate networks quietly break (even if their UX has a clear error message now, they cannot proceed).

A fourth piece is implied by TURN: **something that mints short-lived TURN credentials per session** so the static bundle doesn't have to embed long-lived credentials anyone can scrape. See `plans/nat-traversal.md` for the cryptographic detail; the practical upshot is that we need one tiny HTTP endpoint.

## The four moving parts, summarised

| Piece              | Shape                                   | Why we need it                                                                                   |
|--------------------|------------------------------------------|--------------------------------------------------------------------------------------------------|
| Static webapp      | Files on a CDN                           | Serve the HTML/JS/CSS bundle                                                                     |
| Signaling server   | Long-lived WebSocket pub/sub, stateful   | Peers discover each other and exchange WebRTC SDP offers/answers                                 |
| TURN server        | Long-lived UDP/TCP/TLS relay             | Byte pipe for peers that can't reach each other directly (symmetric NAT, blocked UDP, etc.)      |
| Credentials minter | Stateless HTTP endpoint                  | Hands short-lived TURN creds to the browser so we don't leak long-lived ones from a static bundle|

The first two are the "app" surface. The third is where all the operational cost sits (long-lived server on a public IP with specialised protocol handling). The fourth is ~20 lines of serverless code.

## Why we need TURN, in one paragraph

WebRTC's ICE agent tries candidate addresses in order: LAN-direct, public-via-STUN, TURN-relayed. Two peers on normal home broadband get a direct connection. Two peers where one is behind a symmetric NAT (carrier mobile, some ISPs) or a blocked-outbound-UDP firewall (most enterprises) cannot establish a direct path, no matter how long they try. A TURN server is a public address both peers can always reach, which relays opaque bytes between them. Our payload encryption (the AES-GCM-over-DTLS already in place) survives the relay, so the TURN operator sees only traffic metadata. Configuring TURN is a config change, not an architecture change — `y-webrtc`'s provider takes an `iceServers` list and does the rest.

## Proposed deployment shape: one Worker

All four pieces fit inside a single Cloudflare Worker with a static-assets binding and a Durable Object binding. Pages and Workers have been folded into a single product and Cloudflare's recommended pattern for new projects is a Worker with a `[assets]` block pointing at a build directory; that is the shape used here.

| Piece              | Cloudflare product                        | Notes                                                        |
|--------------------|--------------------------------------------|--------------------------------------------------------------|
| Static webapp      | Worker assets binding (`dist/`)            | Served by the Worker runtime; no CORS because same origin    |
| Signaling server   | Worker `fetch` handler + Durable Object    | DO holds `Map<topic, Set<WebSocket>>`; Worker handles upgrade |
| TURN server        | Cloudflare Calls (managed service)         | No server to run; 1 TB/month on the free tier                |
| Credentials minter | Worker `fetch` handler                     | Calls the Cloudflare Calls REST API with a server-side key   |

### Routes under one origin

```
retro.example.com/              →  static assets         (ASSETS binding → dist/)
retro.example.com/turn-token    →  short-lived ICE creds (Worker route)
retro.example.com/signaling     →  WebSocket pub/sub     (Worker route → Durable Object)
```

One origin means no CORS; TLS is issued and rotated by Cloudflare automatically; the custom domain is declared in `wrangler.toml` as a route with `custom_domain = true` and created on the first `wrangler deploy` — no dashboard step.

### What "one deploy" actually looks like

`wrangler deploy` (run locally or from CI) does everything in one shot:

1. Runs `npm ci && npm run build` as a pre-step (invoked from an npm script).
2. Uploads `dist/` to the Worker's assets storage and computes the content-addressed manifest.
3. Bundles `worker/index.ts` (plus the Durable Object class) into the Worker.
4. Applies any pending Durable Object migrations declared in `wrangler.toml`.
5. Creates or updates the custom-domain route if it changed.

Build-time env vars for the bundle (`VITE_SIGNALING_URL`) come from a `.env.production` file or equivalent Vite env mechanism, not from `wrangler.toml`, because they're baked into the static assets before Wrangler sees them.

The only genuinely out-of-repo setup is a one-time dashboard action: enable Cloudflare Calls, then `wrangler secret put CALLS_APP_ID` and `wrangler secret put CALLS_APP_SECRET`. That's the only piece that's "separate" from the git repo, and it's separate only because TURN is a real long-lived server on a public IP that can't be described in a config file.

## What needs to change in the repo

Concrete list; all of this is additive, none of it conflicts with the current design:

1. **Port `scripts/signaling.mjs` into a Durable Object.** ~130 lines of WebSocket pub/sub, maps directly onto a DO holding a topic-subscribers map. WebSocket hibernation (Cloudflare API) keeps idle rooms effectively free of billable compute. Lives in `worker/signaling-do.ts`.
2. **One Worker entry point.** `worker/index.ts` exports a `fetch` handler that routes:
    - `/signaling/*` — WebSocket upgrade, forward to the Durable Object.
    - `/turn-token` — call the Calls API, return `{ iceServers }` to the browser.
    - anything else — `env.ASSETS.fetch(request)` to serve the static bundle.
3. **ICE server resolution in `src/board/session.ts`.** Before constructing the `WebrtcProvider`, fetch `/turn-token` and hand the result to `peerOpts.config.iceServers`. Fall back to a local STUN-only list if the fetch fails, so `npm run dev` still works without a Cloudflare backend.
4. **`wrangler.toml`** — `main`, `compatibility_date`, `[assets]` block pointing at `dist/`, `routes` entry with `custom_domain = true` for the production hostname, Durable Object binding, and a `[[migrations]]` entry registering the DO class. ~25 lines.
5. **Build-time env vars.** `VITE_SIGNALING_URL=wss://retro.example.com/signaling` lives in `.env.production` (or is passed as a shell env to `vite build`). Baked into the bundle at build time, not in `wrangler.toml`. `VITE_CANARY_TIMEOUT_MS` stays unset in production (default 5s) and is only overridden to `500` in the Playwright test env.
6. **Wrangler secrets.** `CALLS_APP_ID`, `CALLS_APP_SECRET` — credentials for the Calls API, read only by the `/turn-token` route. Never exposed to the browser. Set via `wrangler secret put` (not `wrangler pages secret put`).

No changes to `data.md`'s CRDT shape, the y-webrtc provider choice, the presence-probe mechanism, or the test suite.

## Cost picture

At realistic retro usage — say, 100 teams, one 30-minute retro per week, five users each:

- **Worker + static assets** — free. 100k Worker requests/day free; static-asset requests don't count against that quota at all. A busy retro is maybe 1 000 Worker invocations across its full 30 minutes (signaling heartbeats at a few per user per minute).
- **Durable Object** — free. Request and duration cost are covered by the free tier at this scale; storage is a few KB.
- **Cloudflare Calls TURN** — free. 1 TB/month on the free tier; a relayed retro session is a few MB at worst.

If usage eventually exceeds a free tier, it means there is a meaningful user base and costs are a business problem, not a technical one.

## Trade-offs and alternatives

- **Skip TURN entirely.** Ship static hosting + signaling. Works for ~80 % of sessions; the remaining ~20 % (and nearly all corporate users) get "connection trouble" with no way forward. Acceptable for a small early-user phase; not acceptable if we expect teams behind real firewalls.
- **Different TURN provider.** Twilio and metered.ca are the main alternatives; self-hosted `coturn` is always an option. Details and trade-offs in `plans/nat-traversal.md`. Cloudflare Calls picked here because keeping everything in one vendor reduces the "one dashboard step" count from two to one.
- **Different static-hosting target.** Vercel, Netlify, Render, Fly all work; the architecture is identical, just with the signaling pieces hosted on whichever platform's serverless-function equivalent exists and TURN still from a managed provider. Cloudflare picked because a Worker with an assets binding + a Durable Object + Calls is genuinely a single-vendor, single-deploy story from one `wrangler.toml`.
- **Self-host everything.** A single VM running `coturn` + a small Node signaling server + an nginx reverse proxy for the static bundle is viable, costs a few dollars a month, and keeps all traffic on our infrastructure. Operational burden is higher: TLS cert renewals, patching, abuse monitoring, log rotation. Worth it only if there's a concrete reason to avoid managed services.

## Open questions (decide before building)

1. **Domain.** What do we ship under? This determines the `routes` entry in `wrangler.toml`.
2. **Preview / staging behaviour.** Workers supports multiple named environments via `[env.<name>]` blocks in `wrangler.toml`, each with its own route and DO namespace. Decide whether PRs / branches get a separate preview Worker with its own DO namespace (safer; no cross-contamination on the `retro-presence:<slug>` topic) or whether we use a single Worker with a topic prefix to separate preview traffic from prod. Not first-iteration blocking but cheap to decide up front.
3. **Per-customer isolation.** Hosted Cloudflare Calls puts all customers' relayed traffic through one account. For a public app this is fine; if we eventually sell to an enterprise that wants "our TURN runs on our infrastructure," a self-hosted `coturn` option appears. Not a first-iteration problem.
4. **Rate limiting / abuse.** The signaling server will currently accept WebSocket connections from anyone with any slug. Before ship, decide whether to add basic per-IP rate limits in the Worker or lean on Cloudflare's bot-protection / WAF features. Not blocking, but cheap to do early.
5. **Observability.** Logging strategy for the Worker + Durable Object. Cloudflare has `wrangler tail` and Logpush; pick one before we have to debug something in prod.

## Recommended first cut

If we go with this plan, the smallest useful shippable increment is:

- **One Worker deploy** serving the current static bundle and a **new signaling route + Durable Object** in the same Worker, with `VITE_SIGNALING_URL` baked in at build time pointing at `/signaling`.
- **TURN disabled** in the first cut. `/turn-token` isn't yet wired; session opens use STUN-only defaults. ~80 % of sessions work.
- **Add the TURN piece as a second cut** once the Worker deployment is stable. That's a Calls-dashboard click plus the `/turn-token` route plus the `resolveIceServers()` fetch on the client — entirely additive, no risk of regression on the first cut.

This is explicitly not "big-bang launch." It gets a public URL that works for most users within a day, then closes the long-tail NAT gap in a follow-up. If we reverse the order (build TURN first, ship later), we end up dragging a managed-service integration into the critical path for no reason.

## Verification

- After the first cut: visit the public URL in two different networks (home + phone tether is enough), confirm sync works; deliberately try from a locked-down network (hotspot tethered to a phone on a carrier using symmetric NAT) and confirm the error is "connection trouble" rather than anything worse.
- After the second cut (TURN): repeat on the locked-down network; confirm sync works and that `window.__retroSession.webrtc.room.webrtcConns` reports `synced: true` with at least one peer using a `relay` local or remote candidate. Stats available via `RTCPeerConnection.getStats()`.
