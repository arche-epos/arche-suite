// tests/wordlookup.spec.js — Pilgrim Private Look Up Word upgrade (v4.70.0)
//
// Boss's three failing searches from the Nov 22 screenshots, end to end in the real app, with the REAL data files
// (data/strongs/*.json, served through a routed CDN so no invented words can satisfy a test):
//   1. the Greek form τετέλεσται  2. the typed transliteration "tetelestai"  3. the English phrase "it is finished"
// all reach G5055, and the form searches show a "You searched ..." box with the real parsing and verses.
// Also pins: the old paths (Strong's number, English word, ranking), the sense picker for an ambiguous form, Hebrew
// forms, a dictionary base word, and the fallback to today's behavior when the new files cannot load.
//
// Seeds qa-local in a throwaway context, blocks all non-local network. Run from pilgrim-private/ with a static server up:
//   npx playwright test tests/wordlookup.spec.js

'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

test.use({ viewport: { width: 390, height: 780 } });

const DATA = path.join(__dirname, '..', '..', 'data', 'strongs');
const J = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const CDN = /\/data\/strongs\//;
const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
let app = null;

test.beforeAll(({ baseURL }) => {
  const host = new URL(baseURL).hostname;
  if (!/^(127\.0\.0\.1|localhost)$/.test(host)) throw new Error('wordlookup.spec.js only runs against localhost (got ' + host + ').');
});
test.afterEach(async () => { if (app) { await app.ctx.close(); app = null; } });

/** Throwaway qa-local context; data files come from the real repo files; `block` lists file names answered with 404. */
async function openApp(browser, baseURL, block) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('bsn_active_user')) localStorage.setItem('bsn_active_user', 'qa-local');
    localStorage.setItem('bsn_tour_settings_seen_qa-local', '1');
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  const origin = new URL(baseURL).origin;
  await page.route(u => new URL(u.href).origin !== origin, r => r.abort());
  await page.route(CDN, r => {
    const file = r.request().url().split('/').pop().split('?')[0];
    if ((block || []).indexOf(file) >= 0 || !fs.existsSync(path.join(DATA, file))) return r.fulfill({ status: 404, headers: cors, body: '{}' });
    return r.fulfill({ status: 200, headers: cors, body: fs.readFileSync(path.join(DATA, file)) });
  });
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.runLexiconLookup === 'function' && document.getElementById('scr-library') && document.getElementById('scr-library').classList.contains('on'));
  await page.evaluate(() => { ['ai-lockdown-overlay', 'ob-overlay', 'tour-offer-overlay'].forEach(i => { const o = document.getElementById(i); if (o) o.remove(); }); window.openLexiconModal(); });
  return { ctx, page, errors };
}

/** Types into Look Up Word and presses the button; resolves when the button is back to "Look up". */
async function lookup(page, text) {
  await page.fill('#lexicon-input', text);
  await page.click('#lexicon-btn');
  await expect(page.locator('#lexicon-btn')).toHaveText('Look up');
}
const result = (page) => page.locator('#lexicon-result');

