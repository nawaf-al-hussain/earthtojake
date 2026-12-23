# Bake game-skeleton skin weights for the Alex Ross rip with Blender's
# bone-heat solver - the quality class the shipped inverse-cube weights
# can't reach (measured: 9-13x edge stretch at weight boundaries vs gwen's
# authored 1.0-1.6x; scripts/native-stretch-audit.mjs).
#
# Recipe: load the builder's fit dump (out/people/alexross-fit.json - the
# game's own 88-joint skeleton fitted to this mesh in RAW obj space), build
# a matching armature, import the untransformed obj, parent with automatic
# weights (the bone-heat equation - the same solver class a rigger gets
# from Blender's 'with automatic weights', and effectively what Mixamo's
# cloud rigger produces for a static mesh), and export per-source-vertex
# weights for the builder to consume.
#
#   blender -b -P scripts/alexross-blender-weights.py
#
# Output: extracted/alexross/weights-blender.json (committed - the builder
# consumes it so clean clones never fall back to the geometric weights)
#   {order: [88 joint names], weights: [[[bone, w] x<=4] x 1159 vertices]}
# Vertices the heat solver leaves empty (island seams) get a geometric
# nearest-segment backstop so the builder never falls back for them.
import bpy, json, math, os, sys
from mathutils import Vector

REPO = os.environ.get('ALEXROSS_REPO', os.getcwd())
FIT = os.path.join(REPO, 'out/people/alexross-fit.json')
OBJ = os.path.join(REPO, 'extracted/alexross/Alex Ross Spider Man.obj')
OUT = os.path.join(REPO, 'extracted/alexross/weights-blender.json')

fit = json.load(open(FIT))
order, tree, joints = fit['order'], fit['tree'], fit['joints']
src_verts = fit['vertices']  # raw obj vertex positions, obj 'v' line order
print(f'fit: {len(order)} joints, {len(src_verts)} source vertices')

# Facial and finger joints stay OUT of the bake armature: this suit is a
# mask face and mitten hands - one rigid volume each. Bones the heat solver
# never sees cannot steal their vertices, so the whole mask follows the
# head and the whole mitt follows the hand (the geometric weights did the
# same; their slots never listed a finger or a face bone). Leaf tails below
# extend across their excluded descendants so hand/head volumes still
# cover the fingertips and the skull.
EXCLUDE_FIRST = {'jaw','eye','eyelid','eyebrow','thumb','index','middle','ring','pinky'}
def excluded(name):
    return name.split('_')[0] in EXCLUDE_FIRST

# --- clean scene ---
bpy.ops.wm.read_factory_settings(use_empty=True)

# --- import the obj (raw space - the armature below is built in raw space) ---
bpy.ops.wm.obj_import(filepath=OBJ)
mesh_objs = [o for o in bpy.context.selected_objects if o.type == 'MESH']
if not mesh_objs:
    sys.exit('obj import produced no mesh object')
if len(mesh_objs) > 1:
    # the importer split by material: join so the heat solve sees one surface
    bpy.ops.object.select_all(action='DESELECT')
    for o in mesh_objs: o.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objs[0]
    bpy.ops.object.join()
obj = bpy.context.view_layer.objects.active
# the importer keeps obj-space vertex data but carries its Y-up->Z-up
# conversion on the object matrix - reset the matrix so the mesh sits in
# raw obj coords both in data AND in world, exactly where the armature
# below is built (transform_apply would instead bake the rotation INTO the
# vertex data, breaking the source-vertex position match)
obj.matrix_world = __import__('mathutils').Matrix.Identity(4)
print(f'obj: {obj.name}, {len(obj.data.vertices)} vertices, matrix reset')

# --- map blender vertices -> obj source indices by position ---
# pass 1: rounded-key match; pass 2: nearest source vertex within 1e-3
# (the obj importer re-writes coordinates with float noise)
src_arr = [Vector(v) for v in src_verts]
src_lookup = {}
for i, v in enumerate(src_verts):
    src_lookup[(round(v[0], 4), round(v[1], 4), round(v[2], 4))] = i
