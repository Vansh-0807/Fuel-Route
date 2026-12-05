#!/usr/bin/env python3
"""
Build a single self-contained preview from the Django template.

The Django deliverable is templates/route_planner/index.html plus the files under
static/route_planner/. This script inlines each one in the exact order the template
loads them (so the load order lives in index.html only, not here) and drops the
Leaflet CDN tags, which a sandboxed preview iframe cannot fetch.

    python3 tools/build_preview.py     # -> ../fuelroute-preview.html
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = ROOT / "templates" / "route_planner" / "index.html"
STATIC = ROOT / "static"   # {% static "route_planner/..." %} resolves below here
OUT = ROOT.parent / "fuelroute-preview.html"

DEMO = (
    "<script>\n"
    "  // Preview build: run fully offline against generated demo data.\n"
    "  window.FUELROUTE_DEMO = true;\n"
    "  window.FUELROUTE_PREFILL = { start: 'Los Angeles, CA', finish: 'New York, NY' };\n"
    "</script>\n"
)

INLINE_CSS = re.compile(
    r'[ \t]*<link rel="stylesheet" href="\{% static \'(?P<path>[^\']+)\' %\}">'
)
INLINE_JS = re.compile(
    r'[ \t]*<script src="\{% static \'(?P<path>[^\']+)\' %\}"></script>'
)

html = TEMPLATE.read_text(encoding="utf-8").replace("{% load static %}", "")

# ---- drop the Leaflet CDN tags (no network inside a preview iframe) ----
html = re.sub(r'\s*<link rel="preconnect"[^>]*>', "", html)
html = re.sub(r'\s*<link rel="stylesheet" href="https://unpkg\.com/leaflet@[^"]*">', "", html)
html = re.sub(
    r'\s*<script src="https://unpkg\.com/leaflet@[^"]*"\s*\n?\s*onerror="[^"]*"></script>',
    "",
    html,
)
html = html.replace("<script>\n  window.__leafletFailed = false;\n</script>\n", "")

counts = {"css": 0, "js": 0}


def read(rel):
    path = STATIC / rel
    if not path.is_file():
        raise SystemExit(f"template references a missing file: static/{rel}")
    return path.read_text(encoding="utf-8")


def css_sub(m):
    counts["css"] += 1
    return "<style>\n" + read(m.group("path")) + "\n  </style>"


def js_sub(m):
    rel = m.group("path")
    prefix = DEMO if rel.endswith("mock.js") else ""
    counts["js"] += 1
    return prefix + "<script>\n" + read(rel) + "\n</script>"


html = INLINE_CSS.sub(css_sub, html)
html = INLINE_JS.sub(js_sub, html)

# tidy the now-odd comments around the mock script
html = html.replace("<!-- Demo data (remove once /api/route/ is live) -->\n", "")
html = html.replace("<!-- App: core -> api -> map -> ui -> main (order matters, no bundler) -->\n", "")

assert "{% static" not in html, "unreplaced static tag left in the preview"
OUT.write_text(html, encoding="utf-8")
print(
    f"wrote {OUT} ({len(html) / 1024:.1f} KB) — inlined {counts['css']} css, {counts['js']} js files"
)
