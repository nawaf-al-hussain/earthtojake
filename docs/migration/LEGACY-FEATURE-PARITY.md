# Legacy feature parity — `main` vs the source foundation

Question this document answers: **for every valuable capability of the
legacy `main` implementation, does the source foundation
(`foundation/agent-onboarding`) already have it, and if not, what would it
take?** A feature is never assumed missing because its original file does
not exist in the new architecture; equivalents were searched for and cited.

Evidence was gathered 2026-12-18 by reading both implementations:
legacy `main` @ `6993a8a` (`prototype/public/mods/mp.js` + header
inventory, `relay/src/worker.js`, `prototype/api/mp.js`, `scripts/`) and
foundation @ `deea976` (`src/crowd/*`, `worker/crowd.js`, `tools/crowd/*`).
Statuses: **Implemented** (equivalent or better in foundation) ·
**Different** (same need, different mechanism — deliberate, see registry) ·
**Partial** (subset present) · **Missing** (absent) · **Unknown** (needs
investigation). Decisions live in `docs/upstream/FEATURE-ADOPTION.md`.

## Summary matrix

| # | Legacy capability | Legacy where | Foundation where | Status | Priority |
| --- | --- | --- | --- | --- | --- |
| 1 | WebSocket relay transport (DO, pushed snapshots) | `relay/src/worker.js` | `worker/crowd.js` + `src/crowd/room.js` | Implemented (differently) | — |
| 2 | HTTP fallback transport (ping-pong POST) | `prototype/api/mp.js`, `?mpnows` | — (solo fallback via `/crowd` probe) | Missing (by design) | **Deferred** on field evidence (revisited 2026-12-18) |
| 3 | Snapshot cadence & latency behavior | `TICK_MS=120`/`TICK_WS_MS=50`, buffer 90–460 ms | `RATE=20`, delay 130–1400 ms | Implemented (better) | — |
| 4 | Jitter-aware interpolation | `RENDER_FACTOR=1.6`, `JITTER_K=1.9/1.0`, slew 110/45 | `behind`/`ease`, `DELAY=130`, `EASE=.7` | Implemented (better) | — |
| 5 | Swing-aware extrapolation (rope-sphere rotation) | `mp.js` motion section | `trace.js` `swung()` — Rodrigues rotation on the rope sphere, `FLY=1.2` | Implemented (2026-12-19, `5b85464`; swing half ported — see §5) | — |
| 6 | Rope anchor & tension interpolation | anchor lerp across bracket | line serials hold anchor; tension lerps | Implemented (differently, stronger) | — |
| 7 | Remote-player web rendering (real game actors) | `makeActor`/`makeWeb` hooks | `actors.js`, `figure.js`, `strands.js` | Implemented (better) | — |
| 8 | Rope fallback rendering | 10-segment cream ribbon | n/a (no injected hooks to fail) | Missing (n/a) | Rejected — validated 2026-12-18 |
| 9 | Fixed-step remote animation | `ACTOR_DT=1/60` accumulator | size-paced solvers + GPU frame blend | Implemented (differently) | — |
| 10 | Shared room clock (ambient city sync) | DO epoch + render-time rewrite | — | **Missing** | **P3** (design needed) |
| 11 | Friend locator (through-wall chips, edge chevron) | `mp.js` locator section | `locator.js` + `overlays.js` friend chip, roster pick | Implemented (differently) | — |
| 12 | Spectator behavior on full room | `full` flag + 2800 ms slow-poll | refused 1013 → seek other room | Different | P4 |
| 13 | Room capacity & lifecycle | 12 players, TTL 8 s, hibernation | 60/room, multi-room, burst/refill | Implemented (better) | — |
| 14 | Ghost overlap avoidance (solid ghosts) | push-out r=0.62, dy=1.9 | — ("do nothing to the game") | Missing (deliberate) | P4 product decision |
| 15 | Diagnostics & performance probes | ~30 `scripts/mp_*` | 5 scripts + `tools/crowd/` | Partial | Port per-task |
| 16 | Deployment & cache-busting | `stamp_bundle_version.mjs`, vercel.json | hashed assets + `files.js` headers | Implemented (better) | — |

## Detail per feature

### 1. WebSocket relay transport — Implemented (differently)
- **Legacy:** `relay/src/worker.js` — Room DO per named room; clients push
  JSON states over WS; the DO broadcasts coalesced snapshots
  (`FLUSH_MS=30` → ~33/s), inline ping/pong, hibernation API with roster
  rehydration, instant `gone[]` on close, `PRESENCE_TTL=8000`.
