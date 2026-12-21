// readingplan.js — Pilgrim Private ES Module (v4.63.0)
// Reading Plans (v4.63.0: a library of plans, Start/Leave enrollment, Browse plans): check chapters off, a "Last Read" bookmark, progress bars and percentages.
// Spec: claude/spec-reading-plans-v1.md (Rev 2). Pure logic lives in readingplan-core.js, the outline in
// readingplan-data.js; this module owns storage I/O, the Progress-tab card and the full-screen plan overlay.
//
// Storage: one per-user localStorage key, SK_READPLAN ('bsn_readplan_<userId>'), holding only progress
// ({ v:1, plans:{ storyflow:{ items, opts } } }). Included in Gist sync (sync.js), JSON backup (ui.js), the
// safety copy (utils.js) and removed by Clear All through the existing per-user suffix rule.
// Imports only utils.js + core + data so sync.js / ui.js can import this module without a dependency cycle.

import { SK_READPLAN, online, escHtml, toast, logError } from './utils.js?v=4.73.4';
import {
  RP_PLAN_ID, rpEmptyStore, rpEmptyPlanState, rpNormalizeStore, rpStoreHasData, rpMerge,
  rpSetChecked, rpRestore, rpProgress, rpBookmark, rpGaps,
  rpIsEnrolled, rpSetEnrolled, rpHasProgress, rpEnrolledIds, rpReadStreak,
  rpItemPassages, rpContinuePos, rpGroupStartPos, rpStep
} from './readingplan-core.js?v=4.73.4';
import { rpBuildPlan, RP_PLAN_LIST } from './readingplan-data.js?v=4.73.4';

// ── Sync trigger (wired by app.js so this module never imports sync.js) ─────
var _rpSyncFn = null;
var _rpSyncTimer = null;
/** @param {Function} fn - Called (debounced 3s) after a local change; should push to the Gist. */
function rpWireSync(fn) { _rpSyncFn = fn; }
/** Schedules a sync of the reading plans about 3 seconds from now (restarting the wait on each call). Does nothing when offline or when no sync function is wired. */
function _rpQueueSync() {
  if (!online || !_rpSyncFn) return;
  if (_rpSyncTimer) clearTimeout(_rpSyncTimer);
  _rpSyncTimer = setTimeout(function() { _rpSyncTimer = null; _rpSyncFn(); }, 3000);
}

// ── Outline (built once; static, never stored) ──────────────────────────────
var _plans = {};
/** @param {string} [id] plan id (default The Biblical Story). Every caller passes the plan it means. */
function _getPlan(id) { id = id || RP_PLAN_ID; return _plans[id] || (_plans[id] = rpBuildPlan(id)); }
/** Returns the ids of every plan in the library, in library order. */
function _planIds() { return RP_PLAN_LIST.map(function(p) { return p.id; }); }

// ── Store I/O ───────────────────────────────────────────────
/**
 * Loads the store. If the stored JSON is unparseable, the raw string is copied to
 * SK_READPLAN+'_corrupt' before an empty store is returned, so a later save can't silently
 * destroy the only copy.
 * @returns {{v:number,plans:Object}}
 */
function rpLoad() {
  var raw = null;
  try { raw = localStorage.getItem(SK_READPLAN); } catch (e) { return rpEmptyStore(); }
  if (!raw) return rpEmptyStore();
  try { return rpNormalizeStore(JSON.parse(raw)); }
  catch (e) {
    logError('Reading Plan Load (parse)', e);
    try { localStorage.setItem(SK_READPLAN + '_corrupt', raw); } catch (e2) { /* nothing more we can do */ }
    return rpEmptyStore();
  }
}
/** @returns {boolean} true if written */
function rpSave(store) {
  try { localStorage.setItem(SK_READPLAN, JSON.stringify(store)); return true; }
  catch (e) { logError('Reading Plan Save', e); toast('Could not save reading progress — storage may be full'); return false; }
}
/** Returns one plan's progress state from the store, creating an empty one if that plan has none yet. */
function _planState(store, id) {
  id = id || RP_PLAN_ID;
  if (!store.plans[id]) store.plans[id] = rpEmptyPlanState();
  return store.plans[id];
}

/** Store snapshot for Gist push / JSON export. */
function rpExportStore() { return rpLoad(); }
/** @returns {boolean} true if there is anything worth writing to a backup. */
function rpHasData() { return rpStoreHasData(rpLoad()); }

/**
 * Merges a remote/imported store into the local store and saves it (Gist push/pull, JSON import).
 * @param {*} remote - Untrusted store object.
 * @returns {{v:number,plans:Object}} merged store
 */
function rpMergeRemote(remote) {
  var merged = rpMerge(rpLoad(), remote);
  rpSave(merged);
  _rpRefreshIfVisible();
  return merged;
}
/** Force-restore: replace the local store with the remote one (only called when the remote has the key). */
function rpReplaceFromRemote(remote) {
  var s = rpNormalizeStore(remote);
  rpSave(s);
  _rpRefreshIfVisible();
  return s;
}

// ── UI state (in memory only; group expand/collapse is never stored) ─────────
var _ui = { open: false, planId: RP_PLAN_ID, view: 'plan', parts: {}, groups: {}, about: null, bound: false, browseAbout: {}, browseBound: false };

/** Formats a timestamp as a short US date (e.g. Dec 21), adding the year only when it is not the current year. */
function _fmtDate(ms) {
  var d = new Date(ms), now = new Date();
  var o = { month: 'short', day: 'numeric' };
  if (d.getFullYear() !== now.getFullYear()) o.year = 'numeric';
  return d.toLocaleDateString('en-US', o);
}

