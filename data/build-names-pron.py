#!/usr/bin/env python3
"""build-names-pron.py  (v4.73.0)  -  builds data/names/names-pron.json for Look Up Word's "Pronounced" line.

Source (public domain): the "Dictionary of Scripture Proper Names, with their pronunciation and meanings" in
Oxford University Press, "Helps to the Study of the Bible" (pages 353-380), as published by the Christian Classics
Ethereal Library (https://www.ccel.org/ccel/oxford/helps.liv.html). The page text is kept next to this script in
data/names/source-oxford-helps-353-380.txt (made with `pdftotext -layout` from a PDF print of the CCEL pages).

Nothing is invented: every pronunciation is copied from that text. The only change is MECHANICAL: the syllable that
carries the accent mark is written in capitals ("mel-kiz\u00b4-ze-dek" -> "mel-KIZ-ze-dek"). Vowel sounds follow the
dictionary's own key (an old English style, for example "ai" as in "aisle").

Why some entries are left out: the CCEL text was scanned from the printed book and a few hundred entries carry scan
damage ("afe-4sl^=u-ah"). An entry goes in only if
  1. its name and pronunciation use only letters, hyphens and the accent mark (an apostrophe stands in for the accent), and
  2. the pronunciation, with hyphens and accent removed, is close to the name's spelling (difflib ratio >= 0.72), OR
     the name is in ACCEPT_DIVERGENT: names that sound different from how they are spelled (Moses, Isaac, Cyrus...),
     each checked by eye on Dec 20, 2026.
Everything else is skipped, so a damaged entry means "no pronunciation shown", never a wrong one.

Output: {"aaron": ["Aaron", "A-ron"], ...}  key = lowercase name; value = [name as printed, pronunciation].
A name printed twice with different pronunciations (Eli, Cherub, Ishi) keeps both, joined by " or ".

Run (from the repo root):  python3 data/build-names-pron.py
"""
import difflib, json, os, re, collections

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'names', 'source-oxford-helps-353-380.txt')
OUT = os.environ.get('NAMES_PRON_OUT') or os.path.join(HERE, 'names', 'names-pron.json')   # tests/wordlookup-core.test.js rebuilds into a temp file

ACCEPT_DIVERGENT = set([
    'accad', 'achaia', 'achaicus', 'achan', 'achaz', 'achim', 'achor', 'achshaph', 'ami', 'andrew', 'aphek',
    'aphiah', 'aquila', 'asaph', 'ashima', 'asia', 'asyncritus', 'baca', 'baruch', 'bethphage', 'bithynia',
    'bocheru', 'bunah', 'buzi', 'calcol', 'caphtor', 'cappadocia', 'carmi', 'casiphia', 'cephas', 'cesar', 'chalcol',
    'chelluh', 'chephirah', 'chilion', 'chios', 'chisleu', 'chloe', 'chuza', 'clauda', 'claudia', 'cleophas', 'coz',
    'cyrus', 'dabareh', 'dalmatia', 'ecclesiastes', 'egypt', 'elealeh', 'eleph', 'eli', 'enoch', 'ephah', 'epher',
    'ephesus', 'erech', 'galatia', 'hakupha', 'ir', 'isaac', 'ishi', 'japhia', 'japho', 'kir', 'lahai-roi', 'machi',
    'machir', 'moses', 'mysia', 'necho', 'nisroch', 'noph', 'nymphas', 'ophel', 'ophir', 'ophni', 'ophrah',
    'pamphylia', 'phalec', 'pharaoh', 'phebe', 'phenice', 'phichol', 'philip', 'phinehas', 'phrygia', 'phygellus',
    'quartus', 'reu', 'saph', 'saphir', 'secacah', 'sechu', 'seleucia', 'shephuphan', 'shochoh', 'socoh', 'stachys',
    'succoth', 'sychar', 'tryphena', 'tryphosa', 'tychicus', 'uphaz', 'zaccai', 'zaccheus', 'zepho', 'ziph', 'zuph',
])

