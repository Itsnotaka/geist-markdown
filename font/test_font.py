# /// script
# requires-python = ">=3.13"
# dependencies = ["fonttools", "brotli", "uharfbuzz"]
# ///
"""The font must agree with the Python parser glyph for glyph, and wrap inside the measure."""
import os, random, re
from concurrent.futures import ProcessPoolExecutor
import uharfbuzz as hb
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
import parser as P
from build import EM, FACES, OTHER

BITS = ["#", "##", "- ", "* ", "+ ", "1. ", "12) ", "> ", "**", "*", "***", "_", "__", "~~", "~", "`", "```", "```js\n", "```sql\n", "```css\n",
        "```python\n", "```RUST\n", "```text\n", "```diff\n", "```jsx1", "/*", "*/", "--", '"""',
        "[", "]", "](", ")", "(", "!", "![", "|", " | ", "| --- |", "---", "***", "- [ ] ", "- [x] ", "\\", "//", '"', "'",
        "\n", "\n", "\n", "\n\n", "  ", "    ", " ", " ", " ", "word", "a", "x", "42", "7", "return", "http", ".", ":", ",",
        "caf\u00e9", "\u2014", "\U0001fb3c", chr(OTHER), "\u251c\u2500", "supercalifragilistic"]
FONT = hb.Font(hb.Face(hb.Blob.from_file_path(f"{ROOT}/public/GeistMarkdown.ttf")))


def shape(text, meas):
    """[(glyph name, page x em, page y em)]"""
    FONT.set_variations({"MEAS": meas})
    b = hb.Buffer()
    b.add_str(text.replace("\n", "\u240a").replace(" ", "\u00a0"))
    b.guess_segment_properties()
    hb.shape(FONT, b)
    pen, out = 0, []
    for i, p in zip(b.glyph_infos, b.glyph_positions):
        out.append((FONT.glyph_to_string(i.codepoint), p.y_offset / EM, (pen + p.x_offset) / EM))
        pen += p.x_advance
    return out


def drawn(face, c):
    """The name of the glyph for a character in a face."""
    if face in ("CL", "CR", "CU", "CX", "Ku"):
        return face.replace("Ku", "CU")
    if 0x1FB3C <= ord(c) <= OTHER:     # emoji: one glyph per size, and one with the code background
        scales = list(dict.fromkeys(f[1] for f in FACES.values()))
        return f"E{scales.index(FACES[face.replace('Kx', 'Kw')][1])}{'C' * (face == 'C')}.{ord(c):04x}"
    return f"{face.replace('Kx', 'Kw')}.{ord(c):04x}"


def check(text, meas):
    want = [drawn(s[-1], " " if c in ("\n", P.END) else c) for s, c in zip(P.run(text), text) if s[0] in ("v", "tv", "sp")]
    names = [g for g, _, _ in shape(text, meas)]
    # keyword and function colours are lookups of their own, not part of the parser
    got = [re.sub(r"^K[kfx]", "Kw", g[2:]).replace("00a0", "0020") for g in names if re.match(r"d\.([A-Z]\w*\.[0-9a-f]{4,5}|C[LRUX])$", g)]
    assert got == want, text[:500]
    assert not [g for g in names if g[0].isdigit() and "pipe" not in g], text[:500]      # state glyphs are cleaned up


def test_parser(seed, n=750):
    rnd = random.Random(seed)
    for _ in range(n):
        check("\n" + "".join(rnd.choice(BITS) for _ in range(rnd.randint(1, 60))) + rnd.choice(["", P.END]), rnd.choice([12, 23, 40, 64]))
    print(f"parser: {n} random documents match")


