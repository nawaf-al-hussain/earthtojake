# NATIVE MODELS — importing any 3D character onto the Swingverse rig

How to take an arbitrary skinned model (a GLB with any skeleton) and make it
a full citizen of this game: the same procedural animation as every other
character — walk, run, sprint, jump, dive, wall climb, swim, the swing, the
dances — with no retargeting and no animation clips. The whole pipeline was
built and debugged once, for Spider-Man (`scripts/spider-native.mjs` →
`out/people/spider.bin` → `src/player/spider/index.js`); this document is
the general recipe. When the code and this document disagree, the code wins.

The one-sentence version: **throw the model's skeleton away, keep its mesh
and weights, re-bind the mesh onto the game's own skeleton, and let
`movement()` drive it.** The game's animation is not data — it is code
(`src/player/movement.js`), computed per frame from the character's state.
A model participates fully when its mesh follows the game's bones; nothing
else is needed.

## 1. Why there are no clips

`movement()` drives each joint by **name**, writing an absolute world frame
every frame: the legs are solved from the ground contact, the arms are aimed
from the chest, the spine is bent by speed and breath. It composes each pose
relative to the skeleton's **bind pose** (`goal = rotation × bindLocalQ`,
`movement.js` line 26), so it adapts to any bind geometry — but the game's
own skeletons carry **identity local rotations and translation-only joints**
(the layout tree), and the pose vocabulary is tuned against that. The
reliable contract is: rebuild the skeleton as the layout tree with new
positions, never keep the source's joint orientations.

## 2. The rig contract: `src/crowd/rig-layout.js`

The game skeleton has 88 joints: `root` → `hip` → spine chain →
`neck`/`head`, plus face bones, plus two arms and two legs with twist and
end bones. `names` is the flat list in **skin-joint order**; `tree` maps
each name to `[parent, x, y, z]` — the rest position in the parent's frame.
Two hard rules:

- **Local rotations are identity.** The whole rig is positions. A bind with
  rotated joints changes what `goal = rotation × bindQ` means, and the pose
  vocabulary was tuned for identity.
- **The names are the API.** `movement()`, `dance()`, `bounded()`,
  `wallContacts()`, the hand exits (web spool sockets on `hand_l`/`hand_r`),
  the foot contacts — everything looks joints up by these names. A missing
  name throws; a name with wrong geometry silently deforms.

## 3. The pack format and how it reaches the page

`out/people/<id>.bin` is: `u32 LE` byte-length of a JSON descriptor, the
JSON (a glTF document: nodes, one mesh, one skin, no animations), then the
binary chunk. It is built with `@gltf-transform/core` and compressed with
`EXT_meshopt_compression` (positions quantize to 16-bit normalized shorts,
normals to 12 bits, texcoords to 15; the joint indices stay unnormalized
`u16`, weights stay `f32`).

The pack must contain a **marker node** (`spider-native` for the spider;
pick a new name per model and check it in `isSpider`). At build time
`vite.config.js` inlines every `out/people/*.bin` into the bundle as
`__PEOPLE__[<id>]` — so `person('<id>')` (`src/load.js`) loads it with no
HTTP route, and **regenerating a pack requires rebuilding the bundle**
before any page test can see the new bytes. This has bitten once already:
the page served a stale inlined pack while the disk file was fixed.

## 4. The import pipeline (`scripts/spider-native.mjs`, the reference)

Work through these steps in order. Each ends in a check; do not proceed on
a failed check.

1. **Load the source** with gltf-transform. Note its skin's joint list, the
   mesh primitives, and the joint **positions in bind space** — computed as
   the world matrices from the inverse binds (`bind[i].invert()`), not from
   the node tree (the file's tree may disagree with the skin; the skin's
   inverse binds are what the weights actually reference).

2. **Map joints onto layout names.** Every source joint whose geometry you
   keep maps to exactly one layout name. For a 3ds-max Biped export the
   mapping is `Bip001_Pelvis→hip`, `Bip001_Spine→spine_01`, …
   `Bip001_L_Calf→lowerleg_l`, `Bip001_L_Foot→foot_l`,
   `Bip001_L_Toe0→ball_l`, etc. — see `MAP` in the script. For Mixamo or
   Blender rigs the same table applies with their names
   (`mixamorig:Hips→hip`, …). Twist and helper bones
   (`*_Twist`, `Bip001_*Twist*`) may map onto the layout's twist bones, but
   see step 6 — weights on them are usually folded away instead.

3. **Bake the layout positions from the source's bind.** For each mapped
   pair, the layout joint's rest position is the source joint's bind-space
   world position expressed in its layout parent's bind frame. This carries
   the model's own proportions (leg lengths, shoulder width, hip height)
   into the game rig. Two guards:
   - The bind must be **upright, facing +Z, in metres**. If the file's bind
     sits rotated (a −90°X exporter root) the mesh and the skin agree with
     each other, so bind-space positions come out right, but check the
     hip height (~0.94 m for a 1.8 m person) and the foot height before
     trusting it.
   - Joints the source **lacks** (twists, `_end` bones, face bones) are
     synthesized at their layout-tree offsets, scaled by the ratio of the
     model's measured segment length to the tree's. They carry no weights;
     they exist so name lookups never miss.

4. **Rebuild the skin.** Emit the 88 layout joints in `names` order, parent
   them exactly as the tree says (the top joint under a fresh scene root),
   and write **inverse binds = inverse of each joint's accumulated world
   matrix**. Then verify before anything else: re-accumulate the node tree
   and compare against the inverse binds — the reconstruction must be exact
   (`< 2e-15`). This is the cheapest check in the whole pipeline and it
   catches every hierarchy mistake at once.

5. **Remap the weights, normalize, and — the step that must never be
   skipped — write them back.** For every vertex: read the source's four
   `(jointIndex, weight)` slots, translate each joint index through the
   skin's joint list and the MAP table, accumulate weights per layout name,
   keep the top four, renormalize to sum 1, and write them into **new
   JOINTS_0/WEIGHTS_0 accessors that are then set onto the primitive**:
   ```js
   prim.setAttribute('JOINTS_0', doc.createAccessor('joints')
     .setType('VEC4').setArray(newIdx).setBuffer(root.listBuffers()[0]))
   prim.setAttribute('WEIGHTS_0', doc.createAccessor('weights')
     .setType('VEC4').setArray(newWt).setBuffer(root.listBuffers()[0]))
   ```
   Computing the remap without setting the attributes back ships the
   source's own joint indices, which in the new skin point at unrelated
   bones — head weights follow the hip, fingers follow the root — and the
   model renders as stretched membranes between its parts. Spider-Man
   shipped that way once; the symptom, diagnosis and audit live in §7.

6. **Collapse what the engine can't articulate.** The layout has finger
   chains, but the engine's digit poses assume real finger bones with
   weights; a model whose fingers are baked (most game-ripped meshes) should
   fold all finger weights into `hand_l/r` — a rigid mitt that the engine
   aims and curls as a whole. Same for twist bones: fold their weights into
   the limb bone. After collapsing, **only the 22 mapped bones carry
   weight** (hip, spine×3, neck, head, shoulders, arms, hands, legs, feet,
   balls), plus `root` as a zero-weight filler slot.

7. **Join primitives, keep materials, compress, mark.** One skinned mesh,
   one material per part slot (the player module swaps them anyway), the
   marker node added to the scene, then the gltf-transform
   `prune → dedup → unpartition → meshopt` pass, and write the `.bin`.

## 4b. Sources without a skeleton (scripts/miles-native.mjs, the reference)

An OBJ (or any static mesh) has no rig — build one:

1. **Materials are layers, not props.** Ripped meshes split one suit across
   misnamed materials (Miles's 'weapon' texture covered head and arms, the
   'accessories' a full second layer). Keep every layer that carries body
   geometry; drop only true props. Check each group's vertex bounds before
   deciding.
2. **One atlas.** Compose the layers' diffuse maps side by side into a
   single texture and remap each layer's UVs into its region
   (`u' = region + u·width`). Mind the V convention: OBJ/Collada V runs
   bottom-up, glTF V runs top-down — but rips vary; verify visually and
   flip only if the suit reads wrong.
