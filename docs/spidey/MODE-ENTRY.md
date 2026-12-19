# Mode entry — `?mode=spidey` (owner review requested)

## Status

The mode skeleton (Phase 2) is complete and self-contained in
`src/game/motion/spidey/`:

- `swing-math.js` — the ported engine (see PLAN.md Phase 0/2 and the file
  header for provenance). 13 unit tests green.
- `mode.js` — the mode shell: URL parsing, attach/swing/release cycle,
  web-line hook, style picker, cooldowns. 4 unit tests green.
- The mode **does not touch any shared file**. It activates only through the
  hook below, which needs owner approval per the scope contract
  ("Mode selection surface — read-only for now; proposal documented").

## Proposed hook (5 lines, `src/main.js`)

Where the start flow builds the game (after the player root exists):

```js
import { spideyRequested, createSpideyMode } from './game/motion/spidey/mode.js'

// after the player object is created:
let spidey = null
if (spideyRequested()) {
  spidey = createSpideyMode({ player, input })
}
// in the fixed-step loop, before the shared motor:
if (spidey) spidey.fixedStep(FIXED_DT, { time: t, webPoint: spideyWebPoint })
```

The default swingverse mode is byte-identical when `?mode=spidey` is absent
(`spideyRequested()` is a pure string test; no shared state is initialized).
The menu entry stays out of scope until the owner confirms the design.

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
   come from the same unknown component; the skeleton takes them as step
   context (`roadHeight`, `groundHeight`), to be fed by the city collision in
   Phase 3.
