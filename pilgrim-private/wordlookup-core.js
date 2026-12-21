// wordlookup-core.js — Pilgrim Private ES Module (v4.70.0)
// Pure matching helpers for Look Up Word: NO imports, NO DOM, NO storage, NO network.
// Kept dependency-free on purpose so tests/wordlookup-core.test.js can run under plain node.
// Data loading, ranking against the dictionaries and the screen live in studyTools.js (Section 15).
//
// What this file does (all from real data, nothing guessed):
//   1. Greek / Hebrew forms:   normOriginal() -> the same accent-free spelling the index uses -> findForms().
//   2. Typed transliteration:  greekCanon() spells every Greek form in forgiving Latin letters; typedCanon() reduces what
//                              the reader typed to the same letters; buildTranslitMap() joins the two.
//   3. English words, endings and phrases: engStem()/engKey() cut words back to a stem and drop filler words;
//                              engLookup() looks the result up in the old gloss-index AND the phrase index.
//
// The data files (written by data/build-form-index.py, which repeats normOriginal / engStem / engKey in Python —
// tests/wordlookup-core.test.js checks the two agree):
//   strongs/form-index-greek.json, strongs/form-index-hebrew.json   {m:[morph tags], f:{form:[surface, group, ...]}}
//       group = [strongs, morph index, times used with that parsing, first verse number, second verse number]
//   strongs/phrase-index.json                                       {stemmed gloss: [strongs, ...]}

/** Words left out when an English phrase is matched ("it is finished" -> "finished"). Same list in the Python builder. */
export var LEX_FILLER = {};
('a an the it is are was were be been being am has have had he she they we you i his her its their my our your ' +
  'him them me us this that these those of to and or in on at by for with from as but so not do does did will ' +
  'shall would should may might can could who whom which what when then there here also up out into unto').split(' ')
  .forEach(function (w) { LEX_FILLER[w] = 1; });

// ── Greek and Hebrew letters ─────────────────────────────────────────────

/**
 * Accents / vowel points / cantillation off, lowercase, final sigma written as sigma, letters only.
 * The Greek and Hebrew form indexes are keyed by this spelling.
 * @param {string} s
 * @returns {string}
 */
export function normOriginal(s) {
  s = String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ς/g, 'σ');
  s = s.replace(/[֑-ׇ׳״‌‍]/g, '');
  return s.replace(/[^Ͱ-Ͽἀ-῿א-ת]/g, '');
}

/**
 * Which alphabet the reader typed in.
 * @param {string} s
 * @returns {'greek'|'hebrew'|'latin'}
 */
export function scriptOf(s) {
  if (/[Ͱ-Ͽἀ-῿]/.test(s)) return 'greek';
  if (/[֐-׿]/.test(s)) return 'hebrew';
  return 'latin';
}

var G2L = {
  'α': 'a', 'β': 'b', 'γ': 'g', 'δ': 'd', 'ε': 'e', 'ζ': 'z', 'η': 'e', 'θ': 'th',
  'ι': 'i', 'κ': 'k', 'λ': 'l', 'μ': 'm', 'ν': 'n', 'ξ': 'ks', 'ο': 'o', 'π': 'p',
  'ρ': 'r', 'σ': 's', 'τ': 't', 'υ': 'u', 'φ': 'ph', 'χ': 'kh', 'ψ': 'ps', 'ω': 'o'
};

/**
 * Spells a normalized Greek form in forgiving Latin letters: eta and epsilon are both "e", omega and omicron both "o",
 * upsilon is "u", chi "kh", xi "ks", phi "ph", theta "th", rough breathing and rho's "h" are not written, and gamma
 * before a velar is "n" (angelos). typedCanon() reduces typed Latin to the same letters.
 * @param {string} form - normOriginal() output.
 * @returns {string}
 */
export function greekCanon(form) {
  var out = '';
  for (var i = 0; i < form.length; i++) {
    var c = form.charAt(i);
    if (c === 'γ' && 'γκξχ'.indexOf(form.charAt(i + 1)) >= 0 && i + 1 < form.length) { out += 'n'; continue; }
    out += G2L[c] || '';
  }
  return out;
}

/**
 * Reduces what the reader typed in Latin letters (tetelestai, tetélestai, tetelestaí, agape, hagapē, aggelos, pneuma...) to
 * the letters greekCanon() writes. Ignores accents and macrons, a leading "h" (rough breathing), and the choice between
 * c/k, ch/kh, f/ph, x/ks, y/u, q/k.
 * @param {string} s
 * @returns {string}
 */
export function typedCanon(s) {
  s = String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  s = s.replace(/ch/g, 'kh').replace(/rh/g, 'r').replace(/x/g, 'ks').replace(/[cq]/g, 'k').replace(/f/g, 'ph').replace(/y/g, 'u');
  s = s.replace(/g(?=g|k)/g, 'n');
  if (s.length > 1 && s.charAt(0) === 'h') s = s.slice(1);
  return s;
}

