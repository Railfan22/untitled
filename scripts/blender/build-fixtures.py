"""
The visualiser's fixture models, built in Blender from the real lights'
measurements and product photos. Run:

  npm run models        (or: Blender --background --factory-startup --python scripts/blender/build-fixtures.py)

Writes assets/blender/fixtures.blend (to open and look at) and
js/visualizer/fixture-meshes.js (what the visualiser loads).

Metres, in the visualiser's own axes: +Y up, the light shines along +Z.
Each light is three objects:
  <light>.yoke  turns round the vertical: origin where it bolts to the clamp
  <light>.head  tilts: origin at the pivot, `drop` below the yoke's origin
  <light>.lens  on the head: the part that glows
Material names are looked up in js/visualizer/models.js.
"""
import bpy, bmesh, base64, json, math, os, sys, tempfile
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
bpy.ops.wm.read_factory_settings(use_empty=True)
TAU = math.tau
COLOURS = {"body": (.018, .019, .022), "dark": (.004, .004, .005), "trim": (.03, .032, .038), "metal": (.35, .36, .38),
           "lens": (.7, .75, .8), "face": (.01, .01, .012), "screen": (.05, .2, .6), "blue": (.01, .08, .5), "white": (.7, .7, .7), "print": (.5, .5, .5)}


def material(name):
    m = bpy.data.materials.get(name)
    if not m:
        m = bpy.data.materials.new(name)
        m.diffuse_color = (*COLOURS[name], 1)
        m.use_nodes = True
        b = m.node_tree.nodes.get("Principled BSDF")
        b.inputs["Base Color"].default_value = (*COLOURS[name], 1)
        b.inputs["Roughness"].default_value = .3 if name in ("metal", "lens") else .55
        b.inputs["Metallic"].default_value = .9 if name == "metal" else 0
    return m


class Part:
    """Collects shapes, then becomes one object."""
    def __init__(self): self.bits = []

    def add(self, bm, mat, at=(0, 0, 0), rot=(0, 0, 0)):
        m = Matrix.Translation(at) @ Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        self.bits.append((bm, mat))
        return self

    def build(self, name, props=None, smooth=35):
        mats, bm = [], bmesh.new()
        for bit, mat in self.bits:
            if mat not in mats: mats.append(mat)
            for f in bit.faces: f.material_index = mats.index(mat)
            me = bpy.data.meshes.new("tmp"); bit.to_mesh(me); bit.free(); bm.from_mesh(me); bpy.data.meshes.remove(me)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        for mat in mats: me.materials.append(material(mat))
        for p in me.polygons: p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(smooth))
        o = bpy.data.objects.new(name, me)
        for k, v in (props or {}).items(): o[k] = v
        bpy.context.collection.objects.link(o)
        return o


def box(w, h, d, bevel=.002, segments=2):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((w, h, d, 1)), verts=bm.verts)
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, w / 2.1, h / 2.1, d / 2.1), segments=segments, affect="EDGES", profile=.5)
    return bm


def prism(points, depth, bevel=.004):
    """A side profile [(z, y)…] with a width along x, bevelled."""
    bm = bmesh.new()
    a = [bm.verts.new((-depth / 2, y, z)) for z, y in points]; b = [bm.verts.new((depth / 2, y, z)) for z, y in points]
    bm.faces.new(a); bm.faces.new(reversed(b)); n = len(points)
    for i in range(n): bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=3, affect="EDGES", profile=.5)
    return bm