/** Plain-language count line for gaps, e.g. "3 unchecked chapters before here". */
function _gapLine(gaps) {
  var word = gaps.hasEvents ? 'item' : 'chapter';
  return gaps.count + ' unchecked ' + word + (gaps.count === 1 ? '' : 's') + ' before here';
}
/** Returns the HTML for a progress bar filled to `pct` percent, `h` pixels tall (default 6). */
function _bar(pct, h) {
  return '<div class="rp-bar" style="height:' + (h || 6) + 'px"><div class="rp-bar-fill" style="width:' + pct + '%"></div></div>';
}

// ── Progress-tab section: Reading Plans (v4.63.0) ───────────
function _planCardHtml(plan, st) {
  var pr = rpProgress(plan, st, false), bm = rpBookmark(plan, st, false), gaps = rpGaps(plan, st, false);
  var q = '\'' + plan.id + '\'';
  var last = bm
    ? 'Last read: ' + escHtml(bm.item.label) + (bm.d ? ', ' + _fmtDate(bm.d) : '')
    : 'Start with ' + escHtml(plan.items[0].label);
  return '<div class="stat-card" style="margin-bottom:14px;padding-left:18px">' +
      '<div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px">' +
        '<div style="font-family:\'EB Garamond\',serif;font-size:19px;color:var(--gold)">' + escHtml(plan.name) + '</div>' +
        '<div style="font-family:\'EB Garamond\',serif;font-size:26px;color:var(--txt1)">' + pr.overall.pct + '<span style="font-size:15px;color:var(--txt3)">%</span></div>' +
      '</div>' +
      _bar(pr.overall.pct, 7) +
      '<div style="font-size:13px;color:var(--txt2);margin-top:9px">' + last + '</div>' +
      (gaps.count ? '<div class="rp-gapline" onclick="rpOpenPlan(' + q + ',\'gaps\')">' + _gapLine(gaps) + '</div>' : '') +
      '<div style="display:flex;gap:8px;margin-top:12px">' +
        '<button class="btn btn-primary btn-sm" style="flex:1" onclick="rpContinue(' + q + ',true)">&#9654; Listen</button>' +
        '<button class="btn btn-sec btn-sm" style="flex:1" onclick="rpContinue(' + q + ',false)">Read</button>' +
      '</div>' +
      '<div style="display:flex;gap:8px;margin-top:8px">' +
        '<button class="btn btn-sec btn-sm" style="flex:1" onclick="rpOpenStart(' + q + ')">Choose where to start</button>' +
        '<button class="btn btn-sec btn-sm" style="flex:1" onclick="rpOpenPlan(' + q + ')">Open plan</button>' +
      '</div>' +
    '</div>';
}

/** Renders the "Reading Plans" section (one card per enrolled plan, then Browse plans) into #stats-readplan (called from renderStats). */
function rpRenderCard() {
  var el = document.getElementById('stats-readplan');
  if (!el) return;
  var store = rpLoad(), ids = rpEnrolledIds(store, _planIds());
  var html = '<div class="seclabel">Reading Plans</div>';
  if (!ids.length) {
    html += '<div class="stat-card" style="margin-bottom:12px;padding-left:18px"><div style="font-size:14px;color:var(--txt2);line-height:1.5">Pick a plan to start reading. Your progress is kept for each plan.</div></div>';
  }
  ids.forEach(function(id) {
    var plan = _getPlan(id);
    if (plan) html += _planCardHtml(plan, _planState(store, id));
  });
  html += '<button class="btn btn-sec btn-sm btn-full" style="margin-bottom:18px" onclick="rpOpenBrowse()">Browse plans</button>';
  el.innerHTML = html;
}

// ── Plan overlay ────────────────────────────────────────────
function _openBookmarkSections(plan, st, hide) {
  _ui.parts = {}; _ui.groups = {};
  var bm = rpBookmark(plan, st, hide);
  if (bm) { _ui.parts[bm.item.partId] = true; _ui.groups[bm.item.groupId] = true; }
  else { var p0 = plan.parts[0]; _ui.parts[p0.id] = true; _ui.groups[p0.groups[0].id] = true; }   // nothing checked yet: open the plan's first section
}

/**
 * Opens the full-screen plan.
 * @param {string} planId - a plan id from the library
 * @param {string} [view] - 'gaps' opens the unchecked-before-here list; anything else opens the plan.
 */
function rpOpenPlan(planId, view) {
  var ov = document.getElementById('rp-overlay');
  if (!ov || !_getPlan(planId)) return;
  _ui.planId = planId;
  var store = rpLoad(), st = _planState(store, planId);
  _ui.view = view === 'gaps' ? 'gaps' : 'plan';
  _ui.about = null;
  _openBookmarkSections(_getPlan(planId), st, false);
  _ui.open = true;
  if (!_ui.bound) {
    var body = document.getElementById('rp-body');
    if (body) body.addEventListener('click', _rpBodyClick);
    _ui.bound = true;
  }
  ov.classList.add('on');
  _rpRender();
  var b = document.getElementById('rp-body'); if (b) b.scrollTop = 0;
}
/** Closes the plan and refreshes the Progress card behind it. */
function rpClosePlan() {
  var ov = document.getElementById('rp-overlay');
  if (ov) ov.classList.remove('on');
  _ui.open = false;
  _rpHideUndo();
  rpRenderCard();
  _rpBrowseRefresh();
}
/** Redraws the plan screen if it is open, and always refreshes the Progress-tab card. */
function _rpRefreshIfVisible() {
  if (_ui.open) _rpRender();
  rpRenderCard();
}

/** Back from the gaps list to the full plan. */
function rpBackToPlan() { _ui.view = 'plan'; _rpRender(); var b = document.getElementById('rp-body'); if (b) b.scrollTop = 0; }

