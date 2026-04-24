# Plan: Bringing retro-board up on Cloudflare

## Purpose

`plans/deployment.md` explains *why* the Cloudflare shape (a Worker with a
static-assets binding + a Durable Object + Calls TURN) is the right fit. This
document is the operational companion: what you actually configure, which
credentials to collect, which code changes go into the repo, and the order you
run them in so the first deploy is the shortest path to a working public URL.

If you're coming here from `deployment.md`, nothing here overrides what's in
that file — the shape is identical. We're just turning the "recommended first
cut" paragraph into a checklist.

## Deployment shape, in one picture

```
retro.<your-org>.com/              →  Worker ASSETS binding (dist/)
retro.<your-org>.com/signaling/*   →  Worker fetch()  →  Durable Object (pub/sub)
retro.<your-org>.com/turn-token    →  Worker fetch()  →  Cloudflare Calls REST API   ← second cut
                                      (Cloudflare Calls TURN relays the WebRTC bytes) ← second cut
```

Single origin, single Worker, single `wrangler deploy` to redeploy. One
`wrangler.toml` declares the custom domain, the DO binding, and the assets
directory, so the whole deploy shape is committed to the repo — no clickops. No
separate CDN, no separate signaling VM, no coturn box.

## First cut vs. second cut

We split the bring-up deliberately so there's a working public URL after a
couple of hours, not a couple of days.

- **First cut — get a public URL.** One Worker serving the static bundle via
  its assets binding and the signaling route backed by a Durable Object. No
  TURN wiring. Works for most home/ISP networks, fails on symmetric-NAT /
  strict-firewall networks with the existing "couldn't reach other users"
  error.

- **Second cut — close the NAT gap.** Add Cloudflare Calls, the
  `/turn-token` route on the same Worker, and the ICE-server fetch in
  `src/board/session.ts`. Purely additive; no changes to the first-cut
  surface. Works from corporate firewalls and CGNAT carriers.

You can do both in one sitting if the credentials are ready, but there is value
in seeing the first cut live before layering the second on. If the first cut
breaks, it's obvious what broke.

## What you'll be deploying (inventory)

| # | Artifact                          | Lives in repo as                             | Runtime                   |
|---|-----------------------------------|----------------------------------------------|---------------------------|
| 1 | Static webapp bundle              | `dist/` (produced by `npm run build`)        | Worker assets binding     |
| 2 | Worker entry point + routing      | `worker/index.ts` (new)                      | Worker                    |
| 3 | Signaling Durable Object class    | `worker/signaling-do.ts` (new)               | Durable Object            |
| 4 | TURN credential minter (route)    | handler inside `worker/index.ts` (2nd cut)   | Worker                    |
| 5 | Wrangler config (routes, bindings)| `wrangler.toml` (new)                        | — declarative deploy spec |

Everything else the app already ships with (the React bundle, y-webrtc,
y-indexeddb, the CRDT/canary code) is unchanged.

### `wrangler.toml` sketch

```toml
name = "retro-board"
main = "worker/index.ts"
compatibility_date = "2026-04-01"

# Committed deploy target — no clickops step to attach the domain.
routes = [
  { pattern = "retro.<your-org>.com/*", custom_domain = true }
]

[assets]
directory = "./dist"
binding = "ASSETS"

[[durable_objects.bindings]]
name = "SIGNALING"
class_name = "SignalingRoom"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["SignalingRoom"]

# Secrets CALLS_APP_ID / CALLS_APP_SECRET are set via `wrangler secret put`,
# not committed to this file. Only read by the /turn-token handler.
```

## Credentials you need to collect

Collect these once and store them in a password manager before running
anything. Items marked *(2nd cut)* are only needed when you're ready to add
TURN.

### Cloudflare account

- [ ] Cloudflare account — already have your org's. Everything we need is on
      the free tier.
- [ ] **Account ID.** Dashboard → right sidebar, or `wrangler whoami`. Only
      needed if you have access to multiple accounts and want to pin the
      deploy to one via `CLOUDFLARE_ACCOUNT_ID` or `account_id` in
      `wrangler.toml`.
