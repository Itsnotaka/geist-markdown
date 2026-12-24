# /// script
# requires-python = ">=3.13"
# dependencies = ["fonttools", "brotli", "uharfbuzz"]  # uharfbuzz makes fonttools pack the tables fast
# ///
"""Build GeistMarkdown.ttf / .woff2.

MEAS = 0   line mode: every line is shaped on its own (textarea, Slack, TextEdit).
MEAS = em  document mode: the text is one run, the font wraps it to MEAS ems and
           lays it out. Glyphs are stored rotated a quarter turn, for
           `writing-mode: vertical-lr; text-orientation: sideways`, so the run's
           length is the height of the document and CSS sizes the box.
"""
import io, json, os, re
from collections import Counter
import brotli
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from math import cos, pi, sin
from fontTools.fontBuilder import FontBuilder
from fontTools.otlLib.builder import buildAnchor, buildCoverage, buildMark2Record, buildMarkArray, buildMarkGlyphSetsDef, buildStatTable
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.roundingPen import RoundingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable, woff2
from fontTools.ttLib.tables import otTables as ot
from fontTools.ttLib.tables.TupleVariation import TupleVariation
from fontTools.varLib import builder, featureVars, instancer
from fst import FILTER_SET, IGNORE_BASE, IGNORE_LIGATURES, IGNORE_MARKS, Compiler, as_array
import parser as P

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
WORDS = IGNORE_BASE | IGNORE_LIGATURES | 31 << 8     # lookup flag: skip all but the symbols of the line breaker
TYPED = 2 << 8              # skip symbols and joiners
EM = 500                    # 64 em panels have to fit in int16
UNIT = 9.6                  # wrap resolution, units per em. Rounding Geist and Geist Mono to it nearly cancels out
MIN_MEAS, MAX_MEAS = 12, 64
WORD_CAP = 190              # longest word that moves to the next line, in units
CELL_CAP, CELL_STEP = 285, 5
COLS = 8
LAP = .07                   # how far the background of code runs under the next letter: a pixel, or browsers show the seams
FAMILY = "Geist Markdown"

SOURCES = {"R": ("Geist", 400), "B": ("Geist", 600), "I": ("Geist-Italic", 400), "BI": ("Geist-Italic", 600),
           "H": ("Geist", 680), "M": ("GeistMono", 400)}
# Browsers give emoji a run of their own, so package/flat.js puts other symbols in their place.
DRAWN = re.search(r"drawn = \[\.\.\.'(.+)'\]", open(f"{HERE}/../package/flat.js").read())[1]
EMOJI_COLORS = {"added": "\u2705\u2714\u2611\U0001f7e2", "removed": "\u274c\u2716\u2757\u26d4\u2764\U0001f6ab\U0001f6d1\U0001f534\U0001f6a8",
                "warn": "\u26a0\u2b50\u26a1\U0001f7e1", "link": "\U0001f535\u2139"}
stand_in = lambda ch: 0x1FB3C + DRAWN.index(ch)
OTHER = 0x1FB3C + len(DRAWN)    # any other emoji
#        source scale colour deco
FACES = {
    "R": ("R", 1, None, None), "B": ("B", 1, None, None), "I": ("I", 1, None, None), "BI": ("BI", 1, None, None),
    "LK": ("R", 1, "link", "under"), "LB": ("B", 1, "link", "under"), "ST": ("R", 1, "muted", "strike"),
    "C": ("M", .875, None, "chip"), "H1": ("H", 1.9, None, None), "H2": ("H", 1.45, None, None),
    "H3": ("H", 1.2, None, None), "H4": ("H", 1, None, None), "Q": ("R", 1, "muted", None),
    "QI": ("I", 1, "muted", None), "TH": ("B", 1, None, None), "OM": ("R", 1, "muted", None),
    "Kw": ("M", .875, None, None), "Kc": ("M", .875, "comment", None), "Ks": ("M", .875, "string", None),
    "Kn": ("M", .875, "number", None), "Kk": ("M", .875, "keyword", None), "Kf": ("M", .875, "function", None),
    "Ka": ("M", .875, "added", None), "Kr": ("M", .875, "removed", None),
}
# The uncolored face with the same shapes. Color layers use its glyphs: when a layer is itself a color glyph,
# Firefox paints it with the default palette.
PLAIN = {("R", 1): "R", ("B", 1): "B", ("I", 1): "I", ("M", .875): "Kw"}
COLORS = {  # light, dark
    "link": ("#0068d6", "#52a8ff"), "muted": ("#666666", "#a1a1a1"), "chip": ("#eeeeee", "#2a2a2a"),
    "panel": ("#f5f5f5", "#1a1a1a"), "border": ("#dcdcdc", "#3a3a3a"), "comment": ("#717171", "#8f8f8f"),
    "string": ("#107d32", "#62c073"), "number": ("#005ff2", "#52a8ff"), "keyword": ("#bd2864", "#f75f8f"),
    "function": ("#7d00cc", "#bf7af0"), "check": ("#ffffff", "#0a0a0a"),
    "added": ("#107d32", "#62c073"), "removed": ("#c62128", "#ff6166"), "warn": ("#a35200", "#ffb224"),
}
COLOR_ID = {n: i for i, n in enumerate(COLORS)}
FG = 0xFFFF
KEYWORDS = {
    "": """as async await break case catch class const continue def default do elif else enum export extends false
final finally fn for from func function if impl import in interface let match mod mut new nil None null or not and
package pass pub public private raise return self static struct super switch this throw trait true True False try
type typeof undefined use using var void while with yield""",
    "c": """abstract as async await bool boolean break byte case catch chan char class const constructor continue data
default defer delete do double else enum export extends extension false final finally float for foreach from func
fun function get go goto guard if implements import in instanceof int interface internal is let long map namespace
new nil null object of override package private protected protocol public range readonly return select set short
static string struct super switch this throw throws true try type typeof undefined union unsigned using val var
virtual void when where while yield""",
    "rust": """as async await break const continue crate dyn else enum extern false fn for if impl in let loop match
mod move mut pub ref return self Self static struct super trait true type unsafe use where while""",
    "hash": """and as assert async await begin break case class continue def del do done elif else elsif end ensure
esac except export False false fi finally for from function global if import in is lambda local match module nil
None nonlocal not null or pass raise require rescue return self super then True true try unless until while with yield""",
    "sql": """add all alter and as asc begin between by case check column commit constraint create cross default delete
desc distinct drop else end exists false foreign from full group having if in index inner insert into is join key
left like limit not null offset on or order outer over partition primary references returning right rollback select
set table then true union unique update using values view when where with""",
    "css": """charset container extend forward import important include keyframes layer media mixin property supports use""",
}

# What text is like. It decides which cases the lookups are fast at, not what they do.
SAMPLE = open(f"{HERE}/sources/sample.md").read()
# letters per thousand characters of running text
ENGLISH = dict(zip(" etaoinshrdlcumwfgypbvk.,", (170, 102, 75, 65, 62, 57, 57, 53, 50, 49, 34, 33, 23, 23, 20, 19, 18, 16, 16, 15, 12, 8, 6, 9, 9)))

# line kind: (line height, type scale), in em
LINE = {"P": (1.6, 1), "P0": (0, 1), "H1": (2.3, 1.9), "H2": (1.85, 1.45), "H3": (1.7, 1.2), "H4": (1.6, 1), "Q": (1.6, 1),
        "K": (1.5, .875), "FO": (.8, 1), "FC": (.8, 1), "HR": (.6, 1), "TH": (2.1, 1), "TR": (2.1, 1), "TS": (0, 1), "BL": (0, 1)}
for t in ("UL", "OL", "TU", "TD"):
    for l in "012":
        LINE[t + l] = (1.6, 1)
GAP = {"H1": 1.2, "H2": 1.3, "H3": 1.0}     # space above a block, .8 for the rest
INDENT = {"L0": 1.6, "L1": 3.2, "L2": 4.8, "Q": 1.2}


LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
IDENT = LETTERS + "0123456789_"


def occurs(face, u):
    """Some faces only ever hold a few characters: list numbers, code numbers, keywords, function names."""
    c = P.classify(chr(u))
    return {"OM": c in ("d", ".", ")"), "Kn": c in ("a", "x", "d", ".", "#"), "Kk": chr(u) in LETTERS, "Kf": chr(u) in IDENT}.get(face, True)


def em(v):
    return round(v * EM)


class Font:
    def __init__(self):
        self.glyphs, self.adv, self.colr = {}, {}, {}
        self.bases, self.marks = [], []

    def add(self, name, glyph, adv=0, mark=True):
        (self.marks if mark else self.bases).append(name)
        self.glyphs[name], self.adv[name] = glyph, adv
        return name


