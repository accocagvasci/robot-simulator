"""Insert tools/about.html (the About/credits panel) into the builder and code pages, replacing any old copy."""
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
snippet = (root / "tools" / "about.html").read_text(encoding="utf-8").strip()
for page in ["index.html", "builder/index.html", "code/index.html"]:
    p = root / page
    t = p.read_text(encoding="utf-8")
    t = re.sub(r"<!-- ABOUT:START.*?ABOUT:END -->\n?", "", t, flags=re.S)
    t = t.replace("</body>", snippet + "\n</body>", 1)
    p.write_text(t, encoding="utf-8")
    print("about panel ->", page)
