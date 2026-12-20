# Mode entry — `?mode=spidey` + the pause card's Spider switch

## Status

**Applied** (owner approval received 2026-12-19, "apply the hook and go along
with the best menu entry decision"). The mode is reachable two ways:

- the address: `?mode=spidey` on the page URL (any spelling of the word);
- the pause card: a **Spider** switch in the settings grid, which rewrites
  the address and reloads — the same boot-time choice a city is. In the mode
  the same switch takes it off and returns the page to the default game.

Everything of the mode still lives in `src/game/motion/spidey/`; the shared
surface carries only the hook below.

## The applied hook (`src/main.js`)

- after `play()` builds the game, the mode is created only when the address
  asks for it, with the motor's own position as the root it drives and the
  motor's collision surface for the grapple search
  (`createSpideyMode({player:{position:game.motor.position},geo:game.motor.geo})`);
  without the request nothing of the mode is built and the page is
  byte-identical to the default game;
- `realtime()` builds the per-tick web hook (`createWebHook`, attach.js) and,
  in the fixed-step loop, hands it the tick before `game.step` — the motor
  itself (`webTick(input,beat,game.t,ctx.camera,game.motor)`), so the hook
  reads the root's position, the street height, and through the mode the
  geometry (`motor.geo`) the search runs on: the hook offers the web, steps
  the mode, and returns the input the shared motor step sees
  (`spideyInputSplit`) — the swing input stripped always, the motor held
  neutral while the web holds the root;
- the settings grid gained the Spider switch (`menu.js` SETTINGS + a
  `toggleSpider` action + the `spidey` field in `controls.js`'s state, shown
  by the first sync), and `controls.css` a `data-n="7"` row for the gamepad's
  seven switches;
- files touched on the shared surface: `src/main.js`, `src/game/controls.js`,
  `src/game/input/menu.js`, `src/game/input/ink.js` (two web marks),
  `src/game/input/controls.css` (one rule). None of the contract files
  (`motor.js`, `play.js`, `render/index.js`, `crowd/*`, `worker/*`) changed.

## Why a settings switch (the menu entry decision)

The card has exactly one offered panel slot, and the Character panel owns it
— displacing it would degrade the default game. The settings grid is the
game's own documented one-entry extension point ("Adding one is one entry
here"), with keyboard, gamepad and screen-reader handling for free, and the
Multiplayer toggle shows boot-time-ish choices already belong there. The
mode itself is chosen at boot (city, character, movement engine are all
built by then), and the game's established pattern for a switch that needs a
fresh boot is rewriting the address and reloading (the city switch does the
same). So: a Spider switch that flips `?mode=spidey` and reloads.

## Coexistence with the shared motor (how one root, two drivers)

The player's world position is `game.motor.position`; `game.step` copies it
to the actor root and the lens follows it. The mode drives the same vector.
While the web holds the root the motor is stepped on neutral input, and the
swing's `moveDelta` — measured each tick against the arc's own target —
absorbs whatever drift the neutral motor adds, so the rendered position is
the arc's. The swing input never reaches the motor in this mode, so the
shared rope cannot start; its edges (`grip/gripDown/gripUp`), `whip` and
`aim` are stripped every tick. On release the motor takes the player back
from the arc's end with real (grip-stripped) input.

## The attach point is the real search (Phase 3a)

The scaffold (ahead-and-above of the view) is retired, replaced per PLAN.md,
not refined. `grapple.js` runs the search on the city's own collision — the
exact `query/top/occluded` surface `motor.geo` exposes:

- a building's top corners are the grapple points (the reconstruction of
  `FuserGrapplePoint.WebAttachPoint`: the original's are hand-placed level
  entities this city does not have); the corners come from the true footprint
  (the stored yaw), a round tower offers its rim point toward the player;
- the serialized `grappleSearch` bounds gate them (minSearchLength 10,
  maxSearchLength 75), the anchor clears the hands, and the held view's
  forward aims (dot > 0) — the original's point-picking lives outside the
  dump, so the view rule is a documented reconstruction;
- occlusion casts from chest height against the best `webSearchCount` (10)
  candidates by score — the serialized budget bounds the raycasts exactly;
- dynamic solids (cars, trams), trim, slopes, stairs and roofless shapes
  carry no web: the anchor is fixed for the whole swing;
- the ground numbers are real now: `groundAt()` gives `startSwing`'s height
  above ground (the 8-unit rope rule) and `stepSwing`'s road height (the
  arc's soft floor) from the highest static top or the street below the
  player — over open water unbounded, arithmetic-safe.

The `.so` reads the UpdateSwing camera-pivot gate (`_UNK_00bdbf9c`) as 1e-10:
an epsilon, not a 10-unit minimum — the serialized min is the search's gate,
and `TUNE.eps` already carries the guard.

