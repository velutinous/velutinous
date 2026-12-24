"""Rebuild glyphs.json from the Inter fonts (needs: pip install fonttools).
Only run this to add characters or weights; the map build itself needs no fonts.
Usage: python3 extract-glyphs.py /usr/share/fonts/opentype/inter"""
import json, os, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 -.,:·"
out = {}
for key, name in {"regular": "Inter-Medium", "bold": "Inter-SemiBold", "black": "Inter-Black"}.items():
    font = TTFont(os.path.join(sys.argv[1], name + ".otf"))
    gs, cmap, k = font.getGlyphSet(), font.getBestCmap(), 1000 / font["head"].unitsPerEm
    out[key] = {}
    for ch in CHARS:
        g = gs[cmap[ord(ch)]]
        pen, box = SVGPathPen(gs, ntos=lambda v: str(round(v))), BoundsPen(gs)
        g.draw(TransformPen(pen, (k, 0, 0, -k, 0, 0)))
        g.draw(TransformPen(box, (k, 0, 0, -k, 0, 0)))
        out[key][ch] = {"w": round(g.width * k), "d": pen.getCommands(), "b": [round(v) for v in box.bounds] if box.bounds else None}
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "glyphs.json")
json.dump(out, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
print("wrote", path, os.path.getsize(path), "bytes")