/** Jumps to the Last Read chip: opens its part and group, scrolls to it. */
function rpJumpLast() {
  var plan = _getPlan(_ui.planId), st = _planState(rpLoad(), _ui.planId), hide = false;
  var bm = rpBookmark(plan, st, hide);
  if (!bm) { toast('Nothing checked yet — start with ' + plan.items[0].label); return; }
  _ui.view = 'plan';
  _ui.parts[bm.item.partId] = true; _ui.groups[bm.item.groupId] = true;
  _rpRender();
  var node = document.querySelector('#rp-body [data-rp-id="' + bm.item.id + '"]');
  if (node && node.scrollIntoView) node.scrollIntoView({ block: 'center' });
}

/** One click handler for the whole plan screen: finds which element was tapped (About, plan, play, group, item and so on) and runs the matching action. */
function _rpBodyClick(ev) {
  var t = ev.target;
  while (t && t !== ev.currentTarget && !(t.getAttribute && (t.getAttribute('data-rp-about') || t.getAttribute('data-rp-id') || t.getAttribute('data-rp-part') || t.getAttribute('data-rp-group') || t.getAttribute('data-rp-goto') || t.getAttribute('data-rp-play')))) t = t.parentNode;
  if (!t || t === ev.currentTarget || !t.getAttribute) return;
  var playGrp = t.getAttribute('data-rp-play');
  if (playGrp) { rpStartGroup(_ui.planId, playGrp, true); return; }   // group ▶ (v4.60.0): listen from this group's first unchecked item
  var id = t.getAttribute('data-rp-id');
  if (id) { _rpToggleItem(id); return; }
  var part = t.getAttribute('data-rp-part');
  if (t.getAttribute('data-rp-about')) { _ui.about = !_rpAboutOpen(_ui._pc); _rpRender(); return; }
  if (part) { _ui.parts[part] = !_ui.parts[part]; _rpRender(); return; }
  var grp = t.getAttribute('data-rp-group');
  if (grp) { _ui.groups[grp] = !_ui.groups[grp]; _rpRender(); return; }
  var go = t.getAttribute('data-rp-goto');
  if (go) {
    var g = _getPlan(_ui.planId).groups.filter(function(x) { return x.id === go; })[0];
    if (!g) return;
    _ui.view = 'plan'; _ui.parts[g.partId] = true; _ui.groups[g.id] = true;
    _rpRender();
    var node = document.querySelector('#rp-body [data-rp-group="' + go + '"]');
    if (node && node.scrollIntoView) node.scrollIntoView({ block: 'start' });
  }
}

/** Checks or unchecks one item (by id) of the open plan and saves the change. */
function _rpToggleItem(id) {
  var pid = _ui.planId, plan = _getPlan(pid);
  if (plan.index[id] === undefined) return;
  var item = plan.items[plan.index[id]];
  var store = rpLoad(), st = _planState(store, pid), now = Date.now();
  var rec = st.items[id], wasChecked = !!(rec && rec.r === 1);
  var prev = rpSetChecked(st, id, !wasChecked, now);
  if (!rpSave(store)) return;
  _rpQueueSync();
  _rpRender();
  rpRenderCard();
  if (wasChecked) {
    _rpShowUndo('Unchecked ' + item.label, function() {
      var s2 = rpLoad(), p2 = _planState(s2, pid);
      rpRestore(p2, id, prev, Date.now());
      if (rpSave(s2)) _rpQueueSync();
      if (_ui.open && _ui.planId === pid) _rpRender();
      rpRenderCard();
    });
  }
}

// ── Undo toast (own element: the shared toast has no action button) ──────────
var _undoTimer = null;
/** Removes the Undo toast and cancels its timer. */
function _rpHideUndo() {
  if (_undoTimer) { clearTimeout(_undoTimer); _undoTimer = null; }
  var el = document.getElementById('rp-undo');
  if (el && el.parentNode) el.parentNode.removeChild(el);
}
/** Shows a toast with `msg` and an Undo button that calls `onUndo`; it hides itself after a short time. */
function _rpShowUndo(msg, onUndo) {
  _rpHideUndo();
  var el = document.createElement('div');
  el.id = 'rp-undo';
  el.className = 'rp-undo';
  var span = document.createElement('span');
  span.textContent = msg;
  var btn = document.createElement('button');
  btn.className = 'btn btn-primary btn-sm';
  btn.textContent = 'Undo';
  btn.onclick = function() { _rpHideUndo(); onUndo(); };
  el.appendChild(span);
  el.appendChild(btn);
  document.body.appendChild(el);
  _undoTimer = setTimeout(_rpHideUndo, 6000);
}

/**
 * Numbers for the Progress stat cards (v4.63.0): plans started, plans completed (every item checked), reading streak.
 * Read-only; nothing is stored.
 * @returns {{enrolled:number,completed:number,streak:number}}
 */
function rpStatsSummary() {
  var store = rpLoad(), ids = rpEnrolledIds(store, _planIds()), done = 0;
  ids.forEach(function(id) {
    var pr = rpProgress(_getPlan(id), _planState(store, id), false);
    if (pr.overall.total > 0 && pr.overall.checked === pr.overall.total) done++;
  });
  return { enrolled: ids.length, completed: done, streak: rpReadStreak(store, Date.now()) };
}