def lathe(points, segments=48, start=0, sweep=TAU):
    """Turns [(radius, z)…] round the Z axis."""
    bm = bmesh.new(); full = sweep >= TAU - 1e-6; n = segments if full else segments + 1
    rings = []
    for r, z in points:
        if r < 1e-6: rings.append([bm.verts.new((0, 0, z))] * n)
        else: rings.append([bm.verts.new((r * math.cos(start + sweep * i / segments), r * math.sin(start + sweep * i / segments), z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % n
            vs = list(dict.fromkeys((a[i], a[j], b[j], b[i])))
            if len(vs) > 2: bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def solid(points, segments=48, **k):
    """A closed turned shape: the last point joins the first."""
    return lathe(points + [points[0]], segments, **k)


def rod(r, length, segments=16, bevel=.001):
    h = length / 2
    return lathe([(0, -h), (r - bevel, -h), (r, -h + bevel), (r, h - bevel), (r - bevel, h), (0, h)], segments)


X, Y = (0, math.pi / 2, 0), (math.pi / 2, 0, 0)  # rods run along z: turn them along x / y


def yoke(width, height, strip, thick=.004, corner=.03, foot=None, foot_h=.05):
    """A bent flat-bar yoke: top at y = 0, pivots at y = -height, `width` inside."""
    half = width / 2 + thick / 2; path = [(-half, -height - (foot or strip) / 2)]
    path += [(-half, -height + (foot or strip) / 2), (-half, -height + (foot or strip) / 2 + foot_h), (-half, -corner)]
    path += [(-half + corner - corner * math.cos(a), -corner + corner * math.sin(a)) for a in [math.pi / 2 * i / 7 for i in range(1, 8)]]
    path += [(-x, y) for x, y in reversed(path)]
    bm = bmesh.new(); rows = []
    for i, (x, y) in enumerate(path):
        p, q = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        t = Vector((q[0] - p[0], q[1] - p[1])).normalized(); n = Vector((-t.y, t.x)) * thick / 2
        w = (foot if foot and (i < 2 or i > len(path) - 3) else strip) / 2
        rows.append([bm.verts.new((x + n.x, y + n.y - thick / 2, -w)), bm.verts.new((x + n.x, y + n.y - thick / 2, w)), bm.verts.new((x - n.x, y - n.y - thick / 2, w)), bm.verts.new((x - n.x, y - n.y - thick / 2, -w))])
    for a, b in zip(rows, rows[1:]):
        for i in range(4): bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]))
    bm.faces.new(rows[0]); bm.faces.new(reversed(rows[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def bolt_and_holes(p, strip):
    p.add(rod(.011, .006, 6), "metal", (0, -.008, 0), Y)
    for s in (-1, 1): p.add(rod(.006, .0012, 14, .0002), "dark", (s * .04, .0004, 0), Y)


def wing_knob(p, side, x, y, size=1):
    """The T-shaped locking knob on a yoke's pivot."""
    p.add(rod(.017 * size, .016 * size, 20), "dark", (side * (x + .008 * size), y, 0), X)
    p.add(rod(.009 * size, .02 * size, 14), "metal", (side * (x + .02 * size), y, 0), X)
    p.add(box(.018 * size, .02 * size, .058 * size, .007 * size, 3), "dark", (side * (x + .033 * size), y, 0), (side * .5, 0, 0))


def connector(p, at, r, colour="dark"):
    p.add(solid([(r, 0), (r, .004), (r * .72, .005), (r * .72, .001)], 18), "metal" if colour == "dark" else colour, at, (math.pi, 0, 0))
    p.add(rod(r * .72, .003, 16), "dark", at)


def dome(r, bulge, segments=40, rings=7):
    """A glass lens bulging along +Z."""
    return lathe([(0, bulge)] + [(r * i / rings, bulge * (1 - (i / rings) ** 2)) for i in range(1, rings + 1)], segments)


# ---------------------------------------------------- Showtec Compact Par 18 Q4
# 313 high x 300 wide x 131 mm deep. 18 lenses (12 round 6) behind a glass,
# a die-cast drum ribbed all round, flat-bar bracket with T knobs.
def led_par(name, R, lenses, lens_r, depth=.131, knob=1.0, fins=54):
    k = R / .118; head, lens, y = Part(), Part(), Part()
    front, back = depth * .52, -depth * .48
    core = R * .9
    head.add(lathe([(0, back), (core * .97, back), (core, back + .004), (core, front - .04 * k)], 64), "dark")
    for i in range(fins):  # cooling ribs, front to back
        a = TAU * (i + .5) / fins
        head.add(box(R * .105, TAU * R / fins * .42, depth - .045 * k, .0012, 1), "body", (math.cos(a) * R * .925, math.sin(a) * R * .925, (front - .042 * k + back) / 2), (0, 0, a))
    # The front ring: a band, a step, then a bevel in to the glass.
    head.add(solid([(R * .86, front - .044 * k), (R * .985, front - .044 * k), (R, front - .04 * k), (R, front - .006 * k), (R * .985, front - .001), (R * .95, front), (R * .845, front - .002), (R * .83, front - .006 * k), (R * .83, front - .02 * k)], 64), "body")
    for i in range(4): head.add(rod(.003, .002, 10, .0004), "metal", (math.cos(TAU * i / 4 + .78) * R * .9, math.sin(TAU * i / 4 + .78) * R * .9, front), (0, 0, 0))
    plate = front - .017 * k
    head.add(lathe([(R * .84, plate), (0, plate)], 48), "face")
    for r, n, turn in lenses:
        for i in range(n):
            a = TAU * i / n + turn; at = (math.cos(a) * r * R, math.sin(a) * r * R, plate)
            # A clear cone (the collimator) in a thin holder, with a flat-domed top.
            head.add(solid([(lens_r, 0), (lens_r * 1.07, 0), (lens_r * 1.07, .008 * k), (lens_r, .008 * k)], 18), "dark", at)
            lens.add(lathe([(0, .0105 * k), (lens_r * .5, .0102 * k), (lens_r * .9, .009 * k), (lens_r, .0075 * k), (lens_r * .98, .002 * k)], 18), "lens", at)
    # The back: a flat plate with a display, four buttons and the sockets.
    b = back - .001
    head.add(solid([(0.0001, b), (R * .93, b), (R * .95, b + .003), (0.0001, b + .003)], 48), "body")
    head.add(box(.052 * k, .026 * k, .003, .001), "dark", (0, R * .5, b)); head.add(box(.04 * k, .017 * k, .0015, 0), "screen", (0, R * .5, b - .0016))
    for i in range(4): head.add(rod(.0035, .003, 10, .0005), "trim", ((i - 1.5) * .014 * k, R * .32, b))
    for i, (r, c) in enumerate([(.0115, "dark")] * 4 + [(.013, "blue"), (.013, "white")]): connector(head, ((i - 2.5) * .03 * k, 0, b), r * k, c)
    head.add(box(R * .7, .012 * k, .0012, 0), "print", (0, -R * .62, b - .0003))
    for s in (-1, 1): head.add(rod(.016 * k, .014, 20), "dark", (s * (R + .003), 0, 0), X)

    drop, width = .195 * k, 2 * R + .012
    y.add(yoke(width, drop, .036 * k, .004, .022 * k, .05 * k, .03 * k), "body"); bolt_and_holes(y, .036)
    for s in (-1, 1): wing_knob(y, s, width / 2 + .004, -drop, .8 * k * knob)
    head.build(name + ".head"); lens.build(name + ".lens")
    y.build(name + ".yoke", {"drop": drop, "lensRadius": R * .78, "lensZ": front + .001, "doors": R * .95})


led_par("par18", .118, [(.655, 12, .13), (.335, 6, .26)], .0165)
led_par("par12", .1, [(.62, 9, 0), (.25, 3, .5)], .0165, .12, fins=46)
led_par("par7", .085, [(.52, 6, 0), (0, 1, 0)], .0175, .11, fins=40)


# ----------------------------------------------- Showtec Performer 1500 Fresnel
# 450 x 322 x 370 mm: a smooth drum with vents round the back, the control box
# slung underneath, a loop handle behind, a stepped lens and colour-frame clips.
def fresnel(name):
    head, lens, y = Part(), Part(), Part(); R = .121
    head.add(solid([(.0001, -.185), (.07, -.182), (.1, -.17), (.113, -.15), (R - .002, -.135), (R, -.13), (R, .155), (R - .004, .16), (.106, .162), (.1, .16), (.1, .15), (.0001, .15)], 64), "body")
    head.add(solid([(R + .0006, .052), (R + .0006, .0535), (R - .002, .0535), (R - .002, .052)], 64), "dark")
    for i in range(6):  # vent slots over the top
        z = -.125 + i * .0165
        head.add(solid([(R + .0025, z), (R + .0025, z + .0085), (R - .006, z + .0085), (R - .006, z)], 22, start=math.radians(28), sweep=math.radians(124)), "dark")
        head.add(solid([(R + .004, z + .009), (R + .004, z + .0155), (R - .004, z + .0155), (R - .004, z + .009)], 22, start=math.radians(26), sweep=math.radians(128)), "body")
    # Front ring and the colour-frame holder: three clips and a top latch.
    head.add(solid([(.104, .16), (.104, .178), (.1, .182), (.082, .182), (.0775, .178), (.0775, .16)], 56), "body")
    for a in (0, math.pi, -math.pi / 2):
        c, s = math.cos(a), math.sin(a)
        head.add(box(.016, .034, .026, .002), "body", (c * .1, s * .1, .192), (0, 0, a)); head.add(box(.024, .034, .004, .001), "body", (c * .094, s * .094, .205), (0, 0, a))
    head.add(box(.034, .03, .024, .003), "body", (0, .104, .19)); head.add(box(.02, .03, .005, .001), "trim", (0, .132, .188), (-.5, 0, 0)); head.add(rod(.004, .04, 10), "metal", (0, .116, .19), X)
    # Control box: raked at the back, ribbed at the front.
    head.add(prism([(-.1, -.085), (.135, -.085), (.135, -.222), (.128, -.23), (-.052, -.23), (-.06, -.224)], .17, .006), "body")
    for i in range(6): head.add(box(.15, .01, .006, .002), "body", (0, -.125 - i * .017, .137))
    for s in (-1, 1):
        x = s * .0865
        head.add(box(.003, .105, .17, .001), "trim", (s * .0855, -.166, .035)); head.add(box(.002, .026, .046, 0), "screen", (x + s * .0012, -.146, .02))
        for z in (-.016, .056):
            for yy in (-.136, -.158): head.add(rod(.005, .003, 12, .0006), "white", (x, yy, z), X)
        for z in (.008, .034): head.add(rod(.009, .016, 18), "dark", (x + s * .006, -.196, z), X)
        head.add(rod(.021, .012, 24, .002), "dark", (x + s * .005, -.15, .092), X); head.add(box(.012, .036, .007, .002), "dark", (x + s * .014, -.15, .092), (.6, 0, 0))
        head.add(rod(.026, .02, 28), "trim", (s * (R + .006), 0, 0), X)
        head.add(box(.012, .016, .17, .004, 3), "body", (s * .124, .012, -.125), (0, s * -.12, 0))  # the handle's sides
    head.add(box(.232, .018, .016, .006, 3), "body", (0, .012, -.208))
    head.add(box(.15, .05, .004, .001), "dark", (0, -.16, -.073), (-.3, 0, 0))
    head.add(solid([(.0045, -.003), (.011, -.003), (.011, .003), (.0045, .003)], 16), "metal", (0, R + .006, .085), (0, 0, 0))  # safety loop
    # The stepped lens: rings that each slope back, a plain bulge in the middle.
    steps, n = [(0, .012)], 9
    for i in range(1, 5): steps.append((.02 * i / 4, .012 - .006 * (i / 4) ** 2))
    for i in range(n):
        r0 = .02 + (.077 - .02) * i / n; r1 = .02 + (.077 - .02) * (i + 1) / n
        steps += [(r0 + .0004, .0115), (r1, .006)]
    lens.add(lathe(steps, 56), "lens", (0, 0, .163))
    drop, width = .264, .272
    y.add(yoke(width, drop, .05, .005, .045, .058, .02), "body"); bolt_and_holes(y, .05)
    for s in (-1, 1):
        y.add(rod(.02, .014, 24), "dark", (s * (width / 2 + .011), -drop, 0), X); y.add(box(.012, .02, .085, .006, 3), "dark", (s * (width / 2 + .022), -drop - .006, -.034), (-.18, 0, 0)); y.add(rod(.006, .03, 6), "metal", (s * (width / 2 + .016), -drop, 0), X)
    head.build(name + ".head"); lens.build(name + ".lens", smooth=20)
    y.build(name + ".yoke", {"drop": drop, "lensRadius": .077, "lensZ": .176, "doors": .098, "doorZ": .205})


fresnel("fresnel1500")


# --------------------------------------------------------------- Profiles
def clip_frame(p, z, half, hole, body="body"):
    """A square colour-frame holder with a round opening, and its side clips."""
    bm = bmesh.new(); n = 48; t = .004
    def ring(zz, inner): return [bm.verts.new((inner * math.cos(TAU * i / n), inner * math.sin(TAU * i / n), zz)) for i in range(n)]
    def square(zz):
        out = []
        for i in range(n):
            c, s = math.cos(TAU * i / n), math.sin(TAU * i / n); k = half / max(abs(c), abs(s)); k = min(k, half * 1.3); out.append(bm.verts.new((c * k, s * k, zz)))
        return out
    a, b, c, d = ring(-t / 2, hole), square(-t / 2), square(t / 2), ring(t / 2, hole)
    for u, v in ((a, b), (b, c), (c, d), (d, a)):
        for i in range(n): bm.faces.new((u[i], u[(i + 1) % n], v[(i + 1) % n], v[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    p.add(bm, body, (0, 0, z))
    for a in (0, math.pi / 2, math.pi, -math.pi / 2):
        co, si = math.cos(a), math.sin(a)
        p.add(box(.012, half * 1.05, .03, .002), body, (co * half, si * half, z + .004), (0, 0, a)); p.add(box(.02, half * .95, .004, .001), body, (co * (half - .006), si * (half - .006), z + .019), (0, 0, a))


def shutters(p, z, r, size=1):
    """Framing shutters: a wedge of steel through the gate with a rubber grip."""
    for i, a in enumerate((math.pi / 2, 0, -math.pi / 2, math.pi)):
        co, si = math.cos(a), math.sin(a); zz = z + (i % 2) * .008
        blade = prism([(-.034, 0), (.034, 0), (.012, .045 * size), (-.012, .045 * size)], .0018, 0)
        # prism: z = blade's width, y = outwards; turn it flat across the beam.
        bmesh.ops.transform(blade, matrix=Matrix.Rotation(math.pi / 2, 4, "Y"), verts=blade.verts)
        p.add(blade, "trim", (co * r, si * r, zz), (0, 0, a - math.pi / 2))
        p.add(box(.027 * size, .036 * size, .01, .004, 3), "dark", (co * (r + .058 * size), si * (r + .058 * size), zz), (0, 0, a - math.pi / 2))


def ribs(p, r, z0, z1, n, spread=.5, deep=.004, mat="body"):
    for i in range(n):
        a = TAU * i / n; p.add(box(deep * 2, TAU * r / n * spread, z1 - z0, .001, 1), mat, (math.cos(a) * r, math.sin(a) * r, (z0 + z1) / 2), (0, 0, a))


# Chauvet EVE E-50Z: 480 x 157 x 381 mm, ribbed all along.
def eve(name):
    head, lens, y = Part(), Part(), Part()
    head.add(solid([(.0001, -.2), (.05, -.2), (.062, -.19), (.066, -.18), (.066, -.035), (.06, -.03), (.0001, -.03)], 48), "body")
    ribs(head, .066, -.178, -.04, 30)
    head.add(solid([(.058, -.034), (.074, -.034), (.076, -.03), (.076, .016), (.072, .02), (.058, .02)], 48), "body")   # gate
    shutters(head, -.012, .07)
    head.add(solid([(.06, .018), (.066, .018), (.066, .245), (.0605, .25), (.058, .245), (.058, .018)], 48), "body")
    ribs(head, .066, .028, .236, 34, .42, .0035)
    for z in (.075, .205): head.add(rod(.0075, .022, 14), "dark", (0, .077, z), Y); head.add(rod(.011, .012, 12), "dark", (0, .089, z), Y)   # zoom and focus knobs
    head.add(box(.02, .004, .18, .001), "dark", (0, .0695, .14))
    clip_frame(head, .256, .0745, .058)
    head.add(box(.07, .05, .004, .001), "dark", (0, -.01, -.201)); head.add(box(.034, .014, .002, 0), "screen", (0, .022, -.2035)); connector(head, (-.02, -.03, -.203), .009); connector(head, (.02, -.03, -.203), .009)
    for s in (-1, 1): head.add(rod(.013, .012, 18), "dark", (s * .078, 0, 0), X)
    lens.add(dome(.0575, .016), "lens", (0, 0, .226))
    drop, width = .24, .162
    y.add(yoke(width, drop, .03, .004, .03), "body"); bolt_and_holes(y, .03)
    wing_knob(y, 1, width / 2 + .004, -drop, .8); y.add(rod(.013, .012, 18), "dark", (-(width / 2 + .01), -drop, 0), X); y.add(box(.008, .06, .012, .004), "metal", (-(width / 2 + .018), -drop - .024, 0))
    head.build(name + ".head"); lens.build(name + ".lens"); y.build(name + ".yoke", {"drop": drop, "lensRadius": .0575, "lensZ": .243, "doors": 0})


# Showtec Performer Profile: a vented drum with the electronics box under it,
# the shutter gate, then a ribbed lens tube: about 700 mm with the tube on.
def performer(name):
    head, lens, y = Part(), Part(), Part(); R = .098
    head.add(solid([(.0001, -.3), (.07, -.298), (.088, -.288), (R, -.268), (R, -.075), (.094, -.068), (.08, -.05), (.0001, -.05)], 56), "body")
    for row in range(2):
        for i in range(22):
            a = TAU * i / 22
            if -2.5 < math.atan2(math.sin(a), math.cos(a)) < -.65: continue
            head.add(box(.004, .009, .062, .0015), "dark", (math.cos(a) * (R - .0005), math.sin(a) * (R - .0005), -.225 + row * .082), (0, 0, a))
    head.add(prism([(-.285, -.06), (-.085, -.06), (-.1, -.15), (-.11, -.158), (-.28, -.158), (-.287, -.15)], .15, .006), "body")
    head.add(box(.06, .004, .03, 0), "dark", (0, -.1585, -.2)); head.add(box(.1, .062, .003, .001), "dark", (0, -.11, -.288)); head.add(box(.046, .02, .002, 0), "screen", (0, -.092, -.29))
    for i in range(4): head.add(rod(.004, .003, 10, .0005), "white", ((i - 1.5) * .015, -.118, -.29))
    for i, c in enumerate(("dark", "dark", "blue", "white")): connector(head, (-.048 + i * .032, -.14, -.289), .01, c)
    head.add(solid([(.07, -.052), (.09, -.052), (.094, -.047), (.094, .002), (.088, .01), (.07, .01)], 48), "body")   # the gate, with its clamp ring
    head.add(solid([(.0945, -.026), (.0975, -.026), (.0975, -.016), (.0945, -.016)], 48), "trim")
    for a in (.8, 2.35, 3.9, 5.5): head.add(box(.016, .02, .05, .003), "body", (math.cos(a) * .094, math.sin(a) * .094, -.02), (0, 0, a))
    shutters(head, -.032, .088, 1.1)
    head.add(solid([(.066, .008), (.08, .008), (.08, .05), (.076, .06), (.076, .3), (.07, .31), (.066, .3)], 48), "body")     # the lens tube
    ribs(head, .0765, .064, .29, 24, .4, .004)
    head.add(box(.024, .006, .15, .002), "dark", (0, .08, .165)); head.add(rod(.012, .026, 16), "dark", (0, .093, .13), Y); head.add(rod(.008, .014, 12), "metal", (0, .084, .24), Y)
    head.add(solid([(.066, .3), (.088, .3), (.09, .305), (.09, .322), (.086, .326), (.0665, .326)], 48), "body")
    clip_frame(head, .332, .092, .0665)
    for s in (-1, 1): head.add(rod(.018, .016, 22), "dark", (s * (R + .006), 0, -.1), X)
    lens.add(dome(.0665, .018), "lens", (0, 0, .3))
    drop, width = .35, .222
    y.add(yoke(width, drop, .036, .005, .03, .046, .02), "body"); bolt_and_holes(y, .036)
    for s in (-1, 1): wing_knob(y, s, width / 2 + .005, -drop, .95)
    # The yoke holds it at the drum's front edge: slide the head so that's the pivot.
    h = head.build(name + ".head"); l = lens.build(name + ".lens")
    for o in (h, l): o.data.transform(Matrix.Translation((0, 0, .1)))
    y.build(name + ".yoke", {"drop": drop, "lensRadius": .0665, "lensZ": .419, "doors": 0})


eve("eve50z"); performer("performer")


# ------------------------------------------------- A hook clamp, for every light
# The light's origin is 80 mm under the centre of the bar it hangs on.
def clamp():
    p = Part(); r = .0265
    p.add(solid([(r, -.018), (r + .009, -.018), (r + .009, .018), (r, .018)], 26, start=-.5, sweep=math.pi + 1.1), "metal", (0, .08, 0))
    p.add(box(.016, .05, .036, .003), "metal", (-.0285, .05, 0)); p.add(box(.05, .014, .036, .003), "metal", (-.009, .024, 0))
    p.add(rod(.0055, .05, 12), "metal", (.018, .048, 0), (0, -1.1, .9)); p.add(box(.034, .012, .005, .002), "metal", (.034, .034, 0), (0, 0, .7))
    p.add(rod(.006, .075, 14), "metal", (0, -.008, 0), Y); p.add(rod(.0125, .009, 6), "metal", (0, -.024, 0), Y)
    p.build("clamp.base")


clamp()

objects = [o for o in bpy.data.objects if o.type == "MESH"]
for o in objects: print(f"{o.name:22} {len(o.data.polygons):6} triangles  {[round(d * 1000) for d in o.dimensions]} mm")
os.makedirs(os.path.join(ROOT, "assets/blender"), exist_ok=True)
glb = os.path.join(tempfile.mkdtemp(), "f.glb")
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", export_yup=False, export_extras=True, export_texcoords=False, export_animations=False)
data = open(glb, "rb").read()
with open(os.path.join(ROOT, "js/visualizer/fixture-meshes.js"), "w") as f:
    f.write("// Made by scripts/blender/build-fixtures.py (npm run models): don't edit by hand.\n// A GLB file holding the fixture bodies modelled in Blender, as text.\nexport const FIXTURE_MESHES = \"" + base64.b64encode(data).decode() + "\";\n")
print("GLB", len(data) // 1024, "KB")

# A row of finished lights to look at when the .blend is opened.
names = [o.name[:-5] for o in objects if o.name.endswith(".yoke")]
for i, n in enumerate(names):
    y, h, l = (bpy.data.objects[f"{n}.{p}"] for p in ("yoke", "head", "lens"))
    turn = Matrix.Rotation(math.pi / 2, 4, "X")  # Blender is Z-up
    place = Matrix.Translation(((i - (len(names) - 1) / 2) * .5, 0, 1)) @ turn
    y.matrix_world = place
    for o in (h, l): o.matrix_world = place @ Matrix.Translation((0, -y["drop"], 0)) @ Matrix.Rotation(math.radians(18), 4, "X")
bpy.data.objects["clamp.base"].matrix_world = Matrix.Translation((-2, 0, 1)) @ Matrix.Rotation(math.pi / 2, 4, "X")
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "assets/blender/fixtures.blend"), compress=True)
