"""Builds the bare CFF font used by the tests (src/engine/fixtures/test-cff.cff) from Liberation Sans (OFL 1.1).

Only the printable ASCII letters are copied: the diacritics are left out on purpose, so a test can check that
missing letters come from the closest Liberation font. Run: python scripts/make-cff-fixture.py
"""
import os
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.ttLib import TTFont

here = os.path.dirname(os.path.abspath(__file__))
src = TTFont(os.path.join(here, "..", "public", "fonts", "liberation", "LiberationSans-Regular.ttf"))
cmap = src.getBestCmap()
glyf = src.getGlyphSet()
hmtx = src["hmtx"]
upm = src["head"].unitsPerEm

names = [".notdef"]
chars = {}
for cp in range(0x20, 0x7F):
    g = cmap.get(cp)
    if g and g not in names:
        names.append(g)
        chars[cp] = g

scale = 1000 / upm
charstrings = {}
widths = {}
for n in names:
    w = round(hmtx[n][0] * scale)
    pen = T2CharStringPen(w, None)
    from fontTools.pens.transformPen import TransformPen
    glyf[n].draw(TransformPen(pen, (scale, 0, 0, scale, 0, 0)))
    charstrings[n] = pen.getCharString()
    widths[n] = w

fb = FontBuilder(1000, isTTF=False)
fb.setupGlyphOrder(names)
fb.setupCharacterMap(chars)
fb.setupCFF("FoaieTestSans", {"FullName": "Foaie Test Sans", "FamilyName": "Foaie Test Sans", "Weight": "Regular"}, charstrings, {})
fb.setupHorizontalMetrics({n: (widths[n], 0) for n in names})
fb.setupHorizontalHeader(ascent=905, descent=-212)
fb.setupNameTable({"familyName": "Foaie Test Sans", "styleName": "Regular"})
fb.setupOS2()
fb.setupPost()
data = fb.font["CFF "].compile(fb.font)
out = os.path.join(here, "..", "src", "engine", "fixtures", "test-cff.cff")
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, "wb") as f:
    f.write(data)
print(out, len(data), "bytes", len(names), "glyphs", file=sys.stderr)