vert2src = []
miss = 0
for v in obj.data.vertices:
    co = v.co
    key = (round(co.x, 4), round(co.y, 4), round(co.z, 4))
    idx = src_lookup.get(key)
    if idx is None:
        best, bd = None, 1e9
        for j, sv in enumerate(src_arr):
            d = (sv - co).length_squared
            if d < bd: best, bd = j, d
        if bd < 1e-6:  # (1e-3)^2
            idx = best
        else:
            miss += 1
            idx = 0
    vert2src.append(idx)
print(f'position-matched {len(vert2src)-miss}/{len(vert2src)} blender verts to obj indices ({miss} missed)')

# --- build the armature mirroring the game skeleton (raw obj space) ---
children = {}
for n in order:
    p = tree[n][0]
    if p: children.setdefault(p, []).append(n)

def descendants(name):
    out = []
    for k in children.get(name, []):
        out.append(k)
        out.extend(descendants(k))
    return out

arm_data = bpy.data.armatures.new('rig')
arm_obj = bpy.data.objects.new('rig', arm_data)
bpy.context.collection.objects.link(arm_obj)
bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.mode_set(mode='EDIT')

def seg_dir(name):
    p = tree[name][0]
    if not p: return Vector((0, 1, 0))
    d = Vector(joints[name]) - Vector(joints[p])
    return d.normalized() if d.length > 1e-6 else Vector((0, 1, 0))

edit = arm_data.edit_bones
bones = {}
for name in order:
    if excluded(name): continue
    eb = edit.new(name)
    eb.head = Vector(joints[name])
    kids = [k for k in children.get(name, []) if not excluded(k)]
    if kids:
        # tail along the segment to the FIRST kept child in the tree order
        eb.tail = Vector(joints[kids[0]])
        if (Vector(joints[kids[0]]) - eb.head).length < 1e-5:
            eb.tail = eb.head + seg_dir(name) * 0.02
    else:
        # leaf: cover the excluded descendants (fingertips, skull top)
        reach = max([Vector(joints[d]).length for d in descendants(name)
                     if d in joints] + [0.0])
        dmax = 0.0
        for d in descendants(name):
            if d in joints:
                dmax = max(dmax, (Vector(joints[d]) - eb.head).length)
        eb.tail = eb.head + seg_dir(name) * max(dmax * 0.9, 0.02)
    bones[name] = eb
for name in order:
    if excluded(name): continue
    p = tree[name][0]
    if p and p in bones:
        eb = bones[name]
        parent_eb = bones[p]
        eb.parent = parent_eb
        # connect only when this bone continues the parent's line (single chain)
        eb.use_connect = (len(children[p]) == 1 and
                          (parent_eb.tail - eb.head).length < 1e-5)
bpy.ops.object.mode_set(mode='OBJECT')
print(f'armature: {len(arm_data.bones)} bones (of {len(order)} joints, face/fingers excluded)')

# --- parent with automatic weights (bone heat) ---
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
arm_obj.select_set(True)
bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('parented with automatic weights (bone heat)')

# --- read vertex groups back into per-source-vertex weights ---
group_of = {vg.index: vg.name for vg in obj.vertex_groups}  # not used; names direct
per_blender = []
empty = 0
for v in obj.data.vertices:
    ws = []
    for g in v.groups:
        name = obj.vertex_groups[g.group].name
        if g.weight > 1e-4 and name in joints and not excluded(name):
            ws.append((name, g.weight))
    ws.sort(key=lambda t: -t[1])
    if not ws: empty += 1
    per_blender.append(ws)
print(f'heat weights: {len(per_blender)-empty} weighted, {empty} empty verts')

