# Plan: Data sharing & convergence for a static P2P retro board

## Context

The user is building a Postfacto-style retro board as a static web app. The novel, hard part — and the only part this plan covers — is how board state is shared between participants and how it converges without a server. UI, routing, and feature scope are deliberately out of scope here.

Requirements driving this plan:

- **Static hosting only.** Nothing stateful on the server side; the bundle is HTML + JS + CSS.
- **Peer-to-peer sync.** Board state moves directly between browsers, not through an app server.
- **CRDT convergence.** Concurrent edits from multiple participants must converge to the same state, deterministically, without explicit coordination.
- **Per-device local persistence.** Reopening the app shows the last known state instantly, then merges with whoever else is online.
- **Password-gated boards.** Knowing the URL isn't enough — joiners must supply a password shared out-of-band. Wrong password produces a clear error rather than silent divergence.

## Library choices

- **CRDT engine: Yjs.** Has the most turnkey P2P transport of any JS CRDT library. Automerge is a credible alternative but its P2P story still requires more glue.
- **Transport: `y-webrtc`.** WebRTC mesh with a pluggable WebSocket-based signaling server. Defaults to public signaling at `signaling.yjs.dev` and siblings; self-hosted signaling stays a later option.
- **Local persistence: `y-indexeddb`**, with a custom key that bakes in the password (see below).
- **Presence: `y-protocols/awareness`** for ephemeral cursor/online indicators — not persisted in the CRDT.
- **Crypto: Web Crypto (`crypto.subtle`)** — PBKDF2 for key derivation, AES-GCM for encryption, SHA-256 for hashing.

## CRDT document shape

One `Y.Doc` per board. Everything sits inside it so the single doc is the unit of sync and persistence.

```
doc.getMap('meta')
  name:                      string         # board display name
  createdAt:                 number         # wall clock, informational
  currentRetroId:            string         # bump to start a new retro (see archive below)
  currentlyDiscussedItemId:  string | null  # board-wide focus pointer; at most one item
  canary:                    Uint8Array     # AES-GCM ciphertext of a known magic; wrong-password detection

doc.getMap('items')                  # keyed by item id (uuid)
  <itemId>: Y.Map
    retroId:    string               # which retro this item belongs to
    column:     'happy'|'meh'|'sad'|'action'
    order:      string               # fractional index within (retroId, column)
    text:       Y.Text               # concurrent edits merge char-by-char
    votes:      Y.Map<userId, true>  # set semantics, idempotent add/remove
    createdBy:  string               # name snapshot at creation time
    createdAt:  number               # wall clock, informational

doc.getArray('archives')             # ordered list of { retroId, endedAt, name } headers
```

The fine-grained reasoning for each choice:

