"""Markdown as a chain of finite-state passes. Pure functions, no font code.

run(text) executes the same passes in Python, so the grammar can be tested
without a font and the font can be checked against it.
"""

import re

END = "\u258d"          # the streaming caret: put it after unfinished text, and it closes what is still open
CLASSES = {END: "end", " ": "sp", "\u00a0": "sp", "X": "x", "\n": "nl", "\u240a": "nl"}
DELIMITERS = "!\"#'()*+-./:>[\\]_`x|~"      # each is its own class

# Fence names by rule set. The font marks the last backtick of the fence with the set: "`sql".
LANGUAGES = {name: rules for rules, names in {
    "c": "js jsx ts tsx javascript typescript json jsonc java kotlin swift go c cpp cs csharp php dart scala",
    "rust": "rust rs", "hash": "python py bash sh shell zsh ruby rb yaml yml toml", "sql": "sql",
    "css": "css scss less", "text": "text txt plaintext", "diff": "diff patch",
}.items() for name in names.split()}
COMMENTS = {"": ("/2", "#"), "c": ("/2", "/*"), "rust": ("/2", "/*"), "hash": ("#",), "sql": ("-2", "/*"), "css": ("/*",)}
QUOTES = {"": "\"'`", "c": "\"'`", "rust": '"', "hash": "\"'`", "sql": "\"'", "css": "\"'"}     # rust: ' is a lifetime
ALPHABET = ["end", "nl", "sp", "a", "x", "d", "p"] + sorted(set(DELIMITERS) - {"x"}) + sorted({"`" + v for v in LANGUAGES.values()})


def classify(ch):
    if ch in DELIMITERS:
        return ch
    if ch in "0123456789":
        return "d"
    return CLASSES.get(ch, "p" if ch in "$%&,;<=?@^{}" else "a")


# 1. reverse: what does the rest of this line start with?
INNER = {"UL", "OL", "TU", "TD", "F3", "Bu", "Bd", "E"}


def line_type(q, c):
    t, sep = q
    if c == "end":
        return q, c
    if c[0] == "ln":
        return ("E", 1), c
    if c == "nl":
        return ("E", 1), ("nl", normal(t, sep))
    sep = int(sep and c in ("-", ":", "|", "sp"))
    spaced = t == "E" or t[0] == "SP"
    inner = t[2] if t[0] == "SP" else None
    n = "T"
    if c == "sp":
        if t == "B1":
            n = "B2u"
        elif t[0] == "SP":
            n = ("SP", min(8, t[1] + 1), t[2])
        elif t in ("D1", "S1"):
            n = ("SP", 1, "UL")
        else:
            n = ("SP", 1, t if t in INNER else "T")
    elif c == "#":
        n = "H1" if spaced else "H%d" % (int(t[1]) + 1) if t[0] == "H" and t[1] < "6" else "T"
    elif c in "-*+":
        run = {"-": "D", "*": "S"}.get(c)
        if t == "E" and run:
            n = run + "1"
        elif t[0] == run:
            n = run + str(min(3, int(t[1]) + 1))
        elif spaced:
            n = {"Bu": "TU", "Bd": "TD"}.get(inner, "UL")
    elif c == "]":
        n = "B1" if spaced else "T"
    elif c == "x":
        n = "B2d" if t == "B1" else "T"
    elif c == "[":
        n = {"B2u": "Bu", "B2d": "Bd"}.get(t, "T")
    elif c in (".", ")"):
        n = "O1" if spaced else "T"
    elif c == "d":
        n = "OL" if t in ("O1", "OL") else "T"
    elif c[0] == "`":
        n = {"F1": "F2", "F2": "F3", "F3": "F3"}.get(t, "F1")
    elif c == ">":
        n = "Q"
    elif c == "|":
        n = "R"
    return (n, sep), c


def normal(t, sep):
    k = 0
    if t[0] == "SP":
        k, t = t[1], t[2]
    if t in ("UL", "OL", "TU", "TD"):
        return (t, k)
    if t in ("D1", "S1"):
        return ("UL", k)
    if t == "R":
        return "SEP" if sep else "ROW"
    if t in ("D3", "S3"):
        return "HR"
    if t == "F3":
        return "F"
    if t[0] == "H":
        return "H" + str(min(4, int(t[1])))
    return {"E": "BL", "Q": "Q"}.get(t, "P")