// ── Rendering ───────────────────────────────────────────────
function _chip(it, st, bmId, defAuthor) {
  var on = st.items[it.id] && st.items[it.id].r === 1;
  if (it.type === 'ev') {
    return '<div class="rp-ev' + (on ? ' on' : '') + (it.id === bmId ? ' bm' : '') + '" data-rp-id="' + it.id + '">' +
      '<div class="rp-box">' + (on ? '&#10003;' : '') + '</div>' +
      '<div class="rp-ev-txt"><div class="rp-ev-title">' + escHtml(it.label) + (it.id === bmId ? ' <span class="rp-badge">Last Read</span>' : '') + '</div>' +
      (it.passages !== it.label ? '<div class="rp-ev-pass">' + escHtml(it.passages) + '</div>' : '') +
      (it.note ? '<div class="rp-ev-note">' + escHtml(it.note) + '</div>' : '') + '</div></div>';
  }
  // Psalms carry their author (v4.59.0): shown in small text under the number, except where it is the
  // group's own default (every chip in "Songs of the people" would just say Anonymous).
  var au = it.author && it.author !== defAuthor ? it.author : '';
  return '<div class="rp-chip' + (it.author ? ' rp-ps' : '') + (on ? ' on' : '') + (it.id === bmId ? ' bm' : '') + '" data-rp-id="' + it.id + '" title="' + escHtml(it.label + (it.author ? ' · ' + it.author : '')) + '">' +
    escHtml(it.short) + (au ? '<span class="rp-au">' + escHtml(au) + '</span>' : '') + '</div>';
}
/** Builds the HTML for a group's items, with sub-headings and a separate row for runs of Psalms, marking checked items and the bookmark (`bmId`). */
function _itemsHtml(items, st, bmId, grp) {
  var out = [], lastSub = null, evMode = items.length && items[0].type === 'ev', run = null;
  var defAuthor = grp && grp.authorDefault ? grp.authorDefault : '';
  // Writes out the current run of Psalm items as one row.
  function flush() { if (run) { out.push('<div class="rp-psrow">' + run.join('') + '</div>'); run = null; } }
  items.forEach(function(it) {
    if (it.sub && it.sub !== lastSub) { flush(); out.push('<div class="rp-sub">' + escHtml(it.sub) + '</div>'); lastSub = it.sub; }
    // Psalms among chapters sit in their own row so they read as a distinct run (v4.59.0). A group that is all
    // Psalms (the two clusters) needs no row: the group itself is the container.
    if (it.author && !(grp && grp.psalms)) { (run = run || []).push(_chip(it, st, bmId, defAuthor)); }
    else { flush(); out.push(_chip(it, st, bmId, defAuthor)); }
  });
  flush();
  return '<div class="' + (evMode ? 'rp-evlist' : 'rp-chips') + '">' + out.join('') + '</div>';
}
/** Returns the open/closed arrow for a collapsible heading. */
function _chev(open) { return '<span class="rp-chev">' + (open ? '&#9662;' : '&#9656;') + '</span>'; }
/** Returns a check mark when `done` is true, otherwise nothing. */
function _tick(done) { return done ? '<span class="rp-tick">&#10003;</span>' : ''; }

/** Whether the About box is open: the user's choice if they made one, otherwise open until the first chapter is checked. */
function _rpAboutOpen(checked) { return _ui.about === null ? checked === 0 : !!_ui.about; }  // open by default until the first chapter is checked
/** The About text of a plan (title, credit, paragraphs, optional list, prototype note), no wrapper. */
function _aboutBodyHtml(about) {
  return '<div class="rp-about-name">' + escHtml(about.title) + '</div>' +
    '<div class="rp-about-by">By ' + escHtml(about.by) + ' · ' + escHtml(about.date) + '</div>' +
    about.intro.map(function(p) { return '<p>' + escHtml(p) + '</p>'; }).join('') +
    (about.list && about.list.length ? '<ul class="rp-about-list">' + about.list.map(function(p) { return '<li>' + escHtml(p) + '</li>'; }).join('') + '</ul>' : '') +
    about.outro.map(function(p) { return '<p>' + escHtml(p) + '</p>'; }).join('') +
    (about.note ? '<div class="rp-about-note"><b>A note on this plan</b><br>' + escHtml(about.note) + '</div>' : '');
}
/** Builds the collapsible About this plan box, open or closed per `_rpAboutOpen`. */
function _rpAboutHtml(checked, about) {
  var open = _rpAboutOpen(checked);
  return '<div class="rp-about"><div class="rp-about-head" data-rp-about="1">' + _chev(open) +
    '<span class="rp-about-title">About this plan</span></div>' +
    (open ? '<div class="rp-about-body">' + _aboutBodyHtml(about) + '</div>' : '') +
    '</div>';
}

/** Redraws the open plan screen: title, progress, bookmark and the grouped item list. */
function _rpRender() {
  var body = document.getElementById('rp-body');
  if (!body) return;
  var plan = _getPlan(_ui.planId), store = rpLoad(), st = _planState(store, _ui.planId);
  var hide = false;  // Chronicles always shown (v4.58.4); a stored hideChron option from older builds is ignored, not deleted
  var pr = rpProgress(plan, st, hide), bm = rpBookmark(plan, st, hide), bmId = bm ? bm.item.id : '';
  var titleEl = document.getElementById('rp-title'); if (titleEl) titleEl.innerHTML = '&#10022; ' + escHtml(plan.name);
  var keepTop = body.scrollTop;

  // header
  var pctEl = document.getElementById('rp-overall'); if (pctEl) pctEl.innerHTML = pr.overall.pct + '<span style="font-size:14px;color:var(--txt3)">%</span>';
  var barEl = document.getElementById('rp-overall-bar'); if (barEl) barEl.innerHTML = _bar(pr.overall.pct, 6);
  var subEl = document.getElementById('rp-overall-sub'); if (subEl) subEl.textContent = pr.overall.checked + ' of ' + pr.overall.total + (bm ? ' · Last read: ' + bm.item.label : '');

  var html = [];
  if (_ui.view === 'gaps') {
    var gaps = rpGaps(plan, st, hide);
    html.push('<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px"><div style="font-size:14px;color:var(--txt2)">' +
      (gaps.count ? _gapLine(gaps) : 'Nothing unchecked before your Last Read.') + '</div>' +
      '<button class="btn btn-sec btn-sm" onclick="rpBackToPlan()">Back to plan</button></div>');
    gaps.groups.forEach(function(g) {
      html.push('<div class="rp-gap-group"><div class="rp-gap-head"><span>' + escHtml(g.group.name) + '</span>' +
        '<span class="rp-link" data-rp-goto="' + g.group.id + '">Jump to group</span></div>' +
        _itemsHtml(g.items, st, bmId, g.group) + '</div>');
    });
  } else {
    _ui._pc = pr.overall.checked;
    if (plan.about) html.push(_rpAboutHtml(pr.overall.checked, plan.about));
    plan.parts.forEach(function(part) {
      var pp = pr.parts[part.id], popen = !!_ui.parts[part.id];
      html.push('<div class="rp-part"><div class="rp-part-head" data-rp-part="' + part.id + '">' + _chev(popen) +
        '<span class="rp-part-name">' + escHtml(part.name) + '</span>' + _tick(pp.done) +
        '<span class="rp-count">' + pp.checked + '/' + pp.total + '</span></div>' + _bar(pp.pct, 3));
      if (popen) {
        part.groups.forEach(function(g) {
          if (hide && g.chron) return;
          var gp = pr.groups[g.id], gopen = !!_ui.groups[g.id];
          html.push('<div class="rp-group"><div class="rp-group-head" data-rp-group="' + g.id + '">' + _chev(gopen) +
            '<span class="rp-group-name">' + escHtml(g.name) + '</span>' + _tick(gp.done) +
            '<span class="rp-count">' + gp.checked + '/' + gp.total + '</span>' +
            '<span class="rp-play" data-rp-play="' + g.id + '" title="Listen from this group" aria-label="Listen from ' + escHtml(g.name) + '">&#9654;</span></div>' + _bar(gp.pct, 3));
          if (gopen) html.push(_itemsHtml(g.items, st, bmId, g));
          html.push('</div>');
        });
      }
      html.push('</div>');
    });
  }
  body.innerHTML = html.join('');
  body.scrollTop = keepTop;
}

