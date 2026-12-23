"""Turn a Zed theme, such as those in @pierre/highlights, into a CSS palette for the font.

    python3 font/theme.py theme.json > theme.css
"""
import json, sys


def rgb(color):
    return [int(color[i:i + 2], 16) for i in (1, 3, 5)]


def mix(a, b, t):
    return "#%02x%02x%02x" % tuple(round(x + (y - x) * t) for x, y in zip(rgb(a), rgb(b)))


def palette(theme):
    style = theme["style"]
    bg, fg = style["editor.background"], style.get("editor.foreground") or style["text"]
    syntax = lambda name: style["syntax"][name]["color"][:7].lower()
    return {        # in the order of COLORS in build.py
        "link": syntax("link_uri"), "muted": mix(fg, bg, .3), "chip": mix(bg, fg, .1), "panel": mix(bg, fg, .05), "border": mix(bg, fg, .2),
        "comment": syntax("comment"), "string": syntax("string"), "number": syntax("number"), "keyword": syntax("keyword"),
        "function": syntax("function"), "check": bg[:7], "added": syntax("diff.plus"), "removed": syntax("diff.minus"),
        "warn": style["terminal.ansi.yellow"][:7],
    }


def css(name, colors):
    # "markdown" is the name of the smaller font on the website
    entries = ",\n    ".join(f"{i} {color} /* {key} */" for i, (key, color) in enumerate(colors.items()))
    return f'@font-palette-values --{name} {{\n  font-family: "Geist Markdown", markdown;\n  override-colors:\n    {entries};\n}}'


if __name__ == "__main__":
    theme = json.load(open(sys.argv[1]))
    print(css(theme["name"].lower().replace(" ", "-"), palette(theme)))
