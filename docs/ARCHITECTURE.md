# ARCHITECTURE — EarthToJake source foundation

Based on inspection of `foundation/agent-onboarding` at `deea976` (plus its
upstream baseline `61a97dc`). Everything below was verified by reading the
code in this repository; links point at the actual modules. When the code
and this document disagree, the code wins — fix the document.

## Layers

```text
index.html  →  src/main.js (bootstrap)
                 ├─ src/render/   stage, renderer, context loss, budgets
                 ├─ src/game/     loop (play/beat), motor, input, courses, routes
                 ├─ src/crowd/    multiplayer client (this fork's main addition)
                 ├─ src/player/   character build, animation, wardrobe
                 ├─ src/world/ + src/island/  the city, districts, workers
                 └─ src/sound/, src/radio/, src/vitals.js, src/probe.js …

Cloudflare Worker (wrangler.jsonc: worker/index.js)
                 ├─ worker/crowd.js   CrowdRoom DO + /crowd, /crowd/rooms
                 ├─ worker/race.js    leaderboard + name verification
                 ├─ worker/tally.js, activity.js, vitals.js, attempts.js, live.js
                 ├─ worker/community.js (courses), history.js (R2 archive), files.js
                 └─ D1 schema: play.sql, vitals.sql, race.sql, attempts.sql, history.sql, …

Local test server: tools/crowd/server.mjs — runs the SAME room code as the DO.
```

## Application bootstrap

`src/main.js` imports the whole page: `load`/`person` (`src/load.js`),
`makeStage`/`makeRenderer` (`src/render/index.js`), the game loop `play` +
`beat` (`src/game/play.js`), `controls`, outfit/input panels, `createSound`,
`multiplayer` (`src/game/multiplayer.js`), vitals/leaderboard/closet/web
panels, the island map (`src/map.js`) and the crowd UI
(`multiplayerPanel`, `invited`). Vite bundles it; the packed scene binary
comes from `scripts/pack.mjs` (`out/pack.bin`), without which
`vite.config.js` refuses to build.

## Game loop and player state

`src/game/play.js` exposes `play` and `beat` — the loop's sim and render
steps. Player movement lives in `src/game/motor.js` (modes `ground`, `air`,
`swing`, `wall`, `vault`, `swim`, `jump`, `land` — mirrored by
`src/crowd/wire.js`) with the motion helpers under `src/game/motion/`.
Gravity `G` from `motor.js` is consumed by the multiplayer extrapolator, so
movement changes can silently change remote rendering. The player's visual
rig is `src/player/` (procedural animation, wardrobe, hair, shade workers).

## Spider-Man animation (`src/player/spider/`)

The rook slot plays the supplied TASM2 Spider-Man character when his pack
exists (`out/people/spider.bin`, built by `scripts/spider.mjs` from the
owner's archive files — never committed); otherwise the procedural
character below plays as before. The two systems never mix: an asset whose
skeleton is a Biped (`isSpider`) is built by `makeSpiderPlayer`, which
exposes the same player surface (`root`, `update`, `feet`, `wrists`,
`pace`, `pattern`) the solvers did.

- `clips.js` — the table: 20 states over 23 verified clips, with loops,
  native paces, crossfades, by-speed picks (takeoff, landing weight) and
  fallback chains for missing clips.
- `controller.js` — the state machine, pure Node-testable logic over the
  motor's action shape (mode, move, moveAge, velocity, dive, windup,
  touchdown, impact): the same shape `trace.js` rebuilds for remote
  players, so local and remote behavior share one code path with no
  protocol change. Hysteresis on the gait; held one-shots (a finished rise
  holds the crest); release clips when a swing or a wall is left.
- `animator.js` + `index.js` — the three.js binding: one AnimationMixer per
  figure, crossfaded clip actions, stride pacing by ground speed, finished
  events reported back to the machine. The suit is a compact companion of
  the character shader (same sun/dusk/night palette) over the suit's own
  diffuse map, read raw (NoColorSpace) like the game's other textures.