// ── Plan playback (v4.60.0; per-plan since v4.63.0): read or listen along a plan, in plan order ────────────────────────
// A "plan session" lives in memory only: { planId, pos, passIdx }. Nothing new is stored; the only writes are the
// normal item checks through the existing store path. ui.js wires the Read-tab hooks (this module never imports ui.js).
var _rd = null;          // { navRead(), load(ref) -> Promise<boolean>, play(), stop() }
var _sess = null;        // active session, or null
var _stopAtEnd = false;  // "Stop at the end of this section" (in memory; off by default)
var _repeat = 'off';     // 'off' | 'passage' | 'item' | 'section' (v4.60.1; in memory, resets when the session ends)
var _repOpen = false;    // Repeat popup menu open (v4.63.1; in memory)
var _REP_OPTS = [['off', 'Off'], ['passage', 'This passage'], ['item', 'This item'], ['section', 'This section']];
var _REP_SHORT = { passage: 'Passage', item: 'Item', section: 'Section' };

/** Receives the Read-tab functions (load a passage, stop audio and so on) that ui.js hands over at startup. */
function rpWireRead(fns) { _rd = fns; }
/** True while a reading session (playing through a plan) is active. */
function rpSessionActive() { return !!_sess; }
/** The passage the session expects to be loaded now; ui.js compares it with a typed reference to tell a user change from a plan load. */
function rpSessionRef() {
  if (!_sess) return '';
  var it = _getPlan(_sess.planId).items[_sess.pos];
  return it ? (rpItemPassages(it)[_sess.passIdx] || '') : '';
}
/** Ends the reading session, resets repeat to off and refreshes the playback bar. */
function rpEndSession() { if (!_sess) return; _sess = null; _repeat = 'off'; _repOpen = false; _renderBar(); }
/** Exit button: ends the session and stops audio. The passage stays on screen. */
function rpExitPlan() { var was = !!_sess; rpEndSession(); if (was && _rd && _rd.stop) _rd.stop(); }

/** Returns the name of the group an item belongs to, or an empty string. */
function _groupName(plan, it) {
  var g = plan.groups.filter(function(x) { return x.id === it.groupId; })[0];
  return g ? g.name : '';
}

/** Checks an item if it is not already checked. @returns {{prev:Object|null}|null} null when it was already checked or the save failed */
function _autoCheck(planId, item) {
  var store = rpLoad(), st = _planState(store, planId), rec = st.items[item.id];
  if (rec && rec.r === 1) return null;
  var prev = rpSetChecked(st, item.id, true, Date.now());
  if (!rpSave(store)) return null;
  _rpQueueSync();
  if (_ui.open && _ui.planId === planId) _rpRender();
  rpRenderCard();
  return { prev: prev };
}
/** Reverses an automatic check by restoring the item's previous state, then saves and refreshes the plan screen, card and progress bar. */
function _undoCheck(planId, id, prev) {
  var s2 = rpLoad(), p2 = _planState(s2, planId);
  rpRestore(p2, id, prev, Date.now());
  if (rpSave(s2)) _rpQueueSync();
  if (_ui.open && _ui.planId === planId) _rpRender();
  rpRenderCard();
  _renderBar();
}
/** Automatically checks an item and, if that changed anything, shows a toast with an Undo button. Returns true when something was checked. */
function _checkWithUndo(planId, item, msg) {
  var r = _autoCheck(planId, item);
  if (r) _rpShowUndo(msg, function() { _undoCheck(planId, item.id, r.prev); });
  return !!r;
}

/** Loads the session's current passage into the Read tab, and starts the voice when `listen` is true. */
async function _loadCurrent(listen) {
  if (!_sess || !_rd) return false;
  var pos = _sess.pos, idx = _sess.passIdx, ref = rpSessionRef();
  _renderBar();
  var ok = await _rd.load(ref);
  if (!_sess || _sess.pos !== pos || _sess.passIdx !== idx) return false;   // the reader moved on while this was loading
  if (!ok) { toast('Could not load ' + ref); return false; }
  if (listen) _rd.play();
  return true;
}