3. **Fit the skeleton to the mesh's own landmarks.** A uniform height scale
   bends the mesh where its chest is not (mobile-game proportions are not
   the layout tree's). Measure from geometry: the crotch is where the two
   legs stop being separate columns (the central-gap fraction per Y band);
   the neck sits just under the T-pose arm line (the global width maximum —
   a big head is wider than the shoulders, so a windowed max finds the head
   instead). Then scale legs, torso and head segments piecewise.
4. **Weights from geometry.** Per vertex, the four nearest bone segments,
   inverse-cube falloff, normalized. Torso vertices whose nearest segments
   are all spine ones get a smooth along-spine blend instead — nearest-
   segment alone piles the bend into one joint (the classic hunch) because
   mid-spine joints often win no vertices at all.
5. **Normals.** OBJ rips carry no normals: accumulate area-weighted face
   normals per vertex.

**The geometric weights in 4b.4 are the floor, not the finish** (scripts/
alexross-native.mjs, the reference for the upgrade). Nearest-segment
inverse-cube weights tore under pose: the arm-to-torso boundary measured
9–13x edge stretch against gwen's authored 1.0–1.6x (scripts/
native-stretch-audit.mjs — loads a pack through the page's own GLTFLoader
path, poses it with explicit bind-relative rotations AND with the game's
real `movement()`, and counts per-edge length ratios; edge ratios are
translation-invariant, so the skin probe's root flight cannot touch them).
The user asked why the OBJ pair (miles, alexross) deforms while the DAE
trio (gwen, ghost, iron) never did: the Collada rips carry an authored
3ds Max Biped skin — bind pose, weights, relaxed rest — so their builders
retarget. An OBJ carries none of it, and no file-format conversion changes
that; what the DAE trio has that the OBJ pair lacks is a real skinning
solve. Get one: Blender's bone-heat solver, pointed at a mirror of the
game's own fitted skeleton:

1. `ALEXROSS_DUMP=1 node scripts/alexross-native.mjs` writes the fit —
   the fitted 88-joint skeleton in raw obj space, the normalization, the
   landmark lines (crotch/neck/shoulder) — to out/people/alexross-fit.json.
2. `blender -b -P scripts/alexross-blender-weights.py` (Blender 4.3 runs
   headless from a tarball, no root) imports the obj, mirrors the skeleton
   as an armature, parents with automatic weights — the bone-heat equation,
   the same solver class a Mixamo upload or a Rigify conversion wraps — and
   writes per-source-vertex weights to extracted/alexross/
   weights-blender.json, committed so clean clones never fall back to 4b.4.
3. The builder consumes the bake when present; the geometric path stays
   the fallback.

Traps the bake hit, in order: the OBJ importer keeps obj-space vertex data
but carries its Y-up→Z-up conversion on the OBJECT MATRIX — heat then
solves a standing mesh against a flat armature and dumps everything onto
the tiny end bones; reset `obj.matrix_world` to identity, never
`transform_apply` (which bakes the rotation into the data and breaks the
source-vertex position match). Heat spreads crease verts across overlapping
volumes (hip vs upperlegs, neck vs head, arms up into the traps); a HARD
partition by the landmark lines made tearing WORSE (sharper boundaries tear
harder) — the rigger's order is heat → ring-average smoothing of the whole
weight field over the mesh edge graph (3×50%) → soft dominance caps
(minority families capped at 0.05–0.3 in rigid zones and pivot bands:
mask face rides the head, mittens the hand, feet the foot, knee and crease
verts follow the child limb) → renormalize, top-4. Face and finger bones
stay out of the bake armature entirely: a mask face and mitten hands are
one rigid volume each, and bones the solver never sees cannot steal their
vertices. Measured end state, same audit: the game's own ground pose went
6.37x worst / 34 stretched edges to 2.87x / 30, arms-forward 13.1x to 1.9x;
gwen measures 1.01x / 0 — the residual gap is the 1159-vertex mesh's
gradient budget, not a wrong solve. Miles (his lane) measures the same
disease under the same audit — 6.07x worst at the knees — the recipe
transfers unchanged.

Collada sources (scripts/gwen-native.mjs) parse differently: inputs point
at `<source>` elements whose accessor wraps the array; the skin's `<v>`
entries are `(joint, weight)` PAIRS indexed `cursor + k×stride + offset`;
mesh vertices unweld per (position, normal, uv) corner with the weights
following the position index. The file frame fixes with one rotation
(Gwen: −90°X takes Z-up/facing-−Y to the game's Y-up/facing-+Z, left
staying +X), and Collada V flips to glTF V.

Later Spider-Man Unlimited rips (scripts/ghost-native.mjs,
scripts/iron-native.mjs — Ghost Spider, Iron Spider Battle Mode) carry the
same `Clown001*` skin with 57 joints (a third finger phalanx and a
ribcage; the ribcage folds into `spine_03` like a twist bone) and hold
their polygons in `<polylist>` blocks — per-polygon counts in `<vcount>`,
quads fan-triangulated on the way in — instead of Gwen's `<triangles>`.
Iron Spider's file adds a second 4-quad submesh under a small glow map:
an additive eye halo the opaque character shader cannot replay (§6), so
the overlay drops when it carries no body geometry (guarded: more than 8
polys or 6 bones under the glow material stops the build) and the body's
own diffuse ships alone.

Alex Ross (scripts/alexross-native.mjs — Spider-Man: The Movie, Xbox) is
the second static OBJ on this recipe, with four notes for the next one.
Its two materials are texture-island atlases, not body parts — 'legs'
paints the forearm islands too, so check connected components, not object
names, before dropping a layer; and its faces ride bigger panels than
Miles's mobile chibi (max edge ~0.15 m on thighs and head), so a cape
cut sized for Miles would punch holes: keep a suit with no prop whole.
Its OBJ V runs bottom-up per the OBJ spec, unlike Miles's pre-flipped
export — shipped unflipped the suit still read plausibly from behind
while the emblem sat below the chest and the mask lens under the eyes.
Settle the convention offline before trusting any page view: sample
vertices you can identify in world space (mask front, chest emblem) at
both row=(1−v)H and row=vH, and software-bake the exact shipped UVs
front and back — the bake is the render, so island by island it settles
the flip, the atlas regions and the layer bounds at once.
The fourth note is the rest pose. Every Biped-sourced pack bakes its
source's relaxed A-pose twice: into the bind (upperarm ~7.7° under the
arm line, forearm ~33°, hand ~31°, measured off gwen/ghost/iron) and
into the mesh, which is authored in that same relaxed stance. A static
OBJ rip is authored T-posed, and the layout tree's arm chain is a
straight horizontal line — leave both as they come and the character
stands frozen in a T while every driven pose still works, which reads
as a broken rig. Give the bind the family's droop as POSITIONS (identity
local rotations, §2) and then REPOSE the mesh onto it: per vertex,
p' = Σ w·(newBind × oldBind⁻¹)·p with the skin the build just wrote —
the standard bind-to-bind blend — normals riding the blend's rotation.
Mesh rest and bone bind agree again, and the idle reads arms-down like
the shipped packs. Miles's fit skipped both and idles half-raised to
this day, masked only by chibi arms.
The fifth note is the weights themselves. The third note's euclidean
nearest-segment recipe failed twice over on this rip, and both failures
were visible only in driven poses: the four nearest SEGMENTS blur
together wherever body parts pass close in 3-space — a drooped forearm
brushes its thigh, chest skin brushes the arm line — so hand vertices
picked up upperleg weight (walking dragged the hands), chest vertices
picked up upperarm (raising the arm tore membranes off the torso), and
the shoulder pads mixed into the deltoid as rigid horns. A geodesic
rewrite (multi-source Dijkstra per bone segment over the position-welded
mesh — sculta's audit of the welded rip reads 1125 verts, one watertight
component, NM=0; the raw OBJ's four islands touch only at their seam
rings) stopped the bleed but cannot reproduce a hand-authored map by
field competition alone: the shoulder field swallowed chest skin, the
arms soaked up half the body, hands landed asymmetric. What reproduces
the shipped packs' shape is PARTS. The rip's own topology splits the
body (torso+head, legs, hand_l, hand_r — the small islands are the
HANDS, wrist to fingertips, hanging at shoulder height in the T-pose);
each part owns its bone rigidly with narrow blend bands at the joints,
pruned to the shipped profile (gwen's decoded weights: 22 weighted
joints, no twists, no finger joints, ~49% 1-bone / 36% 2 / 15% 3 / 0% 4,
hands rigid, torso spread around the spine joints). Three more traps
went with it. First, weights must be measured where the MESH rests (the
authored T-pose), not where the drooped bind hangs its joints — a
drooped forearm's segment lies beside the waist, and fields seeded there
stranded the real forearm. Second, a coarse mesh tears where blend
bands are narrower than its own edges: a rigid-rigid edge straddling the
knee crease stretched x13.65 under the audit crouch (gwen, 6x denser,
worst x1.64) — walk the welded graph and mix any adjacent rigid pair on
different bones 50/50 until no crease edge spans two rigid bones. Third,
ownership needs lateral bounds, not just height cuts: the suit's
shoulder pads peak beside the jaw and a height-only head cut made the
pad tops rigid-head, tearing the pad off the mask in a dive (x9-10
audit edges); head = the skull's own footprint, collar and pads ride the
spine blend, and the deltoid band soaks into spine_03 near the collar
line the way gwen's does (her collar-side sleeve reads spine_03 .63 /
shoulder .24 / upperarm .13). A final light Laplacian pass over the
welded graph turns every hard boundary into the gradient her Biped
output carries. Audited through the page's own loader (the node-side
audits read raw quantized ints and their absolute ratios are not
trustworthy — meshopt and hand decoders disagree, §7.4): crouch worst
x2.71, stride x2.48, dive x6.02 on a hand pose harsher than the game's
(gwen: x1.46 / x1.64-class / x3.04); before the rewrite, crouch tore
x13.65 and the swing pose carried stretched membranes from every arm
raise. Mass profile mirrors gwen's: head 212, hands 257, arms 242, legs
~230, spine 155, neck 36 (per 1159 records). On the page: idle and run
read arms-down naturally, jump poses and settles, dive folds clean.
Miles's pack carries the same euclidean disease and stays his lane's to
apply this recipe.