LINE_TYPES = ["BL", "P", "H1", "H2", "H3", "H4", "Q", "F", "HR", "ROW", "SEP"] + [
    (t, k) for t in ("UL", "OL", "TU", "TD") for k in range(9)]


# A run that does not start with a line feed continues some earlier line: no height, no prefix.
# package/render.js starts a piece this way, so that the block after it gets its space.
CONT = ("ln", "P0", 0)


# 2. forward over line starts only: fences, tables, nesting, lazy continuation, spacing
# state = (previous block, blank line since, list indents)
def blocks(q, nl):
    if nl == CONT:
        return ("P", 0, ()), nl
    prev, blank, stack = q
    t = nl[1]
    if prev == "K":
        if t == "F":
            return ("KE", 0, ()), ("ln", "FC", 0)
        return q, ("ln", "K", 0)
    if t == "BL":
        return (prev, int(prev != "start"), stack), ("ln", "BL", 0)
    gap = 0 if prev == "start" else 2
    if t == "F":
        return ("K", 0, ()), ("ln", "FO", gap)
    if t == "P":
        if prev[0] in "PLQ" and not blank:
            return q, ("soft", 0)
        return ("P", 0, ()), ("ln", "P", gap)
    if t == "Q":
        if prev == "Q" and not blank:
            return q, ("soft", 1)
        return ("Q", 0, ()), ("ln", "Q", gap)
    if t in ("ROW", "SEP"):
        if prev == "T" and not blank:
            return q, ("ln", "TS" if t == "SEP" else "TR", 0)
        return ("T", 0, ()), ("ln", "TS" if t == "SEP" else "TH", gap)
    if t == "HR" or t[0] == "H":
        return ("HR" if t == "HR" else "H", 0, ()), ("ln", t, gap)
    t, k = t
    same = prev[0] == "L" and (prev[1] == t[0] or k >= 2)
    if not same:
        stack = tuple(sorted({0, k})) if k < 4 else (0, k // 2, k)
        stack = (k,) if k < 2 else stack
    else:
        stack = tuple(s for s in stack if s < k - 1 or s == stack[0])
        if k > stack[-1] + 1 and len(stack) < 3:
            stack += (k,)
    return ("L" + (prev[1] if same else t[0]), 0, stack), ("ln", t + str(len(stack) - 1), 1 if same else gap)


# 3. forward: consume block prefixes, classify code. "h" is hidden, "g" is hidden inside a paragraph.
def prefix(q, x):
    if x[0] == "ln":
        k = x[1]
        s = {"H": "#", "U": "u", "O": "o", "Q": ">", "P": "s"}.get(k[0], "hide")
        if k == "HR":
            s = "hide"
        if k == "FO":
            s = ("fence", "")
        if k == "K":
            rules, state = q[1:] if q[0] == "code" else (q[1] if q[0] == "fence" else "", "")
            s = ("code", rules, state if state in ("b", "b*", '"3', "'3") or rules == "c" and state[:1] == "`" else "")
        if k in ("TH", "TR"):
            s = "t"
        elif k[0] == "T" and k != "TS":
            s = "u"
        if k[:2] in ("TU", "TD"):
            s = "tu"
        return s, x
    if x[0] == "soft":
        return (">>" if x[1] else "ss"), "sp"
    if q == "hide" or x == "end" and q[0] == "fence":
        return q, "h"
    if x == "end":
        return q, ("K", "u", q[1]) if q[0] == "code" else x
    if q[0] == "fence":
        return ("fence", x[1:]) if x[0] == "`" and x[1:] else q, "h"
    if q[0] == "code":
        state, look = code(*q[1:], x)
        return ("code", q[1], state), ("K", look, q[1])
    c = x[0] if x[0] in DELIMITERS else x       # drop marks that only code needs
    if q == "#" and c in ("#", "sp") or q == "s" and c == "sp":
        return q, "h"
    if q == ">" and c in (">", "sp"):
        return q, "h"
    if q == ">>" and c in (">", "sp") or q == "ss" and c == "sp":
        return q, "g"
    if q in ("u", "tu"):
        if c == "sp":
            return q, "h"
        if c in ("-", "*", "+"):
            return ("s" if q == "u" else "box"), "mk"
    if q == "box":
        return ("s" if c == "]" else q), "h"
    if q == "o" and c == "sp":
        return q, "h"
    if q == "o" and c in ("d", ".", ")"):
        return (q if c == "d" else "o."), "om"
    if q == "o." and c == "sp":
        return "s", "tab"
    if q in ("t", "t|"):
        if c == "|":
            return "t|", "pipe"
        return ("t|", "h") if c == "sp" and q == "t|" else ("t", c)
    return "i", c


# state: "" line start, _ after a space, w word, n number, p other, c comment, b block comment,
# a quote, a quote and 3 (triple), a quote and a backslash, e and a quote (closing a triple)
def code(rules, s, c):
    if rules == "text":
        return "", "w"
    if rules == "diff":     # the first character decides for the whole line
        s = s or (c[0] if c[0] in "+-" else "p")
        return s, {"+": "a", "-": "r"}.get(s, "w")
    if s == "c":
        return s, "c"
    if s[:1] == "b":
        return ("b*" if c == "*" else "p" if s == "b*" and c[0] == "/" else "b"), "c"
    if s[1:] == "3":
        return ("e" + s[0] if c == s else s), "s"
    if s[:1] == "e" and c == s[1]:
        return s, "s"
    if s[:1] in ('"', "'", "`"):
        if s[1:]:
            return s[0], "s"
        return (s + c if c == "\\" else "p" if c[0] == s else s), "s"
    if c in COMMENTS[rules] and (c != "#" or s in ("", "_")):
        return ("b" if c == "/*" else "c"), "c"
    if c[0] in QUOTES[rules]:
        return (c if rules == "hash" else c[0]), "s"
    if c == "d" and s != "w" or c == "#" and rules == "css" and s:      # #f50, but not a leading #id
        return "n", "n"
    if s == "n" and c in ("a", "x", "d", "."):
        return s, "n"
    if c in ("a", "x", "d", "_"):
        return "w", "w"
    if c == "sp":
        return (s and "_"), "w"
    return "p", "w"


# 2b. reverse: openers of more than one character, needed before pass 3
def pairs(q, x):
    if x in ('"', "'"):
        n = q[1] % 3 + 1 if q[0] == x else 1
        return (x, n), x + "3" if n == 3 else x
    if x in ("/", "-", "*"):
        return (x, 0), {"//": "/2", "/*": "/*", "--": "-2"}.get(x + q[0], x)
    return ("", 0), x


# 4. reverse: lookahead for inline delimiters
def ahead(q, x):
    kind, info = q
    if x == "end":
        return ("$", 0), x
    if kind == "$":         # a marker that nothing follows yet
        if x in ("*", "_", "~", "`", "["):
            return q, "g"
        if x == "]":
            return ("p", x), "M"
    if x == "sp":
        return (("s", 1), "g") if q in (("|", 1), ("s", 1)) else (("s", 0), x)   # padding before a pipe
    if x == "pipe" or x[0] == "ln":
        return ("|", int(x == "pipe")), x
    if x == "\\":
        return ("p", x), "esc" if kind in ("p", "*") else "a"
    if x == "]":
        return ("p", x), "M" if info == "(" else x
    if x == "!":
        return ("p", x), "img" if info == "[" else "a"
    if x in ("*", "_", "~"):
        after = info[1] if kind == "*" and info[0] == x else {"s": "s", "|": "s", "w": "w"}.get(kind, "p")
        last = not (kind == "*" and info[0] == x)
        return ("*", (x, after)), (x, after, int(last))
    if x in ("a", "x", "d") or x[0] == "K" or x in ("h", "g", "mk", "om", "tab"):
        return ("w", 0), "a" if x in ("x", "d") else x
    keep = x if x in ("`", "[", "(", ")") else "p"
    return ("p", x if x in ("(", "[") else 0), keep


# 5. forward: escapes and flanking. The last delimiter of a run acts, the others follow it
def flank(q, x):
    before, run, n = q
    if x[0] == "K":
        return ("p", "", 0), x
    if x == "end":
        return ("s", "", 0), x
    if before == "\\" and x not in ("sp", "pipe", "h", "mk", "om", "tab") and x[0] != "ln":
        return ("p", "", 0), "a"
    if x == "esc":
        return ("\\", "", 0), "esc"
    if isinstance(x, tuple) and x[0] in ("*", "_", "~"):
        ch, after, last = x
        n = n + 1 if run == ch else 1
        if not last:
            return (before, ch, min(n, 4)), "e"
        opens, closes = after != "s", before != "s"
        if ch == "_":
            opens, closes = opens and before != "w", closes and after != "w"
        elif after == "p" and before == "w":
            opens = False
        elif before == "p" and after == "w":
            closes = False
        kind = {"~~": "s", "*": "i", "**": "b", "***": "bi"}.get(ch.replace("_", "*") * n)
        return ("p", "", 0), ("E", kind, int(opens), int(closes)) if kind and (opens or closes) else ("E", "", 0, 0)
    if x in ("sp", "pipe", "h", "g", "mk") or x[0] == "ln":
        return ("s", "", 0), x
    if x == "a":
        return ("w", "", 0), "a"
    return ("p", "", 0), "a" if x == "p" else x


# 6, 7. code spans: open, then drop the ones that never close
def is_break(x):
    return x == "pipe" or x[0] in ("ln", "K")


def span(q, x):
    if is_break(x):
        return 0, x
    if x == "end":
        return 0, "endc" if q else x
    if x == "`":
        return (0, "cc") if q else (1, "co")
    return (1, ("c", x)) if q else (0, x)


def span_ok(q, x):
    if is_break(x):
        return 0, x
    if x in ("end", "endc"):
        return int(x == "endc"), x
    if x == "cc":
        return 1, x
    if x == "co":
        return 0, "co" if q else "a"
    if x[0] == "c":
        return q, "c" if q else x[1]
    return 0, x


PREFIX = ("h", "mk", "om", "tab")       # these only come before the text of a line


# 8, 9. emphasis and links: a mode set going right, "a closer exists" going left
def emphasis(q, x):
    if is_break(x) or x in PREFIX:
        return ("", 0), x
    if x in ("end", "endc"):
        return ("", 0), (x, *q)
    if x in ("g", "esc", "co", "cc"):
        return q, x
    m, link = q
    if link == 2:
        if x == "sp":
            return (m, 0), ("sp", m, 0)
        return ((m, 0), ("lc", m, 1)) if x == ")" else (q, ("u", m, 2))
    if isinstance(x, tuple) and x[0] == "E":
        kind, opens, closes = x[1:]
        on = [k for k in kind if k in m]
        if on and closes:
            m2 = "".join(k for k in m if k not in on)
            return (m2, link), ("close", "".join(on), m, link)
        if kind and opens and not on:
            m2 = "".join(k for k in "bis" if k in m or k in kind)
            return (m2, link), ("open", kind, m, link)
        return q, ("v", m, link)
    if x == "[" and not link:
        return (m, 1), ("lo", m, 0)
    if x == "M" and link == 1:
        return (m, 2), ("lm", m, 1)
    if x == "]" and link == 1:
        return (m, 0), ("v", m, 0)
    if x in ("a", "[", "]", "M", "(", ")"):
        return q, ("v", m, link)
    return q, (x, m, link)


def emphasis_ok(q, x):
    if is_break(x) or x in PREFIX:
        return ("", 0), x
    if x[0] in ("end", "endc"):
        return x[1:], x[0]
    if x in ("co", "cc"):
        return q, x
    if x in ("g", "esc"):
        return q, "h"
    need, link = q
    role = x[0]
    if role == "e":     # follows the delimiter to its right, resolved in follow()
        return q, ("e",) + look(x[1], x[2], q)
    if role == "close":
        n2 = "".join(k for k in "bis" if k in need or k in x[1])
        return (n2, link), "hd"
    if role == "open":
        if all(k in need for k in x[1]):
            return ("".join(k for k in need if k not in x[1]), link), "hd"
        return q, ("v",) + look(x[2], x[3], q)
    if role == "lc":
        return (need, 2), "h"
    if role == "u":
        return q, "h" if link == 2 else ("v",) + look(x[1], 0, q)
    if role == "lm":
        return ((need, 1), "h") if link == 2 else (q, ("v",) + look(x[1], 0, q))
    if role == "lo":
        return ((need, 0), "h") if link == 1 else (q, ("v",) + look(x[1], 0, q))
    if role == "img":
        return q, "h"
    return q, (role,) + look(x[1], x[2], q)     # v, sp, c


def look(m, link, q):
    return "".join(k for k in m if k in q[0]), int(link == 1 and q[1] == 1)


# 10. reverse: hidden delimiters hide the rest of their run
def follow(q, x):
    if x in ("end", "endc"):
        return 0, x
    if x == "hd":
        return 1, "h"
    if x[0] == "e":
        return q, "h" if q else ("v",) + x[1:]
    return 0, x


def wrap_kind(kind):
    if kind[:2] in ("UL", "OL", "TU", "TD"):
        return "L" + kind[2]
    return kind if kind in ("P", "H1", "H2", "H3", "H4", "Q", "TH", "TR") else "P"


EDGES = {"co": "CL", "cc": "CR", "end": "CU", "endc": "CX"}      # glyphs with one shape, whatever the character


# 11. forward: block context + inline look -> typeface
def face(q, x):
    if x[0] == "ln":
        return (x[1] if x[1][:2] in ("UL", "TU", "TD") else wrap_kind(x[1])), x
    if x == "mk":
        return q, ("mk", q)     # the list marker, replaced by a bullet or a box
    if x[0] == "K":         # Kx: looks like Kw, but a name before "(" is not a function
        return "P", ("v", x[2], "Kx" if x[1] == "w" and x[2] in ("text", "diff") else "K" + x[1])
    cell = q in ("TH", "TR")        # which does not wrap
    if x in EDGES:
        return q, ("tv" if cell else "v", EDGES[x])
    if x in ("h", "tab", "pipe"):
        return q, x
    if x == "om":
        return q, ("v", "OM")
    role, m, link = x
    f = {"": "R", "b": "B", "i": "I", "bi": "BI"}[m.replace("s", "")]
    if role == "c":
        f = "C"
    elif q[0] == "H":
        f = q
    elif link:
        f = "LB" if "b" in m else "LK"
    elif "s" in m:
        f = "ST"
    elif q == "Q":
        f = {"R": "Q", "I": "QI"}.get(f, f)
    elif q == "TH":
        f = "TH"
    if cell:
        return q, ("tv", f)
    if role == "sp":
        return q, ("sp", wrap_kind(q) if len(q) == 3 else q, f)
    return q, ("v", f)


PASSES = [
    ("line_type", "reverse", ("E", 1), line_type), ("blocks", "lines", ("start", 0, ()), blocks),
    ("pairs", "reverse", ("", 0), pairs), ("prefix", "forward", "s", prefix), ("ahead", "reverse", ("|", 0), ahead),
    ("flank", "forward", ("s", "", 0), flank), ("span", "forward", 0, span), ("span_ok", "reverse", 0, span_ok),
    ("emphasis", "forward", ("", 0), emphasis), ("emphasis_ok", "reverse", ("", 0), emphasis_ok),
    ("follow", "reverse", 0, follow), ("face", "forward", "P", face),
]


def symbols(text):
    """The first symbol of each character."""
    row = [classify(c) for c in text]
    for m in re.finditer(r"(?<=``)`([a-z]+)(?![a-z0-9_])", text, re.I):
        if m[1].lower() in LANGUAGES:
            row[m.start()] = "`" + LANGUAGES[m[1].lower()]
    return row


def run(text):
    """The final symbol of each character. text starts with a line feed."""
    row = symbols(text)
    for name, how, q, step in PASSES:
        idx = [i for i, x in enumerate(row) if how != "lines" or x[0] == "nl"]
        for i in reversed(idx) if how == "reverse" else idx:
            q, row[i] = step(q, row[i])
    return row
