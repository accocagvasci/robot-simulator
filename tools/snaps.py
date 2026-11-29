"""Read LDCad shadow-library snap metadata (CC BY-SA 4.0, Roland Melkert) for LDraw parts.

Produces each part's connection cylinders: gender (M = pin/axle/stud, F = hole),
the section profile along its axis (R = round, A = axle cross, S = square...),
position and axis in millimetres, Y up.
"""
import os, re
import numpy as np

LDU = 0.4
FLIP = np.diag([LDU, -LDU, -LDU])

class Snaps:
    def __init__(self, ldraw, shadow):
        self.ld = [f"{ldraw}/parts", f"{ldraw}/parts/s", f"{ldraw}/p"]
        self.sh = [f"{shadow}/parts", f"{shadow}/parts/s", f"{shadow}/p"]
        self.cache = {}

    def _find(self, dirs, name):
        n = os.path.basename(name.replace("\\", "/")).lower()
        sub = name.replace("\\", "/").lower()
        for d in dirs:
            for c in (f"{d}/{sub}", f"{d}/{n}"):
                if os.path.exists(c):
                    return c
        return None

    @staticmethod
    def _attrs(line):
        return {k.lower(): v.strip() for k, v in re.findall(r"\[(\w+)=([^\]]*)\]", line)}

    @staticmethod
    def _mat(a):
        M = np.eye(4)
        if "ori" in a:
            v = list(map(float, a["ori"].split()))
            M[:3, :3] = np.array(v).reshape(3, 3)
        if "pos" in a:
            M[:3, 3] = list(map(float, a["pos"].split()))
        return M

    @staticmethod
    def _grid(a):
        if "grid" not in a:
            return [np.zeros(3)]
        t = a["grid"].split()
        i, axes = 0, []
        for _ in range(2):
            centred = t[i].upper() == "C"
            if centred: i += 1
            axes.append([centred, int(float(t[i]))]); i += 1
        sx, sz = float(t[i]), float(t[i + 1])
        out = []
        (cx, nx), (cz, nz) = axes
        for ix in range(nx):
            for iz in range(nz):
                x = (ix - (nx - 1) / 2) * sx if cx else ix * sx
                z = (iz - (nz - 1) / 2) * sz if cz else iz * sz
                out.append(np.array([x, 0, z]))
        return out

    def snaps(self, name, depth=0):
        """Snap cylinders of one file, in its own LDU coordinates."""
        key = name.lower()
        if key in self.cache:
            return self.cache[key]
        out, clear_all, clear_ids = [], False, set()
        sp = self._find(self.sh, name)
        if sp:
            for line in open(sp, encoding="utf-8", errors="ignore"):
                if "!LDCAD" not in line:
                    continue
                a = self._attrs(line)
                if "SNAP_CLEAR" in line:
                    if "id" in a: clear_ids.add(a["id"].lower())
                    else: clear_all = True
                elif "SNAP_INCL" in line and depth < 12:
                    M = self._mat(a)
                    for off in self._grid(a):
                        G = M.copy(); G[:3, 3] = M[:3, 3] + M[:3, :3] @ off
                        for s in self.snaps(a["ref"], depth + 1):
                            out.append({**s, "M": G @ s["M"]})
                elif "SNAP_GEN" in line and a.get("bounding", "").startswith("sph"):
                    # ball joint (ball or socket): a short centred stub of shape "B"
                    M = self._mat(a)
                    d = float(a["bounding"].split()[1])
                    out.append({"kind": "ball", "id": a.get("id", "").lower(), "gender": a.get("gender", "M").upper(),
                                "secs": [("B", d / 2, 5.0)], "center": True, "slide": False, "caps": "none", "M": M})
                elif "SNAP_CYL" in line:
                    M = self._mat(a)
                    secs = []
                    t = a.get("secs", "").split()
                    for j in range(0, len(t) - 2, 3):
                        secs.append((t[j].upper(), float(t[j + 1]), float(t[j + 2])))
                    for off in self._grid(a):
                        G = M.copy(); G[:3, 3] = M[:3, 3] + M[:3, :3] @ off
                        out.append({"kind": "cyl", "id": a.get("id", "").lower(), "gender": a.get("gender", "M").upper(),
                                    "secs": secs, "center": a.get("center", "false") == "true",
                                    "slide": a.get("slide", "false") == "true", "caps": a.get("caps", "one"), "M": G})
        # inherit from LDraw sub-files unless cleared
        lp = self._find(self.ld, name)
        if lp and not clear_all and depth < 12:
            for line in open(lp, encoding="utf-8", errors="ignore"):
                p = line.split()
                if not p or p[0] != "1" or len(p) < 15:
                    continue
                x, y, z = map(float, p[2:5])
                R = np.array(list(map(float, p[5:14]))).reshape(3, 3)
                M = np.eye(4); M[:3, :3] = R; M[:3, 3] = [x, y, z]
                for s in self.snaps(" ".join(p[14:]), depth + 1):
                    if s["id"] and s["id"] in clear_ids:
                        continue
                    out.append({**s, "M": M @ s["M"]})
        self.cache[key] = out
        return out

    def connections(self, part):
        res = []
        for s in self.snaps(part + ".dat"):
            M = s["M"]
            length = sum(l for _, _, l in s["secs"])
            ax = M[:3, 1]
            scale = np.linalg.norm(ax)
            if scale < 1e-6:
                continue
            start = M[:3, 3] - (ax * length / 2 if s["center"] else 0)
            end = start + ax * length
            a, b = FLIP @ start, FLIP @ end
            d = b - a
            L = float(np.linalg.norm(d))
            if L < 1e-6:
                continue
            shapes = "".join(sorted(set(sh for sh, _, _ in s["secs"])))
            rad = max(r for _, r, _ in s["secs"]) * LDU * float(np.linalg.norm(M[:3, 0]) or 1)
            res.append({"g": s["gender"], "shape": shapes, "a": [round(float(v), 2) for v in a], "b": [round(float(v), 2) for v in b],
                        "r": round(rad, 2), "secs": [[sh, round(r * LDU, 2), round(l * LDU * scale, 2)] for sh, r, l in s["secs"]],
                        "slide": s["slide"], "caps": s["caps"]})
        # remove exact duplicates
        seen, out = set(), []
        for c in res:
            k = (c["g"], tuple(c["a"]), tuple(c["b"]))
            if k in seen: continue
            seen.add(k); out.append(c)
        return out
