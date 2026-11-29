"""
Mission arenas for the Robot Simulator, built in Blender (bpy).

    pip install bpy            # Blender as a Python module
    python3 tools/arenas/build_arenas.py [arena_id ...] [--no-render] [--blend]

For each arena this writes
  missions/<id>.json            what the coding page loads: the 3D model (GLB, base64) plus the
                                simulator data — painted mat (what the colour sensor sees), walls,
                                ramp surfaces, zones, the start, and the mission's checklist
  missions/index.json           list of missions for the field menu
  tools/arenas/previews/<id>.jpg  rendered preview (skip with --no-render)
  tools/arenas/blend/<id>.blend   editable Blender file (only with --blend; not kept in git)

Blender: 1 unit = 1 m, Z up, mat top surface at z = 0, arena centred on the origin.
Simulator: millimetres, x right, z down the mat (= Blender −y), y up, origin at the mat's far-left corner.
"""
import bpy, bmesh, math, json, os, sys, base64, tempfile
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT_MISSIONS = os.path.join(ROOT, "missions")
OUT_PREV = os.path.join(HERE, "previews")
OUT_BLEND = os.path.join(HERE, "blend")
RENDER = "--no-render" not in sys.argv
SAVE_BLEND = "--blend" in sys.argv

# ---------------------------------------------------------------- palette (sRGB 0–1)
# Mat, line and marker colours match the colour sensor's reference colours in code/src/sim.js.
def rgb(r, g, b): return (r / 255, g / 255, b / 255, 1)
COL = {
    "mat": rgb(244, 244, 240), "border": rgb(46, 51, 61), "wall": rgb(200, 206, 214), "wall_dk": rgb(84, 94, 110),
    "line": rgb(20, 20, 20), "guide": rgb(190, 195, 202), "white": rgb(250, 250, 250),
    "start": rgb(202, 232, 210), "start_edge": rgb(31, 157, 75),
    "red": rgb(214, 40, 40), "green": rgb(31, 157, 75), "blue": rgb(31, 95, 214), "yellow": rgb(242, 197, 0),
    "stop": rgb(240, 140, 0), "asphalt": rgb(52, 55, 62), "grass": rgb(110, 170, 90),
    "ramp": rgb(222, 160, 90), "crate": rgb(31, 95, 214), "metal": rgb(150, 156, 165), "tunnel": rgb(130, 90, 180),
    "kerb_r": rgb(214, 40, 40),
}
HEX = {k: "#%02x%02x%02x" % tuple(round(c * 255) for c in v[:3]) for k, v in COL.items()}
_mats = {}
def mat(key, rough=0.75):
    if key in _mats: return _mats[key]
    m = bpy.data.materials.new(key); m.use_nodes = True
    lin = tuple(c ** 2.2 for c in COL[key][:3]) + (1,)
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin; b.inputs["Roughness"].default_value = rough
    m.diffuse_color = lin; _mats[key] = m; return m

def tag(o, role, collider="box", col=None, **extra):
    o["role"] = role; o["collider"] = collider
    if col: o["col"] = col
    for k, v in extra.items(): o[k] = v
    return o

def finish(o, me, col, coll, role, collider, extra):
    me.materials.append(mat(col)); coll.objects.link(o)
    return tag(o, role, collider, col, **extra)

# ---------------------------------------------------------------- primitives
def box(name, size, loc, col, coll, role="wall", collider="box", rot_z=0.0, **extra):
    """size = (x, y, z) m; loc = centre of the BOTTOM face."""
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co.x *= size[0]; v.co.y *= size[1]; v.co.z = (v.co.z + 0.5) * size[2]
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); o.location = loc; o.rotation_euler.z = rot_z
    return finish(o, me, col, coll, role, collider, extra)

def pad(name, size, loc, col, coll, role, h=0.002, z=0.0, rot_z=0.0, **extra):
    """Flat mark on the mat (no collision)."""
    return box(name, (size[0], size[1], h), (loc[0], loc[1], z), col, coll, role, "none", rot_z=rot_z, **extra)

