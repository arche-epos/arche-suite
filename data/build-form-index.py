#!/usr/bin/env python3
"""build-form-index.py — regenerates the Look Up Word form and phrase indexes (v4.70.0).

Usage (from repo root):  python3 data/build-form-index.py

Reads data/macula/ (every word of every verse: {word, lemma, strongs, morph, gloss}) and
data/strongs/occurrence-index.json (for the verse-number table), and writes three files in data/strongs/:

  form-index-greek.json    {"m": [morph tag, ...], "f": {form: [surface, group, group, ...]}}
  form-index-hebrew.json   same shape ("surface" is always "" for Hebrew)
      form     = the word with accents (Greek) or vowel points and cantillation (Hebrew) removed, lowercase,
                 final sigma written as sigma. The same rule is in pilgrim-private/wordlookup-core.js (normOriginal).
      surface  = the most common accented lowercase spelling of that form in the text (Greek only), shown to the reader.
      group    = [strongs, morph index into "m", times the form is used with that parsing, first verse, second verse]
                 (verse numbers are positions in the same verse table occurrence-index.json uses; the app decodes them
                 with the table in that file; 0-2 verse numbers per group, English (KJV) numbering).
  phrase-index.json        {key: [strongs, ...]} — English glosses from the text, e.g. John 19:30 "It has been
      finished". key = filler words dropped, each word cut back to a stem (engStem; the same rule is in
      wordlookup-core.js), at most 3 words. Each key lists up to 6 Strong's numbers, most-used first.

Nothing is invented: every entry comes from the Macula tagging already shipped in data/macula/.
"""
import collections
import importlib.util
import json
import os
import re
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# ---- rules mirrored in pilgrim-private/wordlookup-core.js (tests/wordlookup-core.test.js checks they agree) ----

FILLER = set(
    "a an the it is are was were be been being am has have had he she they we you i his her its their my our your "
    "him them me us this that these those of to and or in on at by for with from as but so not do does did will "
    "shall would should may might can could who whom which what when then there here also up out into unto".split()
)


def norm_original(s):
    """Accents/points off, lowercase, final sigma -> sigma, letters only. Mirror of normOriginal()."""
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace('ς', 'σ')
    s = re.sub(r'[֑-ׇ׳״‌‍]', '', s)
    return re.sub(r'[^Ͱ-Ͽἀ-῿א-ת]', '', s)


def eng_stem(w):
    """Cuts an English word back to a stem so "finished", "finishing" and "finish" meet. Mirror of engStem()."""
    if len(w) > 4 and w.endswith('ies'):
        w = w[:-3] + 'y'
    elif len(w) > 5 and w.endswith('ing'):
        w = w[:-3]
    elif len(w) > 4 and w.endswith('ed'):
        w = w[:-2]
    elif len(w) > 4 and w.endswith('es'):
        w = w[:-2]
    elif len(w) > 3 and w.endswith('s') and not w.endswith(('ss', 'us', 'is')):
        w = w[:-1]
    if len(w) > 3 and w.endswith('e'):
        w = w[:-1]
    if len(w) > 3 and w[-1] == w[-2] and w[-1] not in 'aeiou':
        w = w[:-1]
    return w


def eng_key(text):
    """Filler words dropped (kept if that would leave nothing), the rest stemmed. Returns (key, word count)."""
    toks = re.findall(r'[a-z]+', re.sub("[\u2019']s\\b", '', text.lower()))
    content = [t for t in toks if t not in FILLER] or toks
    return ' '.join(eng_stem(t) for t in content), len(content)


# ---- verse numbers (same table and English renumbering as build-occurrence-index.py) ----

def load_verse_tools():
    spec = importlib.util.spec_from_file_location('boi', os.path.join(HERE, 'build-occurrence-index.py'))
    boi = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(boi)
    runs, orph = boi.load_versemap(os.path.join(ROOT, 'pilgrim-private', 'versemap.js'))
    heb2eng = {}
    for b, rs in runs.items():
        for ec, ev, hc, hv, n in rs:
            for i in range(n):
                heb2eng.setdefault((int(b), hc, hv + i), (ec, ev + i))
    table = json.load(open(os.path.join(ROOT, 'data', 'strongs', 'occurrence-index.json')))['t']
    start, idx = {}, 0
    for bi, counts in enumerate(table, 1):
        for ci, n in enumerate(counts, 1):
            start[(bi, ci)] = idx
            idx += n
    return heb2eng, start


def main():
    heb2eng, start = load_verse_tools()
    forms = {'greek': collections.defaultdict(lambda: collections.defaultdict(list)),
             'hebrew': collections.defaultdict(lambda: collections.defaultdict(list))}
    surfaces = collections.defaultdict(collections.Counter)
    glosses = collections.defaultdict(collections.Counter)
    for bi in range(1, 67):
        lang = 'hebrew' if bi <= 39 else 'greek'
        d = json.load(open(os.path.join(ROOT, 'data', 'macula', '%02d.json' % bi), encoding='utf-8'))
        for k, words in d.items():
            c, v = (int(x) for x in k.split(':'))
            if bi <= 39:
                c, v = heb2eng.get((bi, c, v), (c, v))
            vid = start[(bi, c)] + v - 1
            for w in words:
                sn = w.get('strongs')
                if not sn:
                    continue
                form = norm_original(w['word'])
                if form:
                    forms[lang][form][(sn, w['morph'])].append(vid)
                    if lang == 'greek':
                        surfaces[form][unicodedata.normalize('NFC', w['word'].lower())] += 1
                g = (w.get('gloss') or '').strip()
                if g and g != '-':
                    key, n = eng_key(g)
                    if key and n <= 3:
                        glosses[key][sn] += 1

    for lang in ('greek', 'hebrew'):
        morphs = sorted({m for groups in forms[lang].values() for (_, m) in groups})
        mi = {m: i for i, m in enumerate(morphs)}
        out = {}
        for form in sorted(forms[lang]):
            groups = sorted(forms[lang][form].items(), key=lambda kv: (-len(kv[1]), kv[0]))
            surface = surfaces[form].most_common(1)[0][0] if lang == 'greek' else ''
            out[form] = [surface] + [[sn, mi[m], len(vs)] + sorted(set(vs))[:2] for (sn, m), vs in groups]
        path = os.path.join(ROOT, 'data', 'strongs', 'form-index-%s.json' % lang)
        json.dump({'m': morphs, 'f': out}, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        print(lang, 'forms', len(out), 'bytes', os.path.getsize(path))

    phrases = {k: [sn for sn, _ in c.most_common(6)] for k, c in sorted(glosses.items())}
    path = os.path.join(ROOT, 'data', 'strongs', 'phrase-index.json')
    json.dump(phrases, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('phrases', len(phrases), 'bytes', os.path.getsize(path))


if __name__ == '__main__':
    main()