- **Foundation:** `worker/crowd.js` wraps the pure room of
  `src/crowd/room.js` (same code also runs on the local server
  `tools/crowd/server.mjs` and in Node tests). Frames are binary, 20/s
  both ways, with per-member rate limiting (`BURST=12`, `REFILL`), origin
  checks, OFF close code, and D1-verified names. Room state is rebuilt
  from live traffic rather than persisted roster.
- **Assessment:** the foundation covers every capability the relay had
  (server push, instant departures via `gone`, rate bounding) with a
  strictly typed format and testable logic. Hibernation-style rehydration
  is unnecessary at `CAP=60` traffic patterns but worth remembering if
  room sizes grow. **No adoption needed.**

### 2. HTTP fallback transport — Missing (by design), Deferred
- **Legacy:** POST `/api/mp` (Vercel + Neon, one plpgsql `mp_tick()` call),
  one request in flight; forced via `?mpnows`. Existed because the legacy
  backend predated the relay and the client needed a path when WS was
  unavailable.
- **Foundation:** no HTTP transport. When `/crowd` answers "off" or the
  socket fails, the page plays solo — the crowd is a social layer, not
  required gameplay.
- **Assessment (validated 2026-12-18):** the legacy constraint is real and
  verified in the legacy tree (`wt-main/prototype/vercel.json`,
  `wt-main/prototype/api/mp.js`, the separate `wt-main/relay/` Worker):
  serverless Vercel could not hold a socket, so the HTTP path was
  load-bearing there. The foundation has no such constraint — `/crowd`
  upgrades straight into a Durable Object WebSocket (101) and the client
  reconnects with jittered backoff. What does **not** go away is the
  generic WS-blocked network (corporate proxies, some school and cafe
  networks); the foundation collects no telemetry on socket failures yet,
  so there is no field evidence either way. The architecture would accept
  a fallback cleanly — `room.js` is pure and transport-agnostic — but it
  duplicates the whole wire path and doubles DO traffic for an unproven
  scenario. **Deferred, not Rejected.** Revisit trigger: evidence of
  WS-blocked users — surface socket-failure counts through the vitals
  reporting first. Tests if ever adopted: full protocol parity suite over
  both transports.

### 3. Snapshot cadence & latency — Implemented (better)
- **Legacy:** HTTP tick 120 ms; WS send 50 ms; render buffer 90–460 ms.
- **Foundation:** `RATE=20` both directions; per-player render delay
  floor 130 ms / ceiling 1400 ms with measured-need targeting
  (`src/crowd/index.js` header documents the reasoning). The remote player
  renders under ~150 ms behind at steady state.
- **Assessment:** equal or better end-to-end. No adoption.

### 4. Jitter-aware interpolation — Implemented (better)
- **Legacy:** global buffer ≈1.6× observed interval + 1.9σ (HTTP) / 1.0σ
  (WS), slewed fill/drain (110/45 ms/s). The legacy commit trail shows the
  WS multiplier was tuned to 1.0 after measurement.
- **Foundation:** per-slot `need` (max-biased rolling gap), `want =
  min(LATEST, max(DELAY, need+25))`, immediate take-up of longer waits,
  eased drain `EASE=0.7 ms/ms` (`behind`/`ease` in `src/crowd/index.js`).
  Equivalent math, applied per player instead of globally.
- **Assessment:** keep. The measured-tuning lesson (σ bounded server-side
  → smaller multiplier) is already embodied by the per-slot design.

### 5. Swing-aware extrapolation — Implemented (swing half), 2026-12-19
- **Legacy:** past the newest snapshot, a swinging ghost continues as a
  **rotation on the rope sphere** (never drifts off its arc; snaps back
  cleanly when a snapshot lands); non-swinging motion extrapolates with
  decaying velocity (`EX_TAU=0.7 s`).
- **Foundation, ported (`5b85464`):** `src/crowd/trace.js` `swung()` — past
  the newest state a swinging player (mode `SWING`, line serial live) turns
  on the rope's sphere: the heard radius (body to anchor) rotates by
  Rodrigues at the heard angular speed `sqrt(|r×v|)/|r|²`, in the plane the
  rope and the speed make; the velocity turns with it, speed kept, so the
  position stays exactly on the sphere however late the next state is, and
  the next state finds the ghost where the arc said. Backwards in time
  rotates back along the same arc. Where the rope says nothing — radius
  under a millimetre, or a speed that only slides along the rope — the
  straight carry serves, as before. Paused holds at once; the `FLY=1.2 s`
  carry limit is unchanged. Golden tests first (sphere invariant, speed
  kept, rope plane kept, snap-back continuity, degenerate fallbacks,
  pause): 4 new tests in `test/crowd-trace.test.mjs`; one old linear-carry
  assertion corrected to the arc — that assertion was the defect.