Miles takes a different road to the same place. His mesh is not this
rip: a chibi with a floating web-cape cut by geometry before packing,
and his lane's fixes landed in one pass on top of the recipe above.
First, the fit stage moved to scripts/lib/miles-fit.mjs — one source of
truth shared by scripts/miles-bonedry.mjs (the bind tool) and the pack
builder, and carrying the knee pivot of this note's second trap so the
bind's leg segments and the shipped bind agree on one knee. Second, his
weights come from BoneDry's Geodesic Voxel Binding (the sculta family's
rigging engine; sculta itself gates the OBJ health and renders previews)
instead of part ownership: geodesic distance stops the euclidean bleed
without reproducing a hand-authored map either, but miles's bind is
audited rather than matched to gwen — no leg-dominated belly vertex, no
leg or spine weight past the shoulder line, no spine weight on shins,
with the pelvis band's hip<->upperleg blend left alone. The bind is
computed once against the T-pose fit, committed as
extracted/miles/.../bonedry-skin.glb with a compact-to-source vertex map
(the cape cut orphans its vertices; the pack builder splices weights
through the map, PROVING vertex order and joints against its own fit),
and `npm run native` needs no tool install. Third, the §4b.4
droop-and-repose is adopted here too, so the half-raised idle is gone —
note 4 now reads for every static rip — and this lane's knee re-grade
carries over verbatim on top of the geodesic weights, while the
mesh-node reconstruction reads the REPOSED positions. This lane also
rewrote alexross's weights the same way before the part-ownership
builder landed; that rewrite is withdrawn, and alexross ships the
part-ownership recipe above.

**Restored (the seventh deploy record).** The withdrawal lasted one merge:
the owner's verdict on the part-ownership suit still stood, the BoneDry
bind had been left committed in dc20c46, and the union had dropped it —
the shipped alexross builder fell back to the four-nearest-segment weights
the geodesic pass was written to replace. alexross-native.mjs reads the
committed extracted/alexross/bonedry-skin.glb again (scripts/lib/
alexross-fit.mjs back alongside it, shared with scripts/alexross-bonedry.mjs),
and carries the mesh-node reconstruction stamp the miles builder gained —
computed from the REPOSED positions, so the quantized pack decodes to
metres: measured on the rebuilt pack, scale (0.86, 0.86, 0.86),
translation y 0.892, the same stamp the fourth record shipped. The
part-ownership bake (extracted/alexross/weights-blender.json) stays
committed as the documented fallback.

## 5. The player module (`src/player/spider/index.js`, the reference)

`play.js` picks the player builder by `isSpider(asset)` (the marker node),
so the model needs a module that mirrors `makePlayer`'s surface:

- `root` group, `update(t,dt,speed,reset,action)`, `feet`, `eyes`,
  `wrists`, `wear()`, the dance getters, `pattern`. The engine pieces are
  the game's own, untouched: `movement()` for the rig, `dance()` for the
  dances, `bounded()` for the limits, `poseHold()` for the stunts,
  `wallContacts()`, `hairSpring()`, `droplets()`.
- The movement table is `{bones, bind}` where `bind` is the skin's inverse
  binds inverted (`mesh.skeleton.boneInverses.map(m=>m.clone().invert())`)
  — the same matrices verified in §4.4.
- Hand exits: `[{point:origin, bone:handBone, weight:1}]` per hand — the
  web spool reads these.
- The uniforms object must carry every key `movement()` reads (`time`,
  `wind`, `night`, `lit`, `look`, `motion`, `recognition`, `flow`,
  `curlLag`, `damp`) — start from the literal block in the spider module.
- Keep the `window.__spider` probe (behind `?spiderprobe=1`) — `info()` and
  `bindCheck()` are the production diagnostics used in §7. Further native
  models need no new module: `src/player/native/index.js` wraps
  `makeSpiderPlayer` for any pack carrying the `native-person` marker, and
  `?who=<id>` plays it in the rook slot (default `spider`, unchanged). The
  crowd's figures stay drawn as Spider-Man: their tone maps are his.

## 6. Shading rules — read this before writing any fragment shader

The renderer finishes each frame in `src/render/finish.js`, and the final
pass separates **the figure from the world by the scene buffer's alpha**:
`actorMask = clamp(1.-center.a, 0., 1.)` (`finish.frag`). The convention:

- **Character shaders write `gl_FragColor=vec4(c, 0.)` — alpha 0.** This is
  what `movement.js`'s own character shader does (`layers.js` line 456).
- World materials write alpha 1.
- The alpha channel decides three things over each pixel: the speed-echo
  ink and silhouette impressions (`gesture.frag` — drawn only where the
  actor is *not*, `opacity=echo.w*(1.-actorMask)`), the world's occlusion,
  night and lamp terms (applied where `actorMask` is 0), and the actor's
  own outline and crease accents (drawn where `actorMask` is 1). A character
  shader that writes alpha 1 is classified as world: the speed echoes streak
  **over** its body (reads as the model going semi-transparent while
  swinging — this shipped on Spider-Man once), the world's mist lands on it,
  and it loses the outline.
- The shadow path needs `mesh.customDepthMaterial = depth(shared)`
  (`layers.js`) and `castShadow=true`; the depth material's vertex shader
  references the garment attributes (`pigment`, `brush`, `occlusion`) that
  a foreign mesh lacks — missing attributes default to zero, which routes
  the vertex through the shader's no-drape branch, which is correct for a
  rigid suit.
- The crowd's light copies of the model (`figures()` in
  `src/crowd/actors.js`) take the character shader's source with
  `vertexOf`/`figureFragmentOf` applied; both functions locate anchors in
  the shader text (e.g. `gl_FragColor=vec4(c,0.);`). If you change a line
  they anchor on, update them in the same commit — and note
  `vertexOf` **throws** when a required anchor is missing, by design.

## 7. The verification gauntlet

Four gates, in order. The first three run in Node from the pack file alone;
the fourth needs the page.

1. **Bind audit** (`scripts/verify-native-rig.mjs`): re-accumulate the emitted
   node tree, compare against the inverse binds (exactness), check every
   layout name is present, every weight slot resolves to a known name,
   weights sum to 1, and the slot census is exactly the 22 mapped bones
   plus the `root` filler.
2. **Phase drive** (`scripts/native-phases.mjs`): build the skeleton, hand
   it to the real `movement()`, drive the motor's whole vocabulary — ready,
   run, jump windup, air, swing, dive, land, wall — and assert every bone
   stays inside ~1.35 m of the hips with no NaN in any quaternion. This
   catches rig semantics (it cannot catch skin mistakes — the bones are
   driven directly, no mesh).
3. **Skin probe** (`scripts/native-skin-probe.mjs`): skin the mesh in Node
   at a driven pose and list every vertex more than ~1.25 m from the hips,
   with the bones its weights name. A clean model prints no stretched
   vertices; any name outside the 22 mapped bones is a §4.5 regression.
4. **The page** (`?spiderprobe=1`): `window.__spider.bindCheck()` dumps the
   slot census **as the browser's own loader decoded it** — the authority
   over any hand-rolled decode — then drive run/swing with the keyboard and
   look at crops of the frames. Solid body, no membranes, echoes around
   him and not over him.
5. **`npm test`** before deploy; the browser suite drives two-thumb run,
   swing, jump, dive, pause and reset on the real page.

## 8. Pitfalls, each paid for once

- **The remap was computed but never written back** (§4.5) — membranes,
  worse the more the rig moved. The audit in §7.1 exists because of this.
