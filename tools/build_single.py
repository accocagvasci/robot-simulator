"""Build dist/Robot-Simulator.html: the builder, the coding page and the mission fields in ONE file that opens by
double-click (no web server, works offline). Every part model, the robot models, the thumbnails and the
block-editor images are packed inside; the pages read them through a small fetch() shim.

Run after rebuilding the bundles:  python3 tools/build_single.py [--author "Created by ..."]
"""
import base64, json, pathlib, re, sys

root = pathlib.Path(__file__).resolve().parent.parent
author = ""
if "--author" in sys.argv:
    author = sys.argv[sys.argv.index("--author") + 1]

files = {}
files["spike-parts/parts.json"] = (root / "parts/parts.json").read_text(encoding="utf-8")
for m in sorted((root / "parts/models").glob("*.json")):
    files[f"spike-parts/models/{m.name}"] = m.read_text(encoding="utf-8")
idx = json.loads((root / "robots/index.json").read_text(encoding="utf-8"))
for m in idx["models"]:
    files[m["steps"]] = (root / "robots" / m["steps"]).read_text(encoding="utf-8")
    m["thumb"] = "data:image/jpeg;base64," + base64.b64encode((root / "robots" / m["thumb"]).read_bytes()).decode()
files["index.json"] = json.dumps(idx)
# mission fields (missions/*.json, made by tools/arenas/build_arenas.py)
for m in sorted((root / "missions").glob("*.json")):
    files[f"spike-missions/{m.name}"] = m.read_text(encoding="utf-8")

mime = {".png": "image/png", ".svg": "image/svg+xml", ".gif": "image/gif"}
media = {p.name: f"data:{mime[p.suffix]};base64," + base64.b64encode(p.read_bytes()).decode()
         for p in sorted((root / "code/media").iterdir()) if p.suffix in mime}

SHIM = """<!--SPIKE_ROBOT-->
<script>
window.SPIKE_PARTS_URL = "spike-parts/"; window.SPIKE_ROBOTS_URL = ""; window.SPIKE_MISSIONS_URL = "spike-missions/"; window.SPIKE_CODE_MEDIA = "media/";
window.SPIKE_GO = function (p, r, o) { parent.SPIKE_GO(p, r, o); };
window.SPIKE_AUTHOR = parent.SPIKE_AUTHOR || "";
(function () {
  var F = parent.SPIKE_FILES, M = parent.SPIKE_MEDIA, realFetch = window.fetch.bind(window);
  window.fetch = function (u, o) {
    var k = String(u);
    if (Object.prototype.hasOwnProperty.call(F, k)) return Promise.resolve(new Response(F[k], { headers: { "Content-Type": "application/json" } }));
    return realFetch(u, o);
  };
  function fix(el) {
    if (!el.getAttribute) return;
    ["href", "xlink:href", "src"].forEach(function (a) { var v = el.getAttribute(a); if (v && v.indexOf("media/") === 0 && M[v.slice(6)]) el.setAttribute(a, M[v.slice(6)]); });
  }
  new MutationObserver(function (ms) {
    ms.forEach(function (m) {
      if (m.type === "attributes") fix(m.target);
      (m.addedNodes || []).forEach(function (n) { if (n.nodeType === 1) { fix(n); if (n.querySelectorAll) n.querySelectorAll("image,img").forEach(fix); } });
    });
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["href", "xlink:href", "src"] });
})();
</script>
"""

def page(folder, bundle):
    html = (root / folder / "index.html").read_text(encoding="utf-8")
    js = (root / folder / bundle).read_text(encoding="utf-8")
    assert "</script" not in js
    tag = f'<script type="module" src="{bundle}"></script>'
    assert tag in html, f"bundle tag missing in {folder}"
    # links between the two pages go through SPIKE_GO; the old link targets are never followed
    return html.replace(tag, SHIM + '<script type="module">\n' + js + "\n</script>")