- **Deliberate divergence:** the legacy's decaying-velocity carry for
  non-swinging motion (`EX_TAU=0.7 s`) is NOT ported. The foundation holds
  non-swinging ghosts after `STEP=0.3 s` by design (an edge ahead is not
  known), airborne already falls under `G` to the heard touchdown. Changing
  the hold design would alter every non-swinging ghost's feel — a bigger
  blast radius than this bounded task. Revisit trigger: visible sliding or
  popping on non-swinging ghosts at high latency in the browser pass.
- **Still open from the port checklist:** the visual check on simulated
  latency — a browser claim, asset-blocked here
  (`docs/build/PRODUCTION-BUILD.md`); the Node-side checks (sphere,
  snap-back, full suite) are all green.

### 6. Rope anchor & tension interpolation — Implemented (differently, stronger)
- **Legacy:** anchor/hand/tension lerp across the snapshot bracket to stop
  sag popping at quantized anchors.
- **Foundation:** a rope line has a serial; while the same hand holds and
  the anchor moved < 8 m within 1.6 s (and no swing restart), the anchor
  **stays where first heard** (`trace.js` `push`) — an anchor cannot pop
  because it does not move. Tension and clearance lerp across brackets;
  casts/catches get fresh serials.
- **Assessment:** strictly stronger invariant. No adoption.

### 7. Remote-player web rendering — Implemented (better)
- **Legacy:** ghosts are real game actors via additive hooks
  (`window.__2d5.makeActor`, `makeWeb`): game's own factory, ink ribbons,
  spark trails, sag from synced tension; staggered builds (260 ms) to
  avoid hitches.
- **Foundation:** nearest players are full characters sharing the player's
  mesh/shaders/solvers (`src/crowd/actors.js`), pooled per person, built
  "a piece a frame" (same stagger idea, generalized); far players are one
  instanced draw each with recorded-pose blending (`figure.js`); ropes use
  the player's own fiber pipeline (`strands.js`). A budget sheds cost
  before frames suffer (`budget.js`), including a phone tier.
- **Assessment:** superset. No adoption.

### 8. Rope fallback rendering — Missing (n/a), Rejected (validated)
- **Legacy:** if the ink hook was missing (stale cached bundle) or threw
  mid-swing, a mod-owned 10-segment camera-facing rope drew instead —
  "a ghost swing is never invisible."
- **Foundation:** there is no injected hook to go missing; ropes render
  through the same code path as the player's always. A thrown exception in
  `strands.js` is a bug to fix, not a fallback to add.
- **Assessment (validated 2026-12-18):** the guarded failure mode is
  genuinely a different problem: the legacy hook was injected into a
  cached bundle (`wt-main/scripts/patch_bundle_makeactor.py`,
  `patch_bundle_makeweb.py`) and could go missing or throw on its own;
  the source build has no injected hook at all. The equivalent protection
  here is content-level — the budget sheds cost before frames suffer
  (`budget.js`, phone tier) and ropes use the player's own pipeline. A
  whole-context failure (WebGL loss) takes every renderer down alike, not
  ropes specially. **Rejected stands**, re-open only if field telemetry
  ever shows strand-surface errors (no such telemetry exists today).

### 9. Fixed-step remote animation — Implemented (differently)
- **Legacy:** the bundled engine posed ghosts once per rendered frame →
  2× speed at 120 Hz, half at throttled laptops; fixed via a 1/60
  accumulator.