- **Items in a `Y.Map` keyed by id, not a `Y.Array`.** A user moving an item between columns is then a field update, not a delete-then-insert. `Y.Array` has no atomic move — delete+insert across two clients concurrently can duplicate or drop items — so we avoid it.
- **Fractional-index ordering.** Within a `(retroId, column)` group, items sort by the `order` string, computed with [`fractional-indexing`](https://github.com/rocicorp/fractional-indexing). Inserting between two items picks a key strictly between their existing keys. Tie-break by `(order, itemId)` so concurrent inserts at the exact same slot produce a stable total order.
- **`text` as `Y.Text`, not a string field.** Two participants editing the same card at the same time merge cleanly instead of one overwriting the other.
- **Votes as `Y.Map<userId, true>`, not a counter.** Shared counters are the classic CRDT trap: concurrent `+1`s either collapse or double-count depending on implementation. Votes are naturally a set — "which users voted?" — and a keyed map is idempotent: adding the same user id twice is a no-op, and remove-vs-add on the same key resolves by Yjs LWW (effectively last-toggle-wins, which matches user intent for a toggle).
- **`userId`, not `clientID`, for vote keys.** Yjs `clientID` changes every tab/session. We want a persistent per-device id: a uuid in `localStorage` under a board-scoped key. Caveat: a user with two devices can vote twice. This matches the physical sticky-note precedent and is not worth solving in v1.
- **`column` as a plain field.** Concurrent column changes use Yjs's map-field LWW — last write wins deterministically by HLC across clients. Acceptable for a small enum.
- **`currentlyDiscussedItemId` as a board-level pointer, not per-item booleans.** The rule is "at most one item is the current focus at a time" — a cross-item invariant that per-item booleans cannot enforce under concurrent edits. If item A is focused and two users simultaneously click B and C, per-item booleans produce `A=false, B=true, C=true` after merge: two items focused, invariant broken. A single pointer field collapses both clicks into concurrent writes to the same field, which LWW resolves to one winner, and everyone agrees on exactly one focused item. Dangling pointers (the referenced item has been deleted or belongs to an archived retro) are treated by the UI as "no current focus" — no GC required.

### Archiving without data loss

Naïve "archive = snapshot items + clear items" has concurrency hazards: an item being typed during archive could be lost. Instead:

- Each item carries a `retroId`.
- `meta.currentRetroId` names the active retro.
- "End retro" = push a header into `doc.getArray('archives')` and bump `currentRetroId`. Items with older `retroId`s remain in `doc.getMap('items')` and render as history.
- Concurrent "end retro" by two users resolves via Yjs LWW on the meta field. Both see the same winner and the same new retro id. An item created between the archive click and the LWW settling gets the old `retroId` and lands in the archive — acceptable semantics (they were thinking about the ending retro when they wrote it).

Downside: the doc grows over time. Addressable later via offline compaction (`encodeStateAsUpdate` after pruning archives) — not an MVP problem.

## Identity

- `userId`: uuid in `localStorage`, per device, per board (`retro:userId:<boardSlug>`). Used for votes and `createdBy` attribution. Per-board scoping prevents cross-board correlation if the value leaks.
- Display name: free-form, editable, stored in `localStorage` globally, broadcast via awareness. Item `createdBy` is a name snapshot at creation time — renaming yourself doesn't rewrite history, which matches stickies.
- Yjs `clientID` is the transport-level id (per tab/session). We ignore it for application semantics; only Yjs's internal machinery uses it.

## Transport & signaling

- Peers join a y-webrtc "room". The room id is **not** the raw board slug — it's `base64(sha256(slug || passwordKey))`. Two practical benefits: the signaling server can't correlate a slug to the room it's looking for, and a wrong-password joiner doesn't even land in the right room.
- Default to public signaling (`signaling.yjs.dev` + the fallbacks `y-webrtc` ships with). An env/config knob points at a custom WebSocket signaling server later without any code change.
- `y-webrtc` does a full WebRTC mesh, which is O(n²) connections. Default cap is ~20 peers per room; fine for a retro.
- NAT traversal uses the default STUN servers. No TURN is configured, so symmetric-NAT users may fail to connect; they fall back to local-only until the network improves. Document this limitation.

### Signaling threat model

- **Signaling server sees**: room ids, IPs, timing, peer counts. Because the room id is `sha256(slug||key)`, leakage of the slug alone doesn't tell the server which room maps to it.
- **Signaling server cannot forge content**: Yjs sync messages are encrypted end-to-end at the Yjs-protocol layer (see below). Even a malicious signaling server cannot inject valid CRDT updates without the key.
- **MitM on WebRTC**: DTLS fingerprints are exchanged through the signaling path, so a malicious signaling server could theoretically MitM DTLS. Our per-message AES-GCM sits on top, so payloads remain confidential and authenticated regardless.
- **Availability**: if the signaling server is down, new peers can't find each other. Already-connected peers keep syncing. Local state still loads instantly.

## Encryption

Password handling:

1. User enters password in the UI. It never leaves the browser.
2. Derive a 256-bit AES-GCM key: `key = PBKDF2(password, salt = sha256(slug), iterations = 250_000, hash = SHA-256)`. Using the slug as salt means the same password on two different boards produces different keys.
3. Use `key` for three things: (a) `y-webrtc`'s built-in `password` option for sync-message encryption, (b) `y-indexeddb` persistence encryption (below), and (c) the canary.

### Wrong-password detection: the canary

`y-webrtc`'s password option fails *silently* on wrong-password — peers simply can't decrypt each other. That's a terrible UX. We add explicit detection via a canary stored inside the doc:

- On **first creation** of a board (no local state, no incoming peer data), the creator writes `meta.canary = AES-GCM-encrypt(key, "retro-canary-v1" || random-nonce)`.
- On **every open**:
  1. Derive the key from the entered password.
  2. Before starting the webrtc provider, open y-indexeddb. If cached state contains `meta.canary`, try to decrypt. Success → proceed. Fail → reject the password, halt, show a clear error. **No webrtc connection is ever opened with a wrong key**, so an attacker probing passwords gets no network feedback.
  3. If there's no cached state, start the webrtc provider and wait up to a small timeout (~5s) for the first sync message carrying the canary from a remote peer; decrypt as above.
  4. If the timeout elapses with zero peers and no local state, the UI enters "new board" mode and, on the user's first real write, the canary is materialized.

Edge cases considered:

- **Two people create the same board with the same slug+password concurrently, each offline**: both write their own canary. They later come online and sync; Yjs LWW picks one canary as the winner. Both canaries decrypt to the same magic, so no one sees an error.
- **Two people create the same slug with *different* passwords**: they derive different keys, so they hash into different room ids. They never see each other. Each ends up with their own independent board in their own IndexedDB bucket. This is the desired isolation.
- **Offline password probe**: an attacker with the canary ciphertext can brute-force the password offline. PBKDF2 with 250k iterations is the mitigation; security ultimately depends on password entropy. Document that board security is only as strong as the password.
- **Replay attacks**: a signaling-server attacker could replay captured encrypted Yjs sync messages. Yjs updates are idempotent and append-only, so replay is harmless — it cannot un-delete, cannot forge, cannot fork state.
- **Canary tampering**: a malicious peer with the correct key could overwrite `meta.canary` with valid ciphertext containing garbage magic, breaking future joiners. Mitigations: (a) validate incoming updates that touch `meta.canary` and refuse to persist one we can't decrypt, (b) if the canary ever fails to decrypt after a successful open, treat it as a bug report, not silent drop. Low-risk in practice because only legitimate holders of the password can author such an update.

## Parallel universes and hijacking

A board URL alone means nothing. What makes a board *the* team's board is the secret used to open it, not the URL. Because the room id and the local-persistence bucket are both derived as `sha256(slug || passwordKey)`, two users who visit the same URL with different secrets occupy entirely separate worlds:

- They join different WebRTC rooms, so they never discover each other on the signaling server.
- They read from and write to different IndexedDB buckets, so they never see each other's local state.
- Each sees a fully working, initially empty board at that URL — oblivious to the other.

An outsider who guesses or stumbles onto your URL therefore cannot see, read, edit, or corrupt your board. They get their own parallel universe at the same URL that your team is invisible to. "Hijacking the URL while the team is between retros" is not a meaningful threat in this design.

The residual risk is abuse *by someone who has your secret*. The secret is the entire security boundary; anyone holding it is indistinguishable, to the protocol, from a legitimate member. Mitigations, in order of effort:

- **Backups** (see "Backup & restore"): any team member can export the current state and keep the file offline. If a secret-holder trashes the board, restore the backup onto a new URL/secret and carry on.
- **Secret rotation**: if the secret leaks, pick a new one. New secret derives a new key, a new room id, and a new bucket, so the old credential becomes useless on the same URL. Migrate state across by exporting from the old-secret universe and importing into the new-secret universe.
- **Creator-pubkey signing (not MVP)**: give a board a creator keypair at first write, sign every op, reject ops not signed by an authorized key. This ends the "secret-holder = authorized" equivalence at the cost of real key-management complexity. Revisit if the trust model needs strengthening.

## Local persistence

- Store via `y-indexeddb` under the key `retro:<sha256(slug || passwordKey)>` — same hash as the room id. Two different passwords for the same slug get independent buckets, so a user who mistypes doesn't pollute their real board.
- Since IndexedDB stores the raw Yjs update log unencrypted by default, we wrap persistence so each update is encrypted with the same AES-GCM key before being written, and decrypted on read. Otherwise anyone with filesystem access to the browser profile can read board content. This is a custom persistence layer, but thin: wrap `y-indexeddb`'s provider or call `encodeUpdateV2` → encrypt → store ourselves.
- Storage quota: archive accumulation is the main growth vector. Cap archives shown in UI; compaction deferred.
- Clearing browser storage wipes local state. If no peers are online and no one else has a copy, the board is effectively gone. Document as expected behavior.

## Backup & restore

Export and import the CRDT state directly, so a user can round-trip a board between machines, rescue it after local storage is wiped, or bootstrap a new peer when nobody else is online to sync from.

- **Export**: `Y.encodeStateAsUpdate(doc)` produces a compact binary blob of the full op log. Wrap it as `[plaintext header: { magic: "RETROBAK", version, slug, exportedAt }] [ AES-GCM(key, update) ]` and download as `<slug>-<timestamp>.retro`. The key is the same password-derived key the board already uses — no new secret is introduced.
- **Import**: parse the header, decrypt, call `Y.applyUpdate(doc, update)`. Because Yjs updates are idempotent and order-independent, import *merges* rather than replaces — a backup can be applied on top of a board that has newer edits without losing either side. This is the same mechanism normal sync uses.
- **Why binary, not JSON**: a JSON snapshot loses CRDT history, so it can't merge — only overwrite. Binary updates preserve exactly the semantics sync already relies on, which is what makes "merge my laptop's backup into my phone's running board" work.
- **Slug in the plaintext header**: small privacy cost, but needed so the app can route the import (or refuse it) without asking the user which board the file belongs to.
- **Security footprint**: a backup file + the password is the whole board. This is already the existing threat model (password is the security boundary), but the export UI should surface it so users don't upload backups to chat apps without thinking.

Edge cases:

- **Wrong password / corrupted file**: AES-GCM auth tag fails, show a clear error. No partial application.
- **Backup from a different board**: header slug mismatch → refuse, or offer to open the board it points at.
- **Backup out of sync with current state (older or newer)**: merges cleanly either way via the same Yjs op-log semantics as live sync. No special handling.
- **Large op log**: `applyUpdate` is efficient, but importing a multi-megabyte backup immediately rebroadcasts to connected peers. Fine — it's the same path as a fresh peer joining an established board.

## Convergence edge cases to verify

These are the scenarios every CRDT design should be tested against explicitly.

1. **Concurrent text edit on the same card**: both insertions land, ordered deterministically by Yjs intent-preserving merge. (Yjs Y.Text guarantee.)
2. **Concurrent edit + delete** of the same card: delete wins; the edit is discarded when its target item is gone. (Tombstone semantics.)
3. **Concurrent column change**: two users move the same item to different columns. LWW picks one. Acceptable — not frequent in practice.
4. **Concurrent vote toggle** by the same user from two devices: both writes are to the same map key; Yjs LWW picks one as the final state. Because the toggle is idempotent-set, the user ends up either voted-in or voted-out, consistently for both devices. No phantom votes.
5. **Concurrent insert at the same slot**: fractional indexing gives the two inserts distinct keys (sibling keys differ in their last characters) and the `(order, itemId)` tiebreak makes the ordering globally stable.
6. **Concurrent archive**: both bump `currentRetroId`; LWW picks one. Both clients see the same new id. Items written in the narrow concurrent window carry the prior `retroId` and land in the archived retro — acceptable.
7. **Split-brain across long partitions**: two disconnected groups make heavy edits to the same board. On reconnect, Yjs merges the full op logs. Text and structural merges converge; any field-level LWW collisions resolve by HLC order. No divergence, no manual merge needed.
8. **Same user, two tabs**: both tabs share an IndexedDB bucket. Y.js handles concurrent writes to IndexedDB; each tab also joins webrtc with its own `clientID`, and they sync to each other over the mesh as peers. Works, slightly wasteful. No correctness risk.
9. **Cold join with no peers online**: IndexedDB hydrates local state. UI shows an "offline — no peers" indicator. Whenever a peer later comes online in the same room, Yjs sync proceeds.
10. **Cold join with no local state and no peers**: user sees an empty board. First write materializes the canary. When someone else with the same password eventually connects, the canaries collide via LWW (harmlessly, since both decrypt to the magic) and items merge normally.
11. **Slow clocks**: Yjs ordering uses Lamport/HLC clocks, not wall clocks, so skew doesn't break merge. `createdAt` fields are display-only.
12. **Cap exceeded**: more than ~20 concurrent peers hit the `y-webrtc` mesh cap. Late joiners still sync via indirect updates propagated through the existing mesh; document the soft limit.
13. **Concurrent focus change**: two users click different items to make each the focus at the same time. Both writes go to `meta.currentlyDiscussedItemId`; LWW picks one winner. Both clients end up agreeing on exactly one focused item — the at-most-one invariant holds.

## Verification plan

- **Unit tests**: CRDT schema helpers — item CRUD, vote toggle idempotency, archive bump preserves items, fractional-index insert between siblings; crypto — PBKDF2 determinism (same password+slug → same key), canary roundtrip, wrong-key rejection.
- **Simulated-convergence tests**: spin up two `Y.Doc`s in one Node process, apply disjoint sequences of operations to each, exchange updates in various orders (A→B, B→A, partial, reversed), assert both docs deep-equal at the end. Cover each scenario in "Convergence edge cases" above with a dedicated test.
- **Manual two-tab E2E**: real browser, two tabs on the same board, verify live convergence, offline behavior (disable one tab's network), wrong-password error, reload without peers.
- **Canary misuse tests**: attempt to start the webrtc provider with a wrong password; verify no network connection is opened.

## Open questions

1. Should IndexedDB persistence be encrypted (defense-in-depth, some complexity) or left as plaintext Yjs updates (simpler, requires trusting the local device)?
2. Public signaling servers for MVP, or spend effort now on self-hostable signaling config?
3. Per-device vote double-counting from a user with two devices: accept, or add a lightweight "device-linking" feature later?
4. PBKDF2 iteration count: 250k is a reasonable 2020s default; raise if we want more offline-probe resistance at the cost of a slower password prompt.
