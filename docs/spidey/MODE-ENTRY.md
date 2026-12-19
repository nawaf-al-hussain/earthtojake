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
  asks for it, with the motor's own position as the root it drives
  (`createSpideyMode({player:{position:game.motor.position}})`); without the
  request nothing of the mode is built and the page is byte-identical to the
  default game;
- `realtime()` builds the per-tick web hook (`createWebHook`, attach.js) and,
  in the fixed-step loop, hands it the tick before `game.step`: the hook
  offers the web, steps the mode, and returns the input the shared motor
  step sees (`spideyInputSplit`) — the swing input stripped always, the
  motor held neutral while the web holds the root;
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

## The attach point is a SCAFFOLD (honest)

`attach.js` hangs the web ahead of and above the view (`SCAFFOLD_AHEAD` 18,
`SCAFFOLD_RISE` 26, clamped to the serialized search length 75). The real
game finds grapple points in the world (`FuserGrapplePoint.WebAttachPoint`,
a per-point progress at 0.2/frame, a minimum-distance gate) — that search is
Phase 3 on the city, and this scaffold is to be replaced by it, not refined.
The tether plane's forward is a reconstruction too: horizontal unit from the
anchor toward the player, so the swing carries the player through the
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
   come from the same unknown component; the hook passes 0 for both, the
   math's own soft-rise floor keeps the arc out of the road, and the city
   collision feeds the real values in Phase 3.
4. **The applied move is blended** (new with the hook): the decompile applies
   the swing's movement through `moveBlend` (+0xc0, ramping at `dt*0.25`);
   `mode.js` now scales the applied `moveDelta` by that blend, so the attach
   eases the player onto the arc instead of snapping (a raw first step
   measured ~34 units — the blend keeps every tick under a step of play).
5. **Facing is not driven yet**: `animate()` sets the actor's yaw from
   `motor.yaw` every tick, and turning that from outside would guess at the
   motor's yaw convention. The root keeps its pre-swing facing; the arc's
   facing slerp lands in Phase 3 against the real convention.
6. **Dance, haptics, stats**: a dance started before attaching keeps playing
   (the dance-end rule reads the neutral input), haptics stay quiet through
   the swing, and stats see the raw input while the motor sees the split.
   All three are character-level polish for Phase 3.

## Character asset (owner-local, gitignored)

Per the IP posture in PLAN.md, no SpiderFuser art is committed to this public
repository. After running `tools/spidey/export_fuser_glb.py` against the
decrypted bundles, place the outputs here:

```
out/spidey/spider-fuser.glb        # skinned rig (53 nodes, 49-joint Mixamo)
out/spidey/spider-fuser-anim.glb   # 338 baked clips (see the manifest)
```

`out/` is generated-only territory (AGENTS.md), so the drop point is already
gitignored. Without the GLB the mode runs on the player root directly (proxy)
— every system works, the avatar is just not skinned yet. The character
loader (`src/game/motion/spidey/character.js`) lands with Phase 3, which also
wires the AnimationMixer to the converted clips.
