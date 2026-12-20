# Models the people the visualiser puts on stage.
#   npm run models
# Each pose is drawn as a skeleton of rounded limbs, fused into one skin by a
# voxel remesh, smoothed and thinned out. What a point is wearing is stored as
# a number per point (0 skin, 1 top, 2 trousers, 3 shoes, 4 hair), so the app
# can dress each person differently. Metres, +Y up, facing +Z, 1.75 m tall.
import bpy, bmesh, base64, json, math, os, struct
from mathutils import Vector as V

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SKIN, TOP, LEGS, SHOES, HAIR = range(5)

def lerp(a, b, t): return a + (b - a) * t

class Figure:
    """Tapered ellipsoid chains: (point, half-width x, half-depth z)."""
    def __init__(self): self.chains = []
    def limb(self, part, *stops): self.chains.append((part, [(V(p), rx, rz) for p, rx, rz in stops]))

def figure(pose):
    f = Figure()
    sit = pose == "sit"
    up = 0.0 if not sit else -0.41          # the hips drop to a 0.45 m seat
    hip, chest, neck = 0.95 + up, 1.32 + up, 1.47 + up
    # Body: hips, waist, ribs, shoulders.
    f.limb(LEGS, ((0, hip - 0.04, 0), 0.155, 0.112), ((0, hip + 0.06, 0), 0.15, 0.105))
    f.limb(TOP, ((0, hip + 0.04, 0.0), 0.152, 0.112), ((0, hip + 0.16, 0.004), 0.138, 0.1), ((0, chest - 0.06, 0.008), 0.158, 0.114), ((0, chest + 0.04, 0.0), 0.165, 0.108), ((0, neck - 0.045, -0.008), 0.11, 0.075))
    for s in (-1, 1): f.limb(TOP, ((s * 0.06, neck - 0.04, -0.006), 0.062, 0.058), ((s * 0.175, chest + 0.075, -0.006), 0.06, 0.06))
    # Neck and head: skull, jaw, nose, ears.
    f.limb(SKIN, ((0, neck - 0.06, -0.012), 0.056, 0.056), ((0, neck + 0.07, 0.004), 0.052, 0.054))
    hy = neck + 0.17
    f.limb(SKIN, ((0, hy + 0.02, -0.006), 0.076, 0.094), ((0, hy - 0.03, 0.014), 0.066, 0.08), ((0, hy - 0.083, 0.036), 0.042, 0.044))
    f.limb(SKIN, ((0, hy + 0.012, 0.085), 0.009, 0.012), ((0, hy - 0.022, 0.1), 0.015, 0.016))
    for s in (-1, 1): f.limb(SKIN, ((s * 0.077, hy + 0.008, -0.002), 0.011, 0.018), ((s * 0.074, hy - 0.022, 0.0), 0.009, 0.013))
    f.limb(HAIR, ((0, hy + 0.045, -0.018), 0.083, 0.094), ((0, hy - 0.02, -0.048), 0.074, 0.062))
    # Arms: shoulder, elbow, wrist, hand.
    def arm(s, elbow, wrist, hand):
        sh = V((s * 0.19, chest + 0.065, -0.006))
        e, w, h = V(elbow), V(wrist), V(hand)
        f.limb(TOP, (sh, 0.058, 0.06), (sh.lerp(e, 0.55), 0.047, 0.05), (e, 0.041, 0.043), (e.lerp(w, 0.45), 0.042, 0.042), (e.lerp(w, 0.86), 0.034, 0.034))
        f.limb(SKIN, (e.lerp(w, 0.8), 0.027, 0.027), (w, 0.025, 0.025))
        f.limb(SKIN, (w, 0.026, 0.026), (w.lerp(h, 0.55), 0.03, 0.026), (h, 0.02, 0.02))
        side = V((0, 0, 1)) if abs((h - w).z) < 0.06 else V((s * -1, 0, 0))
        f.limb(SKIN, (w.lerp(h, 0.25), 0.014, 0.014), (w.lerp(h, 0.62) + side * 0.045, 0.011, 0.011))
    if pose == "arms":
        for s in (-1, 1): arm(s, (s * 0.34, 1.62, 0.03), (s * 0.38, 1.87, 0.05), (s * 0.385, 2.03, 0.05))
    elif sit:
        for s in (-1, 1): arm(s, (s * 0.245, chest - 0.2, 0.03), (s * 0.16, 0.6, 0.25), (s * 0.1, 0.59, 0.39))
    elif pose == "walk":
        arm(-1, (-0.245, 1.12, -0.13), (-0.235, 0.9, -0.1), (-0.215, 0.78, -0.02))
        arm(1, (0.245, 1.12, 0.08), (0.225, 0.95, 0.25), (0.2, 0.87, 0.36))
    else:
        arm(-1, (-0.262, 1.12, -0.02), (-0.272, 0.88, 0.06), (-0.262, 0.72, 0.085))
        arm(1, (0.258, 1.12, -0.03), (0.264, 0.88, 0.03), (0.252, 0.72, 0.06))
    # Legs: hip, knee, ankle, then the shoe along the way it points.
    def leg(s, knee, ankle, toe=(0, 0, 1), lift=0.0):
        h, k, a, t = V((s * 0.083, hip - 0.05, 0)), V(knee), V(ankle), V(toe).normalized()
        f.limb(LEGS, (h, 0.084, 0.092), (h.lerp(k, 0.45), 0.076, 0.08), (k, 0.056, 0.061), (k.lerp(a, 0.35), 0.056, 0.063), (k.lerp(a, 0.95), 0.047, 0.052))
        base = a + V((0, -0.05, 0))
        f.limb(SHOES, (a + V((0, -0.015, 0)), 0.039, 0.044), (base - t * 0.035, 0.037, 0.037))
        f.limb(SHOES, (base - t * 0.045 + V((0, -0.005, 0)), 0.036, 0.036), (base + t * 0.07, 0.043, 0.035), (base + t * 0.155 + V((0, -0.008, 0)), 0.036, 0.026))
    if sit:
        for s in (-1, 1): leg(s, (s * 0.12, 0.49, 0.43), (s * 0.12, 0.09, 0.41))
    elif pose == "walk":
        leg(-1, (-0.09, 0.51, 0.17), (-0.085, 0.1, 0.25), (0, 0.12, 1))
        leg(1, (0.09, 0.5, 0.0), (0.085, 0.16, -0.27), (0, -0.4, 1))
    else:
        leg(-1, (-0.105, 0.51, 0.015), (-0.12, 0.09, -0.01), (-0.18, 0, 1))
        leg(1, (0.1, 0.51, 0.03), (0.125, 0.09, 0.02), (0.3, 0, 1))
    return f

