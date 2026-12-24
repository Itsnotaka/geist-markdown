"""Compile finite-state transducers to OpenType GSUB lookups.

A symbol is any hashable value, and has one or more glyphs. A pass rewrites a
row of symbols, and after it each glyph stands for (new state, output symbol),
so the state is readable from the neighbouring glyph:

  forward  ChainContextSubst (type 6): a rule sees glyphs already rewritten by
           the same lookup, which carries state left to right.
  reverse  ReverseChainSingleSubst (type 8): runs right to left, the lookahead
           sees glyphs already rewritten.

What a shaper spends goes mostly to the glyphs a lookup stops at. So a pass only
changes a glyph when its symbol does something unusual, and strip() leaves one
glyph for each symbol where many have come together.
"""
import json
from collections import Counter
from fontTools.ttLib.tables import otTables as ot

IGNORE_BASE = 0x0002
IGNORE_LIGATURES = 0x0004
IGNORE_MARKS = 0x0008
FILTER_SET = 0x0010
SYM = IGNORE_BASE | (1 << 8)  # skip characters, keep marks of attachment class 1
LINES = IGNORE_BASE | IGNORE_MARKS      # line starts are ligatures, to be the only glyphs left
RUNS = 6, 2             # how many symbols a rule takes at once, if they do not change the state


