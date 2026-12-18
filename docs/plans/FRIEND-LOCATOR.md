# Plan — the friend locator (first scoped feature, Phase 3)

**Status:** implemented this session · **Owner:** one (per `docs/agents/WORKFLOW.md`)
**Basis:** `foundation/agent-onboarding` @ `105fe33` (after upstream sync #1)

## What it is

A way to pick one other player in the current room and always see where they
are: the roster's rows become tappable, and the picked player rides apart
from the crowd's locator chips in green — on screen with name and live
distance, off screen clamped to the viewport edge as a chevron. It is the
smallest useful version of backlog #2 and deliberately nothing more: no
cross-room finding, no social graph, no persistence, no server work.

## Design rules (from the architecture digest)

- **Client-side only.** Everything the locator reads — roster slots, names,
  your own id — is already synced. Zero wire changes (`src/crowd/wire.js`
  byte map untouched), zero room/worker changes, zero added traffic.
- **Selection is the room's session id.** Ids are fresh on every reconnect
  (`room.js` `freshId`), so a pick is a pick of this connection only: an
  empty `live` (socket closed, room not answering) drops the pick, and fresh
  ids after a reconnect never resurrect it.
- **Stale = the crowd's own clock.** `index.js` holds a silent player
  `SILENT=4000 ms` before fading; past that (or while fading) the chip keeps
  the way and the metres go to `'…'` — no false precision.
- **Missing data hides, never lies.** A slot that exists before its first
  state has landed (no filled position), or a missing own position, hides
  the chip for that frame.
- **Per-frame DOM stays cheap.** One persistent element, created once,
  reused; text changes only with the rounded metres; movement stays smooth
  through the same `place`/`project`/`clampEdge` path the chips use.

## Files and interfaces

| File | Change |
| --- | --- |
| `src/crowd/locator.js` | **New** — pure decisions: `pick` (may this click select), `keep` (does the pick survive this frame), `stale`, `chipLabel` (text or null). No DOM, no Node, no globals. |
| `src/crowd/overlays.js` | Roster rows clickable (toggle; self excluded); one persistent green friend chip drawn in `frame()`; `gone()` and `stop()` clear the pick; friend excluded from the ordinary chips. |
| `test/crowd-locator.test.mjs` | **New** — the eight required behaviours, in the `crowd-card` pure-facts style. |

No interface outside `src/crowd/overlays.js` changes. `src/crowd/index.js`
is untouched: `overlays.frame(t0, live, cam, inRoom)` already carries the
whole `live` roster, `names`, `stat.me`, `player()` and the camera every
frame. Shared contracts (`wire.js`, `room.js`, `worker/crowd.js`,
`trace.js`) are not modified.

## Test mapping (brief §6)

| Requirement | Test |
| --- | --- |
| Selecting a player | `a roster click picks a player in the room…` |
| Updated location information | `the chip says who and how far…` |
| Player leaving the room | `a player who leaves drops the pick…` |
| Disconnect and reconnect | `your own reconnect never resurrects the pick` |
| Invalid or stale references | `…never you, never a ghost` + `stale` cases in `a quiet or fading player…` |
| Missing location data | `a position the room has not filled yet…` |
| Multiple players | `many players: the pick follows the one clicked…` |
| UI with no selection | `no pick, no chip: the locator rests…` |

## Known limits

- Browser rendering is not E2E-verified in this environment (client build
  is asset-blocked — see `docs/build/PRODUCTION-BUILD.md`). The chip's DOM
  path mirrors the proven chip code in the same file; the decisions it
  depends on are fully unit-tested. Say so in any report of this work.
- An unnamed target shows as `'·'` — still findable, honestly labelled.
- Roster rows cover the first 24 players (existing `ROSTER_MS` rebuild); a
  full 60-player room picks from those shown.
