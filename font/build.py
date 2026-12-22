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
import io, json, os
from math import cos, pi, sin
from fontTools.fontBuilder import FontBuilder
from fontTools.otlLib.builder import buildAnchor, buildCoverage, buildMark2Record, buildMarkArray, buildMarkGlyphSetsDef, buildStatTable
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.roundingPen import RoundingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import otTables as ot
from fontTools.ttLib.tables.TupleVariation import TupleVariation
from fontTools.varLib import featureVars, instancer
from fst import FILTER_SET, IGNORE_MARKS, Compiler
import parser as P

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
EM = 500                    # 64 em panels have to fit in int16
UNIT = 9.6                  # wrap resolution, units per em. Rounding Geist and Geist Mono to it nearly cancels out
MIN_MEAS, MAX_MEAS = 12, 64
WORD_CAP = 190              # longest word the wrapper measures, in units
CELL_CAP, CELL_STEP = 285, 5
COLS = 8
FAMILY = "Geist Markdown"

SOURCES = {"R": ("Geist", 400), "B": ("Geist", 600), "I": ("Geist-Italic", 400), "BI": ("Geist-Italic", 600),
           "H": ("Geist", 680), "M": ("GeistMono", 400)}
#        source scale colour deco
FACES = {
    "R": ("R", 1, None, None), "B": ("B", 1, None, None), "I": ("I", 1, None, None), "BI": ("BI", 1, None, None),
    "LK": ("R", 1, "link", "under"), "LB": ("B", 1, "link", "under"), "ST": ("R", 1, "muted", "strike"),
    "C": ("M", .875, None, "chip"), "H1": ("H", 1.9, None, None), "H2": ("H", 1.45, None, None),
    "H3": ("H", 1.2, None, None), "H4": ("H", 1, None, None), "Q": ("R", 1, "muted", None),
    "QI": ("I", 1, "muted", None), "TH": ("B", 1, None, None), "OM": ("R", 1, "muted", None),
    "Kw": ("M", .875, None, None), "Kc": ("M", .875, "comment", None), "Ks": ("M", .875, "string", None),
    "Kn": ("M", .875, "number", None), "Kk": ("M", .875, "keyword", None), "Kf": ("M", .875, "function", None),
}
COLORS = {  # light, dark
    "link": ("#0068d6", "#52a8ff"), "muted": ("#666666", "#a1a1a1"), "chip": ("#eeeeee", "#2a2a2a"),
    "panel": ("#f5f5f5", "#1a1a1a"), "border": ("#dcdcdc", "#3a3a3a"), "comment": ("#717171", "#8f8f8f"),
    "string": ("#107d32", "#62c073"), "number": ("#005ff2", "#52a8ff"), "keyword": ("#bd2864", "#f75f8f"),
    "function": ("#7d00cc", "#bf7af0"), "check": ("#ffffff", "#0a0a0a"),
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
        0x2022, 0x2026, 0x20ac, 0x2122, 0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2248, 0x2260, 0x2264, 0x2265, 0x00d7]
    for key, (file, wght) in SOURCES.items():
        f = instancer.instantiateVariableFont(TTFont(f"{HERE}/sources/{file}.ttf"), {"wght": wght})
        cm, gs, upm = f.getBestCmap(), f.getGlyphSet(), f["head"].unitsPerEm
        out[key] = {}
        for u in want:
            if u in cm:
                pen = DecomposingRecordingPen(gs)
                gs[cm[u]].draw(pen)
                out[key][u] = (pen, gs[cm[u]].width / upm)
        if key == "R":
            hh = f["hhea"]
            out["metrics"] = (hh.ascent / upm, -hh.descent / upm)
        if key != "M":
            chars = set(out[key]) if chars is None else chars & set(out[key])
    for u in chars:
        out["M"].setdefault(u, out["R"][u])
    return out, sorted(chars)