Remote rooks draw from the playing player's `pattern()`, so the crowd's
full characters run the same controller fed by the trace; pooled per
person, throttled by on-screen size as before. Light figures keep the
recorded procedural poses (Spider-Man's rig is not the one they were cut
from) — a documented gap until spider stances are recorded. Animation
never moves the character: `play.js` still owns position and yaw.

## Multiplayer snapshot flow (the fork's core)

```text
this page                        room (DO or local server)            other pages
  │ send STATE 20/s (RATE)          │                                    │
  ├────────────────────────────────▶│ tick: NEAR=50 closest every tick, │
  │                                 │ everyone else once a second (FAR) │
  │◀────────────────────────────────┤ FRAME (states + gone ids)         │
  │◀────────────────────────────────┤ NAMES / CHATS                      │
  ▼                                 ▼                                    ▼
src/crowd/index.js join/render loop, src/crowd/room.js pure room logic, worker/crowd.js bytes in/out
```

- **Wire format** (`src/crowd/wire.js`, shared contract): a state is 21
  bytes (29 with rope anchor and move). Fields: u16 sender clock (ms, mod
  65536), i24 position (1/64 m), i8 velocity (sqrt scale to 128 m/s), u8
  yaw (1/256 turn), pose/look/act bitfields (mode, hand, rope colour,
  outfit, person, dive/windup/wet, move, tension in fifteenths), ages
  (1/60 s), fall/touchdown, clearance, i16 rope anchor offset (1/16 m),
  moveAge, wall yaw. Messages: `UP_STATE`, `UP_NAME` (name + leaderboard
  key, 16 bytes), `UP_CHAT`, `WELCOME` (id, room, people, rate), `FRAME`
  (server time, states, gone), `NAMES`, `CHATS`. `RATE=20`. Close code
  `OFF=4000` means the crowd is off — the page stops asking.
- **Room logic** (`src/crowd/room.js`): pure functions, no DOM/Node — runs
  verbatim inside the `CrowdRoom` Durable Object (`worker/crowd.js`) and the
  local dev server (`tools/crowd/server.mjs`). Capacity `CAP=60` per room;
  the Worker fills rooms `manhattan-0,1,2…` in turn and answers a full room
  with 503 → the page gets close code 1013. Members are rate-limited
  (`BURST=12` states at once, `REFILL` sustained), names are only passed on
  if `verify` approves them (`worker/race.js` `shown` against the PLAY D1),
  chat is throttled (`CHAT_EVERY=1500 ms`, `CHAT_HOLD=40`). Paused players
  are relayed as pauses. Cities (`manhattan`, `sunset`) have bounding boxes;
  states are clamped (`tidy`).
- **Join path** (`worker/crowd.js`): the page first asks `GET /crowd`
  plainly (answers "on"/"off", `no-store`) — a site without the crowd never
  opens a socket. WebSocket upgrade requires same-origin. A requested room
  joins it or fails "full"; otherwise the Worker walks rooms in order.
  `GET /crowd/rooms` returns per-room counts, cached `FRESH=10000 ms` in
  location cache + memory, tolerating rooms that cannot answer.
- **Client state tracking** (`src/crowd/index.js`): one slot per remote
  player holds a `trace` ring. The sender's 16-bit clock is unwrapped
  locally ("quickest arrival sets it, creeps 1 ms/s"), each state is pushed
  at the local time it stands for. **Render delay is adaptive per player**:
  `DELAY=130 ms` floor (20 Hz stream leaves room for a lost frame or two),
  `LATEST=1400 ms` ceiling, driven by the measured gap between arrivals
  (`behind`), taken at once when longer, eased down `EASE=0.7 ms/ms`.
  `ROOM=320` others held at most, `SHOWN=50` drawn.
