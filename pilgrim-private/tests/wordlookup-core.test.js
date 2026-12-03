#!/usr/bin/env node
// wordlookup-core.test.js — Look Up Word matching tests (v4.70.0): Greek / Hebrew forms, typed transliteration, English
// endings and phrases, and that the JS rules agree with the Python builder that wrote the data files.
// Usage (from pilgrim-private/): node tests/wordlookup-core.test.js
// Reads the REAL data files in ../data, so a test cannot pass on made-up data. wordlookup-core.js has no imports, so no browser.
// The package has no "type":"module", so each source is copied to a temp .mjs and imported from there.
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const root = path.join(__dirname, '..'), data = path.join(root, '..', 'data');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlcore-'));
['wordlookup-core.js', 'morph.js'].forEach(f => fs.copyFileSync(path.join(root, f), path.join(tmpDir, f.replace(/\.js$/, '.mjs'))));
const J = (p) => JSON.parse(fs.readFileSync(path.join(data, p), 'utf8'));

let pass = 0, fail = 0;
function eq(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; } else { fail++; console.log('FAIL: ' + name + '\n   got:  ' + g + '\n   want: ' + w); }
}
function ok(name, cond, detail) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name + (detail ? '\n   ' + detail : '')); } }

(async () => {
  const W = await import(path.join(tmpDir, 'wordlookup-core.mjs'));
  const M = await import(path.join(tmpDir, 'morph.mjs'));
  const greek = J('strongs/form-index-greek.json'), hebrew = J('strongs/form-index-hebrew.json');
  const gloss = J('strongs/gloss-index.json'), phrase = J('strongs/phrase-index.json');
  const occ = J('strongs/occurrence-index.json');
  const BOOKS = ['Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans', '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians', '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James', '1 Peter', '2 Peter', '1 John', '2 John', '3 John', 'Jude', 'Revelation'];
  const flat = [];
  occ.t.forEach((chs, bi) => chs.forEach((n, ci) => { for (let v = 1; v <= n; v++) flat.push(BOOKS[bi] + ' ' + (ci + 1) + ':' + v); }));

  // ── Boss's three screenshots all reach G5055 ──
  const f1 = W.findForms(greek, 'τετέλεσται');
  eq('Greek form with accents finds G5055', f1.map(m => m.groups.map(g => g.sn)), [['G5055']]);
  eq('Greek form shows its surface spelling', f1[0].surface, 'τετέλεσται');
  eq('Greek form details: parsing, count and verses', f1[0].groups[0], { sn: 'G5055', morph: 'V-RPI-3S', n: 2, refs: [flat.indexOf('John 19:28'), flat.indexOf('John 19:30')] });
  eq('Greek form verse numbers decode with the occurrence-index table', f1[0].groups[0].refs.map(i => flat[i]), ['John 19:28', 'John 19:30']);
  eq('Greek form morph decodes to plain English', M.decodeMorph('V-RPI-3S', false).chip.toLowerCase().includes('perfect'), true);
  eq('Greek form: capitals and no accents still match', W.findForms(greek, 'ΤΕΤΕΛΕΣΤΑΙ')[0].form, 'τετελεσται');
  const map = W.buildTranslitMap(Object.keys(greek.f));
  eq('typed "tetelestai" finds G5055', W.formCandidates(W.findFormsByTranslit(greek, map, 'tetelestai')).map(c => c.sn), ['G5055']);
  const e1 = W.engLookup('it is finished', gloss, phrase);
  ok('"it is finished" reaches G5055', e1.nums.indexOf('G5055') >= 0, JSON.stringify(e1));
  eq('"it is finished": the text itself uses this phrase for G5055', e1.hits.G5055, 1);

  // ── Greek / Hebrew forms ──
  eq('Greek base word', W.findForms(greek, 'ἀγάπη')[0].groups[0].sn, 'G26');
  eq('Greek final sigma typed as sigma', W.findForms(greek, 'λόγοσ')[0].form, 'λογοσ');
  eq('Greek two words is not a form search', W.findForms(greek, 'ἐν ἀρχῇ'), []);
  eq('Greek unknown form', W.findForms(greek, 'ξξξ'), []);
  eq('Hebrew with vowel points', W.findForms(hebrew, 'בְּרֵאשִׁית')[0].groups[0].sn, 'H7225');
  eq('Hebrew letters only', W.findForms(hebrew, 'בראשית')[0].groups[0].sn, 'H7225');
  eq('scriptOf', ['τ', 'ב', 'a'].map(W.scriptOf), ['greek', 'hebrew', 'latin']);
  eq('Hebrew has no surface spelling', W.findForms(hebrew, 'בראשית')[0].surface, '');

  // ── transliteration is forgiving ──
  for (const typed of ['tetelestai', 'Tetelestai', 'tetélestai', 'tetelestaí', 'tetelestai ']) {
    eq('translit "' + typed + '"', W.findFormsByTranslit(greek, map, typed).map(m => m.form), ['τετελεσται']);
  }
  const lo = (typed) => W.findFormsByTranslit(greek, map, typed).map(m => m.form);
  ok('agape / agapē / hagape reach ἀγάπη', ['agape', 'agapē', 'hagape'].every(t => lo(t).indexOf('αγαπη') >= 0), JSON.stringify(['agape', 'agapē', 'hagape'].map(lo)));
  ok('logos', lo('logos').indexOf('λογοσ') >= 0);
  ok('kyrios, cyrios and kurios agree', ['kyrios', 'cyrios', 'kurios'].every(t => lo(t).indexOf('κυριοσ') >= 0));
  ok('pneuma', lo('pneuma').indexOf('πνευμα') >= 0);
  ok('ph / f and th: phos, fos, ethnos', lo('phos').indexOf('φωσ') >= 0 && lo('fos').indexOf('φωσ') >= 0 && lo('ethnos').indexOf('εθνοσ') >= 0);
  ok('ch / kh and ps: christos, khristos, psuche', lo('christos').indexOf('χριστοσ') >= 0 && lo('khristos').indexOf('χριστοσ') >= 0 && lo('psuche').indexOf('ψυχη') >= 0);
  ok('ch typed for chi: christos and khristos agree, and "ch" is chi, not "c" + "h"', W.typedCanon('christos') === W.typedCanon('khristos') && W.typedCanon('christos') === W.greekCanon('χριστοσ'));
  ok('rho: rhema, rema', lo('rhema').indexOf('ρημα') >= 0 && lo('rema').indexOf('ρημα') >= 0);
  ok('gamma before a velar is n: aggelos and angelos', lo('aggelos').indexOf('αγγελοσ') >= 0 && lo('angelos').indexOf('αγγελοσ') >= 0);
  ok('typed xi: exo and ekso', lo('exo').indexOf('εξω') >= 0 && lo('ekso').indexOf('εξω') >= 0);
  eq('translit: nothing typed', W.findFormsByTranslit(greek, map, ''), []);
  eq('translit: two words is not a form search', W.findFormsByTranslit(greek, map, 'ho logos'), []);
  eq('translit never invents: gibberish finds nothing', W.findFormsByTranslit(greek, map, 'qzqzqz'), []);
  eq('formCandidates joins forms by Strong\'s number', W.formCandidates([
    { form: 'a', surface: '', groups: [{ sn: 'G1', morph: 'X', n: 2, refs: [] }, { sn: 'G2', morph: 'X', n: 5, refs: [] }] },
    { form: 'b', surface: '', groups: [{ sn: 'G1', morph: 'Y', n: 4, refs: [] }] }
  ]).map(c => [c.sn, c.total, c.found.length]), [['G1', 6, 2], ['G2', 5, 1]]);

  // ── English endings and phrases ──
  eq('engStem joins endings', ['finish', 'finished', 'finishing', 'finishes'].map(W.engStem), ['finish', 'finish', 'finish', 'finish']);
  eq('engStem: love / loved / loving / loves', ['love', 'loved', 'loving', 'loves'].map(W.engStem), ['lov', 'lov', 'lov', 'lov']);
  eq('engStem: stop / stopped, city / cities', ['stop', 'stopped', 'city', 'cities'].map(W.engStem), ['stop', 'stop', 'city', 'city']);
  eq('engKey drops filler words', W.engKey('It has been finished').key, 'finish');
  eq('engKey keeps a phrase made only of filler words', W.engKey('in the').key, 'in the');
  eq('engKey possessive', W.engKey("God's love").key, W.engKey('god love').key);
  ok('"finished" alone still reaches G1096 (old behavior) and now G5055 too', (() => { const r = W.engLookup('finished', gloss, phrase).nums; return r.indexOf('G1096') >= 0 && r.indexOf('G5055') >= 0; })());
  ok('"finishing" reaches G5055', W.engLookup('finishing', gloss, phrase).nums.indexOf('G5055') >= 0);
  eq('old behavior: an exact word keeps its old numbers first, in order', W.engLookup('love', gloss, phrase).nums.slice(0, gloss.love.length), gloss.love);
  const lv = W.engLookup('love', gloss, phrase);
  eq('old behavior: exactly the old numbers are marked exact, and only those', Object.keys(lv.exact).sort(), gloss.love.slice().sort());
  eq('an inflected word is not "exact" (so the old answer order can be kept)', Object.keys(W.engLookup('loving', gloss, phrase).exact).sort(), (gloss.loving || []).slice().sort());
  eq('unknown English finds nothing', W.engLookup('zzqqxx', gloss, phrase).nums, []);
  eq('empty / symbols find nothing', [W.engLookup('', gloss, phrase).nums, W.engLookup('!!', gloss, phrase).nums], [[], []]);
  ok('works with no phrase index (file missing)', W.engLookup('it is finished', gloss, null).nums.indexOf('G5055') >= 0);
  ok('defStems gives stems', W.defStems('to end, i.e. complete; finished').finish === 1);
  eq('joinRefs', W.joinRefs(['John 19:28', 'John 19:30', 'Acts 1:1']), 'John 19:28, 19:30, Acts 1:1');

  // ── the JS rules agree with the Python builder (which wrote the data files) ──
  const words = ['finished', 'finishing', 'finishes', 'loved', 'loving', 'cities', 'stopped', 'passes', 'kingdom', 'was', 'agree', 'agreed', 'sing', 'bring', 'running', 'hated', 'houses', 'wishes', 'us', 'is', 'glass', 'tree', 'seed', 'seeing'];
  const phrases = ['It has been finished', "God's love", 'He yielded up', 'in the', 'having bowed', 'the', 'and (et)', 'Jesus said to them', 'a will', "the Lord's", 'sour wine', 'to be finished'];
  const py = cp.spawnSync('python3', ['-c', `
import importlib.util, json, sys
s = importlib.util.spec_from_file_location('b', ${JSON.stringify(path.join(data, 'build-form-index.py'))})
b = importlib.util.module_from_spec(s); s.loader.exec_module(b)
a = json.load(sys.stdin)
print(json.dumps({'stem': [b.eng_stem(w) for w in a['words']], 'key': [list(b.eng_key(p)) for p in a['phrases']]}))
`], { input: JSON.stringify({ words, phrases }), encoding: 'utf8' });
  ok('python builder ran', py.status === 0, py.stderr);
  if (py.status === 0) {
    const r = JSON.parse(py.stdout);
    eq('engStem agrees with the builder', words.map(W.engStem), r.stem);
    eq('engKey agrees with the builder', phrases.map(p => [W.engKey(p).key, W.engKey(p).stems.length]), r.key);
  }

  // ── every word in the Bible reaches its own form in the index (normOriginal agrees with the builder) ──
  let words2 = 0, missing = 0, firstBad = '';
  for (let b = 1; b <= 66; b++) {
    const idx = b <= 39 ? hebrew : greek, d = J('macula/' + (b < 10 ? '0' + b : b) + '.json');
    for (const k in d) for (const w of d[k]) {
      if (!w.strongs) continue;
      words2++;
      const f = W.normOriginal(w.word);
      if (f && !idx.f[f]) { missing++; if (!firstBad) firstBad = b + ' ' + k + ' ' + w.word; }
    }
  }
  eq('every tagged word (' + words2 + ') normalizes to a key in the form index; missing', [missing, firstBad], [0, '']);
  // …and the index holds no key that normOriginal would change (so a typed key can always match)
  const notFixed = Object.keys(greek.f).concat(Object.keys(hebrew.f)).filter(k => W.normOriginal(k) !== k);
  eq('every index key is already normalized', notFixed.slice(0, 5), []);
  // refs in the index are real verse numbers
  const badRef = []; for (const k in greek.f) for (const g of greek.f[k].slice(1)) for (const v of g.slice(3)) if (!(v >= 0 && v < flat.length)) badRef.push(k);
  eq('every verse number in the Greek index is in the verse table', badRef.slice(0, 5), []);

  // ── the offline "Word study data" pack carries every file Look Up Word reads, and every listed file exists ──
  const off = fs.readFileSync(path.join(root, 'offline.js'), 'utf8');
  const packFiles = ((off.match(/id: 'words-core'[\s\S]*?files: \[([\s\S]*?)\]/) || [])[1] || '').match(/'([^']+)'/g) || [];
  const listed = packFiles.map(x => x.slice(1, -1));
  ['strongs/hebrew.json', 'strongs/greek.json', 'strongs/gloss-index.json', 'strongs/occurrence-index.json', 'strongs/form-index-greek.json', 'strongs/form-index-hebrew.json', 'strongs/phrase-index.json']
    .forEach(f => ok('offline pack words-core lists ' + f, listed.indexOf(f) >= 0, JSON.stringify(listed)));
  ok('every file listed in words-core exists in data/', listed.length >= 7 && listed.every(f => fs.existsSync(path.join(data, f))));
  const st = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  ok('the service worker precache lists the new module', /wordlookup-core\.js\?v=/.test(st));

  // ── Pilgrim Guide count questions (v4.72.0) ──
  const PGB = ['Mark', 'Luke', 'John', '1 John', 'Psalms', 'Acts'];
  const q = (t) => { const r = W.parseCountQuestion(t, PGB); return r && [r.word, r.scope.book, r.scope.c1, r.scope.c2, r.scope.verses]; };
  eq('count: book', q('How many times does euthys show up in Mark?'), ['euthys', 'Mark', 0, 0, false]);
  eq('count: chapter range', q('how often is the Greek word euthys used in Mark chapters 1 to 3'), ['euthys', 'Mark', 1, 3, false]);
  eq('count: chapter of', q('How many times does agape appear in chapter 4 of 1st John?'), ['agape', '1 John', 4, 4, false]);
  eq('count: verse range keeps the chapter', q('count agape in John 4:1-9'), ['agape', 'John', 4, 4, true]);
  eq('count: whole Bible', q('how many times is G2117 used?'), ['G2117', '', 0, 0, false]);
  eq('count: unknown place goes to the AI', q('how many times does love appear in the letters of Paul'), null);
  eq('count: an app question is not a count', q('how do I back up my studies?'), null);

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR ' + (e && e.stack || e)); process.exit(1); });