/** Starts a plan session at plan position `pos` of plan `planId` and opens the Read tab. */
async function rpStartSession(planId, pos, listen) {
  var plan = _getPlan(planId);
  _rpCloseStart();
  if (!_rd || !plan) return false;
  if (pos < 0 || pos >= plan.items.length) { toast('Nothing left to read in this plan'); return false; }
  if (_ui.open) rpClosePlan();
  var bo = document.getElementById('rp-browse-overlay'); if (bo) bo.classList.remove('on');
  _sess = { planId: planId, pos: pos, passIdx: 0 };
  _rd.navRead();
  return _loadCurrent(!!listen);
}
/** Continue: the first unchecked item after Last Read. */
function rpContinue(planId, listen) {
  var pos = rpContinuePos(_getPlan(planId), _planState(rpLoad(), planId));
  if (pos < 0) { toast('Every item in this plan is checked'); return; }
  return rpStartSession(planId, pos, listen);
}
/** Start at a group's first unchecked item (or its first item when the group is fully checked). */
function rpStartGroup(planId, groupId, listen) {
  var pos = rpGroupStartPos(_getPlan(planId), _planState(rpLoad(), planId), groupId);
  if (pos < 0) { toast('Could not find that section'); return; }
  return rpStartSession(planId, pos, listen);
}

/** Previous / Next item buttons. Audio keeps playing if it was playing. */
function rpPlanMove(delta) {
  if (!_sess || !_rd) return;
  var np = _sess.pos + delta;
  if (np < 0 || np >= _getPlan(_sess.planId).items.length) return;
  var wasPlaying = _rd.isPlaying ? _rd.isPlaying() : false;
  _sess.pos = np; _sess.passIdx = 0;
  if (_rd.stop) _rd.stop();
  _loadCurrent(wasPlaying);
}
/** Mark read button (reading). Checking never happens just by opening an item. */
function rpMarkRead() {
  if (!_sess) return;
  var it = _getPlan(_sess.planId).items[_sess.pos];
  if (!it) return;
  if (_checkWithUndo(_sess.planId, it, 'Marked ' + it.label + ' read')) _renderBar();
  else toast('Already marked read');
}
/** Turns the stop-at-end-of-passage option on or off and refreshes the playback bar. */
function rpSetStopAtEnd(on) { _stopAtEnd = !!on; _renderBar(); }
/** Sets the repeat mode to passage, item or section (anything else means off), closes the Repeat popup and refreshes the bar. */
function rpSetRepeat(mode) { _repeat = (mode === 'passage' || mode === 'item' || mode === 'section') ? mode : 'off'; _repOpen = false; _renderBar(); }
/** Opens or closes the Repeat popup under the Repeat button (v4.63.1). */
function rpToggleRepMenu(ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); _repOpen = !_repOpen; _renderBar(); }
// Tap anywhere outside the popup to close it.
if (typeof document !== 'undefined') {
  document.addEventListener('click', function(e) {
    if (_repOpen && !(e.target && e.target.closest && e.target.closest('.rp-pb-repwrap'))) { _repOpen = false; _renderBar(); }
  });
}

/**
 * Called by ui.js readAutoAdvance() when a passage finishes speaking naturally (never on skip, pause or stop).
 * Moves through the item's passages, checks the finished item (in the session's plan only), and continues along the plan,
 * or stops at the end of a section when the toggle is on. @returns {Promise<boolean>} true when a session handled it
 */
async function rpOnPassageEnd() {
  if (!_sess) return false;
  var pid = _sess.planId, plan = _getPlan(pid), it = plan.items[_sess.pos];
  var s = rpStep(plan, _sess.pos, _sess.passIdx, _stopAtEnd, _repeat);
  if (s.check && it) _checkWithUndo(pid, it, 'Read: ' + it.label);
  if (s.action === 'end') {
    if (_rd && _rd.stop) _rd.stop();
    _sess = null; _repeat = 'off'; _renderBar();
    toast('You have reached the end of the plan');
    return true;
  }
  _sess.pos = s.pos; _sess.passIdx = s.passIdx;
  if (s.action === 'stop') {
    if (_rd && _rd.stop) _rd.stop();
    await _loadCurrent(false);
    toast('End of section. Next up: ' + plan.items[s.pos].label);
    return true;
  }
  await _loadCurrent(true);
  return true;
}

// ── Plan bar (Read tab) ────────────────────────────────────
function _renderBar() {
  var el = document.getElementById('rp-playbar');
  if (!el) return;
  if (!_sess) { el.style.display = 'none'; el.innerHTML = ''; return; }
  var plan = _getPlan(_sess.planId), it = plan ? plan.items[_sess.pos] : null;
  if (!it) { el.style.display = 'none'; el.innerHTML = ''; return; }
  var st = _planState(rpLoad(), _sess.planId), n = rpItemPassages(it).length;
  var read = !!(st.items[it.id] && st.items[it.id].r === 1);
  el.style.display = 'block';
  el.innerHTML =
    '<div class="rp-pb-top"><span class="rp-pb-plan">' + escHtml(plan.name) + '</span>' +
      '<span class="rp-pb-grp">' + escHtml(_groupName(plan, it)) + '</span></div>' +
    '<div class="rp-pb-item">' + escHtml(it.label) + (n > 1 ? ' <span class="rp-pb-pass">Passage ' + (_sess.passIdx + 1) + ' of ' + n + '</span>' : '') + '</div>' +
    '<div class="rp-pb-btns">' +
      '<button class="btn btn-sec btn-sm" onclick="rpPlanMove(-1)" aria-label="Previous item">&#8249; Prev</button>' +
      '<button class="btn ' + (read ? 'btn-sec' : 'btn-primary') + ' btn-sm" onclick="rpMarkRead()"' + (read ? ' disabled' : '') + '>' + (read ? '&#10003; Read' : 'Mark read') + '</button>' +
      '<button class="btn btn-sec btn-sm" onclick="rpPlanMove(1)" aria-label="Next item">Next &#8250;</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="rpExitPlan()">Exit</button>' +
      '<span class="rp-pb-repwrap">' +
        '<button class="btn btn-sm ' + (_repeat === 'off' ? 'btn-sec' : 'btn-sec rp-pb-rep-on') + '" onclick="rpToggleRepMenu(event)" aria-haspopup="true" aria-expanded="' + (_repOpen ? 'true' : 'false') + '" aria-label="Repeat: ' + escHtml(_REP_OPTS.filter(function(o) { return o[0] === _repeat; })[0][1]) + '">' +
          (_repeat === 'off' ? 'Repeat' : '&#8635; ' + _REP_SHORT[_repeat]) + ' &#9662;</button>' +
        (_repOpen
          ? '<div class="rp-pb-repmenu" role="menu">' + _REP_OPTS.map(function(o) {
              return '<button role="menuitemradio" aria-checked="' + (_repeat === o[0]) + '" class="rp-pb-repopt' + (_repeat === o[0] ? ' on' : '') + '" onclick="rpSetRepeat(\'' + o[0] + '\')">' +
                (_repeat === o[0] ? '&#10003; ' : '') + o[1] + '</button>';
            }).join('') + '</div>'
          : '') +
      '</span>' +
    '</div>' +
    '<label class="rp-pb-stop"><input type="checkbox" ' + (_stopAtEnd ? 'checked ' : '') + 'onchange="rpSetStopAtEnd(this.checked)"> Stop at the end of this section</label>';
}

