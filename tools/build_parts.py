"""Rebuild the SPIKE Prime parts library from scratch.

Usage (from the spike-sim folder):
    python3 tools/build_parts.py

Needs: git, Python 3 with numpy and trimesh (pip install numpy trimesh).
Downloads (once, into ./.cache):
  - LDraw parts library mirror: https://github.com/gkjohnson/ldraw-parts-library (sparse checkout)
  - LDCad Shadow Library: https://github.com/RolandMelkert/LDCadShadowLibrary
Writes:
  - parts/parts.json        part list for set 45678 with connection points
  - parts/models/<key>.json each part's GLB model, base64-encoded
"""
import base64, json, os, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.path.join(ROOT, ".cache")
LDRAW = os.path.join(CACHE, "ldraw-src", "complete", "ldraw")
SHADOW = os.path.join(CACHE, "shadow")


def run(*cmd, cwd=None):
    print("$", " ".join(cmd))
    subprocess.run(cmd, cwd=cwd, check=True)


def fetch():
    os.makedirs(CACHE, exist_ok=True)
    src = os.path.join(CACHE, "ldraw-src")
    if not os.path.exists(LDRAW):
        run("git", "clone", "--depth", "1", "--filter=blob:none", "--sparse", "https://github.com/gkjohnson/ldraw-parts-library", src)
        run("git", "sparse-checkout", "set", "--no-cone", "complete/ldraw/parts", "complete/ldraw/p",
            "/complete/ldraw/LDConfig.ldr", "/complete/ldraw/CAreadme.txt", "/complete/ldraw/CAlicense.txt", cwd=src)
    if not os.path.exists(SHADOW):
        run("git", "clone", "--depth", "1", "https://github.com/RolandMelkert/LDCadShadowLibrary", SHADOW)


def category(title, name):
    t = title.lower()
    if "electric" in t: return "Hub, motors & sensors"
    if "gear" in t or "rack" in t: return "Gears"
    if any(w in t for w in ("wheel", "tyre", "ball", "belt")) or "pulley" in name.lower(): return "Wheels & tyres"
    if "axle" in t and not any(w in t for w in ("pin", "connector", "joiner", "clip", "block")): return "Axles"
    if "pin" in t and not any(w in t for w in ("connector", "block", "joiner")): return "Pins"
    if any(w in t for w in ("beam", "panel", "liftarm", "link")): return "Beams, frames & panels"
    if any(w in t for w in ("connector", "joiner", "block", "bush", "clip")): return "Connectors"
    return "Bricks, plates & decoration"


def main():
    fetch()
    inv = json.load(open(os.path.join(ROOT, "data", "45678.json")))
    rows = [r for r in inv if r["ldraw"]]
    out = tempfile.mkdtemp()
    tmp_inv = os.path.join(out, "inv.json")
    json.dump(rows, open(tmp_inv, "w"))
    # ldraw2glb.py reads the shadow library from ./shadow relative to the working directory
    run(sys.executable, os.path.join(HERE, "ldraw2glb.py"), LDRAW, tmp_inv, out, cwd=CACHE)
    meta = json.load(open(os.path.join(out, "parts-meta.json")))
    fix = {"~Moved to 4185a": "Technic Wedge Belt Wheel", "~Moved to 4032a": "Plate 2 x 2 Round with Axle Hole"}
    parts = []
    for r in rows:
        key = f"{r['ldraw']}_{r['ldcolour']}"
        m = meta[key]
        title = fix.get(m["title"], m["title"])
        parts.append({"key": key, "qty": r["qty"], "name": r["name"], "colour": r["colour"], "bricklink": r["bricklink"],
                      "ldraw": r["ldraw"], "title": title, "note": r["note"], "cat": category(title, r["name"]),
                      "bbox": m["bbox"], "gear": m["gear"], "conn": m["connections"]})
    os.makedirs(os.path.join(ROOT, "parts", "models"), exist_ok=True)
    for key in sorted({p["key"] for p in parts}):
        data = base64.b64encode(open(os.path.join(out, f"{key}.glb"), "rb").read()).decode()
        json.dump({"glb": data}, open(os.path.join(ROOT, "parts", "models", f"{key}.json"), "w"))
    json.dump({"set": "45678", "name": "LEGO Education SPIKE Prime Set", "pieces": sum(p["qty"] for p in parts), "parts": parts},
              open(os.path.join(ROOT, "parts", "parts.json"), "w"))
    print(f"{len(parts)} part types, {sum(p['qty'] for p in parts)} pieces")


if __name__ == "__main__":
    main()
