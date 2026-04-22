# Plan: Testing approach

## Context

The interesting guarantees of this app — peer-to-peer sync, CRDT convergence, password gating, local persistence, backup round-trip — are only meaningful when observed through the real browser UI across multiple independent participants. A green unit test suite does not prove "two people on two machines see each other's edits." This plan covers only the outside-in acceptance layer.

The ground-truth spec of the app is a single file, `features.md`, listing one user-facing guarantee per line. Every line MUST have at least one end-to-end test proving it. Adding a feature = appending a line to `features.md` AND writing its test(s) in the same change. This coupling is enforced by a CI check.

Unit-level testing of schema helpers, crypto primitives, fractional indexing, etc. is the implementation detail of the coding agent and is deliberately out of scope for this document. `features.md` is the source of truth for what the app does, not the unit suite.

## `features.md`

- Lives at the repo root.
- One statement per line, phrased as an observable truth a user could agree or disagree with by using the app.
- Each line starts with a stable ID: `F001`, `F002`, ... Once assigned, an ID is never reused. Retired features become `F0NN: [removed]`.
- Phrasing rule: no references to internal mechanisms. No "CRDT," "Yjs," "WebRTC," "IndexedDB." Just what the user sees.
- Examples (illustrative, not final):
  ```
  F001: A user can create a password-protected board and sees its shareable URL.
  F002: Two users on the same board with the same password see each other's items within a few seconds.
  F003: Joining with the wrong password is blocked and shows a clear error before anything else loads.
  F004: After closing and reopening the browser, a previously-open board is restored with no peers online.
  F005: A backup file exported from one browser, imported into a clean browser with the same password, restores the board.
  F006: A user's vote toggles on and off; other users see the vote count update.
  F007: Ending a retro archives the current items and starts a fresh set.
  ```

## Framework: Playwright

Reasons:

- Native multi-context support: `browser.newContext()` gives each "user" an isolated session with its own IndexedDB, localStorage, and WebRTC peer identity. That is exactly the shape of a multi-user test.
- Auto-waiting assertions (`expect(locator).toHaveText(...)`) poll until match, avoiding sleep-based flake on sync-timing assertions.
- Headless in CI; `--headed --debug` and the trace viewer for local investigation.
- TypeScript-first.

Scope: Chromium only for v1. Firefox/WebKit added once features stabilize.

## Test layout

```
tests/e2e/
  fixtures.ts          # Playwright fixtures (fresh board per test, user factory)
  boards.spec.ts       # F001, F003, F004, ...
  sync.spec.ts         # F002, F006, ... multi-user convergence
  backup.spec.ts       # F005, ...
scripts/
  check-features.mjs   # enforces feature ↔ test coupling
features.md
```

Every `test(...)` name starts with the feature IDs it proves:

```
test('F002: second user sees items added by the first', async ({ twoUsers }) => { ... })
test('F002, F006: vote counts sync both directions', async ({ twoUsers }) => { ... })
```

A single test may cover multiple IDs; a single feature may be covered by multiple tests.

## Fixtures (intent, not final API)

- `freshBoard()` — generates a random slug + password so tests never share state. Returns `{ slug, password, url }`.
- `user(context, { name, url, password })` — opens a page in the given context, joins the board, waits for the UI to be ready, returns helpers: `addItem(column, text)`, `voteOn(text)`, `markDiscussed(text)`, `endRetro()`, `items(column)`, `exportBackup()`, `importBackup(file)`.
- `twoUsers()` / `nUsers(n)` — spins up N independent browser contexts on one fresh board. Each is an independent peer.

## Signaling in tests

Public signaling is off-limits for CI (flaky, external, observable). The suite runs its own:

- Include `y-webrtc`'s reference signaling server as a dev dependency.
- Playwright `globalSetup` spawns it on a free port before the suite; `globalTeardown` kills it.
- The app reads its signaling endpoint from a build-time var (`VITE_SIGNALING_URL`). Playwright's `webServer` config is launched with that var pointed at the local server.
- Outbound requests to public signaling hosts are blocked at the Playwright route layer, so a misconfiguration fails loudly rather than silently hitting the internet.

## Coverage enforcement

`scripts/check-features.mjs` runs in CI and in a pre-push hook:

1. Parse `features.md` → set of live IDs (skipping `[removed]`).
2. Scan `tests/e2e/**/*.spec.ts` for ID tokens in `test(...)` titles.
3. Fail if any live feature has zero matching tests.
4. Fail if any test title references an ID not in `features.md`.

Net effect: you cannot merge a feature without a test, and you cannot merge a test that drifts from the spec.

## Timing discipline

- No `await page.waitForTimeout(...)` in assertions. Always wait on observable state: `toHaveText`, `toBeVisible`, `toHaveCount`.
- For offline tests, use `context.setOffline(true)` — no sleeps.
- Default assertion timeout 5s; sync via local loopback signaling is near-instant in practice.

## Running

- `npm run test:e2e` — headless full suite + local signaling server.
- `npm run test:e2e -- --headed` — watch a single run.
- `npm run test:e2e -- --debug` — Playwright inspector.
- `npm run check:features` — run the coverage enforcement script standalone.

## Verification of this plan itself

- Fresh checkout: `npm run test:e2e` passes.
- Delete a line from `features.md` that has a test: `npm run check:features` fails with "test references missing feature."
- Add a line to `features.md` with no test: `npm run check:features` fails with "feature has no test."
- Run a failing test headed: Playwright's trace viewer shows both browser contexts step-by-step, confirming we're really testing from the outside in.