The tether plane's forward stays a reconstruction too: horizontal unit from
the anchor toward the player, so the swing carries the player through the
anchor's underside (the original's tether transform orientation is not in
the dump; `chordFromAnchor` documents the rule).

## Reconstruction notes (honesty ledger)

1. **ReverseLerp arg order** (`UpdateSwing` 0xbcb704, web tension): the
   decompiled call is `ReverseLerp(phase*0.5, 0.55, first-frame value)`. The
   port implements tension as the normalized travel from the attach phase
   toward the release threshold, which matches the observable contract
   (tension 0 -> 1 through the swing; release when >= `0.85 - 0.05*charge`).
   The literal arg order was not disambiguatable from the decompile alone.
2. **Rope weight reference** (`FuserController(+0x54)->(+0x14)`): a referenced
   component absent from the serialized dump. The port uses
   `grappleSearch.maxSearchLength` (75) — the maximum attach distance, hence
   the maximum rope — documented in `swing-math.js` (`DEFAULTS`).
3. **Ground reference** (`(+0x50)->(+0x1c/+0x24)`): road height and clearance
   come from the same unknown component in the original. Phase 3a feeds the
   real city numbers (`groundAt`): the height above the highest static top
   or the street for the rope rule, and that ground's world height as the
   arc's road height each steering tick.
4. **The applied move is blended** (new with the hook): the decompile applies
   the swing's movement through `moveBlend` (+0xc0, ramping at `dt*0.25`);
   `mode.js` now scales the applied `moveDelta` by that blend, so the attach
   eases the player onto the arc instead of snapping (a raw first step
   measured ~34 units — the blend keeps every tick under a step of play).
5. **Facing** — driven, in two steps. While the web does not hold the root,
   the character reads the same field play.js reads (`motor.yaw`). While it
   does (3c): the character root slerps toward SwingMechanism's target
   rotation — Unity `LookRotation(ropeDir projected off the tangent,
   ropeDir)`, multiplied by the steering bank `FromEulerRad(0, 0, gain *
   45 * degToRad)` (LookRotation * roll: the decompile's Hamilton product
   matches that order on x and w, and it banks the up vector about the final
   forward) — at `Slerp(current, target, moveBlend * 7 * dt)`, verbatim from
   UpdateSwing. A degenerate target (forward parallel to the rope) keeps the
   current facing for the tick, as Unity's warning path effectively does.
   The shared actor's yaw field is untouched throughout.
6. **Dance, haptics, stats**: a dance started before attaching keeps playing
   (the dance-end rule reads the neutral input), haptics stay quiet through
   the swing, and stats see the raw input while the motor sees the split.
   All three are character-level polish for Phase 3.

## The character (Phase 3b, owner-local, gitignored)

`character.js` loads the skinned SpiderFuser at runtime — primary path
`out/spidey/spider-fuser-anim.glb` (mesh + the 338 baked clips), fallback
`out/spidey/spider-fuser.glb` (rig only), and an honest 'proxy' when neither
is present (the mode keeps running on the shared actor). Per the IP posture
in PLAN.md, no SpiderFuser art is committed to this public repository.

- The loader builds mixer actions only from clips that actually baked (the
  manifest's generic-skip entries decode to nothing and are skipped — the
  real GLB yields 246 usable actions of the 338).
- The clip driver mirrors the mode onto the mixer: attached → the picked
  style clip (Swing1..13, looped — the bake holds one cycle); release → the
  style's SwingEnd* from the serialized `ends` table (styles.json, the
  GetSwingEnd data), played once and held until it finishes or feet touch;
  grounded → Sprint above the run pace, Idle below (the bake carries no Run
  clip — the manifest marks it generic-skip; Sprint stands in, documented);
  air → Fall_Start once then Fall_Front looped; landing → Land once. Every
  request walks a documented fallback chain against what actually baked.
- The full 1:1 FuserController layer machine (11 layers, 218 states) is the
  locomotion phase; the driver is the honest interim that shows the
  converted clips on the converted rig.
- When the GLB reports 'glb', the shared actor stands down for the whole
  mode (`game.actor.root.visible = false` in realtime) — one body at the
  root, the skinned one.

The end-clip choice maps the animator hand float straight across the style's
ends table (`pickEnd`) — the decompile's GetSwingEnd(data, hand) internal
mapping is not visible. fallType/mirror dressing (the decompile's mirror
flag and the fallType==2 ForceFall) lands with locomotion.

After running `tools/spidey/export_fuser_glb.py` + `tools/spidey/
bake_clips_glb.py` against the decrypted bundles, the drop point is:

```
out/spidey/spider-fuser-anim.glb   # mesh + the 338 baked clips (primary)
out/spidey/spider-fuser.glb        # skinned rig only (fallback)
```

`out/` is generated-only territory (AGENTS.md), so the drop point is already
gitignored.