// ── Start sheet: Continue, or choose a section ───────────────
function _rpCloseStart() { var o = document.getElementById('rp-start-overlay'); if (o) o.classList.remove('on'); }
/** Closes the where-to-start sheet (public wrapper for `_rpCloseStart`). */
function rpCloseStart() { _rpCloseStart(); }

/**
 * Opens the "where to start" sheet (Read tab and Progress card).
 * @param {string} [planId] - the plan; omitted (Read tab) = the plan open now, the plan in playback, or the first enrolled plan.
 *   With nothing enrolled it opens Browse plans instead.
 */
function rpOpenStart(planId) {
  var o = document.getElementById('rp-start-overlay'), body = document.getElementById('rp-start-body');
  if (!o || !body) return;
  var store = rpLoad(), ids = rpEnrolledIds(store, _planIds());
  var pid = planId || (_ui.open ? _ui.planId : '') || (_sess ? _sess.planId : '') || ids[0] || '';
  if (!pid || !_getPlan(pid)) { toast('Pick a plan to start reading'); rpOpenBrowse(); return; }
  var plan = _getPlan(pid), st = _planState(store, pid), q = '\'' + pid + '\'';
  var cp = rpContinuePos(plan, st), cit = cp >= 0 ? plan.items[cp] : null;
  var pr = rpProgress(plan, st, false);
  var titleEl = document.getElementById('rp-start-title'); if (titleEl) titleEl.innerHTML = '&#10022; ' + escHtml(plan.name);
  var list = ids.indexOf(pid) < 0 ? ids.concat([pid]) : ids;
  var chooser = list.length > 1
    ? '<select class="rp-st-sel" style="margin-bottom:14px" aria-label="Plan" onchange="rpOpenStart(this.value)">' + list.map(function(id) {
        return '<option value="' + id + '"' + (id === pid ? ' selected' : '') + '>' + escHtml(_getPlan(id).name) + '</option>';
      }).join('') + '</select>'
    : '';
  var opts = plan.parts.map(function(part) {
    return '<optgroup label="' + escHtml(part.name) + '">' + part.groups.map(function(g) {
      var gp = pr.groups[g.id];
      return '<option value="' + g.id + '"' + (cit && cit.groupId === g.id ? ' selected' : '') + '>' + escHtml(g.name) + ' (' + gp.checked + '/' + gp.total + ')</option>';
    }).join('') + '</optgroup>';
  }).join('');
  body.innerHTML = chooser +
    '<div class="rp-st-h">Continue</div>' +
    (cit
      ? '<div class="rp-st-sub">Next unchecked: <b>' + escHtml(cit.label) + '</b></div>' +
        '<div style="display:flex;gap:8px"><button class="btn btn-primary btn-sm" style="flex:1" onclick="rpContinue(' + q + ',true)">&#9654; Listen</button>' +
        '<button class="btn btn-sec btn-sm" style="flex:1" onclick="rpContinue(' + q + ',false)">Read</button></div>'
      : '<div class="rp-st-sub">Every item in this plan is checked.</div>') +
    '<div class="rp-st-h" style="margin-top:18px">Or choose a section</div>' +
    '<div class="rp-st-sub">Starts at the first unchecked item in that section.</div>' +
    '<select id="rp-start-group" class="rp-st-sel">' + opts + '</select>' +
    '<div style="display:flex;gap:8px;margin-top:10px"><button class="btn btn-primary btn-sm" style="flex:1" onclick="rpStartGroup(' + q + ',document.getElementById(\'rp-start-group\').value,true)">&#9654; Listen</button>' +
    '<button class="btn btn-sec btn-sm" style="flex:1" onclick="rpStartGroup(' + q + ',document.getElementById(\'rp-start-group\').value,false)">Read</button></div>' +
    '<div style="margin-top:14px;text-align:right"><button class="btn btn-ghost btn-sm" onclick="rpCloseStart()">Cancel</button></div>';
  o.classList.add('on');
}

// ── Browse plans + Start / Leave (v4.63.0) ───────────────────
/** Start (on = true) or Leave (on = false) a plan. Leaving keeps every check. */
function rpEnroll(planId, on) {
  var plan = _getPlan(planId);
  if (!plan) return;
  if (!on && !confirm('Leave "' + plan.name + '"? Your progress is kept.')) return;
  var store = rpLoad(), st = _planState(store, planId);
  rpSetEnrolled(st, on, Date.now());
  if (!rpSave(store)) return;
  _rpQueueSync();
  if (!on && _sess && _sess.planId === planId) rpEndSession();
  rpRenderCard();
  _rpBrowseRefresh();
  toast(on ? 'Started ' + plan.name : 'Left ' + plan.name + '. Your progress is kept.');
}