START = re.compile(r"^[A-Z][A-Za-z'\-]*(?:,\s+or\s+[A-Z][A-Za-z'\-]*)?,\s+(?:or\s+[A-Z]|[a-z\u00b4'\-]+[\-\u00b4 ,.(])")
PRON = re.compile(r"^[a-z][a-z\u00b4'\-]*$")


def clean_lines(text):
    out = []
    for ln in text.split('\n'):
        s = ln.strip()
        if not s or re.fullmatch(r'\d{3}', s) or re.fullmatch(r'[A-Z]{3}', s):
            continue
        if s.startswith(('DICTIONARY OF', 'SCRIPTURE PROPER NAMES', 'WITH THEIR PRONUNCIATION', '[Note.', '(?) denotes', 'English word')):
            continue
        s = re.sub(r'\s{3,}\d{3}$', '', s)
        if s:
            out.append(s)
    return out


def join_wrapped(lines):
    entries = []
    for s in lines:
        if START.match(s) or not entries:
            entries.append(s)
        else:
            entries[-1] += ' ' + s
    return entries


def is_pron(tok):
    return bool(PRON.match(tok)) and ('-' in tok or '\u00b4' in tok or len(tok) <= 6)


def parse_entry(e):
    """-> [(name, pron), ...] or None when the entry has no readable name/pronunciation."""
    toks = [t.strip() for t in e.split(', ')]
    if not re.match(r'^[A-Z]', toks[0]):
        return None
    names, i = [toks[0]], 1
    while i < len(toks) and re.match(r'^or [A-Z]', toks[i]):
        names.append(toks[i][3:].strip()); i += 1
    if i >= len(toks):
        return None
    first = toks[i].split(' ')[0].rstrip('.,;')
    if not is_pron(first):
        return None
    out = [(n, first) for n in names]
    i += 1
    while i + 1 < len(toks):
        nxt = toks[i + 1].split(' ')[0].rstrip('.,;')
        if re.match(r'^or [A-Z]', toks[i]) and is_pron(nxt):
            out.append((toks[i][3:].strip(), nxt)); i += 2
        else:
            i += 1
    return out


def letters(s):
    return re.sub(r'[^a-z]', '', s.lower())


def caps(p):
    p = p.replace("'", '\u00b4')
    return '-'.join(s.replace('\u00b4', '').upper() if '\u00b4' in s else s for s in p.split('-'))


def main():
    entries = join_wrapped(clean_lines(open(SRC, encoding='utf-8').read()))
    found = collections.OrderedDict()          # key -> {'n': name, 'p': [prons]}
    for e in entries:
        for n, p in parse_entry(e) or []:
            k = n.lower()
            if k not in found:
                found[k] = {'n': n, 'p': [p]}
            elif p not in found[k]['p']:
                found[k]['p'].append(p)
    result, skipped = {}, 0
    for k, v in found.items():
        n, plist = v['n'], v['p']
        if re.search(r"[^A-Za-z'\- ]", n) or any(re.search(r"[^a-z\u00b4'\-]", p) for p in plist):
            skipped += 1; continue
        if any('--' in p.replace('\u00b4', '') or p.startswith('-') or p.endswith('-') or '-\u00b4-' in p for p in plist):
            skipped += 1; continue                                  # scan damage: an empty syllable
        if any(('rn' in letters(p) and 'rn' not in letters(n)) for p in plist):
            skipped += 1; continue                                  # scan turned "m" into "rn"
        if any('-' not in p and '\u00b4' not in p and "'" not in p and len(p) > 4 for p in plist):
            skipped += 1; continue
        close = all(difflib.SequenceMatcher(None, letters(n), letters(p)).ratio() >= 0.72 for p in plist)
        if not (close or k in ACCEPT_DIVERGENT):
            skipped += 1; continue
        result[k] = [n, ' or '.join(collections.OrderedDict.fromkeys(caps(p) for p in plist))]
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    print('entries read: %d  names kept: %d  skipped (scan damage or unverifiable): %d' % (len(entries), len(result), skipped))


if __name__ == '__main__':
    main()