def outline(rec, scale, turn):
    s = scale * EM / 1000
    pen = TTGlyphPen(None)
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
    src, chars = load_sources()
    ascent, descent = src["metrics"]
    down = em(descent)      # with line-height: normal the baseline sits this far from the left edge
    F, C = Font(), Compiler()
    empty = TTGlyphPen(None).glyph
    F.add(".notdef", empty(), em(.5), mark=False)

    # ---- glyphs
    name = {}               # (mode, face, codepoint) -> glyph
    cmap = {}
    for u in chars:
        name["l", "R", u] = cmap[u] = F.add("c%04x" % u, outline(src["R"][u][0], 1, False), em(src["R"][u][1]), mark=False)
    cmap[0x0A] = cmap[0x240A] = cmap[0x2028] = F.add("newline", empty(), 0, mark=False)
    # WebKit measures between line break opportunities. These let a page remove them all:
    cmap[0x202F] = F.add("joiner", empty())     # no-break, drawn as nothing
    cmap[0x2011], cmap[0x2502] = cmap[0x2D], cmap[0x7C]
    # WebKit gives every glyph that came from a space, deleted ones included, the advance of the
    # mapped space. Two glyphs come from each space, so map one of half the width.
    F.adv[cmap[0x20]] = F.adv[cmap[0xA0]] = em(src["R"][0x20][1] / 2)
    for u in (0x20, 0xA0):
        name["l", "R", u] = F.add("l.R.%04x" % u, empty(), em(src["R"][0x20][1]), mark=False)
    typed = [cmap[u] for u in chars] + ["newline"]
    width = {"joiner": 0}   # drawn width of document glyphs

    def helper(key, polys, turn):
        n = "%s.%s" % ("d" if turn else "l", key)
        if n not in F.glyphs:
            F.add(n, shapes(polys, turn), 0, mark=turn)
        return n

    # each letter shape is stored once, at its largest size, and every other face refers to it
    stored = {("R", u): (cmap[u], 1, False) for u in chars}
    for face, (s, scale, color, deco) in FACES.items():
        for u in chars:
            rec, w = src[s][u]
            w *= scale
            for mode in modes:
                if (mode, face, u) in name or (mode == "l" and face[0] == "K"):
                    continue
                turn = mode == "d"
                n = f"{mode}.{face}.{u:04x}"
                first, size, turned = stored.setdefault((s, u), (n, scale, turn))
                glyph = outline(rec, scale, turn) if n == first else reuse(F.glyphs, first, scale / size, turn - turned) if rec.value else empty()
                F.add(n, glyph, 0 if turn else em(w), mark=turn)
                name[mode, face, u] = n
                if turn:
                    width[n] = em(w)
                layers = []
                paint = COLOR_ID.get(color, FG)
                if deco == "chip":
                    layers.append((helper("chip", [box(0, -.28, w + .008, .95)], turn), COLOR_ID["chip"]))
                if deco == "under":
                    layers.append((helper("under%d" % em(w), [box(0, -.17, w + .008, -.115)], turn), paint))
                if color or deco:
                    layers.append((n, paint))
                if deco == "strike":
                    layers.append((helper("strike%d" % em(w), [box(0, .24, w + .008, .3)], turn), paint))
                if layers:
                    F.colr[n] = layers
    for mode in modes:
        turn = mode == "d"
        for key, corners, x0, x1 in (("CL", "ab", .06, .288), ("CR", "cd", 0, .22)):
            n = F.add(f"{mode}.{key}", shapes([rbox(x0, -.28, x1, .95, .18, corners)], turn), 0 if turn else em(.28), mark=turn)
            F.colr[n] = [(n, COLOR_ID["chip"])]
            width[n] = em(.28)

    # ink that belongs to a line, drawn from the bottom left corner of the line box
    def ink(n, layers, turn, adv=0):
        F.colr[n] = [(F.add(f"{n}.{i}" if i else n, shapes(p, turn, down if turn else 0), 0 if i else adv, mark=turn), col)
                     for i, (p, col) in enumerate(layers)]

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
                F.add(n, shapes([rbox(0, y0, x1, y1, .4, side)], True, down))
                F.colr[n] = [(n, COLOR_ID[color])]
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
    # the language of a fence, read before anything else so that the letters are still adjacent
    raw = lambda text: [[cmap[ord(c)], cmap[ord(c.upper())]] for c in text]
    tick, alnum = [cmap[0x60]], [cmap[u] for u in range(0x80) if chr(u).isalnum() or u == 0x5F]
    mark = {}
    for rules in dict.fromkeys(P.LANGUAGES.values()):
        F.add("fence." + rules, empty(), mark=False)
        mark[rules] = C.single({cmap[0x60]: "fence." + rules}, flag=IGNORE_MARKS)
    tables = [C.rule([tick, tick], [tick], raw(lang) + tail, action) for lang, rules in sorted(P.LANGUAGES.items(), key=lambda item: -len(item[0]))
              for tail, action in (([alnum], []), ([], [(0, mark[rules])]))]
    language = C.lookup(6, tables, flag=IGNORE_MARKS, name="language")
    F.add("gone", empty())
    expand = {cmap[u]: [C.g(P.classify(chr(u))), cmap[u]] for u in chars}
    expand["newline"] = [C.g("nl"), "newline"]
    expand.update({"fence." + rules: [C.g("`" + rules), cmap[0x60]] for rules in mark})
    head = [C.multiple(expand, flag=0, name="expand")]
    alphabet = list(P.ALPHABET)
    every = C.gs(alphabet)

    def first(sym):         # give the run a line start if it has none
        act = C.multiple({C.g(a): [C.g(sym), C.g(a)] for a in alphabet})
        return C.lookup(6, [C.rule([{*every, C.g(sym)}], [every], [], []), C.rule([], [[C.g("nl")]], [], []),
                            C.rule([], [every], [], [(0, act)])], name="first")
    first_line, first_doc = first("nl"), first(P.CONT)
    alphabet.append(P.CONT)
    shared = []
    for pname, how, q, step in P.PASSES:
        if how == "lines":
            ids, outs = C.transducer("forward", pname, [("nl", t) for t in P.LINE_TYPES], q, step, only=True)
            outs = [o for o in outs if o != P.CONT]
            alphabet = [a for a in alphabet if a[0] != "nl"] + outs
        else:
            ids, alphabet = C.transducer(how, pname, alphabet, q, step)
        shared += ids
    lines = [a for a in alphabet if a[0] == "ln"]
    styled = [a for a in alphabet if a[0] in ("v", "tv", "sp")]

    # ---- symbol + character -> drawn glyph
    def face_lookup(mode):
        rules = []
        for f in dict.fromkeys(a[-1] for a in styled):
            if mode == "l" and f[0] == "K":
                continue
            m = {}
            for u in chars:
                if f in ("CL", "CR"):
                    m[cmap[u]] = f"{mode}.{f}"
                else:
                    m[cmap[u]] = name[mode, "R" if mode == "l" and f == "TH" else f, u]
            m["newline"] = name[mode, f, 0x20] if f in FACES else f"{mode}.{f}"
            act = C.single(m, flag=0)
            rules.append((C.gs(a for a in styled if a[-1] == f), act))
        if mode == "d":
            act = C.single({t: "d.tab" for t in typed}, flag=0)
            rules.append(([C.g("tab")], act))
        act = C.single({t: "gone" for t in typed}, flag=0)
        hide = [C.g(a) for a in alphabet if a in ("h", "pipe") or a[0] == "ln" or a[0] == "mk" and mode == "d"]
        if mode == "l":
            for a in alphabet:
                if a[0] == "mk":
                    act2 = C.single({t: lp.get(a[1], "gone") for t in typed}, flag=0)
                    rules.append(([C.g(a)], act2))
            hide.remove(C.g("pipe"))
            bar = C.single({t: "l.pipe" for t in typed}, flag=0)
            rules.append(([C.g("pipe")], bar))
            space = C.single({t: name["l", "R", 0x20] for t in typed}, flag=0)
            rules.append(([C.g("tab")], space))
        rules.append((hide, act))
        return C.lookup(6, [C.after(typed, rules)], flag=0, name="face." + mode)

    # ---- line mode
    if line:
        line_mode = head + [first_line] + shared + [face_lookup("l")]
        line_mode.append(C.multiple({C.g(a): [lp[a[1]]] if a[1] in lp and a[1][:2] not in ("UL", "TU", "TD") else [] for a in lines}, name="line.prefix"))
        rest = {C.g(a): [] for a in alphabet if a[0] != "ln"}
        rest["gone"] = []
        line_mode.append(C.multiple(rest, name="line.clean", flag=0))

    # ---- document mode
    doc = [language] + head + [first_doc] + shared + [face_lookup("d")]
    code = 2 << 8           # only drawn glyphs are visible to these lookups
    K = lambda f, s: [name["d", f, ord(ch)] for ch in s]
    letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
    ident = letters + "0123456789_"
    word = K("Kw", ident + "$.") + K("Kn", "0123456789")
    act = C.single(dict(zip(K("Kw", letters), K("Kk", letters))), flag=0)
    # symbols stay visible here, because they know the language
    symbols = {rules: [C.g(a) for a in styled if a[0] == "v" and a[1] == rules] for rules in KEYWORDS}
    every = [g for gs in symbols.values() for g in gs]
    tables = [C.rule([every, word], [K("Kw", letters)], [], [])]
    for rules, words in KEYWORDS.items():
        for kw in sorted(words.split(), key=len, reverse=True):
            spelling = [K("Kw", {c, c.upper()} if rules == "sql" else c) for c in kw]
            inp = [cover for letter in spelling for cover in (every, letter)][1:]
            tables.append(C.rule([symbols[rules]], inp, [every, word], []))
            tables.append(C.rule([symbols[rules]], inp, [], [(2 * i, act) for i in range(len(kw))]))
    drawn = [n for (mode, face, _), n in name.items() if mode == "d" and face in ("Kw", "Kn", "Kk")]
    doc.append(C.lookup(6, tables, only=every + drawn + C.gs(lines), name="keyword"))
    doc.append(C.lookup(8, [C.rev_rule(K("Kw", "(") + K("Kf", ident), dict(zip(K("Kw", ident), K("Kf", ident))))], flag=code, name="function"))

    # measure: symbol -> width of the character after it
    # Rounding errors add up along a line, so pick each face's threshold to cancel them on English text.
    nudge = {}
    for f in FACES:
        freq = [(width[name["d", f, ord(ch)]] * UNIT / EM, n) for ch, n in ENGLISH.items()]
        drift = lambda b: abs(sum((round(w + b) - w) * n for w, n in freq))
        nudge[f] = min((b / 50 for b in range(-25, 26)), key=lambda b: (round(drift(b), 3), abs(b)))

    def units(n):
        return min(20, round(width[n] * UNIT / EM + nudge.get(n.split(".")[1] if n[:2] == "d." else "", 0)))
    by_width = {}
    for n in width:
        by_width.setdefault(0 if n.startswith("d.OM.") else units(n), []).append(n)
    tables = []
    for kind, tag in (("v", "W"), ("tv", "TW")):
        syms = C.gs(a for a in styled if a[0] == kind)
        for w, gl in sorted(by_width.items()):
            tables.append(C.rule([], [syms], [gl], [(0, C.single({s: C.g((tag, w)) for s in syms}, flag=0))]))
    doc.append(C.lookup(6, tables, flag=0, name="measure"))
    W = [("W", w) for w in sorted(set(by_width) | {1, 2, 3, 4})]     # 1 to 4 widen heading spaces
    TW = [("TW", w) for w in sorted(by_width)]
    wraps = ["P", "H1", "H2", "H3", "H4", "Q", "L0", "L1", "L2", "X"]
    wk = lambda k: k if k in wraps else "X"
    m = {}
    for a in styled:
        if a[0] == "sp":
            extra = units(name["d", a[2], 0x20]) - 2
            m[C.g(a)] = ([C.g(("W", extra))] if extra > 0 else []) + [C.g("SP"), C.g(("T", wk(a[1])))]
    for a in lines:
        m[C.g(a)] = [C.g(a), C.g(("T", wk(P.wrap_kind(a[1]))))]
    doc.append(C.multiple(m, name="spaces"))

    # word length, right to left, collected on the space before the word
    def word_len(q, x):
        if x == "SP":
            return 0, ("SP", q)
        if x[0] == "ln":
            return 0, x
        return min(WORD_CAP, q + x[1]), x
    ids, _ = C.transducer("reverse", "word", W + ["SP"] + lines, 0, word_len, only=True)
    doc += ids

    # MEAS enters here: one variant of this lookup per measure
    room = round(MAX_MEAS * UNIT)
    seeds = {}              # less a margin for the rounding error of a full line
    for M in range(MIN_MEAS, MAX_MEAS + 1):
        seeds[M] = C.single({C.g(("T", k)): C.g(("T", round((M - .1 * M ** .5 - INDENT.get(k, 0)) * UNIT))) for k in wraps}, name="seed")
    seed_at = len(doc)
    doc.append(seeds[MIN_MEAS])

    # wrap, left to right: S_r = r units left on this line
    S = [C.g(("S", r)) for r in range(room + 1)]
    T = [C.g(("T", r)) for r in range(room + 1)]
    SP = [C.g(("SP", k)) for k in range(WORD_CAP + 1)]
    Wg = C.gs(W)
    start = C.single(dict(zip(T, S)))
    used = C.single({t: C.g("used") for t in T})
    brk = C.single({s: C.g("NLW") for s in SP})
    act = []
    for r in range(room + 1):
        mp = {C.g(w): S[max(0, r - w[1])] for w in W}
        mp.update({s: S[max(0, r - 2)] for s in SP})
        act.append(C.single(mp))
    # Two steps, because a shaper tries rules in order: find the block of 25 that r is in, then r.
    only, blocks = S + T + SP + Wg + C.gs(lines) + [C.g("NLW")], []
    for lo in range(0, room + 1, 25):
        near = range(lo, min(lo + 25, room + 1))
        tables = [C.after(Wg, [([S[r]], act[r]) for r in near])]
        for r in near:
            if r - 2 < WORD_CAP:
                tables.append(C.rule([[S[r]]], [SP[max(0, r - 1):], T], [], [(0, brk), (1, start)]))
            tables.append(C.rule([[S[r]]], [SP, T], [], [(0, act[r]), (1, used)]))
        blocks.append((S[lo:lo + 25], C.lookup(6, tables, only=only)))
    doc.append(C.lookup(6, [C.rule([C.gs(lines)], [T], [], [(0, start)]), C.after(Wg + SP, blocks)], only=only, name="wrap"))

    # which block does a wrapped line belong to?
    tables = []
    for k in wraps:
        here = C.g(("NLW", k))
        tables.append(C.rule([C.gs(a for a in lines if wk(P.wrap_kind(a[1])) == k) + [here]], [[C.g("NLW")]], [],
                             [(0, C.single({C.g("NLW"): here}))]))
    doc.append(C.lookup(6, tables, only=C.gs(lines) + [C.g("NLW")] + [C.g(("NLW", k)) for k in wraps], name="owner"))
    # Feed at the next word, not at the space: WebKit overrides the advance of spaces.
    tables, plain = [], C.single({C.g(("NLW", k)): C.g("used") for k in wraps})
    for k in wraps:
        lk = {"X": "P", "L0": "OL0", "L1": "OL1", "L2": "OL2"}.get(k, k)
        extra = "d.wrap." + k
        F.add(extra, F.glyphs[line_glyph[lk]] if k == "Q" else empty(), 0)
        if k == "Q":
            F.colr[extra] = [(line_glyph["Q"], B)]
        ins = C.multiple({s: [feed(LINE[lk][0]), extra] for s in S})
        tables.append(C.rule([], [[C.g(("NLW", k))], S, S], [], [(2, ins), (0, plain)]))
        line_glyph["wrap." + k] = extra
        LINE["wrap." + k], up["wrap." + k] = LINE[lk], up[lk]
    doc.append(C.lookup(6, tables, only=S + [C.g(("NLW", k)) for k in wraps], name="feed"))

    # the words are placed, so later passes need not walk over their state
    spent = S + T + SP + Wg + [C.g("SP"), C.g("NLW"), C.g("used")] + [C.g(("NLW", k)) for k in wraps]
    doc.append(C.multiple({g: [] for g in spent}, name="placed"))

    # table columns: number the pipes, sum each cell, then take the maximum down and back up
    def number(q, x):
        if x[0] == "ln":
            return 0, x
        return min(COLS - 1, q + 1), ("pipe", q)
    ids, _ = C.transducer("forward", "pipes", ["pipe"] + lines, 0, number, only=True)
    doc += ids

    def cell(q, x):
        if x[0] == "ln":
            return 0, x
        if x[0] == "TW":
            return min(CELL_CAP, q + x[1]), "used"
        return 0, ("pipe", x[1], -(-q // CELL_STEP) if x[1] else 0)
    ids, _ = C.transducer("forward", "cells", TW + [("pipe", i) for i in range(COLS)] + lines, 0, cell, only=True)
    doc += ids
    steps = CELL_CAP // CELL_STEP
    outside = C.gs(a for a in lines if a[1] not in ("TH", "TR", "TS"))
    pipes = [C.g(("pipe", 0, 0))]
    for i in range(1, COLS):
        Pi = [C.g(("pipe", i, s)) for s in range(steps + 1)]
        pipes += Pi
        tables = [C.rule([[Pi[s]]], [Pi[:s]], [], [(0, C.single({g: Pi[s] for g in Pi[:s]}))]) for s in range(1, steps + 1)]
        doc.append(C.lookup(6, tables, only=Pi + outside, name="column"))
        doc.append(C.lookup(8, [C.rev_rule([Pi[s]], {g: Pi[s] for g in Pi[:s]}) for s in range(1, steps + 1)], only=Pi + outside, name="column"))

    # the pen returns to the start of the line because the line glyph is not attached to the tiles
    rows = {}
    for M in seeds:
        m = {}
        for a in lines:
            _, kind, gap = a
            above = GAP.get(kind, .8) if gap == 2 else .15 * gap
            m[C.g(a)] = [feed(LINE[kind][0] + above)] + (tiles(kind, M) if kind in fills else []) + [line_glyph[kind]]
        rows[M] = C.multiple(m, name="lines")
    rows_at = len(doc)
    doc.append(rows[MIN_MEAS])
    clean = {g: [] for g in C.glyphs.values() if g not in set(pipes)}
    clean["gone"] = []
    doc.append(C.multiple(clean, name="clean", flag=0))

    # ---- assemble
    for g in C.glyphs.values():
        F.add(g, empty())
    order = list(F.glyphs)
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
                       "copyright": "Outlines: Copyright 2026 The Geist Project Authors (https://github.com/vercel/geist-font)",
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
    fb.setupCOLR(F.colr, version=0)
    fb.setupCPAL([[tuple(int(c[i][j:j + 2], 16) / 255 for j in (1, 3, 5)) + (1,) for c in COLORS.values()] for i in (0, 1)], paletteTypes=[1, 2])

    f = fb.font
    f["GSUB"] = gsub(C, line_mode if line else doc, doc, {seed_at: seeds, rows_at: rows})
    f["GPOS"] = gpos(C, gid, line_glyph, up, width, pipes, down)
    f["GDEF"] = gdef(F, C, gid)
    buildStatTable(f, [dict(tag="MEAS", name="Measure", values=[dict(value=0, name="Regular", flags=2)])])
    ttf = io.BytesIO()
    f.save(ttf)
    # Skia and Firefox clip to the font bounding box, so it has to cover the longest rule.
    f = TTFont(ttf, recalcBBoxes=False)
    f["head"].xMin, f["head"].yMin, f["head"].xMax, f["head"].yMax = em(-4), em(-2), em(40), em(8)
    if line:                # the TTF keeps glyph names, for the test and the inspector
        f.save(f"{path}.ttf")
        json.dump(C.names, open(f"{ROOT}/app/passes.json", "w"))
    f["post"].formatType, f.flavor = 3, "woff2"
    f.save(f"{path}.woff2")
    print(f"{os.path.basename(path)}: {len(order)} glyphs, {len(C.lookups)} lookups, {os.path.getsize(path + '.woff2') / 1e3:.0f} KB")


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
    for i, g in enumerate(pipes):
        s = (i - 1) % (CELL_CAP // CELL_STEP + 1)
        stops[g] = (1, buildAnchor(0, -em(s * CELL_STEP / UNIT + 1.4)) if i else origin)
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
    G.GlyphClassDef.classDefs = {**{g: 1 for g in F.bases if g != ".notdef"}, **{g: 3 for g in F.marks}}
    symbols = set(C.glyphs.values())
    G.MarkAttachClassDef.classDefs = {g: 1 if g in symbols else 3 if g in ("gone", "joiner") else 2 for g in F.marks}
    G.MarkGlyphSetsDef = buildMarkGlyphSetsDef(C.sets, gid)
    return t


if __name__ == "__main__":
    build(True, f"{ROOT}/public/GeistMarkdown")
    build(False, f"{ROOT}/app/markdown")