def balls(f, step=0.011):
    for part, stops in f.chains:
        for (a, ax, az), (b, bx, bz) in zip(stops, stops[1:]):
            n = max(1, int((b - a).length / step))
            for i in range(n + 1):
                t = i / n; s = t * t * (3 - 2 * t)
                yield part, a.lerp(b, t), lerp(ax, bx, s), lerp(az, bz, s), (b - a)

def build(pose, faces):
    f = figure(pose); bm = bmesh.new(); dots = list(balls(f))
    for _, p, rx, rz, _ in dots:
        made = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)["verts"]
        ry = min(rx, rz)
        for v in made: v.co = V((v.co.x * rx, v.co.y * ry, v.co.z * rz)) + p
    mesh = bpy.data.meshes.new(pose); bm.to_mesh(mesh); bm.free()
    o = bpy.data.objects.new(pose, mesh); bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    def mod(kind, **kw):
        m = o.modifiers.new(kind, kind)
        for k, v in kw.items(): setattr(m, k, v)
        bpy.ops.object.modifier_apply(modifier=m.name)
    mod("REMESH", mode="VOXEL", voxel_size=0.0075)
    mod("SMOOTH", factor=0.5, iterations=5)
    # Folds and creases in the clothes.
    def part_at(p):
        best, what = 1e9, 0
        for part, c, rx, rz, _ in dots:
            d = p - c; r = min(rx, rz)
            q = math.sqrt((d.x / rx) ** 2 + (d.y / r) ** 2 + (d.z / rz) ** 2)
            q = (q - 1) * r
            if q < best: best, what = q, part
        return what
    from mathutils import noise
    me = o.data
    tree_parts = [part_at(v.co) for v in me.vertices]
    for v, part in zip(me.vertices, tree_parts):
        if part in (TOP, LEGS):
            n = noise.noise(V((v.co.x * 9, v.co.y * 17 + v.co.x * 7, v.co.z * 9))) + 0.5 * noise.noise(v.co * 31)
            v.co += v.normal * (0.0045 * n + 0.003)
        elif part == HAIR: v.co += v.normal * (0.003 + 0.003 * noise.noise(V((v.co.x * 60, v.co.y * 22, v.co.z * 60))))
    mod("DECIMATE", ratio=min(1, faces / max(1, len(me.polygons) * 2)))
    me = o.data
    low = min(v.co.y for v in me.vertices)
    out = {"p": [], "n": [], "w": [], "i": []}
    for v in me.vertices:
        part = part_at(v.co); out["w"].append(part)
        out["p"] += [v.co.x, v.co.y - low, v.co.z]; out["n"] += list(v.normal)
    me.calc_loop_triangles()
    for t in me.loop_triangles: out["i"] += list(t.vertices)
    for p in me.polygons: p.use_smooth = True
    colours = [(.6, .4, .3, 1), (.15, .2, .35, 1), (.05, .05, .07, 1), (.02, .02, .02, 1), (.08, .04, .02, 1)]
    layer = me.color_attributes.new("wear", "FLOAT_COLOR", "POINT")
    for i, w in enumerate(out["w"]): layer.data[i].color = colours[w]
    o.select_set(False)
    return o, out

bpy.ops.wm.read_factory_settings(use_empty=True)
packed = {}
for i, pose in enumerate(("stand", "arms", "sit", "walk")):
    o, d = build(pose, 7000); o.location.x = i * 1.1
    pos = struct.pack(f"<{len(d['p'])}h", *[max(-32767, min(32767, round(x / 2.5 * 32767))) for x in d["p"]])
    nor = struct.pack(f"<{len(d['n'])}b", *[max(-127, min(127, round(x * 127))) for x in d["n"]])
    idx = struct.pack(f"<{len(d['i'])}H", *d["i"])
    packed[pose] = {k: base64.b64encode(b).decode() for k, b in (("position", pos), ("normal", nor), ("wear", bytes(d["w"])), ("index", idx))}
    print("PERSON", pose, len(d["w"]), "points", len(d["i"]) // 3, "triangles", "height", round(max(d["p"][1::3]), 3))
with open(os.path.join(ROOT, "js/visualizer/people-meshes.js"), "w") as out:
    out.write("// Made by scripts/blender/build-people.py (npm run models): don't edit.\n// Positions are 16-bit (x 2.5 m), normals 8-bit; wear: 0 skin, 1 top, 2 trousers, 3 shoes, 4 hair.\nexport const PEOPLE_MESHES = " + json.dumps(packed) + ";\n")
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "assets/blender/people.blend"))