- **Foundation:** no per-render-frame pose stepping exists. Full
  characters are solved procedurally with size-based pacing (`paces`,
  `actors.js` — holds a pose a frame longer at distance is "the same
  picture" because the game itself holds the player's drawing two frames);
  light figures blend two recorded frames by factor on the GPU
  (`figure.js`). The bug class is absent.
- **Assessment:** no adoption.

### 10. Shared room clock — **Missing**, P3, design needed
- **Legacy:** the ambient city (traffic, pedestrians, lights, sky, water)
  is a pure function of sim time that used to start at 0 per boot — two
  clients saw two cities. The relay DO persists a room `epoch`; `hello`
  and every snapshot carry `age`; the client rewrites the engine's render
  time (snap on join/resume, slew ≤12%/s).
- **Foundation:** nothing synchronizes ambient time
  (`src/crowd/` + `worker/crowd.js` carry only per-player clocks for
  interpolation; `FRAME`'s server time is for buffer math). Traffic
  (`src/island/traffic`, `src/world/street/fleet`) runs on the page's own
  sim clock.
- **Why it matters:** same-city feel — two players in one room see the
  same bus pass the same corner. This is a signature legacy feature.
- **Port sketch:** add a room epoch (server wall-clock anchored) to
  `WELCOME`/`FRAME` (wire change → contract-level task), then feed
  `beat`'s ambient-time consumers from `localSim + offset` with the
  legacy snap/slew discipline. Do **not** rewrite player animation or
  interpolation timing (legacy did not either).
- **Tests:** wire round-trip with epoch; offset slew bounded; a
  two-client deterministic test via `tools/crowd/server.mjs`; the full
  crowd suite.

### 11. Friend locator — Implemented (differently), 2026-12-18
- **Legacy:** a screen-space chip over every ghost (accent diamond + name
  + live distance), projected each frame, never depth-tested, clamps to
  the viewport edge as a chevron when off-screen/behind — "nobody stays
  lost."
- **Foundation (2026-12-18):** the general chips stay, and a picked friend
  now rides apart: the roster's rows are tappable (`overlays.js`), the
  picked player gets a green chip with name and live distance, clamped to
  the viewport edge as a chevron off-screen, found past the chips' 800 m
  reach. Dropped the frame they leave, never resurrected after a
  reconnect (session ids are fresh), metres go quiet to `'…'` past the
  crowd's own SILENT clock, chip hidden when a position is not filled
  yet. Client-side only — wire, room, worker untouched, zero added
  traffic. Decisions pure in `src/crowd/locator.js`; plan and test map:
  `docs/plans/FRIEND-LOCATOR.md`.
- **Tests:** the eight required behaviours in
  `test/crowd-locator.test.mjs` (selection, moving target, leave,
  reconnect, invalid/stale, missing data, many players, no selection);
  suite 1058/1058. Browser smoke check still owed on an asset-equipped
  machine (the DOM path mirrors the proven chip code in the same file).

### 12. Spectator behavior — Different
- **Legacy:** at room cap, the joiner spectates (receives `full:true`
  frames, sends nothing) with a FULL chip and 2800 ms slow-poll until a
  seat frees.
- **Foundation:** a full room refuses (503 → close 1013); `rooms.js`
  seeker returns the player to their previous room or places them as
  anyone; the panel reports "Room N is full · You're in room M".
- **Assessment:** with `CAP=60` and multi-room fill-in-turn, refusals are
  rare, and watching-without-playing was a cap-12 workaround as much as a
  feature. **Deferred**; revisit only if join-failure telemetry shows
  churn. If adopted: wire-level additive flag + room-side read-only
  membership — a contract-level task.

### 13. Room capacity & lifecycle — Implemented (better)
- **Legacy:** 12 players/room, `PRESENCE_TTL=8000`, instant despawn on
  close, DO hibernation with roster rehydration, room ids in URL.
- **Foundation:** 60/room, rooms filled in turn per city, requested-room
  joins, rate limits, stale-cadence sending for far players
  (`STALE=4000`), name verification with `PATIENCE=5000`, OFF kill
  switch, `/crowd/rooms` counts with caching, invite links.
- **Assessment:** superset. No adoption.

### 14. Ghost overlap avoidance — Missing (deliberate), P4
- **Legacy:** the local player is pushed out of overlapping ghosts
  (combined radius 0.62, height window 1.9, ≤0.45/frame, swings exempt).
- **Foundation:** the crowd "does nothing to the game" (design statement,
  `src/crowd/index.js` line 1) — remote players are ghosts, deliberately.
- **Assessment:** adopting this couples the crowd into the sim (cost,
  determinism, test surface). It is a **product decision** for
  EarthToJake's feel, not an engineering gap. Deferred pending owner
  preference.

### 15. Diagnostics & performance probes — Partial
- **Legacy fleet (`main/scripts/`, all preserved in place):** WS relay
  probe, latency probe/keepalive, sync probe, clock diagnostics
  (`mp_clock_diag.py`, `mp_prod_clock_probe.py`, `mp_clock_web_probe.py`),
  chop probe + replay chop test, rope A/B/real/persp tests, cap test,
  identity tab test, pose check, tag diagnostics, hidden-tab test, fake
  peers (`fake_swing_ws_peer.mjs`, `fake_presence.js`), prod E2E
  (`mp_prod_edge_e2e.py`, `mp_upgrade_e2e.py`), web pixel proof.
- **Foundation:** `scripts/mp_wire_test.mjs` (protocol),
  `mp_chip_diag.mjs`, `mp_grafts_e2e.mjs`, `bench.mjs`, `replay.mjs`
  (deterministic frames), `tools/crowd/` (server, bots, recorder).
- **Assessment:** preserve all legacy probes on `main` (never delete);
  port individually when a task needs that probe. Highest-value ports:
  fake WS peer (deterministic room traffic in tests) and a latency
  probe (validates P2/P3 ports).

### 16. Deployment & cache-busting — Implemented (better)
- **Legacy:** fixed-name bundle + version stamping
  (`stamp_bundle_version.mjs`), vercel.json for the prototype, separate CF
  relay deployment; the stale-cache problem was real enough to need the
  rope fallback.
- **Foundation:** Vite-hashed assets, `worker/files.js` cache table +
  `_headers` emitted by the build, index always revalidated, scene blocks
  encrypted same-origin only, `HOME` canonicalization.
- **Assessment:** keep. No adoption.

## Additional legacy behaviors checked

| Legacy behavior | Foundation equivalent | Verdict |
| --- | --- | --- |
| Emote bar (1–6) + free text (T), focus discipline so Space still jumps | Chat/emote bubbles + emote bar in `crowd/overlays.js`, throttled by the room (`CHAT_EVERY`) | Implemented (verify hotkey parity when touching it) |
| Join pop-in / shrink-out | Slot `fading`/`frozen` machinery (`index.js`) | Implemented (assumed equivalent; verify visually when touching crowd rendering) |
| Identity (name+color) in localStorage, room in URL | Leaderboard-verified names + keys, `?room=` via `rooms.js`, invite links | Implemented (stronger: names verified) |
| Actor-build staggering | Per-person piece-a-frame construction | Implemented |
| Hidden-tab heartbeat riding presence TTL | Pause semantics (`PAUSE_EVERY`) + `STALE` far-cadence | Implemented (differently) |

## Unknowns / needs investigation

- ~~Whether `anim/quick-wins` (`65ffb02`, "fixed-step mixer, stride-
  calibrated locomotion, procedural pose layer") contains movement/animation
  improvements worth adopting~~ — **audited 2026-12-26, before the
  animation line's new-takes task; verdict: superseded, no adoption.**
  The commit targets the retired `prototype/` layout (a mixer driving one
  packed `Walk` clip), and each of its four ideas is either already
  present in stronger form on the source foundation or guards a bug class
  that does not exist here:
  1. *Fixed-step mixer* — the prototype's mixer advanced on render dt;
     the foundation's procedural rig has no mixer at all (solvers are
     dt-driven, drawings held on twos by `cadence.js`), and the one real
     mixer (the spider pack, `spider/animator.js`) advances in real
     seconds, so no render-rate skew exists to fix. Same verdict as
     parity row 9: bug class absent.
  2. *Stride-calibrated locomotion* (`timeScale = speed/naturalSpeed`,
     measured off the planted foot) — the foundation's gait derives the
     cadence formula from speed directly (`movement.js` `gait()`, the
     stride span is literally `speed/cadence`), and the spider pack's
     gait loops pace `timeScale = horizontal/pace` clamped to a band —
     the same calibration by construction, with no clip's authored speed
     to drift from.
  3. *Idle settle / no moonwalk* — there is no walk layer under the idle
     to moonwalk: the idle is its own solver pose, and the spider
     controller drops to idle under 0.15 m/s (`speeds.rest`).
  4. *Root-motion compensation* — the foundation's packs are in-place
     (pelvis translation ≤ 2 cm per loop, verified in
     `docs/plans/SPIDER-ANIMATION.md` §2), so the ±1.45 m drift the
     prototype compensated does not occur.
  Its pose-layer vocabulary (rope two-bone reach, dive-to-velocity, air
  tuck, landing hip sink with knee compensation, acceleration lean,
  breathing) all exist, richer, in the solvers (`acrobat.js` `pull()`,
  `plunge()`, the tucks in `hang.js`/`tricks.js`, `movement.js`
  `contact()`, the arm drive); its debug hooks (`?pose`, `?calibrate`,
  determinism hash) are covered by `?rehearse=`, `?take=`, `?trick=`,
  `?vary=`, `?twos=0` and `replay.mjs`. The line stays archived
  (`archive/anim-quick-wins-2026-12-25`); nothing to port.
- Whether `mp-port` (`a0da9a6`) contains integration glue that
  `deea976` supersedes — unassessed; consult only if a parity question
  arises.
- Legacy's ambient-city rewrite touched engine internals that do not exist
  in the source foundation; the shared-clock port must map the idea onto
  the foundation's actual time feed (see #10 sketch), not the legacy code.