/** Returns a plan's status label for the plan list: Finished, Enrolled (with percent) or the not-started text. */
function _planStatus(plan, st, pr) {
  var total = pr.overall.total, done = total > 0 && pr.overall.checked === total;
  if (done) return 'Finished';
  var pct = pr.overall.pct ? ' \u00b7 ' + pr.overall.pct + '%' : '';
  if (rpIsEnrolled(st)) return 'Enrolled' + pct;
  if (rpHasProgress(st)) return 'In progress' + (pr.overall.pct ? ' (' + pr.overall.pct + '%)' : '');
  return 'Not started';
}

/** Redraws the plan library list, keeping its scroll position. */
function _rpBrowseRender() {
  var body = document.getElementById('rp-browse-body');
  if (!body) return;
  var store = rpLoad(), keep = body.scrollTop, html = [];
  RP_PLAN_LIST.forEach(function(meta) {
    var plan = _getPlan(meta.id), st = _planState(store, meta.id), pr = rpProgress(plan, st, false);
    var enr = rpIsEnrolled(st), prog = rpHasProgress(st), open = !!_ui.browseAbout[meta.id];
    html.push('<div class="rp-bcard' + (enr ? ' enr' : '') + '">' +
      '<div class="rp-bhead"><div class="rp-bname">' + escHtml(plan.name) + '</div><div class="rp-bstat">' + escHtml(_planStatus(plan, st, pr)) + '</div></div>' +
      '<div class="rp-bby">By ' + escHtml(plan.about.by) + ' · ' + plan.items.length + ' ' + (meta.unit || (plan.items.every(function(it) { return it.type === 'ev'; }) ? 'events' : plan.items.every(function(it) { return it.type === 'ch'; }) ? 'chapters' : 'items')) + '</div>' +
      '<div class="rp-bblurb">' + escHtml(meta.blurb) + '</div>' +
      '<div class="rp-babout-link" data-rp-babout="' + meta.id + '">' + (open ? 'Hide About ▴' : 'About this plan ▾') + '</div>' +
      (open ? '<div class="rp-about-body" style="padding:0 2px 8px">' + _aboutBodyHtml(plan.about) + '</div>' : '') +
      '<div class="rp-bbtns">' +
        (enr
          ? '<button class="btn btn-primary btn-sm" style="flex:1" data-rp-bopen="' + meta.id + '">Open</button><button class="btn btn-sec btn-sm" style="flex:1" data-rp-bleave="' + meta.id + '">Leave plan</button>'
          : '<button class="btn btn-primary btn-sm" style="flex:1" data-rp-bstart="' + meta.id + '">' + 'Start this plan' + '</button>' +
            (prog ? '<button class="btn btn-sec btn-sm" style="flex:1" data-rp-bopen="' + meta.id + '">Open</button>' : '')) +
      '</div></div>');
  });
  body.innerHTML = html.join('');
  body.scrollTop = keep;
}
/** Redraws the plan library only if it is open. */
function _rpBrowseRefresh() {
  var o = document.getElementById('rp-browse-overlay');
  if (o && o.classList.contains('on')) _rpBrowseRender();
}
/** Click handler for the plan library: works out which About, Start or Leave button was tapped and runs it. */
function _rpBrowseClick(ev) {
  var t = ev.target;
  while (t && t !== ev.currentTarget && !(t.getAttribute && (t.getAttribute('data-rp-babout') || t.getAttribute('data-rp-bstart') || t.getAttribute('data-rp-bleave') || t.getAttribute('data-rp-bopen')))) t = t.parentNode;
  if (!t || t === ev.currentTarget || !t.getAttribute) return;
  var a = t.getAttribute('data-rp-babout'), s = t.getAttribute('data-rp-bstart'), l = t.getAttribute('data-rp-bleave'), o = t.getAttribute('data-rp-bopen');
  if (a) { _ui.browseAbout[a] = !_ui.browseAbout[a]; _rpBrowseRender(); return; }
  if (s) { rpEnroll(s, true); return; }
  if (l) { rpEnroll(l, false); return; }
  if (o) rpOpenPlan(o);
}
/** Opens Browse plans (full-screen list of every plan with Start / Open / Leave). */
function rpOpenBrowse() {
  var o = document.getElementById('rp-browse-overlay');
  if (!o) return;
  _rpCloseStart();
  if (!_ui.browseBound) {
    var b = document.getElementById('rp-browse-body');
    if (b) b.addEventListener('click', _rpBrowseClick);
    _ui.browseBound = true;
  }
  o.classList.add('on');
  _rpBrowseRender();
  var bb = document.getElementById('rp-browse-body'); if (bb) bb.scrollTop = 0;
}
/** Closes the plan library and refreshes the Progress-tab card. */
function rpCloseBrowse() {
  var o = document.getElementById('rp-browse-overlay');
  if (o) o.classList.remove('on');
  rpRenderCard();
}

export {
  rpWireSync, rpLoad, rpSave, rpExportStore, rpHasData, rpMergeRemote, rpReplaceFromRemote,
  rpRenderCard, rpStatsSummary, rpOpenPlan, rpClosePlan, rpBackToPlan, rpJumpLast,
  rpWireRead, rpSessionActive, rpSessionRef, rpEndSession, rpExitPlan, rpStartSession, rpContinue, rpStartGroup,
  rpPlanMove, rpMarkRead, rpSetStopAtEnd, rpSetRepeat, rpToggleRepMenu, rpOnPassageEnd, rpOpenStart, rpCloseStart,
  rpOpenBrowse, rpCloseBrowse, rpEnroll
};
