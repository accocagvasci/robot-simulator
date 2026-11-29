"""Convert LDraw parts to GLB meshes + connection points for the SPIKE simulator.

Output units: millimetres, Y up (LDraw is Y down; 1 LDU = 0.4 mm).
Connection points are found from LDraw's standard primitives (pin holes, axle holes,
pins, axles, studs, anti-studs), so they come from the real part geometry.
"""
import json, os, re, sys
import numpy as np
import trimesh
sys.path.insert(0, os.path.dirname(__file__))
from snaps import Snaps
SNAPS = Snaps(sys.argv[1] if len(sys.argv) > 1 else "ldraw-src/complete/ldraw", "shadow")

LIB = sys.argv[1] if len(sys.argv) > 1 else "ldraw-src/complete/ldraw"
SEARCH = [f"{LIB}/parts", f"{LIB}/parts/s", f"{LIB}/p", f"{LIB}"]
LDU = 0.4

COLOURS = {}
for line in open(f"{LIB}/LDConfig.ldr", encoding="utf-8", errors="ignore"):
    m = re.match(r"0 !COLOUR (\S+)\s+CODE\s+(\d+)\s+VALUE\s+#([0-9A-Fa-f]{6})\s+EDGE\s+#?(\S+)(.*)", line.strip())
    if m:
        name, code, val, _, rest = m.groups()
        alpha = 255
        a = re.search(r"ALPHA\s+(\d+)", rest)
        if a: alpha = int(a.group(1))
        COLOURS[int(code)] = (name, "#" + val.upper(), alpha, "CHROME" in rest or "METAL" in rest)

FEATURES = [
    ("pinhole", re.compile(r"^(connhol[e23]|beamhol[e2]|peghole\d*|npeghol\w*)\.dat$")),
    ("axlehole", re.compile(r"^(axlehol\w*|axleho\d+|axl\dhol\w*|axl\dho\d+)\.dat$")),
    ("pin", re.compile(r"^(connect\d*|confric\d*)\.dat$")),
    ("axle", re.compile(r"^axle\.dat$")),
    ("stud", re.compile(r"^(stud|stud2|stud2a|stud10|stud15|stud17a)\.dat$")),
    ("antistud", re.compile(r"^(stud3|stud3a|stud4|stud4a|stud4h|stud4o)\.dat$")),
]

def find(name):
    n = name.replace("\\", "/").lower()
    for d in SEARCH:
        for cand in (f"{d}/{n}", f"{d}/{os.path.basename(n)}"):
            if os.path.exists(cand):
                return cand
    return None

_cache = {}
def load(path):
    """Return (tris_by_colour, features) in the file's own coordinates (LDU).
    tris_by_colour: {code: Nx3x3 array}; code 16 means 'inherit'."""
    if path in _cache:
        return _cache[path]
    tris, feats = {}, []
    def add(code, arr):
        tris.setdefault(code, []).append(arr)
    for raw in open(path, encoding="utf-8", errors="ignore"):
        p = raw.split()
        if not p:
            continue
        t = p[0]
        if t == "1" and len(p) >= 15:
            code = int(p[1]) if not p[1].startswith("0x") else 16
            x, y, z = map(float, p[2:5])
            a, b, c, d, e, f, g, h, i = map(float, p[5:14])
            M = np.array([[a, b, c, x], [d, e, f, y], [g, h, i, z], [0, 0, 0, 1.0]])
            sub = " ".join(p[14:])
            base = os.path.basename(sub.replace("\\", "/")).lower()
            kind = next((k for k, rx in FEATURES if rx.match(base)), None)
            sp = find(sub)
            if sp is None:
                continue
            if kind:
                axis = M[:3, 1]
                length = float(np.linalg.norm(axis))
                feats.append({"type": kind, "M": M.copy(), "len": length, "src": base})
            ctris, cfeats = load(sp)
            for cc, arr in ctris.items():
                pts = arr.reshape(-1, 3)
                pts = pts @ M[:3, :3].T + M[:3, 3]
                add(code if cc == 16 else cc, pts.reshape(-1, 3, 3))
            if not kind:  # features nested inside a feature primitive are not double-counted
                for fe in cfeats:
                    feats.append({**fe, "M": M @ fe["M"]})
        elif t in ("3", "4"):
            code = int(p[1]) if not p[1].startswith("0x") else 16
            v = np.array(list(map(float, p[2:2 + 3 * int(t)]))).reshape(-1, 3)
            if t == "3":
                add(code, v[None])
            else:
                add(code, np.stack([v[[0, 1, 2]], v[[0, 2, 3]]]))
    out = {k: np.concatenate(v) for k, v in tris.items()}
    _cache[path] = (out, feats)
    return out, feats

FLIP = np.diag([LDU, -LDU, -LDU])  # LDraw Y down -> Y up (rotate 180 about X), scale to mm