class Compiler:
    def __init__(self):
        self.glyphs = {}      # symbol -> glyph name, in allocation order
        self.lookups = []
        self.names = []       # pass names, for the inspector
        self.sets = []        # GDEF mark glyph sets
        self.lines = set()    # line starts, which are ligatures in GDEF
        self.last = []        # glyphs that end the glyph order, in this order
        self.classes = {}     # attachment classes of glyphs that are not in class 1

    def g(self, key):
        return self.glyphs.setdefault(key, f"{len(self.glyphs)}:{json.dumps(key)}")

    def gs(self, keys):
        return [self.g(k) for k in keys]

    def lookup(self, typ, subtables, flag=SYM, only=None, name=""):
        lk = ot.Lookup()
        lk.LookupType, lk.LookupFlag, lk.SubTable = typ, flag, subtables
        if only:
            only = frozenset(only)
            lk.LookupFlag = IGNORE_BASE | FILTER_SET | (0 if only & self.lines else IGNORE_LIGATURES)
            if only not in self.sets:
                self.sets.append(only)
            lk.MarkFilteringSet = self.sets.index(only)
        self.lookups.append(lk)
        self.names.append(name)
        return len(self.lookups) - 1

    @staticmethod
    def cov(glyphs):
        c = ot.Coverage()
        c.glyphs = list(glyphs)     # sorted in finish()
        return c

    @staticmethod
    def table(kind, mapping):
        st = kind()
        st.mapping = mapping
        return st

    def single(self, mapping, **kw):
        return self.lookup(1, [self.table(ot.SingleSubst, mapping)], **kw)

    def multiple(self, mapping, rare=False, **kw):
        lk = self.lookup(2, [self.table(ot.MultipleSubst, mapping)], **kw)
        self.lookups[lk].rare = rare
        return lk

    @staticmethod
    def records(actions):
        out = []
        for pos, lk in actions:
            r = ot.SubstLookupRecord()
            r.SequenceIndex, r.LookupListIndex = pos, lk
            out.append(r)
        return out

    def rule(self, back, inp, look, actions):
        """One type 6 format 3 subtable. back is nearest first."""
        st = ot.ChainContextSubst()
        st.Format = 3
        st.BacktrackCoverage = [self.cov(b) for b in back]
        st.InputCoverage = [self.cov(i) for i in inp]
        st.LookAheadCoverage = [self.cov(x) for x in look]
        st.SubstLookupRecord = self.records(actions)
        return st

    def ligatures(self, mapping, **kw):
        """mapping is {(glyph, glyph, ...): glyph}. The shaper tries them in this order."""
        st = ot.LigatureSubst()
        st.ligatures = {}
        for (first, *rest), out in mapping.items():
            lig = ot.Ligature()
            lig.Component, lig.LigGlyph, lig.CompCount = rest, out, len(rest) + 1
            st.ligatures.setdefault(first, []).append(lig)
        return self.lookup(4, [st], **kw)

    def by_class(self, sets, rules, ahead=(), heads=None):
        """One type 6 format 2 subtable. sets are the disjoint glyph sets of the input, numbered from 1, ahead those of the lookahead.
        rules is [(input classes, lookahead classes, actions)]. The class of the first glyph, one of the first `heads` sets,
        selects its rules directly, however many sets there are."""
        heads = heads or len(sets)
        st = ot.ChainContextSubst()
        st.Format, st.Coverage = 2, self.cov(g for gs in sets[:heads] for g in gs)
        for field, of in (("BacktrackClassDef", ()), ("InputClassDef", sets), ("LookAheadClassDef", ahead)):
            setattr(st, field, ot.ClassDef())
            getattr(st, field).classDefs = {g: i for i, gs in enumerate(of, 1) for g in gs}
        st.ChainSubClassSet = [None] * (heads + 1)
        for (first, *inp), look, actions in rules:
            rule = ot.ChainSubClassRule()
            rule.Backtrack, rule.Input, rule.LookAhead, rule.SubstLookupRecord = [], inp, look, []
            for pos, lk in actions:
                r = ot.SubstLookupRecord()
                r.SequenceIndex, r.LookupListIndex = pos, lk
                rule.SubstLookupRecord.append(r)
            if not st.ChainSubClassSet[first]:
                st.ChainSubClassSet[first] = ot.ChainSubClassSet()
                st.ChainSubClassSet[first].ChainSubClassRule = []
            st.ChainSubClassSet[first].ChainSubClassRule.append(rule)
        return st

    def after(self, inputs, rules, default=None):
        """One type 6 format 2 subtable: run a lookup on an input glyph, chosen by the glyph before it.
        rules is [(glyphs, lookup)] with disjoint sets. One class table replaces a subtable per set,
        which the shaper would try one at a time."""
        st = ot.ChainContextSubst()
        st.Format, st.Coverage = 2, self.cov(inputs)
        st.BacktrackClassDef, st.InputClassDef, st.LookAheadClassDef = ot.ClassDef(), ot.ClassDef(), ot.ClassDef()
        st.BacktrackClassDef.classDefs = {g: i for i, (glyphs, _) in enumerate(rules, 1) for g in glyphs}
        st.InputClassDef.classDefs = {g: 1 for g in inputs}
        st.LookAheadClassDef.classDefs = {}
        found = ot.ChainSubClassSet()
        found.ChainSubClassRule = []
        for back, lk in [([i], lk) for i, (_, lk) in enumerate(rules, 1)] + ([([], default)] if default is not None else []):
            rule, record = ot.ChainSubClassRule(), ot.SubstLookupRecord()
            record.SequenceIndex, record.LookupListIndex = 0, lk
            rule.Backtrack, rule.Input, rule.LookAhead, rule.SubstLookupRecord = back, [], [], [record]
            found.ChainSubClassRule.append(rule)
        st.ChainSubClassSet = [None, found]
        return st

    def context(self, classes, sets):
        """One type 5 format 2 subtable. classes lists the glyphs of class 1 and up.
        sets is {class of the first glyph: [(classes of the glyphs after it, actions)]}."""
        st = ot.ContextSubst()
        st.Format, st.Coverage, st.ClassDef = 2, self.cov(g for c in sets for g in classes[c - 1]), ot.ClassDef()
        st.ClassDef.classDefs = {g: i for i, glyphs in enumerate(classes, 1) for g in glyphs}
        st.SubClassSet = [None] * (len(classes) + 1)
        for c, rules in sets.items():
            st.SubClassSet[c] = ot.SubClassSet()
            st.SubClassSet[c].SubClassRule = []
            for rest, actions in rules:
                rule = ot.SubClassRule()
                rule.Class, rule.SubstLookupRecord = rest, self.records(actions)
                st.SubClassSet[c].SubClassRule.append(rule)
        return st

    def chain(self, back, inputs, look, sets):
        """One type 6 format 2 subtable. back, inputs and look list the glyphs of class 1 and up.
        sets is {class of the first glyph: [(classes before it, classes after it, classes that follow, actions)]}."""
        st = ot.ChainContextSubst()
        st.Format, st.Coverage = 2, self.cov(g for c in sets for g in inputs[c - 1])
        for part, classes in (("Backtrack", back), ("Input", inputs), ("LookAhead", look)):
            classdef = ot.ClassDef()
            classdef.classDefs = {g: i for i, glyphs in enumerate(classes, 1) for g in glyphs}
            setattr(st, part + "ClassDef", classdef)
        st.ChainSubClassSet = [None] * (len(inputs) + 1)
        for c, rules in sets.items():
            found = st.ChainSubClassSet[c] = ot.ChainSubClassSet()
            found.ChainSubClassRule = []
            for before, rest, after, actions in rules:
                rule = ot.ChainSubClassRule()
                rule.Backtrack, rule.Input, rule.LookAhead, rule.SubstLookupRecord = before, rest, after, self.records(actions)
                found.ChainSubClassRule.append(rule)
        return st

    def one_then(self, first, sets, rules):
        """One type 6 format 2 subtable: a glyph of first, then others by set. rules is [([numbers of the sets, from 1], actions)]."""
        st = ot.ChainContextSubst()
        st.Format, st.Coverage = 2, self.cov(first)
        st.BacktrackClassDef, st.InputClassDef, st.LookAheadClassDef = ot.ClassDef(), ot.ClassDef(), ot.ClassDef()
        st.BacktrackClassDef.classDefs = st.LookAheadClassDef.classDefs = {}
        st.InputClassDef.classDefs = {g: i for i, glyphs in enumerate(sets, 1) for g in glyphs}
        found = ot.ChainSubClassSet()
        found.ChainSubClassRule = []
        for inp, actions in rules:
            rule = ot.ChainSubClassRule()
            rule.Backtrack, rule.Input, rule.LookAhead, rule.SubstLookupRecord = [], inp, [], self.records(actions)
            found.ChainSubClassRule.append(rule)
        st.ChainSubClassSet = [None] + [found] * len(sets)      # stored once
        return st

    def rev_rule(self, look, mapping):
        st = ot.ReverseChainSingleSubst()
        st.Format = 1
        st.mapping = mapping
        st.BacktrackCoverage = []
        st.LookAheadCoverage = [self.cov(look)] if look else []
        return st

    def transducer(self, how, tag, alphabet, start, step, seen):
        """alphabet is {symbol: the glyphs that stand for it}, seen counts (state, symbol) in typical text.
        Returns ([lookup indices], the alphabet after the pass, {glyph: (state, output)}).

        A glyph stands for an output symbol and the state after it. Most symbols do the same thing nearly every time, so
        their glyphs stay as they are and come to stand for that. Only a symbol that does something else gets another glyph,
        and the lookup does not even stop at a symbol that has one result, whatever the state."""
        trans, todo = {}, [start]
        for q in todo:
            trans[q] = {x: step(q, x) for x in alphabet}
            todo += dict.fromkeys(q2 for q2, _ in trans[q].values() if q2 not in todo)
        # states with the same future are one state
        same, kinds = dict.fromkeys(trans, start), 0
        while kinds < len(set(same.values())):
            kinds, first = len(set(same.values())), {}
            same = {q: first.setdefault((same[q], *((same[q2], out) for q2, out in row.values())), q) for q, row in trans.items()}
        trans = {q: {x: (same[q2], out) for x, (q2, out) in row.items()} for q, row in trans.items() if same[q] == q}
        seen, counted = Counter(), seen
        for (q, x), n in counted.items():
            seen[same[q], x] += n
        start = same[start]
        order = {q: i for i, q in enumerate(trans)}
        count = lambda qs, xs: sum(n for (q, x), n in seen.items() if q in qs and x in xs)
        usual = min(trans, key=lambda u: sum(n for (q, x), n in seen.items() if trans[q][x] != trans[u][x]))
        weight = Counter()                      # of glyphs that stay
        stay, stands, varied, late = {}, {}, {}, []     # stands: (state, output) -> its glyphs
        for x in alphabet:
            results = {}
            for q in trans:
                results.setdefault(trans[q][x], []).append(q)
            stay[x] = {"forward": trans[usual][x], "reverse": max(results, key=lambda r: (count(results[r], [x]), len(results[r])))}.get(how)
            stands.setdefault(stay[x], []).extend(alphabet[x])
            weight[alphabet[x][0]] = count(results.get(stay[x], ()), [x])
            if how == "reverse" and len(results) > 4 and len({q for q, _ in results}) == 1:
                late.append(x)
            elif len(results) > 1:              # symbols that tell the same states apart share their rules
                same = how == "forward" and frozenset(results[stay[x]])
                varied.setdefault((frozenset(map(frozenset, results.values())), same), []).append(x)
        stands.pop(None, None)
        for q in trans:
            for r in trans[q].values():
                if r not in stands:
                    stands[r] = [self.g((tag, *r))]
        of = {q: [g for (q2, _), gs in stands.items() if q2 == q for g in gs] for q in trans}
        moves = lambda q, xs: any(trans[q][x] != stay[x] for x in xs)
        act = lambda q, xs: self.single({g: stands[trans[q][x]][0] for x in xs if trans[q][x] != stay[x] for g in alphabet[x]})

        if how == "reverse":                    # subtables are tried in order
            tables = []
            for (split, _), xs in varied.items():
                blocks = sorted(split, key=lambda qs: (-count(qs, xs), min(map(order.get, qs))))
                rules = [(count(qs, xs), min(qs, key=order.get), [g for q in trans if q in qs for g in of[q]]) for qs in blocks]
                if start in blocks[-1]:         # nothing follows the last symbol of the text
                    rules[-1] = -1, start, None
                else:
                    rules.append((-1, start, None))
                while rules and not moves(rules[-1][1], xs):
                    rules.pop()
                tables += [(n, self.rev_rule(look, {g: stands[trans[q][x]][0] if trans[q][x] != stay[x] else g for x in xs for g in alphabet[x]})) for n, q, look in rules]
            tables = [t for _, t in sorted(tables, key=lambda t: -t[0])]
            main = [self.lookup(8, tables, name="" if late else tag)]
            if late:                            # The state after these is always the same, so their output can wait for a lookup with classes
                classes, sets = self.alike(trans, [late], trans, count), {}
                for c, x in enumerate(late, 1):
                    sets[c] = [([], [], [i], [(0, act(qs[0], [x]))] if moves(qs[0], [x]) else []) for i, qs in enumerate(classes, 1)]
                    sets[c] += [([], [], [], [(0, act(start, [x]))])] if moves(start, [x]) else []
                main.append(self.lookup(6, [self.chain([], [alphabet[x] for x in late], [[g for q in qs for g in of[q]] for qs in classes], sets)], name=tag))
        else:
            main = [self.forward(tag, how == "lines", alphabet, trans, start, varied, stands, of, moves, act, count)]
        after = {}
        if how == "lines":
            self.lines.update(g for gs in [*alphabet.values(), *stands.values()] for g in gs)
        for (q, out), gs in stands.items():
            after.setdefault(out, []).extend(gs)
            weight[gs[0]] += q is None          # better than one that passes on a state
        for gs in after.values():
            gs.sort(key=lambda g: -weight[g])
        return main, after, {g: r for r, gs in stands.items() for g in gs}

    def strip(self, alphabet):
        """One glyph for each symbol again, the most common one. Fewer glyphs make the next lookups smaller and faster."""
        return self.single({g: gs[0] for gs in alphabet.values() for g in gs[1:]}), {a: gs[:1] for a, gs in alphabet.items()}

    def forward(self, tag, lines, alphabet, trans, start, varied, stands, of, moves, act, count):
        """There are two ways to change a symbol. It can look back at the state before it, but then the lookup stops at every such
        symbol, and tries the states in turn. Or a glyph with an unusual state changes the symbol after it, and finds its rule by class."""
        # The numbers are about the nanoseconds that a glyph takes in HarfBuzz.
        flag, states, best = LINES if lines else SYM, sorted(trans, key=lambda q: (not moves(q, alphabet), count([q], alphabet))), None
        for n in [len(states)] if lines else range(sum(not count([q], alphabet) for q in trans), len(states)):
            push, cost, pull = [q for q in states[:n] if moves(q, alphabet)], 60 * count(states[:n], alphabet), {}
            for xs in varied.values():
                if any(moves(q, xs) for q in states[n:]):
                    classes = self.alike(states[n:], [xs], trans, count)
                    pull[tuple(xs)] = classes = [qs for qs in classes if moves(qs[0], xs)]
                    turn = {q: i for i, qs in enumerate(classes, 1) for q in qs}
                    cost += sum(count([q], xs) * (45 + 15 * turn.get(q, len(classes))) for q in trans)
            if best is None or cost < best[0]:
                best = cost, push, pull
        _, push, pull = best

        state = {g: q for q in push for g in of[q]}
        after = {}                              # state -> the lookup for the symbols after it
        used = {*state, *(g for xs in pull for x in xs for g in alphabet[x])}
        groups = {}
        for q in push:
            groups.setdefault(() if lines else self.steady(q, [x for x in alphabet if used.isdisjoint(alphabet[x])], trans, count), []).append(q)
        for steady, qs in groups.items():
            sets, inside = {}, {q: c for c, q in enumerate(qs, 2)}
            for q, c in inside.items():
                nexts, lk, passed = Counter(), act(q, alphabet), {}
                for x in alphabet:
                    for g in alphabet[x]:
                        if moves(q, [x]):
                            nexts[1 if x in steady else inside.get(state.get(g), 0)] += count([q], [x])
                        out = trans[q][x][1]
                        if x in steady and not any(o == out and g in gs for (_, o), gs in stands.items()):
                            passed[g] = stands.setdefault((None, out), [self.g((tag, "", out))])[0]
                each = [self.single(passed)] if passed else []
                sets[c] = [([], [1] * n, [], [(i, e) for i in range(1, n) for e in each] + [(n, lk)]) for n in RUNS] if steady else []
                sets[c] += [([], [n], [], [(1, lk)]) for n, _ in nexts.most_common()]
            lk = self.lookup(6, [self.chain([], [[g for x in steady for g in alphabet[x]], *(of[q] for q in qs)], [], sets)], flag=flag)
            after.update(dict.fromkeys(qs, [(0, lk)]))
        then = lambda q, xs: [r for r in dict.fromkeys(r for x in xs for r in after.get(trans[q][x][0], []))]

        first, plain = {}, []                   # (symbols that look back, state that hands on) -> glyphs
        for g, x in [*((g, x) for x in alphabet for g in alphabet[x]), *((g, None) for g in state if not any(g in gs for gs in alphabet.values()))]:
            key = next((xs for xs in pull if x in xs), None), tuple(after.get(state.get(g), []))
            (first.setdefault(key, []) if any(key) else plain).append(g)
        back, sets = self.alike([q for q in trans if q not in push], list(pull), trans, count) if pull else [], {}
        for c, (xs, hands) in enumerate(first, 1):
            rules = [([i], [], [], [(0, act(qs[0], xs)), *then(qs[0], xs)]) for i, qs in enumerate(back, 1) if moves(qs[0], xs)] if xs else []
            sets[c] = rules + [([], [], [], list(hands))] * bool(hands)
        inputs = list(first.values())
        if lines:                               # every line has the state of the one before, so this is the first
            inputs.append(plain)
            sets[len(inputs)] = [([], [], [], [(0, act(start, alphabet)), *then(start, alphabet)])]
        return self.lookup(6, [self.chain([[g for q in qs for g in of[q]] for qs in back], inputs, [], sets)], flag=flag, name=tag)

    @staticmethod
    def steady(q, symbols, trans, count):
        """Symbols that do the same in state q and after any number of each other, so that a rule can take several at once."""
        found = []
        for x in sorted(symbols, key=lambda x: -count(trans, [x])):
            if all(trans[trans[q][a][0]][b] == trans[q][b] for a in [*found, x] for b in [*found, x]):
                found.append(x)
        return tuple(found)

    @staticmethod
    def alike(states, groups, trans, count):
        """Classes of states that none of these groups of symbols tells apart, the most common first, because the shaper tries them in turn."""
        classes = {}
        for q in states:
            classes.setdefault(tuple(trans[q][x] for xs in groups for x in xs), []).append(q)
        return sorted(classes.values(), key=lambda qs: -count(qs, [x for xs in groups for x in xs]))

    def finish(self, gid):
        """Sort everything that must follow glyph id order, and split tables that are smaller in parts."""
        for lk in self.lookups:
            if lk.LookupType == 1:              # one number for all glyphs that move by the same distance
                parts = {}
                for g, h in lk.SubTable[0].mapping.items():
                    parts.setdefault(gid(h) - gid(g), {})[g] = h
                if len(parts) < 9:
                    lk.SubTable = [self.table(ot.SingleSubst, m) for m in parts.values()]
            if lk.LookupType == 2 and lk.rare:  # in blocks of 256 the tables repeat, but for one byte
                parts = {}
                for g, h in lk.SubTable[0].mapping.items():
                    parts.setdefault(gid(g) >> 8, {})[g] = h
                lk.SubTable = [self.table(ot.MultipleSubst, m) for m in parts.values()]
            for st in lk.SubTable:
                if lk.LookupType == 8:
                    st.Coverage = self.cov(st.mapping)
                    st.Substitute = [st.mapping[g] for g in sorted(st.mapping, key=gid)]
                for value in vars(st).values():
                    for c in value if isinstance(value, list) else [value]:
                        if isinstance(c, ot.Coverage):
                            c.glyphs.sort(key=gid)
                        if isinstance(c, ot.ClassDef):
                            as_array(c, gid, scans(st), *getattr(st, "most", ()))