test.describe('Pilgrim Private: Look Up Word (v4.70.0, qa-local, localhost only)', () => {
  test('the Greek form τετέλεσται opens G5055 and says what was searched', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'τετέλεσται');
    await expect(result(page).locator('.lex-strongs-badge')).toHaveText('G5055');
    const note = result(page).locator('.lex-found');
    await expect(note).toContainText('You searched τετέλεσται');
    await expect(note).toContainText('perfect passive indicative, 3rd person singular');
    await expect(note).toContainText('Used 2 times: John 19:28, 19:30.');
    await expect(result(page)).toContainText('KJV Renderings');   // the normal dictionary entry follows
    expect(app.errors).toEqual([]);
  });

  test('the same form without accents or in capitals finds the same word', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'ΤΕΤΕΛΕΣΤΑΙ');
    await expect(result(page).locator('.lex-strongs-badge')).toHaveText('G5055');
    await expect(result(page).locator('.lex-found')).toContainText('the form τετέλεσται');
  });

  test('typed "tetelestai" opens G5055 and shows the Greek form it matched', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'tetelestai');
    await expect(result(page).locator('.lex-strongs-badge')).toHaveText('G5055');
    const note = result(page).locator('.lex-found');
    await expect(note).toContainText('You searched “tetelestai”');
    await expect(note).toContainText('the form τετέλεσται');
    await expect(note).toContainText('John 19:28, 19:30');
  });

  test('the English phrase "it is finished" offers G5055 in the picker, and picking it opens the entry', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'it is finished');
    await expect(result(page)).toContainText('more than one Strong\'s-number match');
    const card = page.locator('#lexicon-result button[data-sense-i]', { hasText: 'G5055' });
    await expect(card).toHaveCount(1);
    await card.click();
    await expect(result(page).locator('.lex-strongs-badge')).toHaveText('G5055');
    await expect(result(page).locator('.lex-found')).toHaveCount(0);   // an English search has no word form to report
    expect(app.errors).toEqual([]);
  });

  test('English endings: "finishing" reaches G5055 as well as the old answer G535', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'finishing');
    const cards = await page.locator('#lexicon-result button[data-sense-i]').allTextContents();
    expect(cards.some(t => t.includes('G535'))).toBe(true);
    expect(cards.some(t => t.includes('G5055'))).toBe(true);
    expect(cards[0], 'the old exact-word answer stays first').toContain('G535');
  });

  test('old paths still work: a Strong\'s number, and English words keep their order', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'G26');
    await expect(result(page).locator('.lex-strongs-badge')).toHaveText('G26');
    await expect(result(page).locator('.lex-found')).toHaveCount(0);
    // v4.55.0 order for "love" (G25 then G26 first) must not change
    await lookup(page, 'love');
    const cards = await page.locator('#lexicon-result button[data-sense-i]').allTextContents();
    expect(cards[0]).toContain('G25');
    expect(cards[1]).toContain('G26');
    const gloss = J('gloss-index.json');
    expect(cards.length, 'every old candidate for "love" is still offered').toBeGreaterThanOrEqual(gloss.love.length);
    expect(app.errors).toEqual([]);
  });

  test('a Greek form with more than one possible word shows the picker; each choice reports the form', async ({ browser, baseURL }) => {
    const g = J('form-index-greek.json');
    const form = Object.keys(g.f).find(k => new Set(g.f[k].slice(1).map(x => x[0])).size >= 2 && g.f[k][0]);
    expect(form, 'the data has such a form').toBeTruthy();
    const want = [...new Set(g.f[form].slice(1).map(x => x[0]))];
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, g.f[form][0]);
    await expect(result(page)).toContainText('more than one Strong\'s-number match');
    const cards = await page.locator('#lexicon-result button[data-sense-i]').allTextContents();
    expect(cards.length).toBe(want.length);
    want.forEach(sn => expect(cards.some(t => t.includes(sn + ' ') || t.includes('· ' + sn))).toBe(true));
    await page.locator('#lexicon-result button[data-sense-i]').first().click();
    await expect(result(page).locator('.lex-found')).toContainText('You searched');
    expect(app.errors).toEqual([]);
  });

  test('a Hebrew word with its vowel points opens H7225 and reports the form', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'בְּרֵאשִׁית');
    await expect(result(page).locator('.lex-strongs-badge')).toHaveText('H7225');
    await expect(result(page).locator('.lex-found')).toContainText('Preposition + Common noun');
    expect(app.errors).toEqual([]);
  });

  test('Hebrew in Latin letters is not guessed: it says nothing matched', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'bereshit');
    await expect(result(page)).toContainText('No direct match found');
    await expect(page.locator('#lexicon-result button[data-sense-i]')).toHaveCount(0);
  });

  test('a dictionary base word that is not a form in the text still opens its entry', async ({ browser, baseURL }) => {
    const g = J('form-index-greek.json'), dict = J('greek.json');
    const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ς/g, 'σ').replace(/[^Ͱ-Ͽ]/g, '');
    const owners = {}; Object.keys(dict).forEach(sn => { const k = norm(dict[sn].lemma || ''); if (k) (owners[k] = owners[k] || []).push(sn); });
    const sn = Object.keys(dict).find(s => { const k = norm(dict[s].lemma || ''); return k && !g.f[k] && owners[k].length === 1; });
    expect(sn, 'the data has such a word').toBeTruthy();
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, dict[sn].lemma);
    await expect(result(page).locator('.lex-strongs-badge')).toHaveText(sn);
    await expect(result(page).locator('.lex-found')).toHaveCount(0);
  });

  test('nonsense finds nothing and invents nothing', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    for (const q of ['zzqqxx', 'ξξξξ', 'qzqzqz']) {
      await lookup(page, q);
      await expect(result(page)).toContainText('No direct match found');
    }
    expect(app.errors).toEqual([]);
  });

  test('if the new data files cannot load, Look Up Word behaves as before (numbers and English words still work)', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL, ['form-index-greek.json', 'form-index-hebrew.json', 'phrase-index.json']);
    const { page } = app;
    await lookup(page, 'τετέλεσται');
    await expect(result(page)).toContainText('No direct match found');   // today's behavior for a Greek form
    await lookup(page, 'tetelestai');
    await expect(result(page)).toContainText('No direct match found');
    await lookup(page, 'G5055');
    await expect(result(page).locator('.lex-strongs-badge')).toHaveText('G5055');
    await lookup(page, 'love');
    expect((await page.locator('#lexicon-result button[data-sense-i]').allTextContents())[0]).toContain('G25');
    await lookup(page, 'finishing');                                     // endings still work without the phrase file
    const cards = await page.locator('#lexicon-result button[data-sense-i]').allTextContents();
    expect(cards.some(t => t.includes('G5055'))).toBe(true);
    expect(app.errors).toEqual([]);
  });

  test('Times Used counts every use, by book, and a book button lists only its verses (v4.71.0)', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'G2117');
    const mac = (n) => Object.values(JSON.parse(fs.readFileSync(path.join(DATA, '..', 'macula', n + '.json'), 'utf8')));
    const uses = (words) => words.filter(w => w.strongs === 'G2117').length;
    const inMark = mac('41').reduce((a, v) => a + uses(v), 0);
    const markVerses = mac('41').filter(v => uses(v)).length;
    const box = result(page).locator('#lex-count');
    const mark = box.locator('button', { hasText: 'Mark' });
    await expect(mark).toHaveText('Mark (' + inMark + ')');
    await mark.click();
    await expect(result(page).locator('#lex-conc-title')).toContainText('Mark: ' + markVerses + ' Verses');
    for (const ref of await result(page).locator('.lex-occur-ref').allTextContents()) expect(ref).toMatch(/^Mark /);
    await box.locator('button', { hasText: 'All books' }).click();
    await expect(result(page).locator('.lex-occur-ref').first()).not.toContainText('Mark');
    expect(app.errors).toEqual([]);
  });

  test('without the count file the entry and verses still show, with no counts', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL, ['occurrence-counts.json']);
    const { page } = app;
    await lookup(page, 'G2117');
    await expect(result(page).locator('.lex-occur').first()).toBeVisible();
    await expect(result(page).locator('#lex-count')).toBeEmpty();
    expect(app.errors).toEqual([]);
  });
});