def cluster(feats):
    """Merge feature primitives that describe the same hole/pin into one connection."""
    out = []
    for f in feats:
        M = f["M"]
        pos = FLIP @ M[:3, 3]
        ax = FLIP @ M[:3, 1]
        n = np.linalg.norm(ax)
        if n < 1e-6:
            continue
        ax = ax / n
        length = f["len"] * LDU
        centre = pos + ax * length / 2
        merged = False
        for o in out:
            if o["type"] != f["type"]:
                continue
            if abs(abs(np.dot(o["dir"], ax)) - 1) > 0.02:
                continue
            d = centre - o["c"]
            off = d - np.dot(d, o["dir"]) * o["dir"]
            if np.linalg.norm(off) < 1.2 and abs(np.dot(d, o["dir"])) < 8.5 if f["type"] in ("pinhole", "axlehole") else np.linalg.norm(d) < 0.8:
                # extend the existing feature along its axis
                lo = min(o["lo"], np.dot(pos - o["c"], o["dir"]), np.dot(pos + ax * length - o["c"], o["dir"]))
                hi = max(o["hi"], np.dot(pos - o["c"], o["dir"]), np.dot(pos + ax * length - o["c"], o["dir"]))
                o["lo"], o["hi"] = lo, hi
                merged = True
                break
        if not merged:
            out.append({"type": f["type"], "c": centre, "dir": ax, "lo": -length / 2, "hi": length / 2})
    res = []
    for o in out:
        c = o["c"] + o["dir"] * (o["lo"] + o["hi"]) / 2
        res.append({"type": o["type"], "pos": [round(float(v), 2) for v in c], "dir": [round(float(v), 4) for v in o["dir"]], "len": round(float(o["hi"] - o["lo"]), 2)})
    return res

def gear_teeth(title):
    m = re.search(r"Gear\s+(\d+)\s+Tooth", title)
    return int(m.group(1)) if m else None

def clean(cs):
    """Keep real Technic/System connections; drop LDCad's special sliding groups."""
    out = []
    for c in cs:
        if "S" in c["shape"] and c["g"] == "M":
            continue
        out.append(c)
    # a pin listed both whole and as halves: keep the whole one
    whole = [c for c in out if c["g"] == "M" and len(c["secs"]) >= 4]
    def inside(c):
        return any(c is not w and c["g"] == "M" and all(min(w["a"][i], w["b"][i]) - 0.3 <= c["a"][i] <= max(w["a"][i], w["b"][i]) + 0.3 for i in range(3)) and all(min(w["a"][i], w["b"][i]) - 0.3 <= c["b"][i] <= max(w["a"][i], w["b"][i]) + 0.3 for i in range(3)) for w in whole)
    out = [c for c in out if not (c not in whole and inside(c))]
    # axle listed twice (reversed)
    res, seen = [], set()
    for c in out:
        k = (c["g"], c["shape"], tuple(sorted([tuple(c["a"]), tuple(c["b"])])))
        if k in seen: continue
        seen.add(k); res.append(c)
    return res

def convert(part, colour, outdir):
    path = find(part + ".dat")
    if not path:
        return None
    tris, feats = load(path)
    title = open(path, encoding="utf-8", errors="ignore").readline()[2:].strip()
    scene = trimesh.Scene()
    allpts = []
    for code, arr in tris.items():
        c = colour if code == 16 else code
        name, hexv, alpha, metal = COLOURS.get(c, COLOURS.get(colour, ("?", "#888888", 255, False)))
        pts = arr.reshape(-1, 3) @ FLIP.T
        faces = np.arange(len(pts)).reshape(-1, 3)
        m = trimesh.Trimesh(vertices=pts, faces=faces, process=True, merge_tex=False)
        m.merge_vertices(digits_vertex=3)
        rgba = [int(hexv[1:3], 16), int(hexv[3:5], 16), int(hexv[5:7], 16), alpha]
        m.visual = trimesh.visual.ColorVisuals(m, face_colors=np.tile(rgba, (len(m.faces), 1)))
        scene.add_geometry(m, node_name=f"c{c}", geom_name=f"c{c}")
        allpts.append(pts)
    allpts = np.concatenate(allpts)
    lo, hi = allpts.min(0), allpts.max(0)
    glb = scene.export(file_type="glb")
    open(f"{outdir}/{part}_{colour}.glb", "wb").write(glb)
    return {"title": title, "bbox": [[round(float(v), 2) for v in lo], [round(float(v), 2) for v in hi]], "triangles": int(sum(len(a) for a in tris.values())), "connections": clean(SNAPS.connections(part)), "gear": gear_teeth(title)}

if __name__ == "__main__":
    inv = json.load(open(sys.argv[2]))
    outdir = sys.argv[3]
    os.makedirs(outdir, exist_ok=True)
    meta = {}
    for row in inv:
        key = f"{row['ldraw']}_{row['ldcolour']}"
        if key in meta:
            continue
        r = convert(row["ldraw"], row["ldcolour"], outdir)
        if r is None:
            print("MISSING", row["ldraw"]); continue
        meta[key] = r
        kinds = {}
        for c in r["connections"]:
            kk = c["g"] + c["shape"]; kinds[kk] = kinds.get(kk, 0) + 1
        print(f"{key:16s} {r['triangles']:6d} tris  {kinds}  {r['title'][:50]}")
    json.dump(meta, open(f"{outdir}/parts-meta.json", "w"), indent=1)