def load_sources():
    chars, out = None, {}
    want = list(range(0x20, 0x7f)) + list(range(0xa0, 0x100)) + [0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d,
        0x2022, 0x2026, 0x20ac, 0x2122, 0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2248, 0x2260, 0x2264, 0x2265, 0x25cb, 0x25cf]
    trees = [0x2500, 0x2514, 0x251c]       # file trees, only in Geist Mono
    for key, (file, wght) in SOURCES.items():
        f = instancer.instantiateVariableFont(TTFont(f"{HERE}/sources/{file}.ttf"), {"wght": wght})
        cm, gs, upm = f.getBestCmap(), f.getGlyphSet(), f["head"].unitsPerEm
        out[key] = {}
        for u in want + trees:
            if u in cm:
                pen = DecomposingRecordingPen(gs)
                gs[cm[u]].draw(pen)
                out[key][u] = (pen, gs[cm[u]].width / upm)
        if key == "R":
            hh = f["hhea"]
            out["metrics"] = (hh.ascent / upm, -hh.descent / upm)
            out["date"] = f["head"].modified
        if key != "M":
            chars = set(out[key]) if chars is None else chars & set(out[key])
    for u in chars:
        out["M"].setdefault(u, out["R"][u])
    for u in trees:
        for key in SOURCES:
            out[key].setdefault(u, out["M"][u])
    f = TTFont(f"{HERE}/sources/NotoEmoji.ttf")
    gs, k = f.getGlyphSet(), .92 * 1000 / f["head"].unitsPerEm      # outline() expects 1000 units per em
    emoji = {}
    for ch in DRAWN:
        g, pen = f.getBestCmap()[ord(ch)], DecomposingRecordingPen(gs)
        gs[g].draw(TransformPen(pen, (k, 0, 0, k, 0, 0)))
        emoji[stand_in(ch)] = (pen, gs[g].width * k / 1000)
    pen = DecomposingRecordingPen({})
    for poly in ring(.12, -.1, 1.02, .8, .22, .06):
        pen.moveTo((poly[0][0] * 1000, poly[0][1] * 1000))
        for x, y in poly[1:]:
            pen.lineTo((x * 1000, y * 1000))
        pen.closePath()
    emoji[OTHER] = (pen, 1.14)
    return out, sorted(chars | set(trees)), emoji


def outline(rec, scale, turn, upright=False):
    """upright: round the coordinates first and turn the shape after that. A half rounds the other way on a turned axis."""
    s = scale * EM / 1000
    pen = TTGlyphPen(None)
    if upright:
        turned = TransformPen(pen, (0, 1, -1, 0, 0, 0) if turn else (1, 0, 0, 1, 0, 0))
        rec.replay(TransformPen(RoundingPen(turned), (s, 0, 0, s, 0, 0)))
        return pen.glyph()
    rec.replay(TransformPen(RoundingPen(pen), (0, s, -s, 0, 0, 0) if turn else (s, 0, 0, s, 0, 0)))
    return pen.glyph()


def reuse(glyphs, name, k, turn):
    """A reference to another glyph, scaled, and turned from upright to sideways (1) or back (-1).
    Page space is x right, y up. Sideways text runs down the page, so its x is down and its y is right."""
    pen = TTGlyphPen(glyphs, handleOverflowingTransforms=False)
    pen.addComponent(name, (0, turn * k, -turn * k, 0, 0, 0) if turn else (k, 0, 0, k, 0, 0))
    return pen.glyph()


def shapes(polys, turn=False, down=0):
    """Polygons in em, page space."""
    pen = TTGlyphPen(None)
    for poly in polys:
        pts = [(-em(y), em(x) - down) if turn else (em(x), em(y)) for x, y in poly]
        pen.moveTo(pts[0])
        for p in pts[1:]:
            pen.lineTo(p)
        pen.closePath()
    return pen.glyph()


def box(x0, y0, x1, y1):
    return [(x0, y0), (x0, y1), (x1, y1), (x1, y0)]


def rbox(x0, y0, x1, y1, r, corners="abcd"):
    """Rounded box; corners a..d = bottom-left, top-left, top-right, bottom-right."""
    pts = []
    for c, cx, cy, a0 in (("a", x0 + r, y0 + r, 1.5), ("b", x0 + r, y1 - r, 1), ("c", x1 - r, y1 - r, .5), ("d", x1 - r, y0 + r, 0)):
        if c in corners:
            pts += [(cx + r * cos((a0 - i / 12) * pi), cy + r * sin((a0 - i / 12) * pi)) for i in range(7)]
        else:
            pts.append({"a": (x0, y0), "b": (x0, y1), "c": (x1, y1), "d": (x1, y0)}[c])
    return pts


def ring(x0, y0, x1, y1, r, w):
    return [rbox(x0, y0, x1, y1, r), rbox(x0 + w, y0 + w, x1 - w, y1 - w, r - w)[::-1]]


