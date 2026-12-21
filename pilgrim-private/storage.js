// storage.js — Pilgrim Private ES Module
// Extracted from index.html (v4.13.2) — ES Session 2
// Sections: 04 (localStorage R/W), 08 (Study CRUD)
// See pilgrim-es-modules-plan-v1.md for full module map

import {
  studies, setStudies,
  cur, setCur,
  online,
  SK,
  activeRefIdx, setActiveRefIdx,
  studyScope, setStudyScope,
  _pendingDeleteId, setPendingDeleteId,
  toast, toastSuccess, closeOverlay,
  migrateStudy, activeRef,
  logError, trackEvent
} from './utils.js?v=4.73.4';
import { mediaDeleteStudy, trRefresh } from './media.js?v=4.73.4';

// ── Callbacks wired by app.js ──────────────────────────────────────────────
// S08 calls into ui.js and sync.js. To avoid circular imports,
// app.js injects these after all modules load. See spec §Circular dependency risk.
var _cbs = {
  populateField: null,  // ui.js — renders Field Notes tab for open study
  navTo: null,          // ui.js — single nav entry point
  renderLib: null,      // ui.js — re-renders Library screen
  trackOpen: null,      // stats section — records open for streak
  syncToGist: null,     // sync.js — pushes to GitHub Gist if online
  markDeleted: null     // sync.js — adds id to _deletedStudyIds tombstone map
};

// ── Gist sync debounce ───────────────────────────────────────────────────────
// Shared timer across saveStudy/deleteStudy/duplicateStudy — rapid-fire calls
// (e.g. quick screen navigation) coalesce into a single push 3s after the last one.
var _gistSyncTimer = null;
/** Schedules a backup sync about 3 seconds from now, restarting the wait on each call. Does nothing when offline or when no sync callback is set. */
function _queueGistSync() {
  if (!online || !_cbs.syncToGist) return;
  if (_gistSyncTimer) clearTimeout(_gistSyncTimer);
  _gistSyncTimer = setTimeout(function() { _gistSyncTimer = null; _cbs.syncToGist(true); }, 3000);
}

/**
 * Injects UI and sync callbacks to break circular import chains.
 * Called once by app.js after all modules are loaded.
 * @param {Object} cbs - { populateField, navTo, renderLib, trackOpen, syncToGist, markDeleted }
 */
export function wireCallbacks(cbs) {
  Object.assign(_cbs, cbs);
}

// ── Quill state accessors (window.* during extraction phase) ────────────────
// _qFN, _qConcl, _qOutline and their dirty flags live in ui.js (S05).
// Using window.* here during the extraction phase; replaced with direct
// ui.js imports when app.js is finalized in Session 5.
/** @returns {Object|null} Active Field Notes Quill instance */
function _qFN() { return window._qFN || null; }
/** @returns {boolean} Whether Field Notes has unsaved edits */
function _qFNDirty() { return window._qFNDirty || false; }
/** @returns {Object|null} Active Conclusions Quill instance */
function _qConcl() { return window._qConcl || null; }
/** @returns {boolean} Whether Conclusions has unsaved edits */
function _qConclDirty() { return window._qConclDirty || false; }
/** @returns {Object|null} Active Outline Quill instance */
function _qOutline() { return window._qOutline || null; }
/** @returns {boolean} Whether Outline has unsaved edits */
function _qOutlineDirty() { return window._qOutlineDirty || false; }


// SECTION 04 — STORAGE
// localStorage read/write for the studies array. loadStudies() is the
// single read path; persist() is the single write path for study data.
// ════════════════════════════════════════════════════════

/**
 * Loads the studies array from localStorage and runs schema migration on each entry.
 * If a study is currently open (cur), re-syncs the cur reference to the freshly loaded object.
 * Falls back to an empty array on JSON parse failure.
 */
export function loadStudies() {
  try {
    var loaded = JSON.parse(localStorage.getItem(SK)) || [];
    loaded.forEach(function(s) { migrateStudy(s); });
    setStudies(loaded);
  } catch(e) { logError('Load Studies (localStorage parse)', e); setStudies([]); }
  if (cur) {
    var _resync = studies.find(function(s) { return s.id === cur.id; });
    if (_resync) setCur(_resync);
  }
}

/**
 * Persists the studies array to localStorage under the SK key.
 * Shows a toast error message if the write fails due to storage quota.
 */
