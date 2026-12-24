# /// script
# requires-python = ">=3.13"
# dependencies = ["fonttools", "brotli", "uharfbuzz"]
# ///
"""Copies the fonts, and writes src/glyphs.json: the film's document, where the font puts every character of it,
and the colors of the themes. It all comes from the real font, so lifted letters land exactly where it draws them."""
import io, json, os, re, sys
import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
FILM = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
REPO = os.path.join(FILM, "..")
sys.path.insert(0, REPO + "/font")
from build import DRAWN, FACES, stand_in

TEXT = """# Now it streams 🚀

Open **bold** and `code` already
look right before they close.

- Emoji ✅ ⚠ 🎉 🔥 👀
- GitHub themes

```diff
- font-family: Geist;
+ font-family: Geist Markdown;
```"""
MEASURE = 19

os.makedirs(f"{FILM}/public/assets/fonts", exist_ok=True)
for source, name in (("font/sources/Geist.ttf", "Geist"), ("font/sources/GeistMono.ttf", "GeistMono"), ("package/geist-markdown.woff2", "GeistMarkdown")):
    f = TTFont(f"{REPO}/{source}")
    f.flavor = "woff2"
    f.save(f"{FILM}/public/assets/fonts/{name}.woff2")

path = f"{REPO}/public/GeistMarkdown.ttf"
tt = TTFont(path)
outlines, layers, em = tt.getGlyphSet(), tt["COLR"].ColorLayers, tt["head"].unitsPerEm
down = -tt["hhea"].descent
font = hb.Font(hb.Face(hb.Blob.from_file_path(path)))
font.set_variations({"MEAS": MEASURE})
SCALES = list(dict.fromkeys(f[1] for f in FACES.values()))


def flat(text):
    """As package/flat.js, without the padding"""
    text = "".join(chr(stand_in(c)) if c in DRAWN else c for c in text)
    return "\u240a" + text.replace("\n", "\u240a").replace(" ", "\u00a0")


def shape(text):
    buf = hb.Buffer()
    buf.add_str(flat(text).ljust(33, "\u202f"))
    buf.guess_segment_properties()
    hb.shape(font, buf)
    glyphs, pen = [], 0
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        name = tt.getGlyphName(info.codepoint)
        x, y = pos.y_offset + down, pen + pos.x_offset
        pen += pos.x_advance
        letter, emoji = re.match(r"d\.(\w+)\.[0-9a-f]{4}$", name), re.match(r"d\.E(\d)C?\.[0-9a-f]{5}$", name)
        size = FACES[letter[1]][1] if letter else SCALES[int(emoji[1])] if emoji else 0
        glyphs.append((info.cluster - 1, name, x, y, size))
    return glyphs, pen


def draw(parts, x=0, y=0):
    """Outlines of glyphs [(name, x, y)], one path per color: tiles of one panel become one shape."""
    pens = {}
    for name, gx, gy in parts:
        for part, color in [(l.name, l.colorID) for l in layers.get(name, [])] or [(name, 0xFFFF)]:
            svg = pens.setdefault(-1 if color == 0xFFFF else color, SVGPathPen(outlines))
            outlines[part].draw(TransformPen(svg, (0, 1, 1, 0, gx - x, gy - y)))   # sideways text: font x runs down the page
    return [{"color": color, "d": pen.getCommands()} for color, pen in pens.items() if pen.getCommands()]


# The finished page: a shape per letter, and one per line for its panels, bullets and boxes. Rigid ones keep together.
final, height = shape(TEXT)
lines, fences = [0], [i for i, line in enumerate(TEXT.split("\n")) if line.startswith("```")]
for char in TEXT:
    lines.append(lines[-1] + (char == "\n"))
CHIP = 2
page, decor = [], {}
for i, name, x, y, size in final:
    row = lines[i + 1]                        # a line's panel and bullet hang on the break before it
    plate = fences[0] <= row <= fences[1]     # a code block moves as one
    row = fences[0] if plate else row
    if size:
        if paths := draw([(name, 0, 0)]):
            page.append({"x": x / em, "y": y / em, "row": row, "rigid": plate or any(p["color"] == CHIP for p in paths), "paths": paths})
    else:
        decor.setdefault(row, []).append((name, x, y))
for row, parts in decor.items():
    if paths := draw(parts):
        page.insert(0, {"x": 0, "y": 0, "row": row, "rigid": True, "paths": paths})

palettes = {"dark": ["#%02x%02x%02x" % (c.red, c.green, c.blue) for c in tt["CPAL"].palettes[1]]}
for name, colors in re.findall(r"@font-palette-values --(\S+) \{(.*?)\}", open(f"{REPO}/public/themes.css").read(), re.S):
    palettes[name] = re.findall(r"^\s+\d+ (#\w+)", colors, re.M)

json.dump({"text": flat(TEXT), "measure": MEASURE, "em": em, "height": height / em, "rows": len(TEXT.split("\n")), "palettes": palettes, "page": page},
          open(f"{FILM}/src/glyphs.json", "w"))
print(len(TEXT), "characters", len(page), "shapes", f"{height / em:.1f} em tall", {k: len(v) for k, v in palettes.items()})