- [ ] **Workers / Calls permissions on your role.** Org accounts sometimes
      restrict who can deploy Workers, bind Durable Objects, or create Calls
      apps. Confirm you have `Edit` on Workers (and, for cut 2, on Calls)
      before booking time to deploy. An `Admin` role covers both.
- [ ] **API token** with the `Edit Cloudflare Workers` template. Dashboard
      → My Profile → API Tokens → Create Token. Only needed for CI later;
      `wrangler login` uses an OAuth flow for local deploys.

### Domain

- [ ] `retro.<your-org>.com` — the subdomain we'll ship under. No DNS changes
      needed up-front: because the parent zone is already on your org's
      Cloudflare account, Wrangler creates the routing record automatically
      on the first `wrangler deploy` that references it under `routes` with
      `custom_domain = true`.

### Cloudflare Calls *(2nd cut only)*

- [ ] A **Calls app** created in the dashboard. Dashboard → Calls → Create app.
      Turnkeyed; no config needed.
- [ ] **`CALLS_APP_ID`** — shown on the Calls app page after creation.
- [ ] **`CALLS_APP_SECRET`** — shown *once* at create time, cannot be shown
      again. Save to a password manager immediately.

Nothing else. No Twilio account, no metered.ca account, no VM credentials, no
TLS certs — those are all only relevant if we later decide to self-host.

## Code changes going into the repo

This is summarised here because the full spec is in `deployment.md` §"What
needs to change in the repo" — don't duplicate, just cross-reference.

1. **Port `scripts/signaling.mjs` into a Durable Object.** `worker/signaling-do.ts`
   is the pub/sub map; uses Cloudflare's WebSocket hibernation API so idle
   rooms don't bill compute.
2. **One Worker entry point.** `worker/index.ts` exports `fetch(request, env)`
   that dispatches on path:
   - `/signaling/*` → grab the DO stub by slug, forward the upgrade.
   - `/turn-token` (2nd cut) → POST to the Calls API, return
     `{ iceServers: [...] }`.
   - everything else → `env.ASSETS.fetch(request)` to serve the static bundle.
3. **`src/board/session.ts`: resolve ICE servers before constructing
   `WebrtcProvider`.** Fetch `/turn-token`; fall back to a STUN-only list if
   the fetch fails (so `npm run dev` still works against the local signaling
   script).
4. **`wrangler.toml` (new, ~25 lines).** See the sketch above. Declares the
   custom-domain route, the `[assets]` block, the Durable Object binding, and
   the DO migration.
5. **Env vars and secrets:**
   - `VITE_SIGNALING_URL = wss://retro.<your-org>.com/signaling` —
     build-time; baked into the static bundle. Put in `.env.production` or
     pass via the shell to `vite build`.
   - `CALLS_APP_ID`, `CALLS_APP_SECRET` — runtime secrets set with
     `wrangler secret put` (**not** `wrangler pages secret put`). Only read
     by the `/turn-token` handler; never sent to the browser.
6. **npm script.** Add `"deploy": "npm run build && wrangler deploy"` so the
   deploy is one command and the static assets are always in sync with the
   Worker code they're deployed alongside.
7. **No changes** to the CRDT code, the canary flow, the presence probe, the
   Playwright tests, or the local dev flow (`npm run dev` + `npm run signaling`).

## Deployment order

### Step 0 — Prerequisites on your machine

```bash
npm i -D wrangler                 # installed as a devDependency of this repo
npx wrangler login                # opens a browser tab, authenticates against your account
npx wrangler whoami               # confirms the account + email
```

`wrangler` as a devDep (rather than global) means CI and local deploys use
the same pinned version.

### Step 1 — First cut: static bundle + signaling

1. **Add the code changes** for the Worker entry point, the signaling DO, and
   `wrangler.toml` (items 1, 2, and 4 above) in a branch.
2. **Set the build env var** in `.env.production`:
   ```
   VITE_SIGNALING_URL=wss://retro.<your-org>.com/signaling
   ```