/**
 * Joins the transliteration of every Greek form to the forms themselves.
 * @param {string[]} formKeys - the keys of the Greek form index.
 * @returns {Object<string,string[]>} canonical Latin spelling -> the Greek forms that spell that way.
 */
export function buildTranslitMap(formKeys) {
  var map = {};
  for (var i = 0; i < formKeys.length; i++) {
    var k = greekCanon(formKeys[i]);
    if (k) (map[k] || (map[k] = [])).push(formKeys[i]);
  }
  return map;
}

/**
 * Looks a Greek or Hebrew word up in a form index. The reader's text is reduced with normOriginal(), so accents,
 * vowel points, capital letters and final sigma do not matter. Only a one-word query can match.
 * @param {{m:string[],f:Object}} idx - a loaded form-index-greek / form-index-hebrew file.
 * @param {string} query
 * @returns {Array<Object>} [{form, surface, groups:[{sn, morph, n, refs:[verse numbers]}]}] (empty when not found).
 */
export function findForms(idx, query) {
  if (!idx || !idx.f || /\s/.test(String(query).trim())) return [];
  var form = normOriginal(query);
  return form && idx.f[form] ? [expandForm(idx, form)] : [];
}

/**
 * Looks a Latin-letter spelling up through the transliteration map and returns every Greek form that spells that way.
 * @param {{m:string[],f:Object}} idx - the Greek form index.
 * @param {Object<string,string[]>} map - buildTranslitMap() result.
 * @param {string} query
 * @returns {Array<Object>} same shape as findForms().
 */
export function findFormsByTranslit(idx, map, query) {
  if (!idx || !idx.f || !map || /\s/.test(String(query).trim())) return [];
  var k = typedCanon(query), forms = k && map[k] ? map[k] : [];
  return forms.map(function (f) { return expandForm(idx, f); });
}

/** @private Turns one raw index entry into {form, surface, groups}. */
function expandForm(idx, form) {
  var e = idx.f[form];
  return {
    form: form, surface: e[0] || '',
    groups: e.slice(1).map(function (g) { return { sn: g[0], morph: idx.m[g[1]] || '', n: g[2], refs: g.slice(3) }; })
  };
}

/**
 * Joins the forms found into one candidate per Strong's number, most-used first.
 * @param {Array<Object>} matches - findForms() / findFormsByTranslit() result.
 * @returns {Array<{sn:string, total:number, found:Array<Object>}>} found = [{form, surface, morph, n, refs}] for that number.
 */
export function formCandidates(matches) {
  var by = {}, order = [];
  matches.forEach(function (m) {
    m.groups.forEach(function (g) {
      if (!by[g.sn]) { by[g.sn] = { sn: g.sn, total: 0, found: [] }; order.push(g.sn); }
      by[g.sn].total += g.n;
      by[g.sn].found.push({ form: m.form, surface: m.surface, morph: g.morph, n: g.n, refs: g.refs });
    });
  });
  return order.map(function (sn, i) { by[sn]._i = i; return by[sn]; })
    .sort(function (a, b) { return (b.total - a.total) || (a._i - b._i); })
    .map(function (c) { delete c._i; return c; });
}

/**
 * Shortens "John 19:28" style references: the book name is written once, the rest give chapter and verse.
 * @param {string[]} refs - e.g. ["John 19:28", "John 19:30", "Acts 1:1"].
 * @returns {string} "John 19:28, 19:30, Acts 1:1"
 */
export function joinRefs(refs) {
  var prev = '';
  return refs.map(function (r) {
    var m = /^(.+) (\d+:\d+)$/.exec(r);
    if (!m) return r;
    var out = m[1] === prev ? m[2] : r;
    prev = m[1];
    return out;
  }).join(', ');
}

// ── English words, endings and phrases ───────────────────────────────────

/**
 * Cuts an English word back to a stem so "finished", "finishing" and "finish" meet. Deliberately simple: the same
 * result on both sides is all that matters, not a correct word. (Same rule as eng_stem in data/build-form-index.py.)
 * @param {string} w - one lowercase a-z word.
 * @returns {string}
 */
export function engStem(w) {
  if (w.length > 4 && /ies$/.test(w)) w = w.slice(0, -3) + 'y';
  else if (w.length > 5 && /ing$/.test(w)) w = w.slice(0, -3);
  else if (w.length > 4 && /ed$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 4 && /es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && /e$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.charAt(w.length - 1) === w.charAt(w.length - 2) && !/[aeiou]/.test(w.charAt(w.length - 1))) w = w.slice(0, -1);
  return w;
}