# --- smooth the weight field over the surface (the rigger's 'smooth
# weights'): heat on a 1159-vertex mesh ramps too abruptly across pivots -
# two verts at the knee carry the whole gradient, so a 1-rad bend tears.
# Three passes of 50% ring-averaging spread each joint's gradient over
# every vertex the surface offers, which is where authored skins (gwen's
# Biped conversion) get their smoothness. Implemented manually over the
# mesh edge graph: deterministic, islands stay islands (smoothing walks
# edges only), no operator-context quirks in background mode.
adj = {}
for e in obj.data.edges:
    a, b = e.vertices
    adj.setdefault(a, []).append(b)
    adj.setdefault(b, []).append(a)
def smooth_field(field, factor=.5, repeat=3):
    for _ in range(repeat):
        nxt = []
        for vi, ws in enumerate(field):
            nb = adj.get(vi, [])
            if not ws or not nb:
                nxt.append(ws); continue
            d = {}
            for name, w in ws:
                d[name] = d.get(name, 0.0) + (1 - factor) * w
            share = factor / len(nb)
            for nvi in nb:
                for name, w in field[nvi]:
                    d[name] = d.get(name, 0.0) + share * w
            sm = [(n, w) for n, w in d.items() if w > 1e-5]
            s = sum(w for _, w in sm) or 1.0
            nxt.append([(n, w / s) for n, w in sm])
        field = nxt
    return field
per_blender = smooth_field(per_blender)
print('weight field smoothed: 3x50% ring average over the edge graph')

# geometric backstop for empty verts: 4 nearest bone segments, inverse-square
if empty:
    segs = []
    for name in order:
        if excluded(name): continue
        p = tree[name][0]
        if not p:
            A = Vector(joints[name]); B = A + seg_dir(name) * 0.05
        else:
            A = Vector(joints[p]); B = Vector(joints[name])
        segs.append((name, A, B))
    def seg_dist(p, A, B):
        ab = B - A; t = max(0.0, min(1.0, (p - A).dot(ab) / max(ab.length_squared, 1e-12)))
        return (p - (A + ab * t)).length
    for vi, ws in enumerate(per_blender):
        if ws: continue
        # which blender vertex is this? re-walk the map
        pass
    # rebuild properly: iterate blender verts again
    for vi, v in enumerate(obj.data.vertices):
        if per_blender[vi]: continue
        p = v.co
        ds = sorted(((seg_dist(p, A, B), name) for name, A, B in segs))[:4]
        inv = [(1.0 / (d + 0.02) ** 2, name) for d, name in ds]
        s = sum(w for w, _ in inv)
        per_blender[vi] = [(name, w / s) for w, name in inv]
    print(f'backstopped {empty} empty verts with geometric weights')

# --- assemble per-SOURCE-vertex weights: blender verts sharing a source
# vertex (uv splits) contribute their weights; average them ---
acc = {}
for vi, ws in enumerate(per_blender):
    si = vert2src[vi]
    a = acc.setdefault(si, [])
    a.append(ws)
out_weights = []
fallback = 0
for i in range(len(src_verts)):
    wslist = acc.get(i)
    if not wslist or all(not w for w in wslist):
        out_weights.append([])
        fallback += 1
        continue
    merged = {}
    for ws in wslist:
        s = sum(w for _, w in ws) or 1.0
        for name, w in ws:
            merged[name] = merged.get(name, 0.0) + w / s / len(wslist)
    top = sorted(merged.items(), key=lambda t: -t[1])[:4]
    s = sum(w for _, w in top) or 1.0
    out_weights.append([[name, w / s] for name, w in top])
print(f'per-source weights: {len(src_verts)-fallback} direct, {fallback} empty (copied from coincident neighbours)')

# empty entries are coincident-position duplicates the importer merged:
# copy the nearest weighted source vertex's weights (distance ~0 => the
# same physical point on the welded seam)
src_vectors = [Vector(v) for v in src_verts]
for i in range(len(src_verts)):
    if out_weights[i]: continue
    best, bd = None, 1e9
    for j, sv in enumerate(src_vectors):
        if not out_weights[j]: continue
        d = (sv - src_vectors[i]).length_squared
        if d < bd: best, bd = j, d
    if best is not None and bd < 1e-8:
        out_weights[i] = [list(w) for w in out_weights[best]]
