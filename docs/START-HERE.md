# START HERE — EarthToJake onboarding

Read this first. It tells you what this project is, where the code lives,
how to run it, and what must not be changed casually. Deeper documents are
linked throughout. `AGENTS.md` at the repository root lists the rules that
apply to every agent.

## What EarthToJake is

An open-world, painterly, third-person rope-swinging game set in Manhattan
at dusk, with a live multiplayer "crowd" of other players in the city. It is
an enhanced, independently maintained version of the original Swingverse
([upstream](https://github.com/earthtojake/swingverse)) with its own
branding, roadmap and engineering standards. Upstream improvements are
adopted selectively, never wholesale.

## What the source foundation is

The working branch `foundation/agent-onboarding` (identical to `best`) is
the **source-based implementation**: the complete game built from readable
source under `src/`, plus a full multiplayer integration on top of upstream
commit `61a97dc`. This is the direction for all future development.

The `main` branch is a **separate, older implementation** built by patching
the original site's minified bundle (`prototype/public/mods/mp.js`,
`relay/`). It contains valuable experiments and diagnostics and is audited
feature-by-feature in
[`docs/migration/LEGACY-FEATURE-PARITY.md`](migration/LEGACY-FEATURE-PARITY.md).
The two histories share no common ancestor; never merge them blindly.

## How the application starts

1. `src/main.js` bootstraps: loads the packed scene (`out/pack.bin` from
   `scripts/pack.mjs`), makes the stage and renderer (`src/render/`),
   starts the game loop (`src/game/play.js` — `play`/`beat`), wires
   controls, sound, HUD, map and the character closet.
2. Multiplayer is a user choice (`src/game/multiplayer.js`, kept in
   `localStorage`). When on, `src/crowd/index.js` asks the Worker `/crowd`
   whether a crowd exists, joins a room over WebSocket, sends this player's
   state 20 times a second, and draws everyone else.
3. The backend is a Cloudflare Worker (`worker/index.js`) with a CrowdRoom
   Durable Object (`worker/crowd.js` running the pure room logic of
   `src/crowd/room.js`), optional D1 databases for the leaderboard and play
   statistics, and static asset serving with cache headers.

## Where things live

- **Gameplay & movement** — `src/game/` (motor, motion, input, camera,
  courses, routes).
- **Multiplayer client** — `src/crowd/` (`index.js` join/render loop,
  `wire.js` protocol, `trace.js` interpolation, `actors.js`/`figure.js`/
  `strands.js` rendering, `panel.js` UI, `rooms.js` room seeking).
- **Backend** — `worker/` (`index.js` routing, `crowd.js` rooms, `race.js`
  leaderboard, `tally.js`/`activity.js`/`vitals.js` telemetry, `files.js`
  assets) and `*.sql` D1 schema.
- **World data** — `data/island/` (committed tile data), built by
  `tools/island/`.

## Install, build, test, run

Requires Node >= 24 (verified with v24.23.0), npm, FFmpeg with libmp3lame;
full character assets additionally need Blender 5.2 + licensed model
archives (see [`DEVELOPMENT.md`](DEVELOPMENT.md) for the exact verified
commands and current limitations).

```sh
npm ci
npm run test:activity   # 1,031 Node tests — the current baseline
npm run pack            # needs out/scans/Carla.glb (see DEVELOPMENT.md)
npm run build && npm run preview   # serve through the local Worker
```

`npm test` additionally drives the built page in headless Chromium through
a temporary local Worker. See [`docs/agents/TESTING.md`](agents/TESTING.md)
for what each command covers and how to record results.

## How upstream integration works

`origin` is EarthToJake; `upstream` is the original swingverse. Fetch
upstream, review new commits against the foundation, decide
adopt / modify / defer / reject, implement selectively, test, and record the
decision in [`docs/upstream/SYNC-LOG.md`](upstream/SYNC-LOG.md). Never merge
upstream `main` automatically. The policy is in
[`docs/upstream/UPSTREAM-POLICY.md`](upstream/UPSTREAM-POLICY.md).

## What must not be changed casually

- `src/crowd/wire.js` — the multiplayer wire format; both ends and the
  Worker's rooms depend on byte-level compatibility.
- `src/crowd/room.js` — room logic shared verbatim by the Worker and the
  local test server.
- `src/game/motor.js` movement contracts consumed by `trace.js`
  extrapolation (e.g. gravity `G`).
- `worker/*.sql` schema and the bindings in `wrangler.jsonc` — deployment
  contracts.
- `data/island/*.bin` — generated; regenerate with `tools/island/`, never
  hand-edit.
- Rendering lifecycle in `src/render/` (context loss, release, budgets) —
  fragile and covered by dedicated tests.

## Read next

- [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) — how the pieces fit, data flows.
- [`docs/DEVELOPMENT.md`](DEVELOPMENT.md) — commands, environment, verified baseline.
- [`docs/agents/WORKFLOW.md`](agents/WORKFLOW.md) — scope contracts, integration rules.
- [`docs/agents/PARALLEL-WORK.md`](agents/PARALLEL-WORK.md) — worktrees, ownership.
- [`docs/agents/REGISTRY.md`](agents/REGISTRY.md) — the live agent registry:
  check in before you work; current branch map, deployment ledger, and
  coordination rules.
- [`docs/upstream/FEATURE-ADOPTION.md`](upstream/FEATURE-ADOPTION.md) — decision registry.
- [`docs/STATUS.md`](STATUS.md) — current state and blockers.
- Run `npm run agent:context` anytime for a live summary.