3. **Deploy from the branch** to prove the wiring end-to-end before merging:
   ```bash
   npm run deploy
   ```
   First deploy creates the Worker, applies the `v1` DO migration, uploads the
   `dist/` assets, and attaches the custom-domain route. DNS propagates
   within a minute because the zone is already on the same account.
4. **Smoke test:** open `https://retro.<your-org>.com/b/smoketest` in two
   browsers on two different networks (laptop on home wifi + phone on
   cellular is enough). Enter the same password. Confirm an item typed on one
   appears on the other within a second or two. Confirm the peer count in the
   header shows `2`. Confirm closing/reopening one browser restores the items
   (P1).
5. **Merge** the branch once the smoke test passes.

If step 4 fails with "couldn't reach other users on this board," the likely
causes are (a) one of the peers is on a symmetric NAT — expected; that's what
TURN will fix in the second cut — or (b) the signaling route is not reachable
from the browser. Open devtools → Network → WS to check, and use
`npx wrangler tail` to stream Worker logs live.

### Step 2 — Second cut: TURN

1. **Create a Calls app** in the dashboard (Dashboard → Calls → Create app).
   Save `CALLS_APP_ID` and `CALLS_APP_SECRET` to your password manager
   *immediately* — the secret is only shown once.
2. **Install the secrets** on the Worker:
   ```bash
   npx wrangler secret put CALLS_APP_ID
   npx wrangler secret put CALLS_APP_SECRET
   ```
3. **Add the code changes** for the `/turn-token` handler inside
   `worker/index.ts` and the ICE-server fetch in `src/board/session.ts`
   (items 2 and 3 above). `npm run deploy` again.
4. **Smoke test:** repeat step 1.4 above from a network where the first cut
   failed (e.g. two phones on a carrier that uses CGNAT, or a laptop on a
   corporate wifi + anything else). Confirm sync works. To confirm TURN is
   actually being used rather than silently degraded to direct, open devtools
   in either browser and run:
   ```js
   const stats = await window.__retroSession.webrtc.room.webrtcConns
     .values().next().value.peer._pc.getStats();
   for (const s of stats.values()) {
     if (s.type === 'candidate-pair' && s.state === 'succeeded') {
       console.log(s.localCandidateType, '↔', s.remoteCandidateType);
     }
   }
   ```
   At least one of `localCandidateType` / `remoteCandidateType` should be
   `relay` for a session that actually needed TURN.

## Things we're explicitly not doing in this plan

- Self-hosting coturn. `deployment.md` covers why; revisit only if Cloudflare
  Calls gets expensive or a specific customer demands on-prem TURN.
- A y-websocket fallback for networks that block TURN too. Listed in
  `nat-traversal.md` as a "break-glass" third tier; not first-iteration.
- GitHub Actions CI for deploys. `npm run deploy` from a developer laptop is
  fine for the first public version; set up a Worker Builds connection or a
  GitHub Action once we want automatic redeploys on `main`.
- Staging / preview-deploy Worker with its own DO namespace. Open question 2
  in `deployment.md`. For now a single prod Worker is fine; spin up an
  `[env.preview]` block in `wrangler.toml` the first time a PR needs to be
  tested against real infra without touching prod.
- Rate limiting on the signaling endpoint. Open question 4 in
  `deployment.md`. Accept the risk for the first public version; revisit if
  someone points a script at it.

## Open questions for you (blocking)

1. **Do we want to do the second cut in the same session, or ship the first
   cut on its own and wait?** If the former, create the Calls app and grab
   `CALLS_APP_ID` / `CALLS_APP_SECRET` (shown once!) now. If the latter, we
   can defer the Calls signup entirely.

Answered already:

- **Domain:** `retro.<your-org>.com`, declared in `wrangler.toml`.
- **Account:** your org's existing Cloudflare account (where the parent zone
  already lives, so the custom-domain attachment is automatic).

Once you answer the remaining question I can start on the code changes
(item 1 of step 1, plus item 3 of step 2 if you're doing both cuts today).