- **The pack is inlined at build time** (§3) — a regenerated pack is
  invisible until the bundle is rebuilt; probes answer from stale bytes
  and look like the fix failed.
- **Foreign bind rotations** (§1, §2) — map *positions*, never keep the
  source's joint orientations.
- **Alpha 1 in a character shader** (§6) — semi-transparent-looking body
  at swing speed, no outline, world mist on the model.
- **Anchors moved under the shader swappers** (§6) — figures lose their
  haze or the pattern call throws.
- **meshopt and hand decoders disagree** (§7.4) — quantized accessors are
  normalized shorts; when in doubt, trust the page's loader, not the
  script's.
- **The bundle was stale during a probe** (§3) — regenerating a pack and
  rebuilding the bundle must both complete before any page test; check the
  asset hash changed, not just the build banner.
- **A weight-cursor stride bug** (Collada `<v>` pairs) shifts every vertex
  after the first: joint indices read weight values, names come out
  undefined, and `-1` slots (65535 as u16) corrupt the skin. Assert the
  in-memory slot max is below the joint count before writing.
- **Uniform-fit chibi proportions** (§4b.3) — the engine bends the spine at
  the skeleton's chest; if the mesh's chest is elsewhere, the model folds.
  Always landmark-fit non-standard proportions.
- **Quantized packs without a mesh-node reconstruction** (2026-12-22) —
  meshopt() stores POSITION as normalized int16 mapped onto the mesh's own
  bounding box, and the reconstruction (real = K·q + c; K uniform, the
  largest half-range; c the per-axis centre) must be stamped ON THE MESH
  NODE. GLTFLoader takes the skin's bind matrix from the mesh node's world
  transform and the suit shader skins bindMatrix·position against
  metre-space bones; without the stamp the page skins [-1,1] vertices with
  metre bones — the rest reads fine (pose deltas are zero) and every
  animated translation shears the half-scale mesh. Measured live, not
  guessed: geometry y span [-1,1], scene scale (1,1,1), hip bones at metre
  heights. alexross and miles stamp it now (the fix that actually answered
  the "still deformed and buggy" reports); gwen/ghost/iron still ride
  without it — their smooth authored weights hide most of the shear, and
  the same block from alexross-native.mjs applies to each unchanged. The
  stretch audit reads the page's own path now (bindMatrix + stride-aware
  getX/getY/getZ); numbers taken before that fix were space-corrupted for
  every pack whose mesh node was identity.

## 9. Checklist

```text
[ ] source GLB loads; skin + inverse binds read; bind upright, +Z, metres
[ ] MAP table covers every weight-carrying source joint
[ ] layout positions baked from bind-space matrices; hip ≈ 0.94 m
[ ] missing joints synthesized from the tree, scaled to measured segments
[ ] skin rebuilt in names order; bind reconstruction exact (< 2e-15)
[ ] weights remapped, top-4 normalized, AND set onto the primitive
[ ] fingers/twists collapsed; slot census = 22 mapped bones + root filler
[ ] marker node present; meshopt pass; pack written to out/people/<id>.bin
[ ] player module mirrors makePlayer's surface; probe hook included
[ ] character shader writes alpha 0; depth material attached
[ ] bundle rebuilt; bindCheck clean on the page; phase screenshots clean
[ ] npm test green; deployed; bindCheck clean on production
```

## 4c. The Spider-Man Unlimited roster (scripts/su-native.mjs)