export function persist() {
  try {
    localStorage.setItem(SK, JSON.stringify(studies));
    if (window._persistFailed) { window._persistFailed = false; _hideStorageFullBanner(); }
    return true;
  } catch(e) {
    var now = Date.now();
    // Log at most once per 10 min — a full browser makes autosave fail every 30s (120 reports on Oct 11).
    if (!window._persistLastLog || now - window._persistLastLog > 600000) { window._persistLastLog = now; logError('Persist Studies (quota)', e); }
    window._persistFailed = true;
    _showStorageFullBanner();
    return false;
  }
}

/** Shows a persistent "not saved" banner with a backup button. Safe to call repeatedly. */
function _showStorageFullBanner() {
  try {
    if (document.getElementById('storage-full-banner')) return;
    var b = document.createElement('div');
    b.id = 'storage-full-banner';
    b.setAttribute('role', 'alert');
    b.style.cssText = 'position:fixed;left:8px;right:8px;top:calc(8px + env(safe-area-inset-top,0px));z-index:700;background:var(--crimson);color:#fff;border-radius:10px;padding:12px 14px;font-family:Crimson Pro,serif;font-size:15px;line-height:1.35;box-shadow:0 4px 18px rgba(0,0,0,.5)';
    b.innerHTML = '<strong>Not saved \u2014 device storage is full.</strong> Your latest edits are only in memory and will be lost if you close or reload. Download a backup now, then remove large photos.'
      + '<div style="display:flex;gap:8px;margin-top:10px"><button class="btn btn-sec" style="flex:1" onclick="exportData()">Download backup</button>'
      + '<button class="btn btn-ghost" style="flex:1;color:#fff;border-color:#fff" onclick="document.getElementById(\'storage-full-banner\').remove()">Dismiss</button></div>';
    document.body.appendChild(b);
  } catch (e) { /* banner is best-effort */ }
}
/** Shows the red "Not saved" banner for a failed non-study save (tags, etc.). Safe to call repeatedly. */
export function notifyStorageFull() { window._persistFailed = true; _showStorageFullBanner(); }
/** Removes the red "storage full" banner if it is showing. */
function _hideStorageFullBanner() {
  var b = document.getElementById('storage-full-banner'); if (b) b.remove();
}

/**
 * Approximate localStorage usage for the Settings meter. Browsers cap localStorage at roughly
 * 5 million characters per origin, so chars/5M is the fill estimate.
 * @returns {{total:number, studies:number, photos:number, other:number, limit:number}} characters
 */
export function computeStorageUsage() {
  var total = 0, studiesChars = 0;
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i), n = k.length + (localStorage.getItem(k) || '').length;
      total += n;
      if (k === SK) studiesChars = n;
    }
  } catch (e) { /* size count is best-effort; partial totals still show */ }
  var photos = 0;
  try {
    studies.forEach(function(st) { (st.resources || []).forEach(function(r) { if (r.dataUrl) photos += r.dataUrl.length; }); });
  } catch (e) { /* photo count is best-effort */ }
  return { total: total, studies: studiesChars - photos, photos: photos, other: total - studiesChars, limit: 5000000 };
}

/**
 * Computes CURRENT total on-device resource bytes across all studies — a
 * point-in-time snapshot, not a running/additive count (added Aug 30 2026,
 * admin-dashboard deep-dive, spec-usage-tracking-admin-v3.md addendum).
 * Photo bytes only ever live on-device (see stubResourcesForSync in sync.js —
 * they're stubbed out before every Gist push), so this is computed from the
 * local `studies` array, the only place the real current total exists.
 * Beaconed via trackEvent({storageSnapshot:...}); the Worker OVERWRITES the
 * prior value for this tester rather than adding to it.
 * @returns {{imageBytes:number, docBytes:number, imageCount:number, docCount:number}}
 */
export function computeStorageSnapshot() {
  var imageBytes = 0, docBytes = 0, imageCount = 0, docCount = 0;
  try {
    studies.forEach(function(s) {
      if (!s.resources || !s.resources.length) return;
      s.resources.forEach(function(r) {
        if (r.dataUrl) {
          var b64 = r.dataUrl.indexOf(',') >= 0 ? r.dataUrl.slice(r.dataUrl.indexOf(',') + 1) : r.dataUrl;
          imageBytes += Math.round(b64.length * 0.75);
          imageCount++;
        } else if (r.ocrText) {
          docBytes += r.ocrText.length;
          docCount++;
        }
      });
    });
  } catch (e) { /* never let a snapshot computation break the app */ }
  return { imageBytes: imageBytes, docBytes: docBytes, imageCount: imageCount, docCount: docCount };
}