leftover = sum(1 for w in out_weights if not w)
print(f'after coincidence copy: {len(src_verts)-leftover} weighted, {leftover} still empty')

# --- geometric soft caps: the heat solver spreads crease verts across
# overlapping volumes (hip vs upperlegs at the crotch, neck vs head at the
# collar, arms up into the traps). The game's poses bend legs while the
# pelvis holds and rotate the head while the neck follows - verts whose
# weights straddle those volumes tear (11x crouch edges before this pass).
# A HARD partition made it worse (sharper boundaries tear harder), so this
# is the rigger's soft version: the minority family's weights are CAPPED
# (dominance without severing the gradient), then renormalized.
marks = fit.get('landmarks')
if marks:
    cy, ny, sy = marks['crotchY'], marks['neckY'], marks['shoulderY']
    LEG_FIRST = {'upperleg','lowerleg','foot','ball'}
    TORSO_FIRST = {'hip','spine','neck'}
    ARM_FIRST = {'shoulder','upperarm','lowerarm','hand'}
    def cap(ws, firsts, capv):
        changed = False
        out = []
        for name, w in ws:
            if name.split('_')[0] in firsts and w > capv:
                w = capv; changed = True
            out.append((name, w))
        return out, changed
    # pivot bands: verts close to a major joint must be DOMINATED by one
    pivots = []
    for side in ('l','r'):
        pivots += [('lowerleg_'+side, {'upperleg'}, 0.06, 0.15, 0.12, 0.30),
                   ('upperleg_'+side, {'hip','spine'}, 0.06, 0.15, 0.12, 0.30),
                   ('lowerarm_'+side, {'upperarm'}, 0.05, 0.15, 0.10, 0.30),
                   ('hand_'+side, {'lowerarm'}, 0.05, 0.15, 0.10, 0.30),
                   ('foot_'+side, {'lowerleg'}, 0.05, 0.12, 0.10, 0.25)]
    def families(name):
        return (TORSO_FIRST | ARM_FIRST) if name.split('_')[0] in TORSO_FIRST | ARM_FIRST else LEG_FIRST
    n_rigid = n_pivot = 0
    for i, ws in enumerate(out_weights):
        if not ws: continue
        p = Vector(src_verts[i])
        y = p.y  # raw obj space is Y-up
        # rigid zones: mask face, mittens, feet - near-zero minority bleed
        first = ws[0][0].split('_')[0]
        if y > ny + 0.01:
            ws, ch = cap(ws, {'neck','spine','hip'} | ARM_FIRST, 0.05)
            if ch: n_rigid += 1
        elif first in ('foot','ball'):
            ws, ch = cap(ws, {'lowerleg','upperleg','hip','spine'}, 0.05)
            if ch: n_rigid += 1
        elif first == 'hand':
            ws, ch = cap(ws, {'lowerarm','upperarm','shoulder','hip','spine'}, 0.10)
            if ch: n_rigid += 1
        # pivot bands
        for jname, minority, r1, c1, r2, c2 in pivots:
            d = (p - Vector(joints[jname])).length
            if d < r1:
                ws, ch = cap(ws, minority, c1)
                if ch: n_pivot += 1
            elif d < r2:
                ws, ch = cap(ws, minority, c2)
                if ch: n_pivot += 1
        out_weights[i] = [[name, w] for name, w in ws]
    for ws in out_weights:
        if ws:
            s = sum(w for _, w in ws)
            for k in range(len(ws)): ws[k][1] = ws[k][1] / s
    print(f'soft caps: {n_rigid} rigid-zone, {n_pivot} pivot-band verts rebalanced')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({'order': order, 'weights': out_weights}, open(OUT, 'w'))
print('wrote', OUT)
