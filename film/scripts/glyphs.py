# /// script
# requires-python = ">=3.13"
# dependencies = ["fonttools", "brotli", "uharfbuzz"]
# ///
"""Copies the fonts, and writes src/glyphs.json: where the font puts every character of the film's document.
Positions and outlines come from the real font, so the letters land exactly where it draws them."""
import json, os, re, sys
import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
FILM = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
REPO = os.path.join(FILM, "..")
sys.path.insert(0, REPO + "/font")
from build import FACES
import parser as P

TEXT = """# Raw markdown

One **text node**, drawn by a *font*.
Parsing and line breaks are OpenType rules.

- [x] Headings, lists, `code`
- [x] Tables and wrapping

```js
const text = "still plain"
```"""
MEASURE = 27

for source, name in (("font/sources/Geist.ttf", "Geist"), ("font/sources/GeistMono.ttf", "GeistMono"), ("package/geist-markdown.woff2", "GeistMarkdown")):
    f = TTFont(f"{REPO}/{source}")
    f.flavor = "woff2"
    f.save(f"{FILM}/public/assets/fonts/{name}.woff2")

path = f"{REPO}/public/GeistMarkdown.ttf"
tt = TTFont(path)
outlines, layers, em = tt.getGlyphSet(), tt["COLR"].ColorLayers, tt["head"].unitsPerEm
dark = ["#%02x%02x%02x" % (c.red, c.green, c.blue) for c in tt["CPAL"].palettes[1]]
down = -tt["hhea"].descent
font = hb.Font(hb.Face(hb.Blob.from_file_path(path)))
font.set_variations({"MEAS": MEASURE})
buf = hb.Buffer()
buf.add_str("\u240a" + TEXT.replace("\n", "\u240a").replace(" ", "\u00a0"))
buf.guess_segment_properties()
hb.shape(font, buf)

glyphs, pen = [], 0
for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
    name = tt.getGlyphName(info.codepoint)
    paths = []
    for part, color in [(l.name, l.colorID) for l in layers.get(name, [])] or [(name, 0xFFFF)]:
        svg = SVGPathPen(outlines)
        outlines[part].draw(TransformPen(svg, (0, 1, 1, 0, 0, 0)))      # sideways text: font x runs down the page
        if svg.getCommands():
            paths.append({"d": svg.getCommands(), "fill": dark[color] if color != 0xFFFF else ""})
    if paths:
        letter = re.match(r"d\.(\w+)\.[0-9a-f]{4}$", name)
        glyphs.append({"i": info.cluster - 1, "x": (pos.y_offset + down) / em, "y": (pen + pos.x_offset) / em,
                       "size": FACES[letter[1]][1] if letter else 0, "paths": paths})
    pen += pos.x_advance
# What the parser knows about each character: the block its line belongs to, and its typeface.
chars = [P.classify(c) for c in "\n" + TEXT]
for name, how, state, step in P.PASSES[:2]:
    rows = [i for i, c in enumerate(chars) if how != "lines" or c[0] == "nl"]
    for i in reversed(rows) if how == "reverse" else rows:
        state, chars[i] = step(state, chars[i])
blocks = []
for c in chars:
    if c[0] in ("ln", "soft"):
        blocks.append(c[1] if c[0] == "ln" else blocks[-1])
faces = [s[-1] if s[0] in ("v", "sp") else "" for s in P.run("\n" + TEXT)[1:]]

json.dump({"blocks": blocks, "faces": faces, "text": TEXT, "measure": MEASURE, "em": em, "height": pen / em, "glyphs": glyphs}, open(f"{FILM}/src/glyphs.json", "w"))
print(len(glyphs), "glyphs", f"{pen / em:.1f} em tall")