/**
 * Fire-and-forget wrapper — computes and beacons the current storage snapshot.
 * Called at app boot (after loadStudies) and after every successful Gist
 * push/pull, since those are the natural points where the on-device resource
 * set is known to be settled.
 */
export function reportStorageSnapshot() {
  try { trackEvent({ storageSnapshot: computeStorageSnapshot() }); }
  catch (e) { /* never let a snapshot beacon break the app */ }
}


// SECTION 08 — STUDY CORE (CRUD)
// Create, open, save, delete, and duplicate studies. openStudy() sets the
// global cur variable. saveStudy() is the single confirmed write path.
// ════════════════════════════════════════════════════════

/**
 * Opens a study by ID, migrates its schema if needed, resets editor state,
 * and navigates to the Field Notes tab. Sets the global `cur` via setCur().
 * @param {string} id - The unique study ID (bsn_* format) from the studies array.
 */
export function openStudy(id) {
  var s = studies.find(function(s) { return s.id === id; });
  if (!s) return;
  setCur(s);
  migrateStudy(cur);
  if (!cur.deep) cur.deep = {conclusions: '', outline: ''};
  if (!cur.deep.hasOwnProperty('conclusions')) cur.deep.conclusions = '';
  if (!cur.deep.hasOwnProperty('outline')) cur.deep.outline = '';
  if (!cur.resources) cur.resources = [];
  if (!cur.tags) cur.tags = [];
  setActiveRefIdx(0);
  setStudyScope((activeRef() && activeRef().deep && activeRef().deep.studyScope) || 'passage');
  // Reset Quill editors to empty — study content populates via populateField()
  // Dirty flags reset immediately after (mirrors Field Notes pattern below) —
  // without this, navTo()'s saveStudy(true) can read the momentarily-empty
  // editors as a real edit and overwrite deep.outline/deep.conclusions with
  // empty content before populateDeep() ever loads the real data. See
  // session-handoff-aug23-2026-pilgrim-outline-wipe-bug.md.
  var _qO = _qOutline(); if (_qO) _qO.setText('');
  if (window.setQOutlineDirty) window.setQOutlineDirty(false);
  var _qC = _qConcl(); if (_qC) _qC.setText('');
  if (window.setQConclDirty) window.setQConclDirty(false);
  if (_cbs.trackOpen) _cbs.trackOpen(cur);
  if (_cbs.populateField) _cbs.populateField();
  trRefresh(); // show/hide the Transcript section for this study (media.js)
  if (_cbs.navTo) _cbs.navTo('study');
}

/**
 * Saves the current study to the studies array and persists to localStorage.
 * Syncs field inputs first. Triggers a Gist sync if online.
 * @param {boolean} [silent=false] - If true, suppresses the save toast notification.
 */
export function saveStudy(silent) {
  if (!cur) return;
  syncFromInputs(!silent);
  cur.updatedAt = new Date().toISOString();
  var updated = studies.slice(); // work on copy; setStudies replaces the binding
  var i = updated.findIndex(function(s) { return s.id === cur.id; });
  if (i >= 0) updated[i] = cur; else updated.unshift(cur);
  setStudies(updated);
  var _ok = persist();
  if (!silent && _ok) toastSuccess('\u2713 Saved');
  _queueGistSync();
}

/**
 * Silent auto-save called on a 30-second interval. Syncs inputs without
 * triggering a toast or Gist push. No-op if no study is open.
 */
export function autoSave() {
  if (!cur) return;
  syncFromInputs(false);
  var updated = studies.slice();
  var i = updated.findIndex(function(s) { return s.id === cur.id; });
  if (i >= 0) updated[i] = cur;
  setStudies(updated);
  persist();
}

/**
 * Deletes the current study or the study staged in `_pendingDeleteId`.
 * Registers the ID with the sync tombstone map via markDeleted callback,
 * removes from the studies array, clears `cur` if it matched, and triggers a Gist sync.
 */