def test_long(n=20000):
    """HarfBuzz gives up on a text that takes too many steps, and shape() raises then. So no lookup may search far for each character."""
    word, rnd = "w" * n, random.Random(0)
    base64, signs = ("".join(rnd.choices(chars, k=n)) for chars in ("abcXYZ0189+/", "=.,:;()"))
    texts = {"prose": word, "bold": f"**{word}**", "heading": f"# {word}", "task": f"- [ ] {word}", "code span": f"`{word}`", "code": f"```js\n{word}\n```",
             "table": f"| a | b |\n| --- | --- |\n| {word} | c |", "digits": "7" * n, "base64": base64, "signs": signs, "base64 in code": f"```\n{base64}\n```",
             "base64 in a table": f"| a |\n| --- |\n| {base64} |"}
    for name, text in texts.items():
        for around in ("\n{}", "\nbefore it\n\n{}\n\nand after"):
            try:
                check(around.format(text), 40)
            except MemoryError:
                raise AssertionError(f"HarfBuzz gave up: {name}") from None
    print(f"long: {len(texts)} texts with {n} characters and no space match")


# One letter under each character: k keyword, f function, s string, n number, c comment.
HIGHLIGHTS = """
js      const s = "a\\"b"; // c
        kkkkk     ssssss  cccc
js      /* a
        cccc
        if */ if (f(1)) `a
        ccccc kk  f n   ss
        b` new Map(true)
        ss kkk fff kkkk
rust    fn f<'a>(x: &'a str) {}
        kk
python  def f(): # if
        kkk f    cccc
        \"""a "b"
        ssssssss
        if\""" + 'c' or None
        sssss   sss kk kkkk
sql     SELECT Count(*) from t -- select
        kkkkkk fffff    kkkk   ccccccccc
css     #id { color: #f50; } /* a */
                     nnnn    ccccccc
text    if f("a") /* 1
        .
diff    @@ -1 +1 @@ f(x)
        .
         return f(1)
        .
        + a = f(1)
        aaaaaaaaaa
        --- a/x "y
        rrrrrrrrrr
        + b" // c
        aaaaaaaaa
none    x = 1 // if
            n ccccc
go      return
        kkkkkk
        return returned x.return
        kkkkkk
"""


def test_highlight():
    rows = [(line[:8].strip(), line[8:]) for line in HIGHLIGHTS.replace('\\"""', '"""').strip("\n").split("\n")]
    blocks = []
    for (lang, code), (_, colours) in zip(rows[::2], rows[1::2]):
        if lang:
            blocks.append((lang, [], []))
        blocks[-1][1].append(code)
        blocks[-1][2].append("" if colours == "." else colours)
    for lang, code, want in blocks:
        glyphs = shape(f"\n```{lang}\n" + "\n".join(code) + "\n```", 60)
        got = "".join(g[3].replace("w", " ").replace("x", " ") for g, _, _ in glyphs if re.match(r"d\.K\w\.", g))
        assert got == "".join(w.ljust(len(c)) for c, w in zip(code, want)), (lang, code, got)
    print(f"highlight: {len(blocks)} blocks match")


def test_wrap(seed, n=150):
    rnd = random.Random(seed)
    # every word fits a 12 em line at heading size
    words = "a in of the font will, shape lines. every WIDTH minimum illicit markdown waveform, paragraph".split()
    edges = []
    for _ in range(n):
        meas = rnd.randint(12, 64)
        prefix, indent = rnd.choice([("", 0), ("- ", 1.6), ("- [ ] ", 1.6), ("  - [x] ", 3.2), ("> ", 1.2), ("# ", 0), ("### ", 0)])
        mark = rnd.choice(["", "", "**", "*", "`"])
        ink = [(x, y) for g, x, y in shape("\n" + prefix + " ".join(mark + rnd.choice(words) + mark for _ in range(120)), meas)
               if g[:2] == "d." and g.split(".")[1] in FACES]
        assert ink == sorted(ink, key=lambda g: (round(g[1], 2), g[0])), "reading order"
        assert abs(min(x for x, _ in ink) - indent) < .35
        edges.append(max(x for x, _ in ink) - meas)
    print(f"wrap: {n} paragraphs, longest line of each ends {min(edges):+.2f} to {max(edges):+.2f} em from the measure")
    assert max(edges) < 0


if __name__ == "__main__":
    test_highlight()
    with ProcessPoolExecutor(4) as pool:
        for job in [pool.submit(test_long), *(pool.submit(test, seed) for test in (test_parser, test_wrap) for seed in range(4))]:
            job.result()