home = (root / "index.html").read_text(encoding="utf-8").replace("</head>", '<script>window.SPIKE_GO = function (p, r, o) { parent.SPIKE_GO(p, r, o); }; window.SPIKE_HERO = parent.SPIKE_HERO; window.SPIKE_AUTHOR = parent.SPIKE_AUTHOR || "";</script>\n</head>', 1).replace('src="robots/rover.jpg"', 'src=""', 1)
hero = next(m["thumb"] for m in idx["models"] if m["id"] == "rover")
pages = {"home": home, "builder": page("builder", "builder.bundle.js"), "code": page("code", "code.bundle.js")}
b64 = {k: base64.b64encode(v.encode("utf-8")).decode() for k, v in pages.items()}
data = json.dumps(files, separators=(",", ":")).replace("</", "<\\/")
media_json = json.dumps(media).replace("</", "<\\/")

out = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="color-scheme" content="only light" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Robot Simulator for LEGO® Education SPIKE™ Prime</title>
<style>
  html,body{{margin:0;height:100%;background:#f4f2ec;font:16px "Segoe UI",system-ui,Arial,sans-serif;color:#1d232b}}
  iframe{{position:fixed;inset:0;width:100%;height:100%;border:0;display:none;background:#f4f2ec}}
  #boot{{position:fixed;inset:0;display:grid;place-items:center;text-align:center}}
</style>
</head>
<body>
<div id="boot"><div><b>Robot Simulator</b><br><span style="color:#5f6977">Loading… (this one file holds every part, so it takes a few seconds)</span></div></div>
<script type="application/json" id="spike-files">{data}</script>
<script type="application/json" id="spike-media">{media_json}</script>
<script type="text/plain" id="page-builder">{b64["builder"]}</script>
<script type="text/plain" id="page-code">{b64["code"]}</script>
<script type="text/plain" id="page-home">{b64["home"]}</script>
<script>
  window.SPIKE_AUTHOR = {json.dumps(author)};
  window.SPIKE_HERO = {json.dumps(hero)};
  window.SPIKE_FILES = JSON.parse(document.getElementById("spike-files").textContent);
  window.SPIKE_MEDIA = JSON.parse(document.getElementById("spike-media").textContent);
  function decode(id) {{
    var s = atob(document.getElementById(id).textContent.trim()), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return new TextDecoder().decode(b);
  }}
  var PAGES = {{ home: decode("page-home"), builder: decode("page-builder"), code: decode("page-code") }}, frames = {{}};
  window.SPIKE_GO = function (name, robot, open) {{
    Object.keys(frames).forEach(function (k) {{ frames[k].style.display = "none"; }});
    // the coding page is reopened each time so it picks up the robot just built; the builder too when asked to open the model list
    if ((name === "code" || open) && frames[name]) {{ frames[name].remove(); delete frames[name]; }}
    if (!frames[name]) {{
      var f = document.createElement("iframe");
      f.title = {{ home: "Robot Simulator", builder: "Robot Builder", code: "Robot Code" }}[name];
      var extra = (robot ? "window.SPIKE_ROBOT = " + JSON.stringify(robot) + ";" : "") + (open ? "window.SPIKE_OPEN = " + JSON.stringify(open) + ";" : "");
      f.srcdoc = PAGES[name].replace("<!--SPIKE_ROBOT-->", extra ? "<script>" + extra + "<\\/script>" : "");
      document.body.appendChild(f); frames[name] = f;
    }}
    frames[name].style.display = "block";
    document.title = {{ home: "Robot Simulator", builder: "Robot Builder · Robot Simulator", code: "Robot Code · Robot Simulator" }}[name];
    document.getElementById("boot").style.display = "none";
  }};
  SPIKE_GO("home");
</script>
</body>
</html>
"""
dist = root / "dist"; dist.mkdir(exist_ok=True)
(dist / "Robot-Simulator.html").write_text(out, encoding="utf-8")
print("wrote", dist / "Robot-Simulator.html", f"{len(out.encode()) / 1e6:.1f} MB", "author:", repr(author))