def scans(st):
    """How often HarfBuzz before 15.1 reads all of the class table when it loads the font: for each rule with a second class."""
    if isinstance(st, ot.ChainContextSubst):
        inputs = [rule.Input for rules in getattr(st, "ChainSubClassSet", ()) if rules for rule in rules.ChainSubClassRule]
    else:
        inputs = [rule.Class for rules in getattr(st, "SubClassSet", ()) if rules for rule in rules.SubClassRule]
    return sum(bool(classes and classes[0]) for classes in inputs)


def as_array(classes, gid, scans=0, most=40):
    """Store classes as an array, one number for each glyph, if they would be more than a few ranges. The shaper finds a class
    without a search then, and the array compresses better. But a font that takes long to load is no gain."""
    number = sorted((gid(g), c) for g, c in classes.classDefs.items() if c)
    if not number:
        return
    ranges, span = sum(b != (a[0] + 1, a[1]) for a, b in zip(number, number[1:])), number[-1][0] - number[0][0]
    if ranges < most or scans * span > 2000 * ranges:
        return
    first = number[0][0]
    values = [0] * (number[-1][0] - first + 1)
    for i, c in number:
        values[i - first] = c

    def write(font):
        classes.Format = 1
        return {"StartGlyph": font.getGlyphName(first), "ClassValueArray": values}
    classes.preWrite = write
