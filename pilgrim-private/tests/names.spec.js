// tests/names.spec.js — Pilgrim Private Bible name pronunciations in Look Up Word (v4.73.0)
//
// Searching a Bible name or place in Look Up Word shows a "Pronounced" card (respelling with the stressed syllable in
// capitals + a speaker button). REAL data files are served (data/names and data/strongs), so no invented name can pass.
// Pins: the card for real names, the speaker speaks the right text with the phone voice stub, no card for ordinary
// words / Strong's numbers, the normal result still appears, no card (and no error) when the names file cannot load.
//
// Seeds qa-local in a throwaway context, blocks all non-local network. Run from pilgrim-private/ with a static server up:
//   npx playwright test tests/names.spec.js

'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

test.use({ viewport: { width: 390, height: 780 } });

const DATA = path.join(__dirname, '..', '..', 'data');
const CDN = /\/data\/(strongs|names)\//;
const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
let app = null;

test.beforeAll(({ baseURL }) => {
  const host = new URL(baseURL).hostname;
  if (!/^(127\.0\.0\.1|localhost)$/.test(host)) throw new Error('names.spec.js only runs against localhost (got ' + host + ').');
});
test.afterEach(async () => { if (app) { await app.ctx.close(); app = null; } });

/** Throwaway qa-local context; `block` lists file names answered with 404. speechSynthesis is replaced by a recorder. */
async function openApp(browser, baseURL, block) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('bsn_active_user')) localStorage.setItem('bsn_active_user', 'qa-local');
    localStorage.setItem('bsn_tour_settings_seen_qa-local', '1');
    window.__spoken = [];
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      speak: function (u) { window.__spoken.push({ text: u.text, lang: u.lang }); },
      cancel: function () {}, getVoices: function () { return []; }, speaking: false, pending: false, paused: false,
      addEventListener: function () {}, removeEventListener: function () {}
    } });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  const origin = new URL(baseURL).origin;
  await page.route(u => new URL(u.href).origin !== origin, r => r.abort());
  await page.route(CDN, r => {
    const url = r.request().url().split('?')[0];
    const sub = /\/data\/(strongs|names)\//.exec(url)[1];
    const file = url.split('/').pop();
    const full = path.join(DATA, sub, file);
    if ((block || []).indexOf(file) >= 0 || !fs.existsSync(full)) return r.fulfill({ status: 404, headers: cors, body: '{}' });
    return r.fulfill({ status: 200, headers: cors, body: fs.readFileSync(full) });
  });
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof window.runLexiconLookup === 'function' && document.getElementById('scr-library') && document.getElementById('scr-library').classList.contains('on'));
  await page.evaluate(() => { ['ai-lockdown-overlay', 'ob-overlay', 'tour-offer-overlay'].forEach(i => { const o = document.getElementById(i); if (o) o.remove(); }); window.openLexiconModal(); });
  return { ctx, page, errors };
}

async function lookup(page, text) {
  await page.fill('#lexicon-input', text);
  await page.click('#lexicon-btn');
  await expect(page.locator('#lexicon-btn')).toHaveText('Look up');
}
const result = (page) => page.locator('#lexicon-result');

test.describe('Pilgrim Private: Bible name pronunciations (v4.73.0, qa-local, localhost only)', () => {
  test('Melchizedek shows the Pronounced card with the stress in capitals', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'Melchizedek');
    const card = result(page).locator('.lex-name-pron');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('Pronounced');
    await expect(card).toContainText('Melchizedek');
    await expect(card.locator('.lex-name-say')).toHaveText('mel-KIZ-ze-dek');
    expect(app.errors).toEqual([]);
  });

  test('the card sits at the top of the result, above the normal result', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'Nebuchadnezzar');
    const first = await result(page).evaluate(el => el.firstElementChild && el.firstElementChild.className);
    expect(first).toContain('lex-name-pron');
    await expect(result(page).locator('.lex-name-say')).toHaveText('NEB-u-kad-NEZ-zar');
  });

  test('the speaker button says the name with the phone voice, and stops Listen first', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'Melchizedek');
    await result(page).locator('.lex-name-spk').click();
    const spoken = await page.evaluate(() => window.__spoken);
    expect(spoken).toEqual([{ text: 'mel-kiz-ze-dek', lang: 'en-US' }]);
  });

  test('capitals, a possessive and extra spaces still find the name', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, "  MOSES's ");
    await expect(result(page).locator('.lex-name-say')).toHaveText('MO-zez');
  });

  test('an ordinary word, a Strong\'s number and a Greek word get no card', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    for (const q of ['love', 'G26', 'ἀγάπη']) {
      await lookup(page, q);
      await expect(result(page).locator('.lex-name-pron')).toHaveCount(0);
    }
    expect(app.errors).toEqual([]);
  });

  test('searching the same name twice never stacks two cards', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL);
    const { page } = app;
    await lookup(page, 'Zerubbabel');
    await lookup(page, 'Zerubbabel');
    await expect(result(page).locator('.lex-name-pron')).toHaveCount(1);
  });

  test('if the names file cannot load there is no card and nothing breaks', async ({ browser, baseURL }) => {
    app = await openApp(browser, baseURL, ['names-pron.json']);
    const { page } = app;
    await lookup(page, 'Melchizedek');
    await expect(result(page).locator('.lex-name-pron')).toHaveCount(0);
    await expect(result(page)).not.toBeEmpty();
    expect(app.errors).toEqual([]);
  });
});