def cyl(name, r, h, loc, col, coll, role="decor", collider="box", segs=32, **extra):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=h)
    for v in bm.verts: v.co.z += h / 2
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); o.location = loc
    return finish(o, me, col, coll, role, collider, extra)

def ribbon(name, pts, width, col, coll, role="line", h=0.002, z=0.0, closed=False, collider="none", **extra):
    """Solid strip following a 2D polyline (lines, kerbs). Walls keep their path for the simulator."""
    n = len(pts); P = [Vector((p[0], p[1], 0)) for p in pts]; L, R = [], []
    for i in range(n):
        a = P[(i - 1) % n] if (closed or i > 0) else P[i]
        b = P[(i + 1) % n] if (closed or i < n - 1) else P[i]
        t = (b - a).normalized(); nrm = Vector((-t.y, t.x, 0))
        L.append(P[i] + nrm * width / 2); R.append(P[i] - nrm * width / 2)
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    lb = [bm.verts.new((v.x, v.y, z)) for v in L]; rb = [bm.verts.new((v.x, v.y, z)) for v in R]
    lt = [bm.verts.new((v.x, v.y, z + h)) for v in L]; rt = [bm.verts.new((v.x, v.y, z + h)) for v in R]
    for i in (range(n) if closed else range(n - 1)):
        j = (i + 1) % n
        bm.faces.new((lt[i], rt[i], rt[j], lt[j])); bm.faces.new((lb[j], rb[j], rb[i], lb[i]))
        bm.faces.new((lb[i], lt[i], lt[j], lb[j])); bm.faces.new((rb[j], rt[j], rt[i], rb[i]))
    if not closed:
        bm.faces.new((lb[0], rb[0], rt[0], lt[0])); bm.faces.new((lt[-1], rt[-1], rb[-1], lb[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    if collider != "none":
        extra["path"] = [c for p in pts for c in p]; extra["path_closed"] = closed; extra["path_w"] = width; extra["path_h"] = h
    return finish(o, me, col, coll, role, collider, extra)

def disc(name, outline, centre, col, coll, z=0.0005):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    c = bm.verts.new((centre[0], centre[1], z)); ring = [bm.verts.new((x, y, z)) for x, y in outline]
    for i in range(len(ring)): bm.faces.new((c, ring[i], ring[(i + 1) % len(ring)]))
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); return finish(o, me, col, coll, "decor", "none", {})

def wedge(name, length, width, height, loc, col, coll, rot_z=0.0, **extra):
    """Ramp rising along local +Y from 0 to `height` over `length`. loc = centre of the low edge."""
    me = bpy.data.meshes.new(name); bm = bmesh.new(); w = width / 2
    v = [bm.verts.new(c) for c in [(-w, 0, 0), (w, 0, 0), (w, length, 0), (-w, length, 0), (w, length, height), (-w, length, height)]]
    for f in [(0, 3, 2, 1), (0, 1, 4, 5), (2, 3, 5, 4), (1, 2, 4), (0, 5, 3)]: bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); o.location = loc; o.rotation_euler.z = rot_z
    return finish(o, me, col, coll, "ramp", "ramp", dict(ramp=[length, width, height],
                  slope_deg=round(math.degrees(math.atan2(height, length)), 1), **extra))

SIZE = [0, 0]
def table(coll, sx, sy, wall_h=0.06, t=0.03):
    SIZE[0], SIZE[1] = sx, sy
    box("FLOOR_MAT", (sx, sy, 0.010), (0, 0, -0.010), "mat", coll, "floor", "none")
    for nm, s, l in [("N", (sx + 2 * t, t, wall_h), (0, sy / 2 + t / 2, -0.010)), ("S", (sx + 2 * t, t, wall_h), (0, -sy / 2 - t / 2, -0.010)),
                     ("E", (t, sy, wall_h), (sx / 2 + t / 2, 0, -0.010)), ("W", (t, sy, wall_h), (-sx / 2 - t / 2, 0, -0.010))]:
        box(f"BORDER_{nm}", s, l, "border", coll, "wall")

def start_box(coll, loc, heading_deg=90, size=(0.30, 0.30)):
    x, y = loc
    pad("START_ZONE", size, loc, "start", coll, "zone_start", h=0.0008, heading_deg=heading_deg)
    e = 0.012; sx, sy = size
    for nm, s, l in [("N", (sx, e), (x, y + sy / 2 - e / 2)), ("S", (sx, e), (x, y - sy / 2 + e / 2)),
                     ("E", (e, sy), (x + sx / 2 - e / 2, y)), ("W", (e, sy), (x - sx / 2 + e / 2, y))]:
        pad(f"START_EDGE_{nm}", s, l, "start_edge", coll, "decor", h=0.0010)
    a = math.radians(heading_deg); d = Vector((math.cos(a), math.sin(a)))
    ribbon("START_ARROW", [tuple(Vector((x, y)) - d * 0.06), tuple(Vector((x, y)) + d * 0.08)], 0.018, "start_edge", coll, "decor", h=0.0012)

def new_arena():
    bpy.ops.wm.read_factory_settings(use_empty=True); _mats.clear()
    return bpy.context.scene.collection

# ---------------------------------------------------------------- arenas
# Each returns the mission: intro text, tasks, and any extra (invisible) zones as Blender rects (cx, cy, w, h).
def m1_drive(coll):
    table(coll, 1.6, 1.6); s = 0.5
    c = [(-s, -s), (s, -s), (s, s), (-s, s)]
    ribbon("GUIDE_SQUARE", c, 0.012, "guide", coll, "decor", closed=True, h=0.0006)
    start_box(coll, c[0], heading_deg=0)
    pad("CHECKPOINT_RED", (0.16, 0.16), c[1], "red", coll, "checkpoint")
    pad("CHECKPOINT_BLUE", (0.16, 0.16), c[2], "blue", coll, "checkpoint")
    pad("GOAL_ZONE", (0.30, 0.30), c[3], "yellow", coll, "zone_goal", h=0.0015)
    return dict(
        intro="Drive a 1 metre square. Start facing the red square, then turn and drive to the blue square, then park completely inside the yellow box. Use move blocks with distances and turns.",
        tasks=[dict(id="red", label="Drive to the red square", type="route", steps=[dict(zone="CHECKPOINT_RED")]),
               dict(id="blue", label="Turn and drive to the blue square", type="route", after="red", steps=[dict(zone="CHECKPOINT_BLUE")]),
               dict(id="park", label="Park completely inside the yellow box", type="route", after="blue", steps=[dict(zone="GOAL_ZONE", park=True)])])

def m2_distance(coll):
    sx, sy = 0.8, 2.2; table(coll, sx, sy)
    wy = sy / 2 - 0.15
    box("TARGET_WALL", (0.6, 0.05, 0.20), (0, wy, 0), "wall_dk", coll, "wall")
    front = wy - 0.025
    pad("STOP_BAND", (0.6, 0.10), (0, front - 0.15), "stop", coll, "zone_stop")
    for i, yy in enumerate([-0.6, -0.1, 0.4]):
        ribbon(f"DIST_TICK_{i}", [(-0.3, yy), (0.3, yy)], 0.006, "guide", coll, "decor", h=0.0006)
    start_box(coll, (0, -sy / 2 + 0.25), heading_deg=90)
    return dict(
        intro="Drive towards the wall and use the distance sensor to stop on the orange band: between 10 and 20 cm from the wall. Don't touch the wall!",
        tasks=[dict(id="stop", label="Stop 10–20 cm from the wall (on the orange band)", type="stop_near", wall="TARGET_WALL", min=100, max=200),
               dict(id="nobump", label="Never touch the wall", type="no_bumps", needs=["stop"])])

def m3_colour(coll):
    table(coll, 2.2, 1.6); N = 240
    pts = [(0.80 * math.cos(2 * math.pi * i / N), 0.52 * math.sin(2 * math.pi * i / N) + 0.10 * math.sin(6 * math.pi * i / N)) for i in range(N)]
    ribbon("LINE_LOOP", pts, 0.025, "line", coll, "line", closed=True, h=0.0015)
    order = [(210, "red"), (30, "green"), (90, "blue"), (150, "yellow")]  # met in this order driving anticlockwise from the start
    for idx, col in order:
        p, q = Vector((*pts[idx], 0)), Vector((*pts[(idx + 1) % N], 0))
        pad(f"COLOUR_{col.upper()}", (0.05, 0.10), (p.x, p.y), col, coll, "colour_pad", h=0.0018, rot_z=math.atan2((q - p).y, (q - p).x))
    start_box(coll, pts[180], heading_deg=0, size=(0.26, 0.26))
    return dict(
        intro="Follow the black line all the way round with the colour sensor. Pass the red, green, blue and yellow markers, then get back to the start. Bonus idea: make the hub light show each marker's colour.",
        tasks=[dict(id="lap", label="Follow the line past red, green, blue and yellow", type="route",
                    steps=[dict(zone=f"COLOUR_{c.upper()}", by="colour") for _, c in order]),
               dict(id="home", label="Get back to the start box", type="route", after="lap", steps=[dict(zone="START_ZONE")])])

def m4_force(coll):
    table(coll, 1.6, 1.6); start_box(coll, (0, 0), heading_deg=90)
    for i, (x, y, rz, col) in enumerate([(0, 0.72, 0, "red"), (0.72, 0, -math.pi / 2, "green"), (-0.72, 0, math.pi / 2, "blue")], 1):
        box(f"BUTTON_{i}_HOUSING", (0.16, 0.06, 0.12), (x, y, 0), "metal", coll, "wall", rot_z=rz)
        d = Vector((-math.sin(rz), math.cos(rz)))          # points into the wall
        # big and low (2–92 mm off the mat) so a force sensor at any height on a small robot reaches it
        b = cyl(f"BUTTON_{col.upper()}", 0.045, 0.03, (x - d.x * 0.03, y - d.y * 0.03, 0.047), col, coll, "button")
        b.rotation_euler = (math.pi / 2, 0, rz)
        pad(f"APPROACH_{i}", (0.14, 0.20), (x - d.x * 0.17, y - d.y * 0.17), "guide", coll, "decor", h=0.0006, rot_z=rz)
    return dict(
        intro="Press the three buttons with the force sensor, in order: red, then green, then blue. Drive until the force sensor is pressed, back off, turn to the next one.",
        tasks=[dict(id="btns", label="Press red, then green, then blue", type="route",
                    steps=[dict(button="BUTTON_RED"), dict(button="BUTTON_GREEN"), dict(button="BUTTON_BLUE")])])

def m5_gyro(coll):
    table(coll, 2.0, 2.0)
    for i, (x, y) in enumerate([(-0.5, -0.6), (0.5, -0.2), (-0.5, 0.2), (0.5, 0.6)], 1):
        box(f"MAZE_WALL_{i}", (1.0, 0.03, 0.10), (x, y, 0), "wall_dk", coll, "wall")
    start_box(coll, (-0.72, -0.80), heading_deg=0, size=(0.24, 0.24))
    pad("GOAL_ZONE", (0.26, 0.26), (0.72, 0.80), "yellow", coll, "zone_goal", h=0.0015)
    for i, (x, y) in enumerate([(0.75, -0.40), (-0.75, 0.0), (0.75, 0.40)], 1):
        pad(f"TURN_MARK_{i}", (0.10, 0.10), (x, y), "green", coll, "checkpoint")
    return dict(
        intro="Zig-zag through the maze to the yellow box. Use the gyro (yaw angle) to make accurate 90° turns. The green squares show where to turn.",
        tasks=[dict(id="route", label="Pass all three green turn marks", type="route", steps=[dict(zone=f"TURN_MARK_{i}") for i in (1, 2, 3)]),
               dict(id="park", label="Park inside the yellow box", type="route", after="route", steps=[dict(zone="GOAL_ZONE", park=True)]),
               dict(id="nobump", label="Never bump a wall", type="no_bumps", needs=["park"])])

def m6_world(coll):
    table(coll, 6.0, 4.0, wall_h=0.10)
    # race track (left): oval, kerbs both sides, a gap in the outer kerb (bottom right) to drive on
    cx, cy, a, b, w = -1.85, 0.0, 0.85, 1.40, 0.42
    oval = lambda ra, rb, n=200, t0=0.0, t1=2 * math.pi, closed=True: [
        (cx + ra * math.cos(t0 + (t1 - t0) * i / (n if closed else n - 1)), cy + rb * math.sin(t0 + (t1 - t0) * i / (n if closed else n - 1))) for i in range(n)]
    ribbon("RACE_TRACK", oval(a, b), w, "asphalt", coll, "floor", closed=True, h=0.0015)
    disc("RACE_INFIELD", oval(a - w / 2, b - w / 2), (cx, cy), "grass", coll)
    gap0, gap1 = math.radians(-45), math.radians(-80) + 2 * math.pi
    ribbon("RACE_KERB_OUTER", oval(a + w / 2 + 0.02, b + w / 2 + 0.02, 160, gap0, gap1, closed=False), 0.04, "kerb_r", coll, "wall", h=0.04, collider="path")
    ribbon("RACE_KERB_INNER", oval(a - w / 2 - 0.02, b - w / 2 - 0.02), 0.04, "white", coll, "wall", closed=True, h=0.04, collider="path")
    ribbon("RACE_LANE_LINE", oval(a, b), 0.012, "white", coll, "decor", closed=True, h=0.0020)
    pad("RACE_START_FINISH", (w, 0.05), (cx + a, cy), "white", coll, "checkpoint", h=0.0025)
    start_box(coll, (0.0, -1.65), heading_deg=90)
    # line follow (centre)
    # starts inside the start box and runs straight for 35 cm, so a line follower starts on it; then it waves
    pts = [(0.0, -1.70 + 0.05 * i) for i in range(8)] + [(0.28 * math.sin(i / 60 * 3 * math.pi) * min(1, i / 10), -1.35 + 2.8 * i / 60) for i in range(61)]
    ribbon("LINE_PATH", pts, 0.025, "line", coll, "line", h=0.0015)
    for idx, col in [(8 + 15, "red"), (8 + 30, "green"), (8 + 45, "blue")]:
        p, q = Vector((*pts[idx], 0)), Vector((*pts[idx + 1], 0))
        pad(f"COLOUR_{col.upper()}", (0.05, 0.10), pts[idx], col, coll, "colour_pad", h=0.0018, rot_z=math.atan2((q - p).y, (q - p).x))
    pad("LINE_END_ZONE", (0.30, 0.25), (0.0, 1.65), "green", coll, "checkpoint", h=0.0015)
    # ramp climb → tunnel → finish (right-centre), driving towards +y
    rx, rw, rh = 1.25, 0.45, 0.12
    wedge("RAMP_UP", 0.50, rw, rh, (rx, -1.55, 0), "ramp", coll)
    box("RAMP_PLATEAU", (rw, 0.60, rh), (rx, -0.75, 0), "ramp", coll, "ramp", "ramp")
    wedge("RAMP_DOWN", 0.50, rw, rh, (rx, 0.05, 0), "ramp", coll, rot_z=math.pi)
    for sgn in (-1, 1):
        box(f"RAMP_RAIL_{'L' if sgn < 0 else 'R'}", (0.02, 0.60, 0.05), (rx + sgn * (rw / 2 + 0.01), -0.75, rh), "metal", coll, "wall")
    pad("RAMP_TOP_CHECK", (rw - 0.05, 0.12), (rx, -0.75), "yellow", coll, "checkpoint", z=rh)
    tl, tw, th, tt = 0.70, 0.38, 0.26, 0.03; ty = 0.50 + tl / 2
    for sgn in (-1, 1):
        box(f"TUNNEL_WALL_{'L' if sgn < 0 else 'R'}", (tt, tl, th), (rx + sgn * (tw / 2 + tt / 2), ty, 0), "tunnel", coll, "wall")
    box("TUNNEL_ROOF", (tw + 2 * tt, tl, tt), (rx, ty, th), "tunnel", coll, "roof")
    pad("FINISH_ZONE", (0.40, 0.30), (rx, 1.65), "yellow", coll, "zone_goal", h=0.0015)
    # far right: distance stop (bottom) and push the crate (top)
    dx = 2.45
    box("SENSE_WALL", (0.70, 0.05, 0.20), (dx, -0.30, 0), "wall_dk", coll, "wall")
    pad("STOP_BAND", (0.60, 0.10), (dx, -0.30 - 0.025 - 0.15), "stop", coll, "zone_stop")
    box("CRATE", (0.08, 0.08, 0.08), (dx, 0.70, 0), "crate", coll, "dynamic", "dynamic")
    pad("CRATE_SPOT", (0.12, 0.12), (dx, 0.70), "guide", coll, "decor", h=0.0006)
    pad("DROP_ZONE", (0.30, 0.30), (dx, 1.55), "blue", coll, "zone_goal", h=0.0015)
    for i, x in enumerate([-0.70, 0.75, 1.85]):
        ribbon(f"AREA_DIVIDER_{i+1}", [(x, -1.9), (x, 1.9)], 0.01, "guide", coll, "decor", h=0.0006)
    return dict(
        intro="The Grand Challenge: five jobs on one big field. Do them in any order, in one run or several. Race a lap, follow the line, climb the ramp and go through the tunnel, stop at the grey wall with the distance sensor, and push the blue crate into the blue square.",
        zones={"RACE_CP_BOTTOM": (cx, cy - b, w, 0.16), "RACE_CP_LEFT": (cx - a, cy, 0.16, w), "RACE_CP_TOP": (cx, cy + b, w, 0.16),
               "TUNNEL_INSIDE": (rx, ty, tw, tl)},
        tasks=[dict(id="race", label="Race: drive one full lap of the track", type="lap", zones=["RACE_CP_BOTTOM", "RACE_CP_LEFT", "RACE_CP_TOP"], line="RACE_START_FINISH"),
               dict(id="line", label="Line: follow it past red, green and blue to the green box", type="route",
                    steps=[dict(zone="COLOUR_RED", by="colour"), dict(zone="COLOUR_GREEN", by="colour"), dict(zone="COLOUR_BLUE", by="colour"), dict(zone="LINE_END_ZONE")]),
               dict(id="climb", label="Climb the ramp, through the tunnel, into the yellow finish", type="route",
                    steps=[dict(zone="RAMP_TOP_CHECK", min_height=100), dict(zone="TUNNEL_INSIDE"), dict(zone="FINISH_ZONE")]),
               dict(id="stop", label="Stop 10–20 cm from the grey wall", type="stop_near", wall="SENSE_WALL", min=100, max=200),
               dict(id="crate", label="Push the blue crate into the blue square", type="deliver", object="CRATE", zone="DROP_ZONE")])

ARENAS = [
    ("m1-drive", "1 · Drive a square", "Motors", m1_drive),
    ("m2-distance", "2 · Stop at the wall", "Distance sensor", m2_distance),
    ("m3-line", "3 · Line follow", "Colour sensor", m3_colour),
    ("m4-buttons", "4 · Press the buttons", "Force sensor", m4_force),
    ("m5-maze", "5 · Gyro maze", "Gyro (yaw)", m5_gyro),
    ("m6-challenge", "6 · Grand Challenge", "Everything", m6_world),
]

# ---------------------------------------------------------------- export for the simulator
def S(p):  # Blender (x, y) m → simulator (x, z) mm
    return [round((p[0] + SIZE[0] / 2) * 1000, 1), round((SIZE[1] / 2 - p[1]) * 1000, 1)]

def rect_poly(o):
    """The object's footprint as 4 corners (simulator xz), from its local bounds."""
    xs = [v.co.x for v in o.data.vertices]; ys = [v.co.y for v in o.data.vertices]
    if abs(o.rotation_euler.x) > 1e-6 or abs(o.rotation_euler.y) > 1e-6:  # tilted (e.g. a button): world AABB
        W = [o.matrix_world @ v.co for v in o.data.vertices]
        x0, x1, y0, y1 = min(v.x for v in W), max(v.x for v in W), min(v.y for v in W), max(v.y for v in W)
        return [S((x0, y0)), S((x1, y0)), S((x1, y1)), S((x0, y1))]
    M = o.matrix_world
    return [S((M @ Vector((x, y, 0)))[:2]) for x, y in [(min(xs), min(ys)), (max(xs), min(ys)), (max(xs), max(ys)), (min(xs), max(ys))]]

def zrange(o):
    W = [o.matrix_world @ v.co for v in o.data.vertices]
    lo, hi = min(v.z for v in W), max(v.z for v in W)
    return round(lo * 1000, 1), round((hi - lo) * 1000, 1)

def path_boxes(o):
    p = list(o["path"]); pts = [(p[i], p[i + 1]) for i in range(0, len(p), 2)]
    w, n = o["path_w"], len(pts); out = []
    for i in range(n if o["path_closed"] else n - 1):
        a, b = Vector(pts[i]), Vector(pts[(i + 1) % n]); t = (b - a).normalized(); nr = Vector((-t.y, t.x)) * w / 2
        a2, b2 = a - t * 0.004, b + t * 0.004   # overlap a little so there are no gaps between pieces
        out.append([S(a2 - nr), S(b2 - nr), S(b2 + nr), S(a2 + nr)])
    return out

def paint_layers():
    """Top-down picture of everything a sensor could look down at, lowest first."""
    PAINT = {"floor", "line", "zone_start", "zone_goal", "zone_stop", "checkpoint", "colour_pad", "ramp", "decor"}
    layers = []
    for o in bpy.context.scene.objects:
        if o.type != "MESH" or o.get("role") not in PAINT: continue
        M = o.matrix_world; R = M.to_3x3(); tris = []; top = 0
        for f in o.data.polygons:
            if (R @ f.normal).normalized().z < 0.5: continue
            vs = [M @ o.data.vertices[i].co for i in f.vertices]; top = max(top, max(v.z for v in vs))
            for k in range(1, len(vs) - 1):
                for v in (vs[0], vs[k], vs[k + 1]): tris += S(v)
        if tris: layers.append({"name": o.name, "c": HEX[o["col"]], "y": round(top * 1000, 2), "t": tris})
    layers.sort(key=lambda L: L["y"])
    return layers

def sim_export(aid, title, topic, mission):
    bpy.context.view_layer.update()   # make sure every object's world matrix is current
    sc = bpy.context.scene; obstacles, surfaces, zones, movers, start = [], [], {}, [], None
    for o in sc.objects:
        if o.type != "MESH": continue
        role, col = o.get("role"), o.get("collider"); y0, h = zrange(o)
        if col == "path":
            for poly in path_boxes(o): obstacles.append({"name": o.name, "role": role, "poly": poly, "y0": y0, "h": h, "c": HEX[o["col"]]})
        elif col == "box" and role != "floor":
            obstacles.append({"name": o.name, "role": role, "poly": rect_poly(o), "y0": y0, "h": h, "c": HEX[o["col"]]})
        elif col == "roof":
            obstacles.append({"name": o.name, "role": "roof", "poly": rect_poly(o), "y0": y0, "h": h, "c": HEX[o["col"]]})
        elif col == "ramp":
            if "ramp" in o:   # wedge: rises from the first edge (p0-p1) to the opposite edge
                L, Wd, H = o["ramp"]; M = o.matrix_world
                poly = [S((M @ Vector(c))[:2]) for c in [(-Wd / 2, 0, 0), (Wd / 2, 0, 0), (Wd / 2, L, 0), (-Wd / 2, L, 0)]]
                surfaces.append({"name": o.name, "poly": poly, "y0": y0, "rise": round(H * 1000, 1)})
            else:
                surfaces.append({"name": o.name, "poly": rect_poly(o), "y0": round(y0 + h, 1), "rise": 0})
        elif col == "dynamic":
            movers.append({"name": o.name, "poly": rect_poly(o), "y0": y0, "h": h, "c": HEX[o["col"]]})
        if role in ("zone_start", "zone_goal", "zone_stop", "checkpoint", "colour_pad") or (role == "button"):
            zones[o.name] = {"poly": rect_poly(o), "y": round(y0 + h, 1)}
        if role == "zone_start":
            p = rect_poly(o); start = {"x": round(sum(q[0] for q in p) / 4, 1), "z": round(sum(q[1] for q in p) / 4, 1), "heading": o["heading_deg"]}
    for name, (cx, cy, w, hh) in mission.get("zones", {}).items():
        zones[name] = {"poly": [S((cx - w / 2, cy - hh / 2)), S((cx + w / 2, cy - hh / 2)), S((cx + w / 2, cy + hh / 2)), S((cx - w / 2, cy + hh / 2))], "y": 0}
    # the 3D model
    tmp = os.path.join(tempfile.gettempdir(), aid + ".glb")
    bpy.ops.export_scene.gltf(filepath=tmp, export_format="GLB", export_extras=True, export_yup=True, export_apply=True, export_cameras=False, export_lights=False)
    glb = base64.b64encode(open(tmp, "rb").read()).decode()
    data = {"app": "spike-sim-mission-field", "version": 1, "id": aid, "title": title, "topic": topic,
            "size": [round(SIZE[0] * 1000), round(SIZE[1] * 1000)], "start": start,
            "intro": mission["intro"], "tasks": mission["tasks"],
            "paint": paint_layers(), "obstacles": obstacles, "surfaces": surfaces, "zones": zones, "movers": movers,
            "model": {"offset": [SIZE[0] * 500, 0, SIZE[1] * 500], "scale": 1000}, "glb": glb}
    with open(os.path.join(OUT_MISSIONS, aid + ".json"), "w") as f: json.dump(data, f, separators=(",", ":"))
    return {"id": aid, "title": title, "topic": topic, "file": aid + ".json", "size": data["size"]}

# ---------------------------------------------------------------- preview render
def render_preview(aid):
    sc = bpy.context.scene; objs = [o for o in sc.objects if o.type == "MESH"]
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    mn = Vector([min(p[i] for p in pts) for i in range(3)]); mx = Vector([max(p[i] for p in pts) for i in range(3)])
    ctr = (mn + mx) / 2; diag = (mx - mn).length
    cam = bpy.data.objects.new("PreviewCam", bpy.data.cameras.new("cam")); cam.data.lens = 35; sc.collection.objects.link(cam)
    cam.location = ctr + Vector((0.45, -1.0, 0.95)).normalized() * diag * 1.25
    cam.rotation_euler = (ctr - cam.location).to_track_quat("-Z", "Y").to_euler(); sc.camera = cam
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 3.5; sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(40), math.radians(15), math.radians(35))
    w = bpy.data.worlds.new("w"); w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.80, 0.88, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    sc.world = w; sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 48; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 800; sc.view_settings.view_transform = "Standard"
    sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 85
    sc.render.filepath = os.path.join(OUT_PREV, aid + ".jpg"); bpy.ops.render.render(write_still=True)
    for o in (cam, sun): bpy.data.objects.remove(o)

if __name__ == "__main__":
    for d in (OUT_MISSIONS, OUT_PREV) + ((OUT_BLEND,) if SAVE_BLEND else ()): os.makedirs(d, exist_ok=True)
    want = [a for a in sys.argv[1:] if not a.startswith("--")]
    index = []
    for aid, title, topic, fn in ARENAS:
        coll = new_arena(); bpy.context.scene.name = aid
        mission = fn(coll)
        entry = sim_export(aid, title, topic, mission) if (not want or aid in want) else None
        if entry is None:   # keep the index complete when only some arenas are rebuilt
            entry = {"id": aid, "title": title, "topic": topic, "file": aid + ".json", "size": [round(SIZE[0] * 1000), round(SIZE[1] * 1000)]}
        else:
            if RENDER: render_preview(aid)
            if SAVE_BLEND: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_BLEND, aid + ".blend"))
            print("BUILT", aid)
        index.append(entry)
    with open(os.path.join(OUT_MISSIONS, "index.json"), "w") as f: json.dump({"missions": index}, f, indent=1)