test.describe('Pilgrim Guide word counts (v4.72.0)', () => {
  const mac = () => Object.entries(J('../macula/41.json'));
  const markCount = (c1, c2) => mac().filter(([k]) => { const c = +k.split(':')[0]; return c >= c1 && c <= c2; })
    .reduce((a, [, v]) => a + v.filter(w => w.strongs === 'G2117').length, 0);
  const bubbles = (page) => page.locator('#pg-messages .pg-msg.assistant');

  async function openGuide(browser, baseURL, block) {
    app = await openApp(browser, baseURL, block);
    await app.page.evaluate(() => { window.closeLexiconModal(); window.openPilgrimGuide(); });
    return app.page;
  }
  async function ask(page, text) {
    const n = await bubbles(page).count();
    await page.fill('#pg-input', text);
    await page.press('#pg-input', 'Enter');
    await expect(bubbles(page)).toHaveCount(n + 1);
    return bubbles(page).nth(n);
  }

  test('counts a book and a chapter range without the AI, survives a reload, opens Look Up Word', async ({ browser, baseURL }) => {
    const page = await openGuide(browser, baseURL);   // every non-local request is blocked, so no AI can answer
    await expect(await ask(page, 'How many times does euthys show up in Mark?')).toContainText('G2117) is used ' + markCount(1, 16) + ' times');
    await expect(await ask(page, 'how often is euthys used in Mark 1-3?')).toContainText('is used ' + markCount(1, 3) + ' times');
    await expect(await ask(page, 'How many times does euthys appear in Mark 20?')).toContainText('has 16 chapters');
    await page.reload();
    await page.waitForFunction(() => typeof window.openPilgrimGuide === 'function');
    await page.evaluate(() => { ['ai-lockdown-overlay', 'ob-overlay', 'tour-offer-overlay'].forEach(i => { const o = document.getElementById(i); if (o) o.remove(); }); window.openPilgrimGuide(); });
    await page.locator('.pg-wc-open').first().click();
    await expect(page.locator('#lex-conc-title')).toContainText('Mark:');
    expect(app.errors).toEqual([]);
  });

  test('an English word offers original-language words to pick from', async ({ browser, baseURL }) => {
    const page = await openGuide(browser, baseURL);
    const picker = await ask(page, 'How many times is love in John?');
    await expect(picker).toContainText('not English words');
    await picker.locator('.pg-wc-pick', { hasText: 'G26 ' }).or(picker.locator('.pg-wc-pick').first()).first().click();
    await expect(bubbles(page).last()).toContainText('in John.');
    expect(app.errors).toEqual([]);
  });

  test('Show more adds 15 words, is not saved, and rebuilds after a reload (v4.72.1)', async ({ browser, baseURL }) => {
    const page = await openGuide(browser, baseURL);
    const picker = await ask(page, 'How many times is love in John?');
    const picks = picker.locator('.pg-wc-pick'), more = picker.locator('.pg-wc-more');
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bsn_pgchat_qa-local'))[1]);
    const total = (await saved()).total;
    expect(total).toBeGreaterThan(23);
    await expect(picks).toHaveCount(8);
    await expect(more).toHaveText('Show more (' + (total - 8) + ' left)');
    await more.click();
    await expect(picks).toHaveCount(23);
    await expect(more).toHaveText('Show more (' + (total - 23) + ' left)');
    const m = await saved();
    expect([m.picks.length, m.extra, m.shown]).toEqual([8, undefined, undefined]);
    await page.reload();
    await page.waitForFunction(() => typeof window.openPilgrimGuide === 'function');
    await page.evaluate(() => { ['ai-lockdown-overlay', 'ob-overlay', 'tour-offer-overlay'].forEach(i => { const o = document.getElementById(i); if (o) o.remove(); }); window.openPilgrimGuide(); });
    await expect(picks).toHaveCount(8);
    for (let n = 8; n < total; n += 15) { await more.click(); await expect(picks).toHaveCount(Math.min(n + 15, total)); }
    await expect(picks).toHaveCount(total);
    await expect(more).toHaveCount(0);
    await picks.last().click();
    await expect(bubbles(page).last()).toContainText('in John.');
    expect(app.errors).toEqual([]);
  });

  test('a v4.72.0 saved pick list still opens and works', async ({ browser, baseURL }) => {
    const page = await openGuide(browser, baseURL);
    await page.evaluate(() => localStorage.setItem('bsn_pgchat_qa-local', JSON.stringify([
      { role: 'user', content: 'q' }, { role: 'assistant', type: 'word-pick', content: 'Which word?', word: 'love',
        scope: { book: 'John', c1: 0, c2: 0 }, picks: [{ sn: 'G26', w: 'agape' }] }])));
    await page.reload();
    await page.waitForFunction(() => typeof window.openPilgrimGuide === 'function');
    await page.evaluate(() => { ['ai-lockdown-overlay', 'ob-overlay', 'tour-offer-overlay'].forEach(i => { const o = document.getElementById(i); if (o) o.remove(); }); window.openPilgrimGuide(); });
    await expect(page.locator('.pg-wc-pick')).toHaveCount(1);
    await expect(page.locator('.pg-wc-more')).toHaveCount(0);
    await page.locator('.pg-wc-pick').click();
    await expect(bubbles(page).last()).toContainText('in John.');
    expect(app.errors).toEqual([]);
  });

  test('no number is given when the count data cannot load', async ({ browser, baseURL }) => {
    const page = await openGuide(browser, baseURL, ['occurrence-counts.json']);
    await expect(await ask(page, 'How many times does euthys show up in Mark?')).toContainText('can’t give a count');
    expect(app.errors).toEqual([]);
  });

  test('the AI path reads only the word and place; its numbers and swapped words are ignored', async ({ browser, baseURL }) => {
    const page = await openGuide(browser, baseURL);
    let env = { mode: 'word_count', word: 'euthys', scope: 'Mark', reply: '999 times' };
    await page.route(/\/groq$/, r => r.fulfill({ status: 200, headers: cors, body: JSON.stringify({ choices: [{ message: { content: JSON.stringify(env) } }] }) }));
    const a = await ask(page, 'In Mark, tally euthys for me');
    await expect(a).toContainText('is used ' + markCount(1, 16) + ' times');
    await expect(a).not.toContainText('999');
    env = { mode: 'word_count', word: 'G26', scope: 'John' };
    await expect(await ask(page, 'tally that charity word for me')).toContainText('Tell me the word');
    expect(app.errors).toEqual([]);
  });

  test('an older or damaged saved chat still opens', async ({ browser, baseURL }) => {
    const page = await openGuide(browser, baseURL);
    await page.evaluate(() => localStorage.setItem('bsn_pgchat_qa-local', JSON.stringify([
      { role: 'user', content: 'old question' }, { role: 'assistant', content: 'old answer' },
      { role: 'user', content: 'q' }, { role: 'assistant', type: 'word-pick', content: 'damaged picker', picks: 'x' }])));
    await page.reload();
    await page.waitForFunction(() => typeof window.openPilgrimGuide === 'function');
    await page.evaluate(() => window.openPilgrimGuide());
    await expect(page.locator('#pg-messages')).toContainText('old answer');
    await expect(page.locator('#pg-messages')).toContainText('damaged picker');
    await expect(page.locator('.pg-wc-pick')).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
});