/**
 * Filler words dropped (kept when that would leave nothing) and every remaining word stemmed.
 * @param {string} text - an English word or phrase.
 * @returns {{key:string, stems:string[]}} key = the stems joined by one space (the phrase-index key).
 */
export function engKey(text) {
  var toks = String(text == null ? '' : text).toLowerCase().replace(/[\u2019']s\b/g, '').match(/[a-z]+/g) || [];
  var content = toks.filter(function (t) { return !LEX_FILLER[t]; });
  if (!content.length) content = toks;
  var stems = content.map(engStem);
  return { key: stems.join(' '), stems: stems };
}

var _stemSrc = null, _stemMap = null;
/** @private gloss-index words grouped by stem: stem -> [Strong's numbers] (built once per loaded gloss-index). */
function stemMapFor(glossIndex) {
  if (_stemSrc === glossIndex && _stemMap) return _stemMap;
  var map = {};
  Object.keys(glossIndex).forEach(function (w) {
    var s = engStem(w);
    var list = map[s] || (map[s] = []);
    glossIndex[w].forEach(function (sn) { if (list.indexOf(sn) < 0) list.push(sn); });
  });
  _stemSrc = glossIndex; _stemMap = map;
  return map;
}

/**
 * Finds the real Strong's numbers behind an English word, an inflected word ("finished", "loving") or a phrase
 * ("it is finished"). Three sources, in this order: the word exactly as typed in the gloss-index (the old behavior);
 * words that share its stem in the gloss-index; and the phrase index built from the English glosses printed in the text.
 * @param {string} query
 * @param {Object<string,string[]>} glossIndex - strongs/gloss-index.json
 * @param {Object<string,string[]>|null} phraseIndex - strongs/phrase-index.json, or null when it could not load.
 * @returns {{nums:string[], exact:Object<string,number>, hits:Object<string,number>, stems:string[]}}
 *   nums in match order; exact = numbers the old gloss-index gave for the word exactly as typed; hits = numbers the phrase
 *   index gave (the text itself words it that way); stems = the stems of the words searched.
 */
export function engLookup(query, glossIndex, phraseIndex) {
  var q = String(query).toLowerCase().trim(), nums = [], hits = {}, exact = {};
  // Adds a Strong's number to the result list once.
  var add = function (sn) { if (nums.indexOf(sn) < 0) nums.push(sn); };
  var ek = engKey(q);
  if (!ek.stems.length || !glossIndex) return { nums: nums, exact: exact, hits: hits, stems: ek.stems };
  (glossIndex[q] || []).forEach(function (sn) { exact[sn] = 1; add(sn); });
  var sm = stemMapFor(glossIndex), per = ek.stems.map(function (s) { return sm[s] || []; });
  var both = per[0].filter(function (sn) { return per.every(function (l) { return l.indexOf(sn) >= 0; }); });
  both.forEach(add);
  if (phraseIndex && ek.stems.length <= 3) (phraseIndex[ek.key] || []).forEach(function (sn) { hits[sn] = 1; add(sn); });
  return { nums: nums, exact: exact, hits: hits, stems: ek.stems };
}

/**
 * The stems of every word in a dictionary text (a definition or list of KJV renderings).
 * @param {string} text
 * @returns {Object<string,number>} a set: stem -> 1
 */
export function defStems(text) {
  var out = {};
  (String(text == null ? '' : text).toLowerCase().match(/[a-z]+/g) || []).forEach(function (t) { out[engStem(t)] = 1; });
  return out;
}

// ── Word-count questions for Pilgrim Guide (v4.72.0) ─────────────────────
var COUNT_ALIASES = { 'psalm': 'Psalms', 'song of songs': 'Song of Solomon', 'revelations': 'Revelation' };

/**
 * Where to count: "Mark", "the book of Mark", "Mark 4", "Mark chapters 1-3", "chapter 4 of Mark", "the whole Bible".
 * @param {string} text - '' means the whole Bible.
 * @param {string[]} books - The 66 book names.
 * @returns {?{book:string, c1:number, c2:number, verses:boolean}} book '' = whole Bible; c1 0 = whole book;
 *   verses true = a verse range was asked for (only its chapters are counted). null = not a scope that can be counted.
 */
export function parseCountScope(text, books) {
  var s = String(text == null ? '' : text).toLowerCase().replace(/[–—]/g, '-').replace(/[?!.,]+$/, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(in|within|throughout) /, '');
  if (/^((the )?(whole |entire )?(bible|scriptures?))?$/.test(s)) return { book: '', c1: 0, c2: 0, verses: false };
  var c1 = 0, c2 = 0, verses = false, m;
  m = s.match(/^(?:chapters?|ch\.?) (\d+)(?: ?(?:-|to|through|and) ?(\d+))? (?:of|in) (.+)$/);
  if (m) { c1 = +m[1]; c2 = +(m[2] || m[1]); s = m[3]; }
  else {
    m = s.match(/^(.+?),? (?:(?:chapters?|ch\.?) )?(\d+)(:\d+)?(?: ?(?:-|to|through|and) ?(\d+)(:\d+)?)?$/);
    if (m && !/^\d+$/.test(m[1])) {
      s = m[1]; c1 = +m[2]; verses = !!(m[3] || m[5]);
      c2 = m[4] && !(m[3] && !m[5]) ? +m[4] : c1; // "4:1-9" ends at a verse, not a chapter
    }
  }
  s = s.replace(/^(the )?(book|gospel|letter|epistle) (of |to the |according to )?/, '').replace(/^the /, '')
    .replace(/^(1st|first) /, '1 ').replace(/^(2nd|second) /, '2 ').replace(/^(3rd|third) /, '3 ');
  var name = COUNT_ALIASES[s] || books.filter(function (b) { return b.toLowerCase() === s; })[0];
  return name ? { book: name, c1: c1, c2: c2, verses: verses } : null;
}

/**
 * The common ways of asking how often a word is used. Anything else returns null and goes to the Guide's AI, which may
 * only pull out the word and the place: the number always comes from the occurrence data.
 * @param {string} text
 * @param {string[]} books
 * @returns {?{word:string, scope:Object}}
 */
export function parseCountQuestion(text, books) {
  var s = String(text == null ? '' : text).replace(/\s+/g, ' ').replace(/[\s?!.]+$/, '').trim();
  var m = s.match(/^(?:how many times|how often) (?:does|do|did|is|are|was) (.+?) (?:show(?:s|ed)? up|appear(?:s|ed)?|occur(?:s|red)?|come(?:s)? up|used|found|mentioned)(?: (?:in|within|throughout) (.+))?$/i)
    || s.match(/^(?:how many times|how often) (?:is|are|was) (.+?) in (.+)$/i)
    || s.match(/^count (.+?) in (.+)$/i);
  if (!m) return null;
  var word = m[1].replace(/^(the )?((greek|hebrew) )?word /i, '').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  var scope = parseCountScope(m[2] || '', books);
  if (!word || !scope || word.split(' ').length > 4) return null;
  return { word: word, scope: scope };
}

// ── Bible names: "Pronounced" line (v4.73.0) ─────────────────────────────

/**
 * The spellings under which a typed name may be filed in names/names-pron.json (lowercase keys, hyphens as printed in
 * the Oxford dictionary): as typed, spaces joined with hyphens ("abel beth maachah"), spaces dropped, hyphens dropped.
 * A trailing possessive ("Aaron's") is ignored. More than four words is never a name.
 * @param {string} query
 * @returns {string[]} candidate keys, most likely first, no duplicates (empty for anything that is not a short Latin phrase)
 */
export function nameKeys(query) {
  var raw = String(query == null ? '' : query);
  if (/[0-9]/.test(raw)) return [];   // a Strong's number (G26) or anything with digits is never a name
  var s = raw.toLowerCase().replace(/[’‘`´]/g, "'").replace(/'s\b/g, '')
    .replace(/[^a-z\- ]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s-]+|[\s-]+$/g, '');
  if (!s || s.split(' ').length > 4) return [];
  var out = [s, s.replace(/ /g, '-'), s.replace(/ /g, ''), s.replace(/[- ]/g, '')];
  return out.filter(function (k, i) { return k && out.indexOf(k) === i; });
}

/**
 * Looks a typed name up in the names table. Only real entries are ever returned (hasOwnProperty, so "constructor" or
 * "__proto__" are not names).
 * @param {Object<string,Array<string>>} table - {key: [name as printed, pronunciation]} from names/names-pron.json.
 * @param {string} query
 * @returns {?{name:string, pron:string}}
 */
export function findNamePron(table, query) {
  if (!table || typeof table !== 'object') return null;
  var keys = nameKeys(query);
  for (var i = 0; i < keys.length; i++) {
    if (Object.prototype.hasOwnProperty.call(table, keys[i])) {
      var e = table[keys[i]];
      if (e && e.length >= 2 && e[0] && e[1]) return { name: String(e[0]), pron: String(e[1]) };
    }
  }
  return null;
}

/**
 * What the speaker button says: the first pronunciation, in lowercase, syllables joined by hyphens. The stress capitals
 * are for the eye only; a voice engine would not hear them.
 * @param {string} pron - e.g. "A-lee or E-li" or "mel-KIZ-ze-dek"
 * @returns {string} e.g. "a-lee", "mel-kiz-ze-dek"
 */
export function pronSpeakText(pron) {
  return String(pron == null ? '' : pron).split(' or ')[0].toLowerCase().replace(/[^a-z\-]/g, '').replace(/^-+|-+$/g, '');
}