export function deleteStudy() {
  var id = _pendingDeleteId || (cur && cur.id);
  if (!id) return;
  // Tombstone for Gist merge conflict resolution — lives in sync.js
  if (_cbs.markDeleted) _cbs.markDeleted(id);
  mediaDeleteStudy(id); // cascade: transcript, recording, meta (media.js) — never blocks the delete
  setStudies(studies.filter(function(s) { return s.id !== id; }));
  persist();
  if (cur && cur.id === id) setCur(null);
  setPendingDeleteId(null);
  closeOverlay('del-overlay');
  if (_cbs.navTo) _cbs.navTo('library');
  toast('Study deleted');
  _queueGistSync();
}

/**
 * Opens the delete confirmation overlay for the currently open study.
 * Clears `_pendingDeleteId` so deleteStudy() falls back to `cur`.
 */
export function showDeleteModal() {
  setPendingDeleteId(null);
  document.getElementById('del-overlay').classList.add('on');
}

/**
 * Opens the delete confirmation overlay for a specific study by ID.
 * Sets `_pendingDeleteId` so deleteStudy() targets that study, not `cur`.
 * @param {string} id - The study ID to stage for deletion.
 */
export function showDeleteById(id) {
  setPendingDeleteId(id);
  document.getElementById('del-overlay').classList.add('on');
}

/**
 * Creates a deep copy of a study, assigns a new ID and title suffix "(Copy)",
 * prepends it to the studies array, persists, and triggers a Gist sync.
 * @param {string} id - The study ID to duplicate.
 */
export function duplicateStudy(id) {
  var s = studies.find(function(x) { return x.id === id; });
  if (!s) return;
  var copy = JSON.parse(JSON.stringify(s));
  copy.id = 'bsn_' + Date.now();
  copy.title = (copy.title || 'Untitled') + ' (Copy)';
  copy.updatedAt = new Date().toISOString();
  setStudies([copy].concat(studies));
  persist();
  if (_cbs.renderLib) _cbs.renderLib();
  toast('Study duplicated');
  _queueGistSync();
}

/**
 * Reads all active DOM input fields and writes their values back to `cur`.
 * Also reads Quill editor HTML for Field Notes, Conclusions, and Outline
 * (Conclusions and Outline only sync when their panel is active or force=true).
 * @param {boolean} [force=false] - If true, syncs Conclusions and Outline regardless of panel visibility.
 */
export function syncFromInputs(force) {
  if (!cur) return;
  cur.date    = document.getElementById('f-date').value;
  cur.teacher = document.getElementById('f-teacher').value;
  cur.series  = document.getElementById('f-series').value;
  cur.title   = document.getElementById('f-title').value;
  // Field Notes: if user edited (dirty flag set), always write even if empty
  // (intentional clear); otherwise use has-text guard to avoid overwriting stored content
  var fn = _qFN();
  if (fn) {
    if (_qFNDirty()) { cur.fieldNotes = fn.root.innerHTML; }
    else { cur.fieldNotes = fn.getText().trim() ? fn.root.innerHTML : (cur.fieldNotes || ''); }
  }
  if (cur.deep) {
    // Only sync Conclusions/Outline when their panel is visible or force=true —
    // prevents empty Quill overwriting stored content when panels haven't mounted
    var deepOn = document.getElementById('scr-deep') &&
                 document.getElementById('scr-deep').classList.contains('on');
    var qC = _qConcl();
    if (qC && (deepOn || force)) {
      if (_qConclDirty() || qC.getText().trim()) cur.deep.conclusions = qC.root.innerHTML;
    }
    var qO = _qOutline();
    if (qO && (deepOn || force)) {
      if (_qOutlineDirty() || qO.getText().trim()) cur.deep.outline = qO.root.innerHTML;
    }
  }
  var ar = activeRef();
  if (!ar) return;
  // Only read ref/translation from DOM when Field Notes is active —
  // avoids clearing values set programmatically on other screens
  var fieldOn = document.getElementById('scr-field') &&
                document.getElementById('scr-field').classList.contains('on');
  if (fieldOn) {
    ar.reference  = document.getElementById('f-ref').value;
    var _ft = document.getElementById('f-trans').value;
    if (_ft || !ar.pastedTranslation) ar.translation = _ft; // v4.49.2: never blank out a pasted translation label
  }
  // Persist current passage/book scope toggle to the ref object
  if (ar.deep) ar.deep.studyScope = studyScope;
}
