"""Compile finite-state transducers to OpenType GSUB lookups.

A symbol is any hashable value. Every symbol gets a glyph. A pass rewrites a
row of symbols, and each output glyph encodes (new state, output symbol), so
the state is readable from the neighbouring glyph:

  forward  ChainContextSubst (type 6): the backtrack sees glyphs already
           rewritten by the same lookup, which carries state left to right.
  reverse  ReverseChainSingleSubst (type 8): runs right to left, the lookahead
           sees glyphs already rewritten.

A SingleSubst then drops the state and leaves only the output symbol.
"""
import json
from fontTools.ttLib.tables import otTables as ot

IGNORE_BASE = 0x0002
IGNORE_MARKS = 0x0008
FILTER_SET = 0x0010
SYM = IGNORE_BASE | (1 << 8)  # skip characters, keep marks of attachment class 1


class Compiler:
    def __init__(self):
        self.glyphs = {}      # symbol -> glyph name, in allocation order
        self.lookups = []
        self.names = []       # pass names, for the inspector
        self.sets = []        # GDEF mark glyph sets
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
            lk.LookupFlag = IGNORE_BASE | FILTER_SET
            only = frozenset(only)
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

    def single(self, mapping, **kw):
        st = ot.SingleSubst()
        st.mapping = mapping
        return self.lookup(1, [st], **kw)

    def multiple(self, mapping, **kw):
        st = ot.MultipleSubst()
        st.mapping = mapping
        return self.lookup(2, [st], **kw)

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

    def transducer(self, how, tag, alphabet, start, step, only=False):
        """Returns ([lookup indices], [output symbols])."""
        trans, todo = {}, [start]
        for q in todo:
            trans[q] = {x: step(q, x) for x in alphabet}
            todo += dict.fromkeys(q2 for q2, _ in trans[q].values() if q2 not in todo)
        outputs = {q: {} for q in trans}
        for row in trans.values():
            for q2, out in row.values():
                outputs[q2][out] = None
        enc = {q: {out: self.g((tag, q, out)) for out in outs} for q, outs in outputs.items()}
        symbols = self.gs(alphabet)
        only = only and [g for outs in enc.values() for g in outs.values()] + symbols

        maps = {q: {self.g(x): enc[q2][out] for x, (q2, out) in row.items()} for q, row in trans.items()}
        reached = [q for q in trans if enc[q]]      # the start state has no glyphs if nothing returns to it
        if how == "forward":
            act = {q: self.single(m) for q, m in maps.items()}
            main = self.lookup(6, [self.after(symbols, [(enc[q].values(), act[q]) for q in reached], act[start])], only=only, name=tag)
        else:
            tables = [self.rev_rule(enc[q].values(), maps[q]) for q in reached] + [self.rev_rule(None, maps[start])]
            main = self.lookup(8, tables, only=only, name=tag)
        strip = self.single({g: self.g(out) for outs in enc.values() for out, g in outs.items()})
        return [main, strip], list(dict.fromkeys(out for outs in enc.values() for out in outs))

    def finish(self, gid):
        """Sort everything that must follow glyph id order."""
        for lk in self.lookups:
            for st in lk.SubTable:
                if lk.LookupType == 8:
                    st.Coverage = self.cov(st.mapping)
                    st.Substitute = [st.mapping[g] for g in sorted(st.mapping, key=gid)]
                for value in vars(st).values():
                    for c in value if isinstance(value, list) else [value]:
                        if isinstance(c, ot.Coverage):
                            c.glyphs.sort(key=gid)