def build(line, path):
    """line: include line mode. Without it the font is smaller, which is what the website loads."""
    modes = "ld" if line else "d"
    src, chars, emoji = load_sources()
    ascent, descent = src["metrics"]
    down = em(descent)      # with line-height: normal the baseline sits this far from the left edge
    F, C = Font(), Compiler()
    empty = TTGlyphPen(None).glyph
    F.add(".notdef", empty(), em(.5), mark=False)

    # ---- glyphs
    name = {}               # (mode, face, codepoint) -> glyph
    cmap = {}
    for u in chars if line else ():
        name["l", "R", u] = cmap[u] = F.add("c%04x" % u, outline(src["R"][u][0], 1, False), em(src["R"][u][1]), mark=False)
    cmap[0x0A] = cmap[0x240A] = cmap[0x2028] = F.add("newline", empty(), 0, mark=False)
    # WebKit measures between line break opportunities. These let a page remove them all:
    cmap[0x202F] = F.add("joiner", empty())     # no-break, drawn as nothing
    if line:
        # WebKit gives every glyph that came from a space, deleted ones included, the advance of the
        # mapped space. Two glyphs come from each space, so map one of half the width.
        F.adv[cmap[0x20]] = F.adv[cmap[0xA0]] = em(src["R"][0x20][1] / 2)
        for u in (0x20, 0xA0):
            name["l", "R", u] = F.add("l.R.%04x" % u, empty(), em(src["R"][0x20][1]), mark=False)
    stored = {("R", u): (cmap[u], 1, False) for u in chars} if line else {}      # (source, codepoint) -> glyph, size, turned
    for u, (rec, w) in emoji.items() if line else ():
        cmap[u] = F.add("c%04x" % u, outline(rec, 1, False), em(w), mark=False)
        stored["E", u] = cmap[u], 1, False
    cmap[ord(P.END)] = F.add("caret", empty(), 0, mark=False)
    width = {"joiner": 0}   # drawn width of document glyphs

    def helper(key, polys, turn):
        n = "%s.%s" % ("d" if turn else "l", key)
        if n not in F.glyphs:
            F.add(n, shapes(polys, turn), 0, mark=turn)
        return n

    # Each letter shape is stored once, at its largest size, and every other face refers to it.
    # The small font has no upright shapes: every letter it draws is turned.
    def draw(n, s, scale, u, turn):
        first, size, turned = stored.setdefault((s, u), (n, scale, turn))
        rec = emoji[u][0] if s == "E" else src[s][u][0]
        return outline(rec, scale, turn, s in "RE") if n == first else reuse(F.glyphs, first, scale / size, turn - turned) if rec.value else empty()

    for face, (s, scale, color, deco) in FACES.items():
        for u in chars:
            w = src[s][u][1] * scale
            for mode in modes:
                if (mode, face, u) in name or mode == "l" and face[0] == "K" or not occurs(face, u):
                    continue
                turn = mode == "d"
                n = f"{mode}.{face}.{u:04x}"
                if deco == "chip":      # its size is that of the background
                    chip = helper("chip", [box(0, -.28, w + LAP, .95)], turn)
                    plain = f"{mode}.{PLAIN[s, scale]}.{u:04x}"
                    F.add(plain, draw(plain, s, scale, u, turn), mark=turn)
                if n not in F.glyphs:
                    F.add(n, reuse(F.glyphs, chip, 1, 0) if deco == "chip" else draw(n, s, scale, u, turn), 0 if turn else em(w), mark=turn)
                name[mode, face, u] = n
                if turn:
                    width[n] = em(w)
                layers = []
                paint = COLOR_ID.get(color, FG)
                if deco == "chip":
                    layers.append((chip, COLOR_ID["chip"]))
                if deco == "under":
                    layers.append((helper("under%d" % em(w), [box(0, -.17, w + .008, -.115)], turn), paint))
                if color or deco:
                    plain = f"{mode}.{PLAIN[s, scale]}.{u:04x}"
                    layers.append((cmap[u] if mode == "l" and PLAIN[s, scale] == "R" else plain, paint))
                if deco == "strike":
                    layers.append((helper("strike%d" % em(w), [box(0, .24, w + .008, .3)], turn), paint))
                if layers:
                    F.colr[n] = layers
    scales = list(dict.fromkeys(scale for _, scale, _, _ in FACES.values()))
    tint = {stand_in(ch): COLOR_ID[color] for color, chs in EMOJI_COLORS.items() for ch in chs}
    for u, (rec, w) in emoji.items():
        for face, (_, scale, _, deco) in FACES.items():
            for mode in modes:
                if mode == "l" and face[0] == "K":
                    continue
                turn, chip = mode == "d", deco == "chip"
                n = name[mode, face, u] = f"{mode}.E{scales.index(scale)}{'C' * chip}.{u:04x}"
                if n in F.glyphs:
                    continue
                back = [(helper("chip%d" % em(w * scale), [box(0, -.28, w * scale + LAP, .95)], turn), COLOR_ID["chip"])] * chip
                F.add(n, reuse(F.glyphs, back[0][0], 1, 0) if chip else draw(n, "E", scale, u, turn), 0 if turn else em(w * scale), mark=turn)
                if turn:
                    width[n] = em(w * scale)
                if chip or u in tint:
                    F.colr[n] = back + [(F.add(n + ".0", draw(n + ".0", "E", scale, u, turn), 0, mark=turn), tint.get(u, FG))]

    # Plain text is the most common, so without line mode the characters are mapped to its glyphs, and no lookup has to draw it.
    if not line:
        cmap.update({u: name["d", "R", u] for u in [*chars, *emoji]})
    cmap[0x2011], cmap[0x2502] = cmap[0x2D], cmap[0x7C]
    # WebKit measures up to a dash, even with a joiner, so package/flat.js writes others. The private ones are from before.
    cmap[0x2504], cmap[0x2501] = cmap[0xF7F0], cmap[0xF7F1] = cmap[0x2013], cmap[0x2014]

    # A color glyph and its layers. The first layer has a copy under the glyph's own name, for its size.
    def paint(n, layers, turn, adv=0):
        F.add(n, layers[0][0], adv, mark=turn)
        F.colr[n] = [(F.add(f"{n}.{i}", glyph, 0, mark=turn), color) for i, (glyph, color) in enumerate(layers)]
        return n

    caret = box(.05, -.2, .45, .87)
    for mode in modes:
        turn = mode == "d"
        ends = {key: (shapes([rbox(x0, -.28, x1, .95, .18, corners)], turn), COLOR_ID["chip"])
                for key, corners, x0, x1 in (("CL", "ab", .06, .288), ("CR", "cd", 0, .22))}
        for key, layers in (("CL", [ends["CL"]]), ("CR", [ends["CR"]]), ("CX", [ends["CR"], (shapes([[(x + .2, y) for x, y in caret]], turn), FG)])):
            n = paint(f"{mode}.{key}", layers, turn, 0 if turn else em(.28))
            width[n] = em(.28)
        width[F.add(f"{mode}.CU", shapes([caret], turn), 0 if turn else em(.5), mark=turn)] = 0
    paren = name["d", "Kw", 0x28]
    width[F.add("d.Kx.0028", reuse(F.glyphs, paren, 1, 0), 0)] = width[paren]

    # ink that belongs to a line, drawn from the bottom left corner of the line box
    def ink(n, layers, turn, adv=0):
        paint(n, [(shapes(p, turn, down if turn else 0), col) for p, col in layers], turn, adv)

    up = {k: (h - .71 * s) / 2 for k, (h, s) in LINE.items()}
    up["P0"] = up["P"]
    seam = .02
    B = COLOR_ID["border"]
    line_glyph = {}
    for kind, (h, s) in LINE.items():
        n = "d.line." + kind
        y = up[kind]
        lvl = int(kind[2]) if kind[:2] in ("UL", "OL", "TU", "TD") else 0
        x = 1.6 * lvl
        if kind == "Q":
            ink(n, [([box(0, 0, .18, h + seam)], B)], True)
        elif kind[:2] == "UL":
            dot = (x + .7, y + .12, x + 1, y + .42, .15)
            ink(n, [(ring(*dot, .05) if lvl == 1 else [rbox(*dot)], FG)], True)
        elif kind[:2] in ("TU", "TD"):
            sq = (x + .3, y - .13, x + 1.2, y + .77)
            if kind[1] == "U":
                ink(n, [(ring(*sq, .2, .07), COLOR_ID["muted"])], True)
            else:
                a, b = x + .3, y - .13
                tick = [(a + .2, b + .45), (a + .28, b + .53), (a + .4, b + .41), (a + .64, b + .68), (a + .72, b + .6), (a + .4, b + .25)]
                ink(n, [([rbox(*sq, .2)], COLOR_ID["link"]), ([tick], COLOR_ID["check"])], True)
        else:
            F.add(n, empty())
        line_glyph[kind] = n
    F.add("d.tab", empty())

    # Panels and rules are rows of small tiles. As one wide glyph they are too big for Skia's
    # glyph atlas, and the GPU path draws those after the text of the same run.
    fills = {"K": (0, 1.5 + seam, "", "panel"), "FO": (0, .8 + seam, "bc", "panel"), "FC": (0, .8 + seam, "ad", "panel"),
             "HR": (.27, .33, "", "border"), "TS": (-.03, .03, "", "border"), "TR": (-.03, .03, "", "border")}

    def tiles(kind, M):
        y0, y1, corners, color = fills[kind]
        out = []
        sizes = [2] * (M // 2) + [1] * (M % 2)
        for i, w in enumerate(sizes):
            side = "".join(c for c in corners if i == 0 and c in "ab" or i == len(sizes) - 1 and c in "cd")
            n = f"d.fill.{kind}.{w}{side}"
            if n not in F.glyphs:
                x1 = w if i == len(sizes) - 1 and side else w + seam
                paint(n, [(shapes([rbox(0, y0, x1, y1, .4, side)], True, down), COLOR_ID[color])], True)
                width[n] = em(w)
            out.append(n)
        return out

    def feed(h):            # the only glyphs with an advance: how far the page moves
        n = "feed%d" % em(h)
        if n not in F.glyphs:
            F.add(n, empty(), em(h), mark=False)
        return n

    lp = {}                 # line mode: what replaces a hidden prefix
    for l in range(3):
        x = 1.5 * l
        F.add(f"l.UL{l}", shapes([rbox(x + .4, .14, x + .68, .42, .14)]), em(x + 1.1), mark=False)
        F.add(f"l.OL{l}", empty(), em(x + .2), mark=False)
        ink(f"l.TU{l}", [(ring(x + .1, -.1, x + .95, .75, .2, .07), COLOR_ID["muted"])], False, em(x + 1.35))
        a, b = x + .1, -.1
        ink(f"l.TD{l}", [([rbox(a, b, a + .85, b + .85, .2)], COLOR_ID["link"]),
            ([[(a + .18, b + .42), (a + .26, b + .5), (a + .38, b + .38), (a + .6, b + .63), (a + .68, b + .55), (a + .38, b + .22)]], COLOR_ID["check"])], False, em(x + 1.35))
        for t in ("UL", "OL", "TU", "TD"):
            lp[f"{t}{l}"] = f"l.{t}{l}"
    ink("l.Q", [([box(0, -.45, .18, 1.17)], B)], False, em(1))
    ink("l.pipe", [([box(.4, -.45, .46, 1.17)], B)], False, em(.86))
    ink("l.HR", [([box(0, .27, 40, .33)], B)], False)
    lp.update(Q="l.Q", HR="l.HR", TS="l.HR", FO="l.HR")

    # ---- parsing
    # ---- parsing
    # the language of a fence, read before anything else so that the letters are still adjacent
    raw = lambda text: [[cmap[ord(c)], cmap[ord(c.upper())]] for c in text]
    tick, alnum = [cmap[0x60]], [cmap[u] for u in range(0x80) if chr(u).isalnum() or u == 0x5F]
    mark = {}
    for rules in dict.fromkeys(P.LANGUAGES.values()):
        F.add("fence." + rules, empty(), mark=False)
        mark[rules] = C.single({cmap[0x60]: "fence." + rules}, flag=TYPED)
    tables = [C.rule([], [tick], raw(lang) + tail, action) for lang, rules in sorted(P.LANGUAGES.items(), key=lambda item: -len(item[0]))
              for tail, action in (([alnum], []), ([], [(0, mark[rules])]))]
    named = C.lookup(6, tables, flag=TYPED)
    language = C.lookup(6, [C.rule([tick, tick], [tick], [alnum], [(0, named)])], flag=TYPED, name="language")
    F.add("gone", empty())
    F.add("end", empty())
    F.add("hole", empty())
    kind = {cmap[u]: P.classify(chr(u)) for u in [*chars, *emoji]}
    kind.update({"newline": "nl", "caret": "end"}, **{"fence." + rules: "`" + rules for rules in mark})
    expand = {g: [C.g(k), cmap[0x60] if g.startswith("fence.") else g] for g, k in kind.items()}

    if line:
        # WebKit moves the rest of its buffer for every insertion, so make one for two characters: a b -> A a B b.
        # Not from a space: the state after it would be a glyph that came from the space, and WebKit overrides the advance of those.
        classes = {}
        for g, (state, _) in expand.items():
            if not g.startswith("fence."):      # these change as well, so they cannot be second
                classes.setdefault(state, []).append(g)
        classes = dict(sorted(classes.items(), key=lambda item: item[0] not in C.gs(("a", "sp"))))     # tried in order, so letters and spaces first
        one, two = C.multiple(expand, flag=0), C.multiple({cmap[u]: [*expand[cmap[u]], "hole"] for u in range(0x21, 0x7F)}, flag=0)
        pairs = [([i], [(0, two), (2, C.single({"hole": state}, flag=0))]) for i, state in enumerate(classes, 1)]
        every = C.gs(P.ALPHABET)
        act = C.multiple({g: [C.g("nl"), g] for g in every})
        line_mode = [C.lookup(6, [C.one_then([cmap[u] for u in range(0x21, 0x7F)], classes.values(), pairs), C.rule([], [expand], [], [(0, one)])], flag=0, name="expand"),
                     C.lookup(6, [C.rule([every], [every], [], []), C.rule([], [[C.g("nl")]], [], []), C.rule([], [every], [], [(0, act)])], name="first")]
    doc = [language] + words_and_signs(C, expand, {ch: cmap[ord(ch)] for ch in LETTERS + "0123456789\\[]"})

    # Every pass takes the glyphs of the one before as they are, whatever state they still hold.
    alphabet, shared = {a: [C.g(a)] for a in [*P.ALPHABET, P.CONT, SPACE_WORD, WORD_2, NUMBER_2]}, []
    meanings = {doc[-1]: {g: meaning(a) for a, (g,) in alphabet.items()}}       # for the inspector, what glyphs stand for after a lookup
    row = P.symbols(SAMPLE)
    row = [SPACE_WORD if t[0][:1] == " " < t[0][1:2] else row[t.start()] for t in re.finditer(r" ?[A-Za-z][A-Za-z0-9]*|[0-9]+|.", SAMPLE, re.S)]
    for pname, how, q, step in together(P.PASSES, {"line_type": "pairs", "flank": "span", "emphasis_ok": "follow"}):
        step = in_turn(step, how == "reverse")
        among = {a: gs for a, gs in alphabet.items() if how != "lines" or a[0] in ("nl", "ln")}
        seen, places = Counter(), [i for i, x in enumerate(row) if x in among]
        state = q
        for i in reversed(places) if how == "reverse" else places:
            seen[state, row[i]] += 1
            state, row[i] = step(state, row[i])
        ids, after, stands = C.transducer(how, pname, among, q, step, seen)
        alphabet = {a: gs for a, gs in alphabet.items() if a not in among}
        for a, gs in after.items():
            alphabet.setdefault(a, []).extend(gs)
        meanings[ids[-1]] = {g: meaning(out, state, how == "reverse") for g, (state, out) in stands.items()}
        shared += ids
        if pname in ("blocks", "prefix", "flank", "emphasis", "emphasis_ok"):
            ids, alphabet = C.strip(alphabet)
            shared.append(ids)
        if pname == "blocks":       # from here on, a line feed inside a paragraph is a space
            soft = [g for a, gs in alphabet.items() if a[0] == "soft" for g in gs]
            doc.append(C.lookup(6, [C.rule([], [soft, ["newline"]], [], [(1, C.single({"newline": cmap[0x20]}, flag=0))])], flag=0))
    lines = [a for a in alphabet if a[0] == "ln"]
    marks = [a for a in alphabet if a[0] == "mk"]
    styled = [a for a in alphabet if a[0] in ("v", "tv", "sp")]
    of = lambda symbols: [g for a in symbols for g in alphabet[a]]

    # ---- symbol + character -> drawn glyph
    def drawn(mode, f, typed):
        """What the characters become in a face. typed is {codepoint: glyph}."""
        look = {"TH": "R" if mode == "l" else f, "Kx": "Kw"}.get(f, f)
        every = [*typed.values(), "newline", "caret"]
        if look not in FACES:
            return dict.fromkeys(every, look if look in F.glyphs else f"{mode}.{'CU' if f == 'Ku' else f}")
        m = {g: name[mode, look, u] for u, g in typed.items() if (mode, look, u) in name}
        if (mode, look, 0x20) in name:
            m["newline"] = m["caret"] = name[mode, look, 0x20]
        if f == "Kx":
            m[typed[0x28]] = "d.Kx.0028"
        return m

    # ---- line mode
    if line:
        typed = {u: cmap[u] for u in [*chars, *emoji]}
        look = {**{a: a[-1] for a in styled if a[-1][0] != "K"}, **dict.fromkeys([*lines, "h"], "gone"), **{a: lp.get(a[1], "gone") for a in marks},
                "pipe": "l.pipe", "tab": name["l", "R", 0x20]}
        rules = [(of(a for a in look if look[a] == f), C.single(drawn("l", f, typed), flag=0)) for f in dict.fromkeys(look.values())]
        line_mode += shared + [C.lookup(6, [C.after([*typed.values(), "newline", "caret"], rules)], flag=0, name="face.l")]
        line_mode.append(C.multiple({g: [lp[a[1]]] if a[1] in lp and a[1][:2] not in ("UL", "TU", "TD") else [] for a in lines for g in alphabet[a]}, name="line.prefix"))
        line_mode.append(C.multiple({g: [] for g in ["gone", *of(a for a in alphabet if a[0] != "ln")]}, name="line.clean", flag=0))

    # ---- document mode
    doc += shared
    typed = {u: name["d", "R", u] for u in [*chars, *emoji]}
    if line:
        doc.append(C.single({cmap[u]: g for u, g in typed.items()}, flag=0, name="turn"))
    # The characters are plain text already. The first one after any other symbol, and the letters and digits after that, change here.
    look = {**{a: a[-1] for a in styled}, **dict.fromkeys(["h", "pipe", *marks], "gone"), "tab": "d.tab"}
    becomes = {f: drawn("d", f, typed) for f in dict.fromkeys(look.values())}
    groups, acts = {}, {f: C.single(m, flag=0) for f, m in becomes.items() if f != "R"}
    for a in alphabet:
        faces = tuple(look.get(x) for x in parts(a))
        if None not in faces and set(faces) != {"R"}:
            groups.setdefault((faces[0], faces[-1]), []).extend(alphabet[a])
    # A symbol and a single sign become one glyph, without a rule in between. The shaper tries the signs in order.
    signs = sorted((c for c in " \u00a0!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"), key=lambda c: -SAMPLE.count(c.replace("\u00a0", " ")))
    doc.append(C.ligatures({(g, typed[ord(c)]): becomes[f][typed[ord(c)]] for a, f in look.items() if f[0] == "K" or a == "h"
                            for g in alphabet[a] for c in signs if typed[ord(c)] in becomes[f]}, flag=0))
    every, step = [*typed.values(), "caret"], 8

    def runs(first, faces):
        """Rules for a glyph and a run of characters after it. A run of more than `step` goes on from its last glyph."""
        draw = lambda one, rest, k: [(i, acts[f]) for i, f in enumerate([one] + [rest] * (k - 1), 1) if f != "R"]
        return [C.chain([], [every, *first], [every], {c: [([], [1] * k, [0], draw(*fs, k)) for k in range(1, step + 1)] + [([], [1] * step, [], draw(*fs, step) + [(step, more)])]
                                                       for c, fs in enumerate(faces, 2)})]
    ends = {f: sorted({becomes[f].get(typed[ord(ch)]) for ch in IDENT[:-1]} - {None}) for f in acts}
    more = len(C.lookups)       # it calls itself
    C.lookup(6, runs(list(ends.values()), [(f, f) for f in ends]), flag=0)
    doc.append(C.lookup(6, runs(list(groups.values()), list(groups)), flag=0, name="face.d"))

    code = IGNORE_BASE | IGNORE_LIGATURES | 2 << 8       # only drawn glyphs are visible to these lookups
    K = lambda f, s: [name["d", f, ord(ch)] for ch in s]
    word = K("Kw", IDENT + "$.") + K("Kn", "0123456789")
    act = C.single(dict(zip(K("Kw", LETTERS), K("Kk", LETTERS))), flag=0)
    signs = of(a for a in alphabet if parts(a)[0][0] == "v" and parts(a)[0][1] in KEYWORDS)
    seen = signs + [n for (mode, f, _), n in name.items() if mode == "d" and f[0] == "K"] + ["d.CU"] + of(lines)       # not a joiner
    begin, space, find, whole = [], K("Kw", " \u00a0"), {}, {}
    for n in {len(kw) for words in KEYWORDS.values() for kw in words.split()}:      # but not a part of a longer word
        rest, color = [1] * (n - 1), [(i, act) for i in range(n)]
        whole[n] = C.lookup(6, [C.chain([], [K("Kw", LETTERS)], [word, signs], {1: [([], rest, [1], []), ([], rest, [2, 1], []), ([], rest, [], color)]})], only=seen)
    for c, (rules, words) in enumerate(KEYWORDS.items(), 1):       # each letter is a class, so that a word is a row of numbers
        sets, spelling = {}, [K("Kw", {c, c.upper()} if rules == "sql" and c.islower() else c if rules != "sql" else "") for c in LETTERS]
        for kw in sorted(words.split(), key=len, reverse=True):
            assert len(kw) <= 16
            first, *rest = [LETTERS.index(ch) + 1 for ch in (kw.lower() if rules == "sql" else kw)]
            sets.setdefault(first, []).append(([], rest, [], [(0, whole[len(kw)])]))
        kw = "v", rules, "Kw"
        begin += [alphabet[kw], alphabet["both", kw, kw]]
        find[c] = C.lookup(6, [C.chain([], spelling, [], sets)], only=seen)
    n = len(begin) + 1
    doc.append(C.lookup(6, [C.chain([word, ["joiner"]], [*begin, K("Kw", LETTERS), space], [], {
        **{2 * c - 1: [([1], [n], [], []), ([2, 1], [n], [], []), ([], [n], [], [(1, lk)])] for c, lk in find.items()}, **{2 * c: [([], [n + 1, n], [], [(2, lk)]), ([], [n], [], [(1, lk)])] for c, lk in find.items()}})], flag=0, name="keyword"))
    doc.append(C.lookup(8, [C.rev_rule(K("Kw", "(") + K("Kf", IDENT), dict(zip(K("Kw", IDENT), K("Kf", IDENT))))], flag=code, name="function"))

    # measure: the symbols of a word -> the widths of its characters
    # Rounding errors add up along a line, so pick each face's threshold to cancel them on English text.
    nudge = {}
    for f in FACES:
        source, scale, _, _ = FACES[f]
        freq = [(em(src[source][ord(ch)][1] * scale) * UNIT / EM, n) for ch, n in ENGLISH.items()]
        drift = lambda b: abs(sum((round(w + b) - w) * n for w, n in freq))
        nudge[f] = min((b / 50 for b in range(-25, 26)), key=lambda b: (round(drift(b), 3), abs(b)))

    def units(n):
        return min(20, round(width[n] * UNIT / EM + nudge.get(n.split(".")[1] if n[:2] == "d." else "", 0)))
    by_width = {}
    for n in dict.fromkeys(n for (mode, f, _), n in name.items() if mode == "d" and f[0] != "K"):
        by_width.setdefault(0 if n.startswith("d.OM.") else units(n), []).append(n)
    for n in {f"d.{f}" for f in P.EDGES.values()}:
        by_width.setdefault(units(n), []).append(n)
    wraps = ["P", "H1", "H2", "H3", "H4", "Q", "L0", "L1", "L2"]
    room, widest = round(MAX_MEAS * UNIT), max(by_width)
    part = 3 * widest + 1   # more than any three letters
    # The order of these glyphs makes "plus x" and "minus k" constant glyph distances, which take a few bytes each.
    WORD = [C.g(("W", w)) for w in range(room + part)]                      # a word, or part of one, and its width
    S = [C.g(("S", r)) for r in range(room, -room - part - 3, -1)]          # units left on this line, less than 0 if a word is too long
    SP = [C.g(("SP", k)) for k in wraps]
    T = [C.g(("T", r)) for r in range(room + 1)]                            # units on a new line
    left = lambda r: S[room - r]

    # Every word gets a glyph after it for its width. A space becomes a place to break: what kind of line it is in, and the room on the next one
    flows = {k: P.wrap_kind(k) for _, k, *_ in lines if k not in ("K", "FO", "FC", "HR", "BL", "TH", "TR", "TS")}
    wide = {}
    def breaks(a):
        if a[0] != "sp":
            return []
        extra = units(name["d", a[2], 0x20]) - 2        # wide spaces of headings
        wide.setdefault(a[1], set()).add(extra > 0)
        return [WORD[max(0, extra)], C.g(("SP", a[1])), C.g(("T", a[1]))]
    # A character looks for that glyph from where it is, so text without a space would take quadratic time, and HarfBuzz would
    # give up on it. After this many symbols, each for a character or more, only that a word or a cell is long still counts.
    # So from there on, every 32nd symbol gets such a glyph too.
    solid = of(a for a in alphabet if a[0] != "sp" and all(x[0] in ("v", "tv") and x[-1][0] != "K" and x[-1] != "CU" for x in parts(a)))
    enough = max(WORD_CAP, CELL_CAP) // min(w for w in by_width if w) + 1
    F.add("hold", empty())
    doc.append(C.lookup(6, [C.chain([solid], [solid], [], {1: [([1] * (enough - 31), [1] * 31, [], [(31, C.single(dict.fromkeys(solid, "hold"), flag=0))])]})], name="hold"))
    m = {"gone": [], "newline": [], "end": [WORD[0]], "hold": [WORD[0]]}
    for a in alphabet:
        if a[0] == "ln":
            if a[1] not in ("K", "FC"):     # nothing is measured before those
                after = ["gone"] if a[1] == "TS" else [C.g(("S", flows[a[1]]))] if a[1] in flows else []
                m.update(dict.fromkeys(alphabet[a], [WORD[0], C.g(a), *after]))
        elif a == "pipe":               # columns() needs a glyph after these, to end the columns of a table
            m.update(dict.fromkeys(alphabet[a], [WORD[0], C.g("pipe"), "gone"]))
        else:
            m.update(dict.fromkeys(alphabet[a], [g for one in parts(a) for g in breaks(one)]))
    C.lines.update(C.g(a) for a in lines)
    doc.append(C.multiple(m, flag=0, name="spaces"))
    meanings[doc[-1]] = {g: meaning(a) for a in [*lines, "pipe"] for g in [*alphabet[a], C.g(a)]}
    own = {a: [C.g(a), *(g for g in alphabet[a] if g not in m and g != C.g(a))] for a in lines}      # the line starts left now

    # Every two characters add their widths to the next of those glyphs, which the nested lookup sees through its flag.
    # The shaper tries widths in order, so the most common come first. Code does not wrap, so it is not measured.
    often = {w: sum(n for ch, n in ENGLISH.items() if name["d", "R", ord(ch)] in gl) for w, gl in by_width.items()}
    sizes = sorted(by_width, key=lambda w: -often[w])
    spaces = [name["d", f, u] for f in FACES for u in (0x20, 0xA0) if ("d", f, u) in name]
    chars = [[n for n in by_width[w] if n[:4] != "d.OM"] for w in sizes]
    inked = [n for gl in chars for n in gl]
    add = {w: C.lookup(6, [C.rule([], [inked, WORD], [], [(1, C.single({WORD[x]: WORD[x + w] for x in range(room + part - w)}, flag=WORDS))])], flag=WORDS)
           for w in range(1, part)}
    put = lambda i, w: [(i, add[w])] if w else []
    sets, common = {}, [*enumerate(sizes[:9], 1)]       # the others are added one by one
    for i, x in enumerate(sizes, 1):
        sets[i] = [([], [], [0], put(0, x)), *(([], [j], [], put(0, x + y)) for j, y in common * ((i, x) in common)), ([], [], [], put(0, x))]
    for c, k in enumerate(wraps, len(sizes) + 1):       # the space at a place to break has no width
        for j in dict.fromkeys(sizes.index(units(name["d", a[2], 0x20])) + 1 for a in styled if a[:2] == ("sp", k)):
            sets.setdefault(c, []).extend([*(([], [j, i], [], put(2, w)) for i, w in common), ([], [j], [], [])])
    chars += [[C.g(("T", k))] for k in wraps]
    doc.append(C.lookup(6, [C.chain([], chars, chars, sets)], flag=0, name="measure"))

    # MEAS enters here: one variant of this lookup per measure
    seeds = {}              # less a margin for the rounding error of a full line
    for M in range(MIN_MEAS, MAX_MEAS + 1):
        full = {k: round((M - .1 * M ** .5 - INDENT.get(k, 0)) * UNIT) for k in wraps}
        seeds[M] = C.single({**{C.g(("T", k)): T[r] for k, r in full.items()}, **{C.g(("S", k)): left(r) for k, r in full.items()}}, flag=WORDS, name="seed")
    seed_at = len(doc)
    doc.append(seeds[MIN_MEAS])

    # wrap, left to right: S_r = r units left on this line. A space takes 2. The outer rule covers one glyph, and its nested rule
    # rewrites the next one, which the outer rule meets next. The class of the first glyph finds the rule without a search.
    minus = [C.single({g: left(r - k) for k, g in enumerate(WORD)}, flag=WORDS) for r in range(room + 1)]
    brk = C.single({C.g(("SP", k)): C.g(("NLW", k)) for k in wraps}, flag=WORDS)
    start = C.single({t: left(r) for r, t in enumerate(T)}, flag=WORDS)
    # a word that did not fit is still a word here: break, and the outer rule goes on from the new line
    late = C.lookup(6, [C.rule([], [SP, T, WORD], [], [(0, brk), (1, start)])], flag=WORDS)
    # After a space always come its T and the width of a word, so class 0 will do for both.
    sp, sets = room + 2, {}         # classes. Before it comes r + 1 for S_r
    for r in range(room + 1):
        if r < 2:
            sets[r + 1] = [([], [sp, 0], [], [(1, brk), (2, start)])]
        else:               # words over WORD_CAP do not break if there is room for WORD_CAP
            far = r >= WORD_CAP + 2
            fits = minus[r - 2] if far else C.single({WORD[k]: left(r - 2 - k) for k in range(r - 1)}, flag=WORDS)
            sets[r + 1] = [([], [sp, 0, 0], [], [(3, fits)] + [(1, late)] * (not far))]
        sets[r + 1].append(([], [0], [], [(1, minus[r])]))
    step = C.lookup(6, [C.chain([], [S[room:]] + [[left(r)] for r in range(1, room + 1)] + [SP], [], sets)], flag=WORDS)
    doc.append(C.lookup(6, [C.rule([], [S], [], [(0, step)])], flag=WORDS, name="wrap"))

    # Feed at the character after the space, not at the space: WebKit overrides the advance of spaces.
    # A space at the end of a line of the text has the start of the next line after it.
    NLW, below = [C.g(("NLW", k)) for k in wraps], [g for gs in own.values() for g in gs]
    before, sets, n = C.multiple({g: ["hole", g] for g in inked}, flag=0, rare=True), {}, len(wraps)
    after, instead = C.multiple({g: [g, "hole"] for g in below}, flag=0), C.single(dict.fromkeys(S, "hole"), flag=0)
    for c, k in enumerate(wraps, 1):
        lk = {"L0": "OL0", "L1": "OL1", "L2": "OL2"}.get(k, k)
        extra = "d.wrap." + k
        F.add(extra, F.glyphs[line_glyph[lk]] if k == "Q" else empty(), 0)
        if k == "Q":
            F.colr[extra] = F.colr[line_glyph["Q"]]
        fill = C.multiple({"hole": [feed(LINE[lk][0]), extra]}, flag=0)
        # What follows the room on the new line and the space: a character, or another space, or the end of the line of the text.
        # Of two breaks in a row only the last one counts, except in headings, where a space has a width.
        sets[c] = [([], [n + 1, n + 2, *then], look, act) for then, look, act in (
            ([n + 1, n + 5], [], [(4, after), (5, fill)]), ([n + 1, n + 4], [], [(3, instead), (3, fill)]), ([n + 1], [1], [(3, instead), (3, fill)] * (wide.get(k) == {True})),
            ([n + 2], [], [(3, before), (3, fill)]), ([n + 3], [], [(3, before), (3, fill)]))]
        line_glyph["wrap." + k] = extra
        LINE["wrap." + k], up["wrap." + k] = LINE[lk], up[lk]
    doc.append(C.lookup(6, [C.chain([], [*([g] for g in NLW), S, spaces, [n for n in inked if n not in spaces], SP, below], [NLW], sets)],
                        only=[*WORD, *S, *T, *SP, *NLW, *inked, *below], name="feed"))     # not a joiner

    more, pipes, spent = columns(C, *([g for a in lines if a[1] in kinds for g in own[a]] for kinds in (("TH", "TR"), ("TS",))), WORD)
    doc += more
    # the words are placed, so later passes need not walk over their state
    doc.append(C.multiple({g: [] for g in S + T + SP + NLW + spent + ["gone", C.g("used")]}, flag=0, name="placed"))

    # the pen returns to the start of the line because the line glyph is not attached to the tiles
    # Every measure starts with the same three tiles, or two and a half, and then repeats the middle one.
    start, middle = [], [tiles(kind, 6)[1] for kind in fills]
    for M in (6, 5):
        m = {}
        for a in lines:
            _, kind, gap = a
            above = GAP.get(kind, .8) if gap == 2 else .15 * gap
            m.update(dict.fromkeys(own[a], [feed(LINE[kind][0] + above)] + (tiles(kind, M) if kind in fills else []) + [line_glyph[kind]]))
        start.append(C.multiple(m))
    grow = {n: C.multiple({t: [t] * (n + 1) for t in middle}, flag=0) for n in (16, 8, 4, 2, 1)}
    filled = [g for a in lines if a[1] in fills for g in own[a]]
    plain = [g for a in lines if a[1] not in fills for g in own[a]]
    rows = {M: C.lookup(5, [C.context([plain, filled], {1: [([], [(0, start[M % 2])])],
                2: [([], [(0, start[M % 2])] + [(2, grow[n]) for n in grow if ((M + 1) // 2 - 3) & n])]})], name="lines") for M in seeds}
    rows_at = len(doc)
    doc.append(rows[MIN_MEAS])

    # ---- assemble
    # ---- assemble
    for g in C.glyphs.values():
        F.add(g, empty())
    order = glyph_order(F.glyphs, C.last, [] if line else [name["d", "R", ord(ch)] for ch in LETTERS])
    gid = {g: i for i, g in enumerate(order)}
    C.finish(gid.get)
    fb = FontBuilder(EM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(F.glyphs)
    fb.setupHorizontalMetrics({g: (F.adv[g], getattr(fb.font["glyf"][g], "xMin", 0) or 0) for g in order})
    fb.setupHorizontalHeader(ascent=em(ascent), descent=-em(descent))
    fb.setupNameTable({"familyName": FAMILY, "styleName": "Regular", "uniqueFontIdentifier": FAMILY + " 0.1", "fullName": FAMILY,
                       "psName": FAMILY.replace(" ", ""), "version": "Version 0.100",
                       "copyright": "Outlines: Copyright 2026 The Geist Project Authors (https://github.com/vercel/geist-font). Emoji: Copyright 2013 Google LLC",
                       "licenseDescription": "SIL Open Font License, Version 1.1", "licenseInfoURL": "https://openfontlicense.org"})
    fb.setupOS2(sTypoAscender=em(ascent), sTypoDescender=-em(descent), usWinAscent=em(ascent), usWinDescent=em(descent),
                sxHeight=em(.53), sCapHeight=em(.71), fsSelection=0x40, achVendID="NONE")
    fb.setupPost()
    fb.setupFvar([("MEAS", 0, 0, MAX_MEAS, "Measure")], [])
    fb.font["OS/2"].version = 4

    # the space loses its width in document mode, because WebKit adds it back per glyph
    eps, var = 1 / 128, {}
    for g in (cmap[0x20], cmap[0xA0]):
        d = [(0, 0), (-F.adv[g], 0), (0, 0), (0, 0)]
        var[g] = [TupleVariation({"MEAS": (0, eps, 1)}, d), TupleVariation({"MEAS": (eps, 1, 1)}, d)]
    fb.setupGvar(var)
    # The same as a table. Without it CoreText runs the TrueType scaler for the advance of every glyph a lookup
    # writes, and clears room for the largest outline each time. That was 90% of the layout time in Safari.
    t = fb.font["HVAR"] = newTable("HVAR")
    t.table = ot.HVAR()
    t.table.Version, t.table.LsbMap, t.table.RsbMap = 0x00010000, None, None
    regions = builder.buildVarRegionList([{"MEAS": (0, eps, 1)}, {"MEAS": (eps, 1, 1)}], ["MEAS"])
    t.table.VarStore = builder.buildVarStore(regions, [builder.buildVarData([0, 1], [[0, 0], [-F.adv[cmap[0x20]]] * 2], optimize=False)])
    t.table.AdvWidthMap = builder.buildVarIdxMap([int(g in var) for g in order], order)
    fb.setupCOLR(F.colr, version=0)
    fb.setupCPAL([[tuple(int(c[i][j:j + 2], 16) / 255 for j in (1, 3, 5)) + (1,) for c in COLORS.values()] for i in (0, 1)], paletteTypes=[1, 2])

    f = fb.font
    f["GSUB"] = gsub(C, line_mode if line else doc, doc, {seed_at: seeds, rows_at: rows})
    f["GPOS"] = gpos(C, gid, line_glyph, up, width, pipes, down)
    f["GDEF"] = gdef(F, C, gid)
    buildStatTable(f, [dict(tag="MEAS", name="Measure", values=[dict(value=0, name="Regular", flags=2)])])
    # the date of the sources: with today's, every build has another size, because Brotli's choices depend on every byte
    f.recalcTimestamp, f["head"].created, f["head"].modified = False, src["date"], src["date"]
    ttf = io.BytesIO()
    f.save(ttf)
    # Skia and Firefox clip to the font bounding box, so it has to cover the longest rule.
    f = TTFont(ttf, recalcBBoxes=False, recalcTimestamp=False)
    f["head"].xMin, f["head"].yMin, f["head"].xMax, f["head"].yMax = em(-4), em(-2), em(40), em(8)
    if line:                # the TTF keeps glyph names, for the test and the inspector
        f.save(f"{path}.ttf")
        json.dump([{"lookup": i, "name": n, "symbols": {g[:g.index(":")]: xs for g, xs in meanings.get(i, {}).items()}} for i, n in enumerate(C.names) if n],
                  open(f"{ROOT}/app/passes.json", "w"), separators=(",", ":"))
    f["post"].formatType, f.flavor = 3, "woff2"
    f.flavorData = woff2.WOFF2FlavorData(transformedTables={"glyf", "loca", "hmtx"})
    f.save(f"{path}.woff2")
    print(f"{os.path.basename(path)}: {len(order)} glyphs, {len(C.lookups)} lookups, {os.path.getsize(path + '.woff2') / 1e3:.0f} KB")


# A space and the word after it share a symbol, because most words come after a space. It stands for the two symbols in it.
SPACE_WORD, WORD_2, NUMBER_2 = [("both", *pair) for pair in (("sp", "a"), ("a", "a"), ("d", "d"))]
parts = lambda x: x[1:] if x[0] == "both" else (x,)


def together(passes, pairs):
    """Passes in the same direction can be one: its state is that of both."""
    passes = {name: rest for name, *rest in passes}
    for first, second in pairs.items():
        (how, q1, one), (_, q2, two) = passes[first], passes.pop(second)

        def step(q, x, one=one, two=two):
            a, y = one(q[0], x)
            b, z = two(q[1], y)
            return (a, b), z
        passes[first] = how, (q1, q2), step
    return [(name, *rest) for name, rest in passes.items()]


def meaning(x, state=None, reverse=False):
    """[symbol, state after it] for each symbol in x. The state between the two of a pair is not in the glyph."""
    xs = [[y, None] for y in parts(x)]
    xs[0 if reverse else -1][1] = state
    return xs


def in_turn(step, reverse):
    """A step of a pass that also takes a pair of symbols."""
    def both(q, x):
        if x[0] != "both":
            return step(q, x)
        out = []
        for y in x[:0:-1] if reverse else x[1:]:
            q, z = step(q, y)
            out.append(z)
        return q, ("both", *(out[::-1] if reverse else out))
    return both


def words_and_signs(C, expand, typed):
    """Lookups that put a symbol before each word, each number and each other character. No pass tells the first letter of a
    word from the next, so the font does not either. The character before a word brings the symbol for it, which leaves the
    letters alone: that lookup never has to stop at them. expand is {character: [symbol, character]}, typed {ch: character}."""
    word, number, more, space = map(C.g, ("a", "d", "more", SPACE_WORD))
    letters, digits, x = [typed[ch] for ch in LETTERS], [typed[ch] for ch in "0123456789"], [typed["x"], typed["X"]]
    signs = [g for g in expand if g not in letters and g not in digits]
    spaces = [g for g in expand if expand[g][0] == C.g("sp")]

    # A run that does not start with a line feed continues an earlier line. The last word needs a glyph after it, for its width.
    # The other characters have one before and after them, and pass by 63.
    every, end = list(expand), C.multiple({g: [g, "end"] for g in expand}, flag=0, rare=True)
    start, starts = C.multiple({g: [C.g(P.CONT), g] for g in expand}, flag=0, rare=True), lambda s: C.multiple({g: [s, g] for g in [*letters, *digits]}, flag=0)
    pass_by = C.chain([every], [every], [every], {1: [([1], [1] * n, [1], []) for n in (62, 6, 0)] + [([1], [], [], [(0, end)])]})
    pass_by.most = 0,       # HarfBuzz remembers the classes of glyphs, except for the subtable of a lookup with the slowest class tables
    first = C.lookup(6, [pass_by,
                         C.chain([], [[g for g in signs if g != "newline"], letters, digits, ["newline"]], [letters, [*signs, *digits]], {
                             1: [([], [], [1], [(0, start)]), ([], [], [2], [(0, start)]), ([], [], [], [(0, start), (1, end)])], 4: [([], [], [1], []), ([], [], [2], []), ([], [], [], [(0, end)])], 2: [([], [], [1] * 16, [(0, start), (1, starts(more))]), ([], [], [], [(0, start), (1, starts(word))])],
                             3: [([], [], [], [(0, start), (1, starts(number))])]})], flag=TYPED, name="first")
    # What follows, and the symbol for it. Later lookups match whole runs, so those have at most 16 letters and 8 digits.
    follow = [([1] * 17, [more]), ([1], [word]), ([2], [number])]
    sign = [(look, C.multiple({g: expand[g] + s for g in signs}, flag=0)) for look, s in [*follow, ([0], [])]]
    then = [(look, C.multiple({g: [g] + s for g in [*letters, *digits, "joiner"]}, flag=0)) for look, s in follow]
    long, short, count, alone = [([], look, [(0, act)]) for look, act in sign]
    rules = [alone, long, short, count]
    # An escape is for one character, so here the first of a word counts, and the next.
    slash = lambda s: [(0, C.multiple({typed["\\"]: [*expand[typed["\\"]], C.g(s)]}, flag=0))]
    escape = [([n], look, slash(s)) for n, one, two in ((3, "a", WORD_2), (4, "a", WORD_2), (2, "d", NUMBER_2))
              for look, s in [*[([1] * 16, "more")] * (n > 2), ([1], two), ([2], two), ([0], one)]]
    joined = [long, ([], [1], [(0, C.multiple({g: [space, g] for g in spaces}, flag=0))]), alone, count]
    box = ([4], [0], [(0, C.multiple({typed["["]: [*expand[typed["["]], C.g("x")]}, flag=0))])
    inputs = [[g for g in signs if g not in (typed["\\"], typed["["], *spaces)], digits, [g for g in letters if g not in x], x, [typed["\\"]], [typed["["]], ["joiner"], spaces]
    sets = {1: rules, 2: [([], [1] * 17, [(0, then[0][1])]), ([], [1], [(0, then[1][1])]), ([], [2] * 8, [(0, then[2][1])])],
            5: escape + rules, 6: [box, *rules], 7: [([], look, [(0, act)]) for look, act in then], 8: joined}
    symbols = C.lookup(6, [C.chain([], inputs, [letters, digits], {c: [([], *rule) for rule in rs] for c, rs in sets.items()})], flag=0)

    end = 0, C.single({more: word}, flag=0)
    split = C.lookup(6, [C.chain([], [[more], letters], [letters], {1: [([], [2] * 16, [1] * n, [end, (16, then[i][1])]) for n, i in ((17, 0), (1, 1))] + [([], [], [], [end])]})], flag=0)
    return [first, symbols, C.lookup(6, [C.rule([], [[more]], [], [(0, split)])], flag=0, name="expand")]


def columns(C, rows, rules, WORD):
    """Lookups that line up table columns, and the final pipes with the width of the cell before each, in steps.
    rows are the line starts of table rows, rules those of the line under the head.

    A forward pass can hand its state on in constant time: the outer rule covers one glyph, and its nested rule
    rewrites the glyph after it, which the outer rule meets next. The state picks the nested rule by class."""
    steps, doc = CELL_CAP // CELL_STEP, []
    cols = range(1, COLS)
    table = lambda name: [[C.g((name, i, s)) for i in cols] for s in range(steps + 1)]
    flat = lambda rows: [g for row in rows for g in row]
    move = lambda a, b: C.single(dict(zip(a, b)))
    to = lambda a, g: C.single(dict.fromkeys(a, g))
    cells, pipe, zero, used = [C.g(("cell", s)) for s in range(steps + 1)], C.g("pipe"), C.g(("pipe", 0, 0)), C.g("used")
    own, so_far, most, final = map(table, ("own", "so far", "most", "pipe"))        # [width][column]
    heads, rests, lower, ends, stops = ([C.g((n, i)) for i in cols] for n in ("head", "rest", "lower", "end", "stop"))

    # The words left now are those of tables, one for each cell. Put its width on the pipe that ends it.
    sizes = [WORD[max(0, (s - 1) * CELL_STEP + 1):s * CELL_STEP + 1] for s in range(steps)] + [WORD[(steps - 1) * CELL_STEP + 1:]]
    spent = to(WORD, used)
    size = [to([pipe], g) for g in cells]
    doc.append(C.lookup(6, [C.rule([], [WORD, WORD, [pipe]], [], [(0, spent), (1, spent), (2, size[-1])]),      # two words, because the first is as wide as counts
                            C.chain([], [*sizes, [pipe]], [], {s + 1: [([], [steps + 2], [], [(0, spent), (1, lk)]), ([], [], [], [(0, spent)])] for s, lk in enumerate(size)})],
                        flag=IGNORE_BASE | 31 << 8, name="cells"))
    # Number the pipes. After the last one of a table come marks that end its columns.
    cells[0:0] = [pipe]
    totals = own[:1] + own
    number = C.lookup(6, [C.after(cells, [([zero], move(cells, [r[0] for r in totals]))] + [
        ([r[i] for r in own], move(cells, [r[min(i + 1, COLS - 2)] for r in totals])) for i in range(COLS - 1)], to(cells, zero))], only=cells + flat(own) + [zero] + rows + rules)
    last = cells + rules
    spread = C.multiple({"gone": ends}, flag=0)
    put = C.lookup(5, [C.context([last, ["gone"]], {1: [([2], [(1, spread)])]})], flag=0)
    finish = C.lookup(6, [C.rule([], [last], [cells + rows + rules], []), C.rule([], [last], [], [(0, put)])], only=last + rows)
    doc.append(C.lookup(5, [C.context([cells, rules], {1: [([], [(0, finish), (0, number)])], 2: [([], [(0, finish)])]})], only=last + rows, name="cells"))

    # The widest cell so far goes down each column to its end mark. There the first pipe reads it, and hands it down again.
    # A lookup sees one column, by attachment class: in the first set of classes the pipes, in the second only a head and an end.
    for i in cols:
        C.classes.update(dict.fromkeys([r[i - 1] for t in (own, so_far, final) for r in t] + [t[i - 1] for t in (rests, lower, ends, stops)], 3 + i))
        C.classes.update(dict.fromkeys([r[i - 1] for r in most] + [heads[i - 1]], 2 + COLS + i))
    column = lambda first, classes, sets: [C.lookup(5, [C.context(classes, sets)], flag=IGNORE_BASE | IGNORE_LIGATURES | (first + i) << 8) for i in cols]
    low, rest = move(flat(own), lower * (steps + 1)), move(flat(so_far), rests * (steps + 1))
    down = column(3, [flat(own), ends, *so_far], {s + 3: [
        ([1], [(1, move(flat(own[s:]), flat(so_far[s:]))), (1, low), (1, move(lower, so_far[s]))]), ([2], [(1, move(ends, most[s]))])] for s in range(steps + 1)})
    begin, head = move(flat(own), flat(so_far)), move(rests, heads)
    doc.append(C.lookup(5, [C.context([[r[i] for r in t] for t in (own, so_far) for i in range(COLS - 1)], {
        **{i: [([], [(0, begin), (0, down[i - 1]), (0, rest), (0, head)])] for i in cols},
        **{COLS - 1 + i: [([], [(0, down[i - 1]), (0, rest)])] for i in cols}})], flag=0, name="column"))
    place, first = [move(rests, final[s]) for s in range(steps + 1)], move(heads, rests)
    stop = move(flat(most), stops * (steps + 1))
    read = column(2 + COLS, [heads, *most], {1: [([s + 2], [(0, first), (0, place[s]), (1, stop)]) for s in range(steps + 1)]})
    copy = column(3, [rests, *final], {s + 2: [([1], [(1, place[s])])] for s in range(steps + 1)})
    doc.append(C.lookup(5, [C.context([[g] for g in heads] + [[r[i] for r in final] for i in range(COLS - 1)], {
        **{i: [([], [(0, read[i - 1]), (0, copy[i - 1])])] for i in cols}, **{COLS - 1 + i: [([], [(0, copy[i - 1])])] for i in cols}})], flag=0, name="column"))
    return doc, {zero: None, **{g: s for s, r in enumerate(final) for g in r}}, ends + stops


def glyph_order(names, last, first):
    """Glyphs that are used together get neighbouring ids: one face after the other, each with its characters in the same
    order. Coverages and classes become a few ranges, and a face compresses to a copy of the one before."""
    group = {}
    def key(n):
        # Symbols by what they are, because a lookup stops at some of them, whatever state they hold. HarfBuzz skips a glyph fast if
        # its id is unlike those the lookup covers. In this order of the blocks, far fewer look alike than in the obvious one.
        if n[0].isdigit():
            s = json.loads(n[n.index(":") + 1:])
            if isinstance(s, str) or s[0] == "both" or s[0] == "T" and isinstance(s[1], str):
                return 4, 0
            if len(s) < 3 or s[0] in ("ln", "pipe", "own", "so far", "most"):
                return 4, 1
            out = s[2]
            while out[0] == "both":
                out = out[1]
            return (4, 5) if s[0] == "face" else (4, 3, s[0]) if out[0] == "K" else (4, 4) if out[0] in ("ln", "nl", "soft") else (4, 2)
        kind = 0 if n == ".notdef" else "ld".find(n[0]) + 2 if n[1] == "." else 1
        m = re.match(r"([ld]\.\w+)\.(?:(\w{4,5})(\.0)?$)?", n)
        letter = m and m[2] and chr(int(m[2], 16)) in LETTERS
        return kind, group.setdefault((m[1], m[3]) if m else kind, len(group)), not letter
    late = set(last)
    names = sorted((n for n in names if n not in late), key=key) + last
    if first:       # Lookups skip a glyph fast if they stop at none in the same block of 64, so plain letters have one without signs.
        few = [n for n in names if n[:4] == "feed"][:63 - len(first)]
        block = [names[0], *few, *first]
        names = block + [n for n in names if n not in set(block)]
    return names


class Smallest:
    """Brotli for fonttools. How long a block may be decides how well mixed tables compress, and no one length is best."""
    MODE_FONT = brotli.MODE_FONT

    @staticmethod
    def compress(data, mode):
        with ThreadPoolExecutor() as pool:
            return min(pool.map(lambda size: brotli.compress(data, mode, lgblock=size), (17, 18, 19, 20, 21)), key=len)


woff2.brotli = Smallest


def table(tag, feature, lookups, active):
    """A GSUB or GPOS table with one feature."""
    t = newTable(tag)
    T = t.table = getattr(ot, tag)()
    T.Version = 0x00010000
    T.LookupList = ot.LookupList()
    T.LookupList.Lookup = lookups
    T.FeatureList = ot.FeatureList()
    T.FeatureList.FeatureRecord = [featureVars.buildFeatureRecord(feature, sorted(active))]
    T.ScriptList = ot.ScriptList()
    T.ScriptList.ScriptRecord = []
    for s in ("DFLT", "latn"):
        sr = ot.ScriptRecord()
        sr.ScriptTag, sr.Script = s, ot.Script()
        ls = sr.Script.DefaultLangSys = ot.DefaultLangSys()
        ls.ReqFeatureIndex, ls.FeatureIndex = 0xFFFF, [0]
        sr.Script.LangSysRecord = []
        T.ScriptList.ScriptRecord.append(sr)
    return t


def gsub(C, line_mode, doc, by_measure):
    records = []
    for M in range(MIN_MEAS, MAX_MEAS + 1):
        lo = M / MAX_MEAS if M > MIN_MEAS else .01
        hi = (M + 1) / MAX_MEAS - 1 / 16384 if M < MAX_MEAS else 1
        ids = sorted(by_measure[i][M] if i in by_measure else lk for i, lk in enumerate(doc))
        records.append(featureVars.buildFeatureVariationRecord(
            [featureVars.buildConditionTable(0, lo, hi)], [featureVars.buildFeatureTableSubstitutionRecord(0, ids)]))
    t = table("GSUB", "rlig", C.lookups, line_mode)
    t.table.Version = 0x00010001
    t.table.FeatureVariations = featureVars.buildFeatureVariations(records)
    return t


def gpos(C, gid, line_glyph, up, width, pipes, down):
    """Every drawn glyph hangs off the one before it, so positions are relative and never overflow."""
    origin = buildAnchor(0, 0)
    # tab stops and table columns hang off the line start or the previous column
    stops, starts = {"d.tab": (0, origin)}, {}
    for g, s in pipes.items():
        stops[g] = (1, origin if s is None else buildAnchor(0, -em(s * CELL_STEP / UNIT + 1.4)))
        starts[g] = [None, origin]
    # everything else hangs off the pen
    pen = {g: [buildAnchor(0, w)] for g, w in width.items()}
    pen.update({g: [origin] for g in stops})
    for kind, g in line_glyph.items():
        x = INDENT.get(kind[5:] if kind.startswith("wrap.") else P.wrap_kind(kind), 0) + (.9 if kind == "K" else 0)
        y = -em(up[kind])
        pen[g] = [buildAnchor(y, em(x - (1.1 if kind[:2] == "OL" else 0)) - down)]
        starts[g] = [buildAnchor(y, em(x) - down), buildAnchor(y, -down)]

    def attach(marks, bases, flag):
        st = ot.MarkMarkPos()
        st.Format, st.ClassCount = 1, len(next(iter(bases.values())))
        if not flag:            # with the layers of color glyphs, which are never attached, it is one range of ids
            layers = [g for g in gid if g[:2] == "d." and g not in pen]
            marks, bases = ({**dict.fromkeys(layers, none), **have} for none, have in (((0, origin), marks), ([origin], bases)))
        st.Mark1Coverage, st.Mark2Coverage = buildCoverage(marks, gid), buildCoverage(bases, gid)
        st.Mark1Array, st.Mark2Array = buildMarkArray(marks, gid), ot.Mark2Array()
        st.Mark2Array.Mark2Record = [buildMark2Record(bases[g]) for g in sorted(bases, key=gid.get)]
        lk = ot.Lookup()
        lk.LookupType, lk.LookupFlag, lk.SubTable = 6, flag, [st]
        return lk
    columns = attach(stops, starts, FILTER_SET)
    columns.MarkFilteringSet = len(C.sets)
    C.sets.append(stops.keys() | starts.keys())
    return table("GPOS", "mkmk", [columns, attach({g: (0, origin) for g in width}, pen, 0)], [0, 1])


def gdef(F, C, gid):
    t = newTable("GDEF")
    G = t.table = ot.GDEF()
    G.Version = 0x00010002
    G.GlyphClassDef, G.MarkAttachClassDef = ot.GlyphClassDef(), ot.MarkAttachClassDef()
    G.GlyphClassDef.classDefs = {**{g: 1 for g in F.bases if g != ".notdef"}, **{g: 2 if g in C.lines else 3 for g in F.marks}}
    symbols = set(C.glyphs.values())
    words = {g for key, g in C.glyphs.items() if key == "pipe" or key[0] in ("W", "S", "T", "SP", "NLW", "cell")}
    G.MarkAttachClassDef.classDefs = {g: 31 if g in words else 3 if g in ("gone", "joiner", "end", "hold", C.g("used")) else C.classes.get(g, 1) if g in symbols else 2 for g in F.marks}
    as_array(G.MarkAttachClassDef, gid.get)
    G.MarkGlyphSetsDef = buildMarkGlyphSetsDef(C.sets, gid)
    return t


if __name__ == "__main__":
    with ProcessPoolExecutor() as pool:
        list(pool.map(build, (True, False), (f"{ROOT}/public/GeistMarkdown", f"{ROOT}/package/geist-markdown")))