The user's drop — 100 rips from the mobile game, the same Clown001* 57-joint
Collada family ghost and iron were built from — joins as ONE builder over the
whole tree instead of one script per character. `scripts/su-native.mjs`
discovers every character under the owner-local source root
(`SU_SOURCE`, default the drop's rips/all; a missing tree skips the step
softly, like spider-native.mjs's out/scans), skips the three sources already
on the roster BY CONTENT HASH (ghost d2733caf, iron 741e5296, gwen b51f619a —
a re-rip under a new name cannot double-register), and builds the rest — 97
packs, out/people/<slug>.bin, registered in src/player/people/index.js,
src/player/people/all.js (the cut worker's `looks`) and src/game/look.js's
records `person` list, with `node scripts/su-native.mjs` appended to the
native chain. Ids are slugs of the rip names; the outfits test's id/name
shapes were widened for them (multi-word ids, rip titles with numerals and
punctuation) — the same roster-bookkeeping the miles-fn commit made.

Beyond ghost's own file, three shapes the tree turned out to carry, all
handled in the one builder:
  - polygons ride one <polylist> (ghost), several, or a <triangles> block
    beside one (gwen's shape) — every block triangulates with its own
    inputs and stride, per its material symbol;
  - up to TWO materials per suit (the second a lens/alpha layer,
    *_D_alpha.png): two-cell atlas, the group's UVs remapped into their
    cell — the alexross island trick;
  - some rips add a facial chain (Jaw, Jaw_grp, Tongue_a..d — the only
    joints the family table misses anywhere in the drop): folded into
    head, logged;
  - the bind positions come from the scene node tree (some rips write
    position-less bind matrices — rotation only — with the translations
    only in the nodes), IBM inverse as the fallback;
  - two reduced rigs drop the upper-arm joint outright (its twist rides
    mid-arm) and one drops a toe: both synthesized from their neighbours
    (shoulder-end extrapolated a quarter way collarbone→palm; toe along
    the shin), logged;
  - one rip is mirrored (Blood Spider (Modern): left collarbone at -X):
    the whole file flips X — mesh, normals, bind — winding walked
    backwards at the unweld;
  - and a handful export their bind at another scale/offset than their
    own vertices (Ezekiel-class: mesh 1.8 m centred at the origin, bind
    1.42 m from the floor). The fit maps the bind's own ball-to-head span
    onto the family's (0.03 → 1.553 — all 86 healthy rips agree with the
    family to the millimetre, so their fit is a no-op) and the mesh rides
    the same transform, so the game's body constants see a normal body.
Verification: 97/97 build, the page's own loader decodes all 22 weight
slots per pack, and in-game probes (Black Cat, Anti-Venom's two-cell
atlas, Spider-Ham's 2.03× fit, Blood Spider's mirror) idle, run and jump
with the family's stance. Packs ride the same 4 MiB scene-block delivery
as the nine originals — fetched only when their character is chosen — so
the bundle carries just the manifest (~97 entries) and the 36.9 MB of
blocks stay on the server.

## §5 knee forensics (2026-12-26, task/native-variants @ scripts/knee-forensics.mjs)

ChatGPT's attempt-8 spec §5 claimed a torn knee at the failing swing frame,
presumptively owned by the translation-only repose. The forensics measured
it — packs rebuilt fresh from the current line (`node scripts/miles-native.mjs`,
`node scripts/alexross-native.mjs`, `node scripts/gwen-native.mjs`), driven by
the page's own `movement()`/`acrobat()` swing (240 frames @ 60 fps, the audit's
ground recipe as control, which reproduces the committed audit's x7.26 on
miles exactly), with a rigid counterfactual: the same skeleton, the bind
frames replaced by the analytic per-segment Z rotations the droop spec
implies (DROPE={UP:7.7,FORE:33.2,HAND:31.2}; measured droops match the spec
to ±0.00°, joint positions drift 0.000 mm, axis‖Z planarity holds), the mesh
carried by the composite per-bone rigid rotation.

Findings, measured:

1. Skeleton segment lengths (hip→knee→ankle, shoulder→elbow→wrist) are
   INVARIANT — ratio 1.0000 in every frame, every pack, both variants. The
   knee never separates at the skeleton level; the §5 "torn knee" as a
   skeletal event is refuted. The only driven skeleton change is root→hip:
   miles 0.953 (−4.2 cm), gwen 0.803 (−13.0 cm), alexross **1.2615
   (+19.0 cm)** — movement's pelvis-height writes assume the layout's ~0.95 m
   hip against each pack's own bind (0.883 / 1.046 / 0.726 m), so short binds
   stretch and tall binds compress. Real, but at the pelvis, not the knee —
   the deploy ledger's "identity leg chain" named this family.
2. Mesh tearing at the failing frame, knee region: miles x9.55 (34/72 edges
   >1.15) vs gwen x1.32 (0) and alexross x1.00 (0) — pack-specific, not
   harness, not family-wide. The dump traces it: the worst miles edges are
   ~0.7 mm DEGENERATE bind edges whose endpoints carry weights from BOTH
   legs on one vertex (e.g. lowerleg_l 37% + lowerleg_r 30% + upperleg_r 21%
   + upperleg_l 11%), separating to ~15 cm in pose. The leg mesh tears from
   the crotch outward; the visible "torn knee" is the far end of a
   bilateral-weight tear, and no bind frame choice can fix a 0.7 mm edge
   whose two sides follow opposite legs.
3. The rigid counterfactual does NOT eliminate the tearing — miles worst
   edge x22.23 → x34.46, knee x9.55 → x11.55; alexross x5.40 → x5.13, knee
   stays x1.00 — because the bilateral weights ride along under any frame
   convention. The translation-only repose is therefore NOT the owner of
   the mesh tearing; the geodesic bleed across near-touching regions
   (crotch left↔right legs, waist spine_01+hip+both-leg mixes) is. The
   counterfactual also shows leg-dominated vertices moving 8.6 cm under an
   ARMS-ONLY carry — arm weight spills into leg territory on the same packs.
4. Consequence for attempt-8: the analytic rigid repose, as specced, is not
   the fix for the tearing. The evidence points at the revised plan's own
   branch — constrained weight surgery on the known regions (de-bilateral
   the crotch/waist mixes, re-own the spill), and a per-pack pelvis-height
   normalization for the root→hip stretch. Numbers: report saved alongside
   this session's delivery; run `node scripts/knee-forensics.mjs miles gwen
   alexross` to reproduce (deterministic, offline, ~40 s).
5. Re-verified on the 2026-12-26 mainline: the branch rebased onto
   `f74668d` (anim's take-aware perch landing, `d20caa8`, which legitimately
   evolved the shared movement()/acrobat() swing drive) and the forensics
   re-run on the new tip (`node scripts/knee-forensics.mjs miles alexross
   gwen`, deterministic, offline, ~40 s). Every conclusion above holds;
   the absolute magnitudes moved with the recipe:
   - Segment spacings stay INVARIANT — 1.0000 across all 240 frames, every
     pack, both variants; the only driven skeleton change remains root→hip
     (over the run: miles 1.0548 at #30, gwen 0.8025 at #8, alexross 1.2615
     at #30 — alexross reproduces the recorded value exactly, gwen rounds to
     the recorded 0.803; miles reads stretched 1.0548 where the old recipe
     read compressed 0.953, i.e. the pelvis-height write landed on the other
     side of 1.0 under the new drive). Bind rests: miles 86.84 cm (the
     record stamped 88.3), gwen 104.56 (exact), alexross 72.61 (exact).
   - The knee-region tearing stays miles-specific: miles x4.71 vs gwen
     x1.32 (reproduces the recorded value exactly) and alexross x1.22. The
     worst edges are still the ~0.7 bind-length degenerate crotch edges
     whose endpoints carry BOTH legs' weights (e.g. lowerleg_l 27% +
     upperleg_l 27% + lowerleg_r 24% + upperleg_r 23% on one edge).
   - The rigid counterfactual still does NOT eliminate the tearing: worst
     edge overall miles x5.96 → x5.24, alexross x4.59 → x8.81 (worsens),
     gwen x5.14 → x3.85 (persists) — the geodesic-bleed ownership stands;
     only the per-region ratios moved.
   - The ground control that reproduced the committed audit's x7.26 on
     miles now reads x4.09 at frame #98 — the swing drive changed under
     d20caa8, so every absolute ratio in this section is stamped to the
     swing recipe that produced it (2026-12-25 original, 2026-12-26 this
     re-run) and must be re-baselined against whichever swing the next
     audit pins. The harness itself is unchanged and deterministic.

## §5 consequence executed — the constrained weight surgery (2026-12-26, task/weight-surgery @ scripts/lib/weight-surgery.mjs)

The §5 record's attempt-8 consequence ran as two measured halves on the
2026-12-26 mainline tip (`fa77ca1`, recipe: `node scripts/knee-forensics.mjs
miles alexross`, deterministic, offline — the fresh miles pack reproduces
the committed audit's ground control x7.26 EXACTLY, so every number below
is stamped to the same recipe that produced x7.26):

- **Waist re-own: CONFIRMED, landed live (alexross).** Rule 2 of the
  surgery — a torso-dominant vertex (dominant bone spine/chest/neck/head)
  carrying leg-chain mass ≤ SURGERY_LEGSPILL (default 0.35) drops the leg
  mass and re-owns its dominant torso chain. alexross measured 51 such
  vertices, and the §5 waist pair is exactly among them: `spine_01 40% +
  hip 23% + spine_02 23% + upperleg_l 14%` → `spine_01 45% + hip 29% +
  spine_02 26%` (its twin's `upperleg_r 22%` likewise). Result: worst
  swing edge **x5.78 → x4.00** and the waist tear class leaves the top of
  the ranking entirely (the residual x4.00 is a pre-existing 0.1 mm
  same-bone ARM edge — 0.1→0.5 cm absolute, visually nil); knee x0.99 →
  x0.98, other-cross x1.80 → x2.14 (different, milder edges — the old
  waist pair no longer ranks), ground control x5.61 unchanged.
- **Crotch de-bilateral: REFUTED, landed DISABLED (miles).** Rule 1 — a
  vertex carrying ≥ SURGERY_BILAT (default 0.08) on BOTH leg chains
  re-owns its x-sign side (miles: 679 of 2010 source vertices, the inner-
  thigh belt; near-coincident pairs agree under x-sign 293/293, so the
  rule shipped as calibrated). Measured: swing worst edge **x26.64 →
  x100.51** (0.7 mm → 66.9 cm on `lowerleg_l 77%` vs `lowerleg_r 61%`),
  ALL 94 other-cross edges tear >1.15 at mean x13.0 where the bilateral
  field held 248 of them at mean x1.146, ground control x7.26 → x28.68.
  The mechanism, now measured rather than assumed: the bilateral field
  tears where it DISAGREES (the even-split/inversion islands — the §5
  verdict was half right), but it is also the ONLY coherence the two
  thigh panels have across the 0.7 mm contact slivers; pure own-side
  ownership maximizes the cross-panel disagreement exactly where the
  bind-length is smallest, so the ratio explodes. No partial ownership
  change can win — wherever the field steps, the step tears by the pose's
  leg divergence (~67 cm at the crotch in the swing) — and a smooth full
  re-derivation of the falloff is the lost BoneDry generator's job.
  **Miles's residual tear is therefore contact-seam-MESH-owned** (the
  cross-panel slivers themselves) plus the bind's incoherent falloff.
  Follow-up lanes, in order of promise: (a) mesh-level — separate the
  cross-panel sliver triangles in the builders' kept-faces step (the
  panels then open cleanly in pose instead of tearing); (b) a full
  coherent-field rebind (rebuild the geodesic falloff with a proper
  contact-zone gradient). Both out of this session's lane; the rule
  stays in the module, disabled at miles's call site
  (`{bilat: 0}`), re-testable with `SURGERY_BILAT=0.08`.
- **Rule 3 (arm↔leg spill re-own): surveyed, no targets.** At a 5%
  threshold, zero BoneDry vertices on either pack carry arm mass on a
  leg-dominant vertex or leg mass on an arm-dominant vertex — the §5
  counterfactual's 8.6 cm arms-only carry displacement is a property of
  the counterfactual's own construction, not of the packs. Not
  implemented; recorded here so the survey survives.
- **bind-normalize interaction (the owner's flag): CLEAN.** The
  `task/bind-normalize` session's runtime re-aim (`c03ef5a`, on its
  branch, not yet on main) rebuilds bind matrices + IBMs at load time;
  the surgery edits JOINTS_0/WEIGHTS_0 at build time — orthogonal data.
  Verified with that session's own skin-check recipe against the
  surgered packs: `bad=0` non-finite vertices on BOTH the original and
  rebuilt IBM sides for alexross and miles, bboxes in the same regime.
  Courtesy report, untouched on their branch: the branch copy of
  `scripts/skin-check.mjs` returns `bbox: inX` — `inX` is undefined; its
  final line throws ReferenceError as shipped.

## §10 Retired from the roster — the .obj lane gives up (2026-12-26, the owner's call)

The verdict came off the deterministic pose suite's screenshots, delivered
the same day: **the Alex Ross model and both Miles Morales models look
broken, and no further attempt is wanted.** The owner's words set the
lane's fate: "We have tried so many times to make .obj work, but it never
will. So give up." Three characters retired — **`alexross`, `miles`,
`miles-fn`** — everything else stays: the 97 Spider-Man Unlimited packs,
the swingverse originals (rook, tam, nia, kai), **Spider-Gwen, Ghost
Spider, Iron Spider** and the TASM2 **Spider-Man** pack.

### The realization, in one sentence

Every measured attempt came back pointing at the same place: **the tearing
lives in the source meshes' near-touching regions, not in anything the
pipeline can reach** — so the two characters that carry degenerate
contact geometry cannot be healed at the weight, bind or pose level, and
the only remaining cures cost more than the characters are worth.

### The findings, each one measured (not assumed)

The full chain, with every number, is stamped in the two records above
(§5 and the surgery record). The short form:

- **The skeleton is innocent.** Knee/arm chain spacings hold invariant at
  1.0000 in every frame; the only driven skeleton change is root>hip.
  The tearing is mesh-side from the start (§5, `scripts/knee-forensics.mjs`).
- **Rigid repose is innocent.** The DROPE counterfactual (analytic
  per-segment rotations, ±0.00 deg) does not eliminate the tearing
  (miles x5.96→x5.24 on the 2026-12-26 mainline recipe) — the
  translation-only repose is not the owner.
- **Geodesic bleed is the mechanism.** The worst edges are ~0.7 mm
  degenerate crotch slivers whose endpoints carry BOTH legs' weights
  (0.7 mm → ~15 cm in pose). Knee tearing is miles-specific
  (x4.71 vs gwen x1.32 exact, alexross x1.22).
- **Weight surgery: one half confirmed, one refuted, neither decisive.**
  The waist re-own improved alexross's worst swing edge x5.78 → x4.00
  and left a residual — the tear class left the ranking top but the
  model still tore. The crotch de-bilateral AMPLIFIED miles's tearing
  x26.64 → x100.51 (0.7 mm → 66.9 cm) and was landed disabled: the
  bilateral field is the only coherence the two thigh panels have across
  the contact slivers, so any ownership change tears somewhere worse.
- **The bind is innocent.** The `task/bind-normalize` session's runtime
  re-aim composes clean with the build-time surgery (bad=0 non-finite
  vertices on both IBM sides, both packs).
- **The mesh is guilty, and the cure is out of reach.** The surgery
  record's own conclusion: miles's residual tear is
  contact-seam-MESH-owned; the two remaining lanes are mesh-level sliver
  separation or a full coherent-field rebind — and a smooth re-derivation
  of the falloff "is the lost BoneDry generator's job" (the Rust
  generator is gone; readers and artifacts survive in the `afae583`
  lineage). Between a mesh surgery with unbounded surface risk and
  rebuilding a lost generator, the owner took the third option: stop.

The contrast that makes the call safe: **gwen, ghost and iron run the
same pipeline and pose clean** (gwen's knee ratio x1.32 in the very
suite that sank miles). The lane was never broken — the two retired
sources are. alexross carries scan-built geometry (its own
T-posed/A-posed rest story), miles's crotch/waist region ships 0.7 mm
slivers, and miles-fn arrived with its own stretch profile (the
`fn-diagnose.mjs` questions — vanishing hands, stretching legs). No
weight-level tool can heal a mesh-owned defect; that is the realization.

### What was removed, exactly

- The three roster entries (`src/player/people/index.js`), their look
  slots (`src/player/people/all.js`) and their wire ids
  (`src/game/look.js`): the menu goes 108 → 105 rows, and any old room
  record or `?who=miles`/`?who=alexross` address falls back to the
  default Spider-Man through the loader's `__PEOPLE__` check — nothing
  crashes.
- The three packs `out/people/alexross.bin`, `out/people/miles.bin`,
  `out/people/miles-fn.bin` — the bundle carries 106 → 103 packs, and
  the roster guard's floor moved with the cast (`scripts/roster_check.mjs`,
  default `--min 103`; the number stays hard so an UNintended pack loss
  still fails the gate).
- The build chain's steps for them (`package.json` `npm run native`):
  `miles-native.mjs`, the `native-from-gltf` miles-fn step and
  `alexross-native.mjs` no longer run; gwen, spider, ghost, iron and the
  SU 97 rebuild as before. `su-native.mjs` keeps the retired ids in its
  `EXISTING` collision set, so a re-rip under those names cannot quietly
  rejoin the roster.

### What survives, on purpose

The builders, the surgery module, the audits and the forensics stay in
the tree — `miles-native.mjs`, `alexross-native.mjs`, `*-bonedry.mjs`,
`lib/miles-fit.mjs`, `lib/alexross-fit.mjs`, `lib/weight-surgery.mjs`,
`lib/bonedry-skin.mjs`, `native-stretch-audit.mjs`, `knee-forensics.mjs`,
`fn-diagnose.mjs`, `alexross-blender-weights.py` — with the `extracted/`
sources beside them, so every number stamped above stays reproducible
and the next person who wonders "why is there no Miles Morales?" finds
the whole story: four attempts, four measurements, one verdict. The
§5 records above were left untouched — they are the history this
section closes.

The lane that stays open is the one that works: **rip-borne sources with
production meshes** (the SU drop, gwen/ghost/iron, TASM2) onto the game's
own rig, one pack per character, verified by the pose suite before it
joins the roster.

## 11. The canonical-at-load bind convention and the per-pack pelvis

Since `task/bind-normalize` (PR #6), a native pack's bind is normalized at
LOAD time, before any solver sees it — `src/player/bind-normalize.mjs`,
wired in `makeSpiderPlayer` for every pack through the spider/native
player path (TASM2, the 106 SU rips, every future import; the tailored
people packs carry Carla-class binds already and pass through untouched).
The convention the solvers were tuned on: arms 45° out-down, forearms
45°+forward, thighs plumb, shins near-plumb — measured off the tam/rook
bind. Limb directions only; torso posture, segment LENGTHS and every
non-limb joint untouched, and the skin's IBM is rebuilt with the new bind
so the skinning stays exact at rest.

The pass's invariants (unit-tested in `test/bind-normalize.test.mjs`,
with the multi-error-chain regression case): each limb segment is measured
from the parent's ORIGINAL bind position and re-aimed by its LOCAL seg
only; the accumulated turn rides the bind quaternions (frames) and never
the position offsets. Measuring from an already-moved parent, or rotating
offsets by the accumulated turn, applies each ancestor's re-aim twice —
the measured failure was TASM2's toe ×3.2, shins +12%, ankles crossed.
The pass is idempotent (normalize(normalize(x)) == normalize(x)).

The pelvis rides the pack's own standing height. movement()'s stride was
written against the default rig's .923 m; the rips hang their skeletons
off a pelvis-anchored origin (hip reads ~0 on Y), so the loader measures
ground→hip in the bind — hip Y minus the lowest foot/ball Y — and records
it as `table.pelvisY`, which movement() reads guarded
(`table.pelvisY ?? .923`), in both consumers (the stride's center and the
landing pitch). Measured roster (the audit is
`node /home/z/my-project/scripts/bind-ground-probe.mjs all`, 106 packs):

| pack | ground→hip (m) | note |
| --- | --- | --- |
| spider (TASM2) | 0.998 | stood 7.5 cm low |
| gwen | 1.009 | |
| spidervenom | 0.996 | |
| miles | 0.883 | |
| iron / ghost | 0.990 / 0.996 | |
| spiderham | 0.612 | chibi |
| alexross | 0.726 | |

Roster-wide: median 0.995, range 0.612–1.12, only 3 of 106 packs within
±0.03 of the old constant — 103 packs stood at the wrong pelvis height
(27 of them ≥8% too low, the chibi class too high). After the change the
poser measures the tall rips standing at their own height with visibly
straighter strides (spider's walk thigh swing 19.7–60.2° → 2–45.4°).
Known consumers still on the constant: `dance.js`'s stage poses (.923) —
a follow-up if the dances should ride the pack height too.

**The re-aim stops at the ankle** (2026-12-26, the owner's live verdict:
"the feet are even more wide"). movement()'s foot pose is an absolute aim
composed with the bind's world quat (`skeleton()`: goal = aim ∘ q), so the
leg chain's whole re-aim rotation rode rigidly into the foot subtree and
rolled the authored, level sole by that turn — measured on TASM2: the
rendered foot frame swung 43° at idle (the shipped bind's feet read
duck-footed at +16°/−26°; the re-aimed bind rolled the sole ~40° about the
toe axis, which reads as splayed, wider feet), while gwen/spidervenom took
only ~15°. The walk now stops the quat accumulation at `foot_l`/`foot_r`:
the foot subtree keeps its authored bind quats (and its authored toe offsets
inside the foot), while the foot's POSITION still follows the re-aimed shin
via the shin's own seg, so the ankle stays on the canon leg line and the
ankle absorbs the leg's tip as its own flexion. Rendered foot-frame delta:
0° on every pack measured; the sole renders level as authored, and the
feet aim composes with the authored bind exactly as it did before the
re-aim existed. Contract: `test/bind-normalize.test.mjs` "the ankle stops
the turn".

## 12. The proportion-aware stance, and what the stiffness probe measured (2026-12-27, task/stance-span)

**The stance reads the body** (the owner's word: the wide stance reads
right on the bulky Venom-class bodies and splayed on the slim ones — a
blanket narrowing would break the bulky look). The stance constants were
absolute metres tuned on the rook: `stance()`'s `.128`, the crouch
override `.115`, the ledge override `.155`. Every imported cast inherited
them. The 57-joint bind every rip shares cannot tell the bodies apart —
the skeletons measure `.083-.085` hip half-span across the whole roster
(little-venom's `.125`, the family-fit child, the one exception) — the
**mesh** is where Venom-class is wide and Black Cat slim.

Each native pack now records its own **hip-band half-width** at load
(`spider/index.js`, beside `pelvisY`): the packs ship unit-box normalized
int16 vertices whose metre reconstruction is baked into the skinning
(`nodeWorld·IBM` is one uniform scale+shift at bind — k `.865-1.21` across
the builders), so the hip band's |x| spread measured through that
composite is the body the player sees. Torso-driven vertices only
(dominant weight on `hip|spine|pelvis|root`): the A-pose arms cross the
band and would read as hips (measured: gwen's all-vertex p90 `.724` —
the arms — against `.152` torso-only). Measured roster: the lean rips
`.131-.134` (anti-venom, carnage, ghost, all-new-spider-man,
ancient-venom), the slim cluster `.15-.163` (gwen, bombshell, 1602,
black-cat), Agent Venom `.179`, Spider-Ham `.272`, Iron Spider `.317`
(armor skirt). `movement()` consumes it guarded: `bulk−.024` clamped
`.09-.24`, the anchor keeping the measured look at the slim cluster
(gwen `.152 → .128`, the tune); the crouch/ledge overrides keep their own
`−.013/+.027` offsets from it. Every table without a measure — rook-class
(their meshes are unit-space too but the atelier rebuilds them at
runtime; no raw measure), the crowd wire rigs, the bridge shadow, a NaN —
keeps `.128` exactly. Contract: `test/stance-span.test.mjs`; live
re-capture on the rebuilt bundle: Spider-Ham stands wider, Black Cat
narrower, gwen unchanged. Suite 1334/1334.

**What the probe measured about the stiffness read** (the owner's other
word: the imported casts swing/acrobat/trick less fluid than the
rook-class figures). `scripts/stance-span-probe.mjs` measures the bind
frame's roll about each limb axis after the re-aim, per pack, against the
layout tree's identity convention:

| bone | the spider-family cluster | the venom-family cluster | canon tree |
| --- | --- | --- | --- |
| lowerarm | −11.8° to −12° | −8.8° to −9.4° | 0° |
| hand | −23.3° to −24° | −16.3° to −17.3° | 0° |
| upperleg | 0° | 0° | 0° |
| lowerleg | −7.2° to −8.3° | −7.8° to −15.5° | 0° |
| foot | 0° (the §11 ankle stop) | 0° | 0° |

Two conventions, not one: the spider-family rips and the venom-family
rips re-aimed onto the same limb **directions** (the audit's convergence
holds) but carry different residual **rolls** about the limb axes — the
shortest-arc re-aim composes each ancestor's turn onto the descendants'
frames, and the roll is the one degree of freedom that turn leaves
behind. Within a pack it is constant; between packs the wrist plane
differs up to ~7° and the knee plane up to ~8° — the same aim constants
render on tilted planes, one figure to the next.

Not landed here, on purpose: snapping the rolls to the layout's identity
convention would make the imports mutually exact, but the aims were tuned
against the **rook's** bind frames, and rook's own rolls are measurable
only through the capture build's runtime table (the atelier rebuilds her
skeleton at load; the raw scene pack's IBM frames do not survive offline
decomposition — measured: her per-bone composites are not uniform, unlike
every builder-built pack). The candidate fix is a swing-twist decomposition
in `bind-normalize.mjs` (drop each limb bone's twist about its child
axis; positions ride the seg turns unchanged, the §11 ankle stop keeps
its authored quats, the IBM rebuild keeps the skin exact) — the anim line
should measure rook's convention first (`?capture` + `player.bind`) and
pin the convention the snap targets. The probe's numbers above are the
before-picture.

Two more candidates the probe surfaced, for the record: (1) the SU
builder folds every rip's fifteen digit joints into `hand` (the MAP), so
the layout's synthesized finger chains carry no mesh weights and the
procedural idle curl moves empty bones — the hands read mitten-still
against rook's curled ones; mapping the digit groups onto the five finger
chains (a bind-position heuristic orders them) is a builder change only —
the packs are deploy-time artifacts, not committed bytes. (2) The `spider`
pack alone carries the baked ASM2 idle/walk/run clips blended over the
procedural pose on the ground states; the other 102 are pure procedural —
any ground-state fluidity gap between TASM2 and the rest is that
asymmetry, not the rig. Neither is touched in this record's commits.

## 13. The digit chains join the skin — the idle curl moves real mesh (2026-12-28, task/su-digits)

§12's candidate (1), executed. The SU rips' Clown001 skins carry fifteen
REAL weighted digit joints per hand — every one of the thirty arm-digit
joints across the drop is in use (measured on Agent Venom: 26-43 vertices
per proximal joint, the palm itself 143) — and the builder's MAP folded
every one of them into `hand`, so the layout's synthesized finger chains
carried no mesh weights and the procedural idle curl moved empty bones:
the hands read mitten-still against rook's curled ones, one more piece of
the imported casts' stiffness read.

The mapping (`scripts/lib/su-digits.mjs`, spliced into
`scripts/su-native.mjs` after the MAP fold, before the facial catch-all):
where a side carries the full set, the five digit chains map onto the
layout's five finger chains — **the exporter's numbering is not
trusted**; the rule orders off the chains' own bind positions. The thumb
is the chain whose first joint sits nearest the palm (measured d1 .055
against .115-.123 for the four fingers, a 2x margin), the four long
chains order by their first joint's file-Z spread, palmar-most first:
index +.083, middle +.036, ring +.022, pinky -.014 — the measured family
pattern is identical to ~3 mm on Agent Venom and 1602 Spider-Man, both
sides (the Clown bind every healthy file shares to the millimetre, the
A-pose symmetric). The finger chain positions then bake from the source
digits' own bind positions through the same W loop as every mapped bone
(§4 step 3), the `_end` finger joints still synthesize at their hand
scale, and the builder's bind audit extended to the working map so the
finger chains are audited against their sources exactly like the limbs.

Guard: a side missing any joint of any chain keeps the fold — the mitt
stands, byte-compatible with the shipped behavior. The full 97-character
rebuild runs it as measured: **93 packs map** (186 sides), **4 keep the
mitt** — the reduced/chibi rigs whose digit chains are genuinely
incomplete (spidergwen2, spiderham, spidermanhomecoming, spidervenom),
the same rigs that synthesize their own upper-arm joint.

Verification (agent-venom, old fold vs the mapping, same audit recipe):

| check | fold (shipped) | mapped |
| --- | --- | --- |
| bind sanity, hand (median) | 10.7 cm | **6.5 cm** |
| finger-dominant vertices | 0 | **319 of 2400** |
| idle-curl moved vertices (left hand) | 0 | **162, max 7.54 cm, mean 1.11 cm** |
| hand-region edges >1.15x under the curl | 0 (nothing moves) | 6 of 1124, worst x1.21, mean x1.001 |
| body-pose stretch (arms-down/forward/swing) | x2.24 / x4.48 / x4.20 | identical |
| pack size | 319,015 B | 321,982 B |

The probe (`scripts/su-digits-probe.mjs`) curls the finger chains by
movement()'s own loose amounts through the page's trusted decode path;
the fold's zeros are the mitten-still read the owner felt, the mapped
numbers are rook-class articulation. The body poses' stretch numbers are
byte-identical — nothing outside the hands moved. The runtime is
untouched: movement() always posed the finger chains; the packs now
follow. The packs are deploy-time artifacts — production's bundle
carries the fold until the owner's next rebuild + deploy, and the
contract rides in `test/su-digits.test.mjs` (the ordering rule, the
r-side suffix, the numbering-not-trusted shuffle, the fold guard).
Suite 1348/1348 node (1343 baseline + 5).

## 14. The >4-influences question, measured closed (2026-12-29, task/su-twist-pelvis)

§12's stiffness candidates included the builder's top-4 weight cap and
the missing second skin channel (JOINTS_1): if the rips carried more than
four influences per vertex, the cap drops skin. `scripts/su-twist-probe.mjs`
walks every source dae's `vertex_weights` and measures it. The answer:
**no vertex in the drop carries more than four influences** — of 174,492
vertices across the 94 directory rips: 60,928 carry 1, 57,035 carry 2,
55,748 carry 3, 781 carry 4, **zero carry 5 or more**, total weight lost
to the cap 0.000 (worst single vertex 0.0000). The top-4 cap is a
mathematical no-op on this drop, and the renderer could not consume a
second channel anyway: three.js 0.180's GLTFLoader maps `JOINTS_0` alone
(`JOINTS_0: 'skinIndex'` is the whole remap table — a JOINTS_1 accessor
would be ignored, and the shader skinning budget is four influences per
vertex). The assumption dies on the data, not on the renderer: nothing to
retain, nothing to migrate, the cap stands as correct. The probe also
produced the twist survey §15 builds on (34,485 vertices touching a twist
bone, 21,342 twist-dominant) and the weighted-presence survey (the
forearms split elbow/twist on 98 of 100 sources; the upper arms carry
their whole skin on the twist on 56 of 100 — Arm1 named but
zero-weighted — both weighted on 41, twist bones absent on 3).

## 15. The twist chains join the skin — every twist driver moves real mesh (2026-12-29, task/su-twist-pelvis)

§12's folded-twist candidate, executed. The rips' Clown001 skins carry
four REAL weighted twist bones per body (L/R `Arm1_twist` mid-upper-arm,
L/R `Arm2_twist` mid-forearm) and the builder's MAP folded every one into
its limb bone, so the layout's own twist joints (`rig-layout.js`:
`upperarm_twist`, `lowerarm_twist`) shipped weightless — every twist
driver (the retarget path's ForeTwist transfer, `spider/bridge.js`;
shoes' `lowerleg_twist` skin; any future clip bank) moved empty bones on
the imported casts. `scripts/lib/su-twist.mjs` maps every twist bone the
skin actually WEIGHS onto its own layout joint (weighted presence, not
the name — the exporter names `Arm1` on 56 of 100 sources it weighs
nothing on); the joint then bakes its position from the source twist's
own bind (mid-arm, not the synthesized offset) and the bind audit covers
it like any mapped bone. Where no twist bone carries weights nothing maps
and the fold stands (spiderham's mitt arms, Little Venom's upper arms).

The rendering under the shipped procedural path is UNCHANGED, and that is
a proof, not a hope: the layout's twist joint is a rigid translation
child of its limb, so a vertex's skinning matrix is the same product
either way (`M_twist = M_limb` identically at bind and under any limb
rotation). Measured A/B (`scripts/su-twist-ab.mjs`, agent-venom,
1602-spider-man, spidergwen2, spidervenom, spiderham):

| check | fold (shipped) | mapped |
| --- | --- | --- |
| vertices on each layout twist joint | 0 | **162–276 per joint** |
| twist driver 45° on upperarm_twist_l | **0 vertices moved** | **162–276 moved, max 10.1–11.0 cm** |
| limb pose identity (upperarm_l 30°), worst per-vertex difference | — | **0.000 cm** (spidergwen2 0.014 cm — float reorder) |
| body-pose stretch (arms-down/forward/swing/crouch) | x2.24 / x4.48 / x4.20 / x49.49 | **identical worsts** |
| REAL movement() ground, edges >1.15x | 394 / 783 / 279 | **369 / 609 / 283** (the twist skin now deforms coherently inside its own joint) |
| pack size | +0.5–1.6 KiB per pack | — |

The stretch audit's worst-edge ratios are byte-identical across every
pose (the same numbers §13 recorded, so the harness reproduces the
digit session's baseline exactly), and the stretched-edge count DROPS on
the real ground pose — the mid-arm skin that used to tear across the
limb/twist weight boundary now follows one joint. The full 97-character
rebuild runs it: **97 of 97 built, 0 failed**, the bind audit exact on
every mapped twist. The runtime is untouched and the twist joints stay
procedurally at rest — what changes is that the imported casts' twist
skin now follows twist drivers, as it followed the source rig's own
twist bones. The packs are deploy-time artifacts — production carries
the fold until the owner's next rebuild + deploy. The contract rides in
`test/su-twist.test.mjs` (weighted presence decides, the twist-only
upper arm maps, the unweighted fold stands, spiderham maps nothing).
Suite 1364/1364 node (1357 baseline + 5 twist + 2 dance).

## 16. The dance rides the pack pelvis (2026-12-29, task/su-twist-pelvis)

§11's per-pack pelvis left one hardcoded `.923` standing: the dance's hip
height (`dance.js` `apply()`), so every imported cast danced 7–8% low
against its own gait (the 106-pack audit median .995, 3/106 within ±.03
of the rook constant). movement() now carries the measure on the rig
(`rig.pelvis`, finite-guarded — tables without one keep no field and the
.923 the moves were tuned on) and the dance reads it guarded at the one
place the constant stood; the moves' own deltas (the bow's dip, the
glide's sink) stay absolute metres, tuned against the default rig.
Contract in `test/dance-pelvis.test.mjs` on the synthetic layout rig the
retarget harness's fallback builds: a measured table dances at its own
height with the whole choreography riding the base exactly (the
same-clock hip delta against the default table is the full .072 at every
tick past the dance's own fade-in), an unmeasured table keeps .923 to the
byte. Rook-class and the crowd wire rigs stand where they always stood.

## 17. The import-vs-native diagnostics: the served packs predate the skin fixes (2026-12-29, task/import-diagnostics)

The external review's answer to the stiffness brief disagreed with our
ranking and named two cheap discriminating tests first: the per-joint
matrix (dominant weight × driven motion) and the reach histogram. Both now
exist as `scripts/import-diagnostics.mjs` — it loads any pack through the
runtime's own `person()`/`model()` path, rebuilds the shipped load-time
table (skeleton bones, IBM bind through `normalizeBind`, the pack's own
pelvisY/bulk), replays the shipped `movement()`/`dance()` states, and
measures the matrix, the reach, the blend bands and the density. Findings,
measured on the SERVED bytes (the thirty-eighth's packs, recovered
103/103 through the real handshake) against the current builder's output:

- **The motion replay is pack-independent.** Per-joint RMS angular speed
  and the reach distributions are near-identical across spider, gwen,
  agent-venom and spidervenom (lowerleg_r 11.06/10.9/10.9/11.1 rad/s;
  idle leg reach .92/.92/.92/.92) — the review's inference holds: with
  one canonical rig and one procedural motion source, the native-vs-import
  gap cannot live in the motion code; it lives in the skin/mesh response.
- **The served SU packs predate BOTH skin mappings.** The served
  agent-venom carries literally zero weight on every finger joint and
  every twist joint (measured totals, not just dominance: index_01 0.0,
  upperarm_twist 0.0), 22/88 weighted joints, 59.5% single-influence —
  the shipped fold. Rebuilt from the current builder: 54/88 weighted,
  twists and all ten finger chains carrying skin, 43.9%
  single-influence. §13's and §15's fixes have therefore never been seen
  by a player: **the packs are deploy-time artifacts and the deploy recipe
  (`npm run edge`) runs only the native-line builders — `su-native` is not
  in the chain.** Commit ancestry (which the twenty-fifth-record analysis
  used) does not apply to artifacts; the served bytes are the truth. The
  thirty-ninth deploy, staged over packs verified byte-equal to
  production, would not carry them either — the next deploy must run the
  SU 97 rebuild first.
- **No locked-straight pathology.** The reach histogram shows 0% frames
  ≥.98 on legs in every ground state and .93 p95 worst (the fall's
  overhead arm reaches expected) — the review's metre-target hypothesis
  is not confirmed on these states.
- **The blend bands.** Imports carry comparable-or-wider axial bands but
  far fewer mixing vertices than gwen (elbow mix: gwen 210, served
  agent-venom 91, spidervenom 30) — crisper transition zones on sparser
  fields. The twist mapping TIGHTENS the elbow band further (agent-venom
  .735 → .154) by moving the mid-arm skin onto the twist child; the
  visual consequence rides on §15's stretch audit (which improved) and
  the owner's eye.
- **A latent gap shared with the native reference:** the procedural path
  drives the finger `_02` joints (rms ~1.0–1.1 rad/s) while they carry no
  dominant weight on ANY pack — spider included. The curl reads through
  `_01`/`_03`; the mid-phalanx is rigid everywhere. Cheap to widen, low
  priority until the owner asks.
- **Reproduction caveat:** the probe's bulk copy reads undefined on gwen
  where the shipped loader measures .152 (the reconstructed band's p90
  half-width .5945 trips the <.4 guard). pelvisY reproduces exactly. The
  bulk divergence is unresolved in the probe (the shipped number stands);
  flagged for the stance line's next touch.