- **Interpolation/extrapolation** (`src/crowd/trace.js`): ring of 10
  samples × 26 fields. Between two states: cubic Hermite with the reported
  velocities as tangents. Mode/move changes are placed at the instant the
  new state's age says they began (1/60 s resolution); across such an
  instant the path runs to it and away from it (quadratic "pull" meeting
  exactly when a planted/airborne velocity jump happened, dropped to a
  smooth blend if the implied pull is absurd). Past the newest state:
  airborne → gravity fall (`G` from `motor.js`) until the state's touchdown
  time (`FLY=1.2 s`), swinging → continues with its velocity up to `FLY`,
  planted → holds after `STEP=0.3 s`. Gaps > 1.6 s or > 150 m teleport
  instead of blending. Rope lines get a serial number: while the same hand
  holds and the anchor moved < 8 m within 1.6 s (and no swing restart), the
  anchor stays where first heard — anchors never pop between snapshots.
  Tension and clearance lerp across the bracket; yaw turns the short way.
- **Remote rendering**: the nearest are full characters (`src/crowd/actors.js`)
  using the player's own mesh, shaders and animation solvers, pooled per
  person, built "a piece a frame", LOD by thinned indices, animation solved
  by on-screen size (`paces`). Everyone farther is a light figure
  (`src/crowd/figure.js`): poses recorded from the player's rig
  (`poses.js`), retargeted into a texture (a row a frame, three texels a
  bone), one instanced draw per person, blending two frames on the GPU.
  Ropes of the nearest are drawn exactly like the player's own
  (`src/crowd/strands.js` → `src/game/fiber.js` spool/nib/marks).
- **Budget** (`src/crowd/budget.js` + tiers in `index.js`): eight steps
  shedding full characters → lines → reach → figures, climbing back when
  frames allow. Phones/low-memory devices cap at `LOW_STEP=2`, draw zero
  full characters (`FULL_LOW=0`), fewer lines and smaller name canvases,
  and start only after the city settles (`calm.js`).
- **UI** (`src/crowd/panel.js`, `card.js`, `overlays.js`, `tags.js`): the
  Multiplayer panel (opened from the people count) polls `/crowd/rooms`
  every 10 s, joins rooms in place, builds invite links (`rooms.js`).
  Nametags are canvas cells (`tags.js`), chat/emote bubbles come from
  `overlays.js` (`onChat` → `ui.bubble`).
- **Multiplayer on/off** (`src/game/multiplayer.js`): a localStorage flag
  (`swing-multiplayer`); in single-player nothing of the crowd is fetched
  or built.

## Worker backend and deployment

`worker/index.js` routes: telemetry (`/play`, `/play/live`, `/play/attempt`,
`/vitals`), `/race/*` (leaderboard, `recount` on cron), `/courses/*`
(community courses), `/crowd*`, then static serving. Scene blocks
(`/scene/<16hex>-<n>`) are served only to same-origin POSTs carrying an
ephemeral public key and are encrypted per request (`src/delivery.js`). The
page is revalidated every visit (`no-cache`) so releases land at once;
other assets get their cache headers from `worker/files.js` (the build
writes `out/edge/_headers`). `HOME` moves extra hostnames to the canonical
origin. `wrangler.jsonc` binds `CROWD_ROOM` (CrowdRoom, SQLite migration
`crowd-1`), `PLAY` D1, optional `ARCHIVE` R2 / `STATS` D1 / `TALLY` DO /
cron / ratelimits, and the `CROWD=on` kill switch. `npm run deploy` = pack +
edge build + `wrangler deploy`.

## Deployment identity notes (Phase 4 backlog)

- `wrangler.jsonc` commits an account-specific `database_id` for `PLAY`;
  fine for a fork's own infrastructure but review before EarthToJake
  production cutover.
- Branding strings, share images and the FUNDING file still carry upstream
  identity in places (`package.json` name is `swingverse`); a deliberate
  rebrand task should touch them in one pass.

## Diagnostics

`scripts/mp_wire_test.mjs` (protocol round-trip, Node-only),
`scripts/mp_chip_diag.mjs`, `scripts/mp_grafts_e2e.mjs`, `scripts/bench.mjs`,
`scripts/replay.mjs` (deterministic input→PNG), `tools/crowd/` (local room
server, bots, recorder). The legacy `main` branch holds a much larger fleet
(`scripts/mp_*.py`, fake peers, prod E2E) — see
[`migration/LEGACY-FEATURE-PARITY.md`](migration/LEGACY-FEATURE-PARITY.md)
before writing a new probe.
