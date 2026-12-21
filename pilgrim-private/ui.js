// ui.js — Pilgrim Private ES Module
// Extracted from index.html (v4.13.2) — ES Session 5
// Sections: 05, 06, 09, 10, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27-partial, 28-partial
// See pilgrim-es-modules-plan-v1.md for full module map

import {
  // Section 01 — constants
  WORKER_URL, APP_SHARE_URL, PRIVATE_APP_URL, BOLLS_TRANS, BOLLS_BOOKS, parseRef,
  SK, SK_SETT, SK_TAGS, SK_TAGS_DEL, SK_OB, SK_TAB_HINTS,
  SK_DIAG, SK_STREAK, SK_TTS_SETT, SK_WORDS, SK_PGCHAT, SK_UPDATE_SKIP,
  SK_TOUR_STUDY_SEEN, SK_TOUR_SETTINGS_SEEN, SK_ERROR_LOG,
  logError, loadErrorLog, clearErrorLog, beaconDiagnostics,
  // Section 02 — state
  studies, cur, sett, online, TAGS, ACTIVE_USER, trackEvent,
  studyScope, activeRefIdx, _pendingDeleteId, _pendingDeleteRefIdx, _renameResId,
  // Section 02 — setters
  setStudies, setCur, setActiveRefIdx, setStudyScope,
  setPendingDeleteId, setPendingDeleteRefIdx, setTags,
  // Section 03 — utilities
  toast, toastSuccess, closeOverlay, escHtml, mdToHtml, htmlToText, plainNotesToHtml, imgFitSize,
  fmtDate, todayStr, localDateStr, pdfSafe, pdfTablesToText, setAppHeight, updateOffline, bookOrder,
  prevDay,
  // Section 07 — data model
  makeRef, migrateStudy, activeRef, TEMPLATES, TAG_PALETTE, DEFAULT_TAGS,
  TOOL_LABELS, TOOL_DESCS, FONT_OPTIONS, FONT_SCALE_STEPS,
  // Section 27 — namespace helpers (defined in utils.js)
  migrateLegacyKey, activateUser,
  stripAiResultsForBackup, carryAiResults, makeSafetyCopy, safetyCopyInfo,
  // Shared verse-chunk parsing (Read tab + Scripture panel)
  parseVerseChunks,
  // Section 29 — changelog
  CHANGELOG
} from './utils.js?v=4.73.4';
import { cleanupLegacyWorkers, setOfflineAppEnabled, getOfflineAppStatus, checkWorkerUpdate, applyUpdate, goFresh } from './shell.js?v=4.73.4';

import {
  wireCallbacks, loadStudies, persist, openStudy, saveStudy, autoSave,
  deleteStudy, showDeleteModal, showDeleteById, duplicateStudy, syncFromInputs, computeStorageUsage, notifyStorageFull
} from './storage.js?v=4.73.4';

import {
  mediaExportTranscripts, mediaImportTranscripts, mediaClearAll, trRefresh, openConfirm, mediaHasTranscript, mediaHasRecording
} from './media.js?v=4.73.4';

import {
  ttsToggleAI, ttsToggleField, ttsToggleScr, ttsToggleRead, ttsPlayReadFrom,
  loadTTSSett, initTTSVoices, ttsRestart, setTTSVoice,
  setTTSRate, adjustTTSRate, updateTTSRateUI, ttsTestVoice, saveTTSSett, ttsPause,
  _ttsSource, _ttsIdx, _ttsActive
} from './tts.js?v=4.73.4';

import {
  syncToGist, syncFromGist, syncFromGistForce, confirmForcePull,
  gistSetStatus, markDeleted, gistFilename, updateGistStatusDot
} from './sync.js?v=4.73.4';

import {
  fetchScr, getESV, getApiBible, getBollsBible, getBibleAPI, renderScrText,
  openBibleTools,
  copyScrip, openPasteModal, confirmPaste, renderTransSpectrum, openTransDetail,
  populateDeep, toggleFnotes, toggleDeepScripture, toggleOutline,
  openResourcesModal, closeResPopout, showResScripture, showResMethod,
  toggleResSection, setScope, getBookFromRef, updateToolDots, buildPrompt, groqErrMsg, runTool,
  snapshotIntent, runSnapshot, showAIPanel, renderAITabs,
  switchAITab, renderAIPanelContent, closeAIPanel,
  updateExpandBtn, expandCurrentTool, copyAIResult, shareAIResult,
  switchLibTab, renderWordList, wlView, wlRemove, renderStudyWords, swView, swRemove, libTab,
  showWordDetail, showWordDetailCur, _showWordOverlay,
  openLexSaveSheet, toggleLexCb, saveLexWord, removeWordGlobal, removeWordStudy,
  openLexiconModal, openLexiconModalFor, closeLexiconModal, runLexiconLookup, renderLexiconEntry, lexOccPage, lexOccGo, lexOccRetry,
  resCapture, resAddDocPrompt, resHandleDoc, resAddDocResource,
  resHandleFile, resCompressImage, resAddResource, resRunOCR,
  resDeleteResource, resRetryOCR, resToggleText, resViewFull,
  resEditTitle, confirmRenameRes, renderResources, renderFieldTiles, resInsertText,
  aiActiveTab, aiPanelResults, buildWordStudyExportRows,
  wordCountParse, wordCountScope, wordCountSenses, wordCountFor, openLexiconForCount
} from './studyTools.js?v=4.73.4';

import {
  memAddWithToast, memBuildVerseRef, memRangeLabel, memJoinVerses, renderMemoryList, memExportStore, memHasData, memMergeRemote
} from './memory.js?v=4.73.4';
import { renderOfflineSection, offlineCanRead } from './offline.js?v=4.73.4';
import { rpStatsSummary, rpExportStore, rpHasData, rpMergeRemote, rpRenderCard, rpWireRead, rpSessionActive, rpSessionRef, rpEndSession, rpOnPassageEnd } from './readingplan.js?v=4.73.4';

// ── Module-local state (only used within ui.js) ─────────────────────────────
// These were global vars in the monolith; narrowed to module scope here since
// no other module reads or writes them.
var activeTagFilter = null;    // Library tag filter state (setTagFilter / renderLib)
var _editingTagId   = null;    // Tag manager: which tag is being edited
var _pendingDeleteTagId = null; // Tag deletion confirm state
var obStep          = 0;       // Onboarding step index
var _diagResults    = [];      // Diagnostic run results (runDiagnostics / submitFeedback)
var hdrCollapsed    = false;   // Field Notes header collapsed state
var scrCollapsed    = false;   // Scripture panel collapsed state
var _pendingUpdateVersion = null; // checkForUpdate: version string for dismissUpdateBanner
// Changelog section toggle state (S26 — renderChangelog, clSectionToggle, clToggle)
var _clOpen = {};            // map of changelog entry index → bool (open/closed)
var _clSectionOpen = false;  // changelog section collapsed state
// Error Log section toggle state (S28a — renderErrorLog, errorLogSectionToggle)
var _errorLogSectionOpen = false;
// DELETED_TAGS: tombstone list for deleted tags.
// sync.js accesses via window.DELETED_TAGS bridge in app.js (see defineProperty there).
// setDeletedTags() is called by the window.DELETED_TAGS setter in app.js when
// sync.js replaces the array after a merge — keeps the live binding current.
var DELETED_TAGS = [];
/** Replaces the DELETED_TAGS array (called by app.js window.DELETED_TAGS setter). */
function setDeletedTags(arr) { DELETED_TAGS = arr; }

// SECTION 05 — EDITOR SETUP
// Quill rich-text editor initialization for Field Notes,
// Conclusions, and Outline panels. Called once on app load.
// ════════════════════════════════════════════════════════
var _qFN=null,_qConcl=null,_qOutline=null;
var _qFNDirty=false,_qConclDirty=false,_qOutlineDirty=false; // Dirty flags: true when user has edited since last populate/sync
/** Sets the Field Notes dirty flag. @param {boolean} v */
function setQFNDirty(v){_qFNDirty=v;}
/** Sets the Conclusions dirty flag. @param {boolean} v */
function setQConclDirty(v){_qConclDirty=v;}
/** Sets the Outline dirty flag. @param {boolean} v */
function setQOutlineDirty(v){_qOutlineDirty=v;}
/** Quill toolbar config shared by all three editors (classic horizontal toolbar at the top of the editor, all screen sizes). */
var _qlToolbar=[
  ['bold','italic','underline','strike'],
  [{'header':[1,2,3,false]}],
  [{'list':'ordered'},{'list':'bullet'}],
  [{'indent':'-1'},{'indent':'+1'}],
  ['blockquote'],
  ['clean']
];
/** Largest data-URL image (base64 characters) a note may hold, about 150 KB (v4.54.0). */
var NOTE_IMG_MAX_CHARS=200000;
/** Longest side, in px, a note image is shrunk to (v4.54.0). */
var NOTE_IMG_MAX_SIDE=1000;
/**
 * Shrinks a pasted data-URL image to fit the note size limits (v4.54.0).
 * Re-draws on a white canvas as JPEG, trying smaller sizes and lower quality until it fits.
 * @param {string} src - data:image/... URL.
 * @returns {Promise<string|null>} The image to keep (the original if already small), or null if it cannot be made small enough.
 */
function _shrinkNoteImage(src){
  return new Promise(function(resolve){
    var img=new Image();
    img.onload=function(){
      try{
        if(src.length<=NOTE_IMG_MAX_CHARS&&Math.max(img.naturalWidth,img.naturalHeight)<=NOTE_IMG_MAX_SIDE){resolve(src);return;}
        var tries=[[NOTE_IMG_MAX_SIDE,0.7],[800,0.6],[600,0.5],[400,0.45]];
        for(var i=0;i<tries.length;i++){
          var sz=imgFitSize(img.naturalWidth,img.naturalHeight,tries[i][0]);
          var c=document.createElement('canvas');c.width=sz.w;c.height=sz.h;
          var cx=c.getContext('2d');cx.fillStyle='#fff';cx.fillRect(0,0,sz.w,sz.h);cx.drawImage(img,0,0,sz.w,sz.h);
          var out=c.toDataURL('image/jpeg',tries[i][1]);
          if(out.length<=NOTE_IMG_MAX_CHARS){resolve(out);return;}
        }
        resolve(null);
      }catch(err){logError('Note image shrink',err);resolve(src.length<=NOTE_IMG_MAX_CHARS?src:null);}
    };
    img.onerror=function(){resolve(src.length<=NOTE_IMG_MAX_CHARS?src:null);};
    img.src=src;
  });
}
/**
 * Keeps pasted/dropped images small in one Quill editor (v4.54.0). Only reacts to the user's own edits
 * (not to loading a saved note), shrinks each new data-URL image, and swaps it in as an undoable change.
 * If an image cannot be made small enough it is removed with a toast. Remote (http/https) images are left alone.
 * @param {Quill} q - The editor to guard.
 */
function _guardNoteImages(q){
  q.on('text-change',function(delta,oldDelta,source){
    if(source!=='user')return;
    ((delta&&delta.ops)||[]).forEach(function(op){
      var src=op.insert&&typeof op.insert==='object'?op.insert.image:null;
      if(typeof src!=='string'||src.indexOf('data:image/')!==0)return;
      _shrinkNoteImage(src).then(function(out){
        if(out===src)return;
        var pos=0,idx=-1;
        (q.getContents().ops||[]).some(function(o){
          if(typeof o.insert==='string'){pos+=o.insert.length;return false;}
          if(o.insert&&o.insert.image===src){idx=pos;return true;}
          pos+=1;return false;
        });
        if(idx<0)return;
        if(out===null){q.deleteText(idx,1,'api');toast('That image is too large for a note. Add it as a Resource instead.');return;}
        var Delta=Quill.import('delta');
        q.updateContents(new Delta().retain(idx).delete(1).insert({image:out}),'api');
      }).catch(function(err){logError('Note image guard',err);});
    });
  });
}
/**
 * Initializes all three Quill rich-text editors: Study Notes, Conclusions, and Outline.
 * No-ops if the Quill library has not loaded. Attaches a text-change listener on the
 * Study Notes editor to update the word count display on each keystroke.
 * All three use the classic horizontal Quill toolbar (_qlToolbar) at every screen size;
 * the old mobile floating rail was removed in v4.54.0.
 */
function initEditors(){
  if(typeof Quill==='undefined')return;
  _qFN=new Quill('#f-notes-editor',{theme:'snow',placeholder:'What stands out in this passage?\nQuestions that arise...\nKey words, phrases, patterns...\nPersonal reflections...',modules:{toolbar:_qlToolbar}});
  _qFN.on('text-change',function(){updateWordCount();if(!_qFNDirty)trackEvent({field:'notes'});_qFNDirty=true;});
  _qConcl=new Quill('#d-conclusions-editor',{theme:'snow',placeholder:'This space belongs entirely to you.\n\nRecord your own theological conclusions, personal insights, and application.',modules:{toolbar:_qlToolbar}});
  _qConcl.on('text-change',function(){if(!_qConclDirty)trackEvent({field:'conclusions'});_qConclDirty=true;});
  _qOutline=new Quill('#d-outline-editor',{theme:'snow',placeholder:'Write out the structural outline of this passage or book.\n\ne.g.\nI. Main Point (v.1-4)\n   A. Sub-point\nII. Main Point (v.5-8)',modules:{toolbar:_qlToolbar}});
  _qOutline.on('text-change',function(){if(!_qOutlineDirty)trackEvent({field:'outline'});_qOutlineDirty=true;});
  _guardNoteImages(_qFN);_guardNoteImages(_qConcl);_guardNoteImages(_qOutline);
}

// ════════════════════════════════════════════════════════

// SECTION 06 — NAVIGATION
// Tab and panel navigation. navTo() is the single entry point for moving
// between Library, Field Notes, and Study Tools. Handles new study flow.
// ════════════════════════════════════════════════════════

/**
 * Navigates to a top-level app screen by id.
 * Cancels active TTS, syncs the current study, swaps .on classes on screens and
 * nav buttons, then calls the render function appropriate for the target screen.
 * @param {string} id - Screen id: 'library' | 'read' | 'study' | 'stats' | 'settings'.
 */
// ── Unified Pilgrim Guide FAB (spec-pilgrim-assistant-v2.md, Sep 7 2026) ──────
// Library tab: FAB opens a small menu (New Study / Pilgrim Guide).
// Every other tab: FAB launches Pilgrim Guide directly, no menu.
var _currentScreen='library';
/** Tap on the floating button: on the Library screen it opens the quick menu, anywhere else it opens Pilgrim Guide. */
function fabTap(){
  if(_currentScreen==='library'){toggleFabMenu();}
  else{openPilgrimGuide();}
}
/** Opens the floating button's quick menu, or closes it if it is already open. */
function toggleFabMenu(){
  var m=document.getElementById('fab-menu');
  if(!m)return;
  if(m.classList.contains('on')){closeFabMenu();}else{m.classList.add('on');}
}
/** Closes the floating button's quick menu. */
function closeFabMenu(){
  var m=document.getElementById('fab-menu');
  if(m)m.classList.remove('on');
}
/** Quick menu action: closes the menu and starts a new study. */
function fabMenuNewStudy(){
  closeFabMenu();
  newStudy();
}
/** Quick menu action: closes the menu and opens Pilgrim Guide. */
function fabMenuPilgrimGuide(){
  closeFabMenu();
  openPilgrimGuide();
}
// ── PILGRIM GUIDE — App Help + Scripture Finder (App Help added Sep 7 2026,
// Scripture Finder added Sep 7/8 2026) ──────────────────────────────────────
// One assistant, no manual mode switcher — a single reference doc (fetched
// fresh from GitHub, not bundled/cached beyond the browser's own HTTP cache)
// does double duty as (a) the answer key for "how do I..." questions and
// (b) the intent-triage signal the model uses to recognize a Scripture Finder
// or Word Study question when it sees one. Every reply is a JSON envelope
// (see reference doc v3, "Response format") — {mode, reply, candidates} —
// which is what lets Scripture Finder candidates get verified against real
// fetched text (getESV/getBibleAPI, same pipeline as Notes/Read) before the
// user ever sees them. Word Study isn't wired up yet — the build-status note
// appended below tells the model to say so rather than guess, a hard rule
// regardless of build phase.
// The chat is kept on this device only (v4.53.0): the last PG_CHAT_MAX_MSGS messages are
// saved under the per-user key SK_PGCHAT after each completed turn (see _pgSaveChat /
// _pgLoadChat). It is never sent anywhere new, is not in backups or the safety copy,
// and Clear All Data removes it. Server-side usage tracking already covers the AI call
// generically via X-Tool-Name, same as every other AI Study Tool.
var _pgMessages=[]; // {role, content, display?, type?, results?, sourceQuery?, altLoading?, altLoaded?, picks?, word?, scope?, sn?, book?}
var _pgReferenceDoc=null;
var _pgLoading=false;
var PG_REFERENCE_URL='https://raw.githubusercontent.com/arche-epos/arche-suite/main/docs/pilgrim-guide-app-help-reference.md';
var _pgShownRefs=[];        // normalized (lower/trimmed) refs already verified+shown this session.
                             // Exclusion is applied ONLY on a Deeper Dive turn (see _pgVerifyCandidates'
                             // excludeShown param) — an ordinary typed message is never suppressed just
                             // because its reference was shown earlier in the conversation (real bug,
                             // found live Sep 21 2026: user asked to see 1 John 5:21 again after Deeper
                             // Dive had already shown it; got a false "didn't check out" error because
                             // this exclusion used to apply unconditionally on every turn).
var _pgShownRefsDisplay=[]; // same refs, original casing — used as the exclusion hint sent back to the model
var PG_CHAT_MAX_MSGS=30;    // most recent messages kept on this device
var PG_CHAT_MAX_CHARS=40000; // hard size cap for the saved chat; oldest messages are dropped first so it can never crowd out study saves
var _pgChatLoadedFor=null;  // ACTIVE_USER the in-memory chat was loaded for (a user switch reloads the page anyway)
var PG_ALT_TRANS=['kjv','nasb','niv','esv']; // preference order for "Search All Translations"; current default is filtered out at use time

/**
 * Fetches the Pilgrim Guide reference doc once per page load and caches it
 * in memory. Public repo, permissive CORS — no proxy/auth needed. Falls back
 * to a short inline note (rather than throwing) so a fetch failure degrades
 * to "I'm not sure" instead of breaking the chat.
 */
async function _pgFetchReference(){
  if(_pgReferenceDoc)return _pgReferenceDoc;
  try{
    var r=await fetch(PG_REFERENCE_URL);
    if(!r.ok)throw new Error('HTTP '+r.status);
    _pgReferenceDoc=await r.text();
  }catch(e){
    logError('Pilgrim Guide: reference fetch',e);
    _pgReferenceDoc='(Reference doc unavailable right now. Reply with mode "out_of_scope" and tell the user you\'re having trouble accessing app help information and to try again shortly — do not guess at app features or scripture.)';
  }
  return _pgReferenceDoc;
}

/**
 * Saves the most recent Guide messages to this user's own key. Best effort and
 * never throws: if the write fails (storage full) the saved chat is removed to
 * free its space and the chat simply stays in memory for this session. Trims
 * oldest-first to PG_CHAT_MAX_MSGS and PG_CHAT_MAX_CHARS, always starting on a
 * user message so the history sent to the model stays well-formed.
 */
function _pgSaveChat(){
  try{
    var msgs=_pgMessages.slice(-PG_CHAT_MAX_MSGS).map(function(m){
      var c={};for(var k in m){if(k!=='altLoading'&&k!=='extra'&&k!=='shown')c[k]=m[k];}
      return c;
    });
    while(msgs.length&&msgs[0].role!=='user')msgs.shift();
    var json=JSON.stringify(msgs);
    while(json.length>PG_CHAT_MAX_CHARS&&msgs.length>2){
      msgs.shift();
      while(msgs.length&&msgs[0].role!=='user')msgs.shift();
      json=JSON.stringify(msgs);
    }
    if(!msgs.length||json.length>PG_CHAT_MAX_CHARS){localStorage.removeItem(SK_PGCHAT);return;}
    localStorage.setItem(SK_PGCHAT,json);
  }catch(e){
    try{localStorage.removeItem(SK_PGCHAT);}catch(e2){}
  }
}

/**
 * Restores this user's saved Guide chat once per page load. Anything unreadable
 * or malformed is dropped (and the bad key removed), never thrown, so a damaged
 * chat can never stop the Guide or the app from opening. Also rebuilds the
 * "already shown" reference lists from restored result cards so More keeps
 * skipping them after a reload.
 */
function _pgLoadChat(){
  if(_pgChatLoadedFor===ACTIVE_USER)return;
  _pgChatLoadedFor=ACTIVE_USER;
  try{
    var raw=localStorage.getItem(SK_PGCHAT);
    if(!raw)return;
    var arr=JSON.parse(raw);
    if(!Array.isArray(arr))throw new Error('saved chat is not a list');
    var ok=[];
    arr.forEach(function(m){
      if(!m||(m.role!=='user'&&m.role!=='assistant')||typeof m.content!=='string')return;
      if(m.type==='scripture-results'){
        if(!Array.isArray(m.results))return;
        var good=m.results.every(function(r){return r&&typeof r.ref==='string'&&typeof r.trans==='string'&&typeof r.text==='string';});
        if(!good)return;
        m.results.forEach(function(r){if(!Array.isArray(r.alt))r.alt=[];});
        m.altLoading=false;
      }
      // v4.72.0: a damaged word-count message keeps its text and only loses its buttons
      if((m.type==='word-pick'&&!_pgValidPick(m))||(m.type==='word-count'&&!(_pgValidSn(m.sn)&&typeof m.book==='string')))delete m.type;
      ok.push(m);
    });
    _pgMessages=ok;
    _pgShownRefs=[];_pgShownRefsDisplay=[];
    ok.forEach(function(m){
      if(m.type!=='scripture-results')return;
      m.results.forEach(function(r){
        var ref=String(r.ref).trim();
        _pgShownRefs.push(ref.toLowerCase().replace(/\s+/g,' '));
        _pgShownRefsDisplay.push(ref);
      });
    });
  }catch(e){
    _pgMessages=[];_pgShownRefs=[];_pgShownRefsDisplay=[];
    try{localStorage.removeItem(SK_PGCHAT);}catch(e2){}
  }
}

/** Opens Pilgrim Guide: loads the saved chat, shows its messages and focuses the input. */
function openPilgrimGuide(){
  _pgLoadChat();
  document.getElementById('pilgrim-guide-overlay').classList.add('on');
  _pgRenderMessages();
  setTimeout(function(){
    var inp=document.getElementById('pg-input');
    if(inp)inp.focus();
  },150);
}

/** Closes the Pilgrim Guide overlay. */
function closePilgrimGuide(){
  closeOverlay('pilgrim-guide-overlay');
}

/** Redraws the Pilgrim Guide chat: the intro text when empty, otherwise every message (including word-count and word-pick replies). */
function _pgRenderMessages(){
  var el=document.getElementById('pg-messages');
  if(!el)return;
  if(!_pgMessages.length){
    el.innerHTML='<div style="color:var(--txt4);font-size:13px;font-style:italic;text-align:center;padding:24px 10px">Ask how to do something in the app, or ask about finding a passage of scripture.</div>';
    return;
  }
  el.innerHTML=_pgMessages.map(function(m,i){
    if(m.role==='user')return '<div class="pg-msg user">'+escHtml(m.display||m.content)+'</div>';
    if(m.type==='scripture-results')return _pgRenderResultsMsg(m,i);
    if(m.type==='word-pick'||m.type==='word-count')return _pgRenderCountMsg(m,i);
    return '<div class="pg-msg assistant">'+mdToHtml(m.content)+'</div>';
  }).join('');
  el.scrollTop=el.scrollHeight;
}

// ── Word counts (v4.72.0) ───────────────────────────────────────────────────
// "How many times does euthys show up in Mark?" is answered from the same data as Look Up Word's Times Used box.
// The app writes the whole answer. The AI is only asked to pull the word and place out of unusual phrasings.
var PG_MAX_PICKS=8;   // words listed (and saved) at first
var PG_MORE_PICKS=15; // v4.72.1: added by each Show more tap; never saved
/** The saved words plus any revealed by Show more since the app was opened. */
function _pgPicks(m){return m.picks.concat((m.extra||[]).slice(0,m.shown||0));}
/** True for a well-formed Strong's number (G or H followed by digits). */
function _pgValidSn(sn){return typeof sn==='string'&&/^[GH]\d+$/.test(sn);}
/** True when a saved word-pick message has the shape the app expects (scope, picks list, Strong's numbers and words), so bad saved data is never drawn. */
function _pgValidPick(m){
  var s=m.scope;
  return !!s&&typeof s.book==='string'&&typeof s.c1==='number'&&typeof s.c2==='number'&&Array.isArray(m.picks)
    &&m.picks.every(function(p){return p&&_pgValidSn(p.sn)&&typeof p.w==='string';});
}
/** Builds the HTML for one assistant message; for a word-pick message it adds a button for each candidate word. */
function _pgRenderCountMsg(m,i){
  var h='<div class="pg-msg assistant">'+mdToHtml(m.content);
  if(m.type==='word-pick'){
    var picks=_pgPicks(m);
    h+=picks.map(function(p,pi){
      return '<button class="btn btn-sec btn-sm pg-wc-pick" style="display:block;width:100%;text-align:left;margin-top:6px;min-height:44px" onclick="_pgPickWord('+i+','+pi+')">'
        +escHtml(p.w)+' <span style="color:var(--txt4);font-weight:400">'+escHtml(p.t||'')+' · '+escHtml(p.sn)+'</span>'
        +(p.d?'<span style="display:block;color:var(--txt3);font-weight:400">'+escHtml(p.d)+'</span>':'')+'</button>';
    }).join('');
    var left=typeof m.total==='number'&&typeof m.word==='string'?m.total-picks.length:0;
    if(left>0)h+='<button class="btn btn-ghost btn-sm pg-wc-more" style="display:block;width:100%;margin-top:6px;min-height:44px" onclick="_pgMoreWords('+i+')">Show more ('+left+' left)</button>';
  }else{
    h+='<button class="btn btn-sec btn-sm pg-wc-open" style="margin-top:8px" onclick="_pgOpenWordCount('+i+')">Open in Look Up Word</button>';
  }
  return h+'</div>';
}
/** Describes a counting scope in words: the whole Bible, a book, or a chapter or chapter range. */
function _pgScopeLabel(s){
  if(!s.book)return 'the whole Bible';
  if(!s.c1)return s.book;
  return s.book+(s.c1===s.c2?' '+s.c1:' '+s.c1+'–'+s.c2);
}
/** Formats a count as "N times, in M verses" with the right singular and plural. */
function _pgTimes(n,verses){return n+' time'+(n===1?'':'s')+(n?', in '+verses+' verse'+(verses===1?'':'s'):'');}
/** Builds the answer for one Strong's number. Never throws: a data failure gives an honest message and no number. */
async function _pgCountMessage(sn,scope){
  try{
    var r=await wordCountFor(sn,scope);
    var name='**'+r.word+'** ('+(r.translit?r.translit+', ':'')+sn+')';
    var whole='In the whole Bible: '+_pgTimes(r.total,r.totalVerses)+'.';
    var lines=[];
    if(!scope.book){
      lines.push(name+' is used '+_pgTimes(r.total,r.totalVerses)+' in the whole Bible.');
      if(r.top.length>1)lines.push('Most in: '+r.top.slice(0,5).map(function(t){return t[0]+' ('+t[1]+')';}).join(', ')+'.');
    }else if(scope.c1&&(scope.c1>scope.c2||scope.c1<1||scope.c2>r.chapters)){
      lines.push(scope.book+' has '+r.chapters+' chapter'+(r.chapters===1?'':'s')+', so I can’t count '+_pgScopeLabel(scope)+'. '+name+':');
      lines.push(whole);
    }else{
      if(scope.verses)lines.push('I can’t count verse ranges, so this is for the full chapter'+(scope.c1===scope.c2?'':'s')+'.');
      lines.push(name+' is used '+_pgTimes(r.n,r.verses)+' in '+_pgScopeLabel(scope)+'.');
      lines.push(whole);
    }
    lines.push('This counts the original-language word, not an English word.');
    return {role:'assistant',type:'word-count',content:lines.join('\n\n'),sn:sn,book:scope.book};
  }catch(e){
    logError('Pilgrim Guide: word count',e);
    return {role:'assistant',content:'I couldn’t load the word data, so I can’t give a count. Check your connection, or download **Word study data** in Settings > Offline Downloads, then ask again.'};
  }
}
/** Converts a word sense into the short {sn, w, t, d} record saved in a pick list. */
function _pgPickOf(s){return {sn:s.strongsNumber,w:s.originalWord,t:s.transliteration,d:s.differentiator};}
/** The answer, or a pick list, for a typed word. null when the word matches nothing. */
async function _pgWordReply(word,scope){
  var found=await wordCountSenses(word);
  var senses=found.senses;
  if(!senses.length)return null;
  if(!found.english&&senses.length===1)return _pgCountMessage(senses[0].strongsNumber,scope);
  var picks=senses.slice(0,PG_MAX_PICKS).map(_pgPickOf);
  var intro=found.english
    ?'I count Greek and Hebrew words, not English words. Which word behind “'+word+'” do you mean?'
    :'“'+word+'” matches more than one word. Which one do you mean?';
  if(senses.length>picks.length)intro+=' ('+senses.length+' words match.)';
  return {role:'assistant',type:'word-pick',content:intro,word:word,scope:scope,picks:picks,total:senses.length};
}
/** Adds the user's question and the assistant's reply to the chat, saves the chat and redraws it. */
function _pgAddTurn(text,reply){
  _pgMessages.push({role:'user',content:text,display:text});
  _pgMessages.push(reply);
  _pgSaveChat();
  _pgRenderMessages();
}
/** Answers a commonly phrased count question without the AI. False = not one; send it to the AI as usual. */
async function _pgTryWordCount(text){
  var q=wordCountParse(text);
  if(!q||_pgLoading)return false;
  _pgLoading=true;
  var reply=null;
  try{reply=await _pgWordReply(q.word,q.scope);}
  catch(e){logError('Pilgrim Guide: word match',e);}
  finally{_pgLoading=false;}
  if(!reply)return false;
  _pgAddTurn(text,reply);
  return true;
}
/**
 * The AI's word_count envelope: only its word and scope are read. The word must be one the reader actually typed, so the
 * AI cannot swap in its own Greek or Hebrew word.
 */
async function _pgReplyFromEnvelope(env){
  // Lower-cases text and collapses whitespace so words can be compared loosely.
  var norm=function(s){return String(s||'').toLowerCase().replace(/\s+/g,' ').trim();};
  var word=String(env.word||'').trim();
  var typed=_pgMessages.some(function(m){return m.role==='user'&&norm(m.display||m.content).indexOf(norm(word))>=0;});
  var ask={role:'assistant',content:'Tell me the word and where to count, for example: “How many times does agape show up in John?”'};
  if(!word||!typed)return ask;
  var scope=wordCountScope(env.scope||'');
  if(!scope)return {role:'assistant',content:'I can count a word in the whole Bible, one book, or chapters within one book. Try one of those.'};
  try{
    return (await _pgWordReply(word,scope))||{role:'assistant',content:'I couldn’t match “'+word+'” to a Greek or Hebrew word. Try another spelling or a Strong’s number in **Look Up Word**.'};
  }catch(e){
    logError('Pilgrim Guide: word match',e);
    return {role:'assistant',content:'I couldn’t load the word data, so I can’t give a count. Try again in a moment.'};
  }
}
/** Handles a tap on one candidate in a word-pick message: counts that word in the scope and adds the answer to the chat. */
async function _pgPickWord(i,pi){
  var m=_pgMessages[i];
  if(_pgLoading||!m||m.type!=='word-pick'||!_pgPicks(m)[pi])return;
  _pgLoading=true;
  var p=_pgPicks(m)[pi];
  try{
    var reply=await _pgCountMessage(p.sn,m.scope);
    _pgAddTurn('Count '+p.w+' ('+p.sn+') in '+_pgScopeLabel(m.scope),reply);
  }finally{_pgLoading=false;}
}
/** Reveals the next words. The full list is not saved, so it is rebuilt from the typed word on the first tap. */
async function _pgMoreWords(i){
  var m=_pgMessages[i];
  if(_pgLoading||!m||m.type!=='word-pick')return;
  _pgLoading=true;
  try{
    if(!m.extra){
      var have=m.picks.map(function(p){return p.sn;});
      var rest=(await wordCountSenses(m.word)).senses.filter(function(s){return have.indexOf(s.strongsNumber)<0;}).map(_pgPickOf);
      if(!rest.length)throw new Error('no further words');
      m.extra=rest;
    }
    m.shown=(m.shown||0)+PG_MORE_PICKS;
    // keep the reader's place instead of jumping to the bottom of the chat
    var el=document.getElementById('pg-messages'),top=el?el.scrollTop:0;
    _pgRenderMessages();
    if(el)el.scrollTop=top;
  }catch(e){
    logError('Pilgrim Guide: more words',e);
    toast('Could not load more words. Check your connection and try again.');
  }finally{_pgLoading=false;}
}
/** Closes Pilgrim Guide and opens Look Up Word on the counted word's results, for the same book. */
function _pgOpenWordCount(i){
  var m=_pgMessages[i];
  if(!m||m.type!=='word-count')return;
  closePilgrimGuide();
  openLexiconForCount(m.sn,m.book);
}

/**
 * Renders one Scripture Finder results bubble: a tappable card per verified
 * reference (real fetched text, never AI-recalled text) plus More
 * and Search All Translations actions. Tapping a card opens a small inline
 * action menu (Open in Read / Start a Study) rather than acting immediately —
 * see _pgToggleResultMenu. "Start a Study" uses the result's already-fetched
 * text directly (_pgStartStudyFromResult), no detour through the Read tab.
 */
function _pgRenderResultsMsg(m,i){
  var cards=m.results.map(function(r,ri){
    var altHtml=(r.alt&&r.alt.length)?'<div class="pg-scr-alt">'+r.alt.map(function(a){
      return '<div><b>'+a.trans.toUpperCase()+':</b> '+escHtml(a.text.slice(0,180))+(a.text.length>180?'\u2026':'')+'</div>';
    }).join('')+'</div>':'';
    return '<div class="pg-scr-card" onclick="_pgToggleResultMenu('+i+','+ri+')">'+
      '<div class="pg-scr-ref">'+escHtml(r.ref)+' <span style="color:var(--txt4);font-weight:400;font-size:11px">'+escHtml(r.trans.toUpperCase())+'</span></div>'+
      '<div class="pg-scr-snippet">'+escHtml(r.text)+'</div>'+
      altHtml+
      '<div class="pg-scr-menu" id="pg-scr-menu-'+i+'-'+ri+'">'+
        '<button class="btn btn-sec btn-sm" data-ref="'+escHtml(r.ref)+'" data-trans="'+escHtml(r.trans)+'" onclick="event.stopPropagation();_pgOpenInRead(this.dataset.ref,this.dataset.trans)">Open in Read</button>'+
        '<button class="btn btn-sec btn-sm" onclick="event.stopPropagation();_pgStartStudyFromResult('+i+','+ri+')">Start a Study</button>'+
      '</div>'+
    '</div>';
  }).join('');
  var altBtn=m.altLoading?'<button class="btn btn-sec btn-sm" disabled>Searching\u2026</button>':
    (m.altLoaded?'':'<button class="btn btn-sec btn-sm" onclick="_pgSearchAllTranslations('+i+')">Search All Translations</button>');
  return '<div class="pg-msg scripture-results">'+cards+
    '<div class="pg-scr-actions">'+
      '<button class="btn btn-sec btn-sm" onclick="_pgDeeperDive('+i+')">More</button>'+
      altBtn+
    '</div></div>';
}

/**
 * Parses a single-chapter reference into {book, chapter, vStart, vEnd} for
 * overlap comparison. Handles "Book C", "Book C:V", "Book C:V-V" — a
 * cross-chapter range like "Genesis 6:5-7:24" won't match and returns null,
 * which _pgVerifyCandidates treats as "unknown, don't collapse" rather than
 * risk a wrong collapse.
 */
function _pgParseRefRange(ref){
  var m=String(ref).trim().match(/^(.+?)\s+(\d+)(?::(\d+)(?:-(\d+))?)?$/);
  if(!m)return null;
  var vStart=m[3]?parseInt(m[3],10):1;
  var vEnd=m[4]?parseInt(m[4],10):(m[3]?vStart:9999);
  return {book:m[1].trim().toLowerCase(),chapter:parseInt(m[2],10),vStart:vStart,vEnd:vEnd};
}
/** True when two verse ranges are in the same book and chapter and share at least one verse. */
function _pgRangesOverlap(a,b){
  if(!a||!b||a.book!==b.book||a.chapter!==b.chapter)return false;
  return a.vStart<=b.vEnd&&b.vStart<=a.vEnd;
}

/**
 * Verifies AI-proposed candidate references against real fetched text before
 * any of them can be shown — the hard rule for Scripture Finder (never show
 * unverified/AI-recalled scripture). Fetches in the user's current default
 * translation (sett.defaultTrans), collapses within-batch duplicates, stops
 * once 10 verified, and silently drops candidates that fail to fetch —
 * that's the safeguard doing its job, not an error.
 *
 * @param {Array} candidates
 * @param {boolean} [excludeShown] - Only true for a Deeper Dive turn. When true,
 *   a candidate already in _pgShownRefs (shown earlier THIS conversation) is
 *   skipped, since "show me more" means "don't repeat what I've already seen."
 *   An ordinary typed message never sets this — if the user names or re-asks
 *   about a reference they saw earlier, that's deliberate and must still be
 *   verified and shown, not silently dropped (real bug, found live Sep 21
 *   2026 — see _pgShownRefs comment above for the exact repro).
 *
 * Also collapses nested/overlapping candidates within the same batch (found
 * live Sep 8 2026: the model proposed "Luke 15:11-32", "Luke 15:11-26", and
 * "Luke 15:27-32" as three separate candidates for one prodigal-son query —
 * all the same passage, sliced three ways). Order is best-fit-first per the
 * reference doc, so the first candidate covering a verse range wins and any
 * later one that overlaps it is skipped as redundant, without spending a
 * fetch call on it.
 *
 * @returns {{results:Object[], attempted:string[], allAlreadyShown:boolean}}
 *   allAlreadyShown is true only when excludeShown suppressed every single
 *   candidate before any fetch was even attempted — lets the caller show an
 *   honest "you already saw that" message instead of the generic
 *   verification-failure one.
 */
async function _pgVerifyCandidates(candidates,excludeShown){
  var trans=sett.defaultTrans||'esv';
  var seen={};
  var results=[];
  var acceptedRanges=[];
  var attempted=[];
  var newAttempts=0; // candidates that got past dedupe and were actually fetch-attempted
  for(var i=0;i<candidates.length&&results.length<10;i++){
    var c=candidates[i];
    var ref=typeof c==='string'?c:(c&&c.ref);
    if(!ref)continue;
    ref=String(ref).trim();
    var norm=ref.toLowerCase().replace(/\s+/g,' ');
    attempted.push(ref);
    if(seen[norm])continue;
    if(excludeShown&&_pgShownRefs.indexOf(norm)>=0)continue;
    seen[norm]=true;
    newAttempts++;
    var range=_pgParseRefRange(ref);
    if(range){
      var overlaps=false;
      for(var k=0;k<acceptedRanges.length;k++){
        if(_pgRangesOverlap(range,acceptedRanges[k])){overlaps=true;break;}
      }
      if(overlaps)continue;
    }
    try{
      var text=trans==='esv'?await getESV(ref):await getBibleAPI(ref,trans);
      if(!text)continue;
      results.push({ref:ref,trans:trans,text:text,alt:[]});
      if(range)acceptedRanges.push(range);
      _pgShownRefs.push(norm);
      _pgShownRefsDisplay.push(ref);
    }catch(e){/* verification failure — skip silently, never show unverified scripture */}
  }
  return {results:results,attempted:attempted,allAlreadyShown:results.length===0&&attempted.length>0&&newAttempts===0};
}

/**
 * Fetches the same verified references in 1-2 additional translations
 * (beyond the default they were first shown in) so the user can compare
 * wording — useful for partial-verse recall where the remembered phrasing
 * may match one translation but not another. Purely client-side re-fetch,
 * no AI call.
 */
async function _pgSearchAllTranslations(idx){
  var m=_pgMessages[idx];
  if(!m||m.type!=='scripture-results'||m.altLoaded||m.altLoading)return;
  m.altLoading=true;_pgRenderMessages();
  var current=(m.results[0]&&m.results[0].trans)||sett.defaultTrans||'esv';
  var alts=PG_ALT_TRANS.filter(function(t){return t!==current;}).slice(0,2);
  for(var i=0;i<m.results.length;i++){
    var r=m.results[i];
    for(var j=0;j<alts.length;j++){
      var t=alts[j];
      try{
        var text=t==='esv'?await getESV(r.ref):await getBibleAPI(r.ref,t);
        if(text)r.alt.push({trans:t,text:text});
      }catch(e){/* skip that translation for this ref */}
    }
  }
  m.altLoading=false;m.altLoaded=true;_pgSaveChat();_pgRenderMessages();
}

/**
 * Opens a verified reference in the Read tab (translation matched to how it
 * was verified) and closes the Pilgrim Guide overlay so the passage is
 * immediately visible. The Read tab's existing "Start a Study from this
 * Passage" button (shown once text loads) covers turning it into a study.
 */
function _pgOpenInRead(ref,trans){
  closePilgrimGuide();
  navTo('read');
  var refInput=document.getElementById('read-ref');
  var transSel=document.getElementById('read-trans');
  if(refInput)refInput.value=ref;
  if(transSel&&trans)transSel.value=trans;
  fetchReadChapter();
}
/**
 * Toggles the inline action menu (Open in Read / Start a Study) on one
 * Scripture Finder result card. Closes any other open menu first so only one
 * is ever visible — same on/off toggle pattern as .fab-menu. A one-shot
 * document click listener closes it on any tap outside (menu buttons call
 * stopPropagation so picking an action doesn't also retrigger this toggle).
 * @param {number} msgIdx - Index into _pgMessages.
 * @param {number} resultIdx - Index into that message's results array.
 */
function _pgToggleResultMenu(msgIdx,resultIdx){
  var menu=document.getElementById('pg-scr-menu-'+msgIdx+'-'+resultIdx);
  if(!menu)return;
  var opening=!menu.classList.contains('on');
  _pgCloseResultMenus();
  if(opening){
    menu.classList.add('on');
    setTimeout(function(){document.addEventListener('click',_pgCloseResultMenus,{once:true});},0);
  }
}
/**
 * Closes any open Scripture Finder result-card action menu. Used both as a
 * direct call and as the one-shot outside-click listener from
 * _pgToggleResultMenu (extra {} event arg is harmless/ignored there).
 */
function _pgCloseResultMenus(){
  document.querySelectorAll('.pg-scr-menu.on').forEach(function(el){el.classList.remove('on');});
}
/**
 * Starts a new study directly from a verified Scripture Finder result, using
 * the result's already-fetched {ref, trans, text} — no re-fetch, no detour
 * through the Read tab. Same handoff shape/consumer as startStudyFromReading().
 * @param {number} msgIdx - Index into _pgMessages.
 * @param {number} resultIdx - Index into that message's results array.
 */
function _pgStartStudyFromResult(msgIdx,resultIdx){
  var msg=_pgMessages[msgIdx];
  if(!msg||msg.type!=='scripture-results')return;
  var r=msg.results[resultIdx];
  if(!r)return;
  closePilgrimGuide();
  _readHandoff={reference:r.ref,translation:r.trans,scriptureText:r.text,type:'primary'};
  newStudy();
}

/**
 * Requests a fresh batch of candidates for the same original question,
 * telling the model which references were already shown. The client-side
 * de-dupe in _pgVerifyCandidates (_pgShownRefs) is the real safeguard against
 * repeats — this exclusion list is just a hint so the model doesn't waste
 * candidate slots proposing them again.
 */
function _pgDeeperDive(idx){
  var msg=_pgMessages[idx];
  if(!msg||msg.type!=='scripture-results')return;
  var api='Show me more scripture matches for: "'+msg.sourceQuery+'". Do not repeat these references: '+_pgShownRefsDisplay.join('; ')+'.';
  _pgRunTurn(api,'Show me more',msg.sourceQuery,true); // excludeShown: true — this IS "don't repeat" intent
}

/**
 * Tries to parse a model reply as the required JSON envelope
 * ({mode, reply, candidates}), stripping stray markdown fences defensively.
 * Falls back to treating the raw text as an app_help reply if parsing fails
 * or the shape is missing "mode" — degrades to plain prose rather than
 * breaking the chat.
 */
function _pgParseEnvelope(raw){
  var s=(raw||'').trim().replace(/^```json\s*/i,'').replace(/^```\s*/,'').replace(/```\s*$/,'');
  try{
    var obj=JSON.parse(s);
    if(obj&&typeof obj==='object'&&obj.mode)return obj;
  }catch(e){ /* not JSON: fall through to the plain-text reply below */ }
  return {mode:'app_help',reply:raw};
}

/**
 * Shared turn handler for both a typed message and a Deeper Dive request:
 * pushes the user turn, calls /groq with X-Tool-Name 'pilgrim_guide_help',
 * parses the JSON envelope, and for scripture_finder runs candidates through
 * verification before rendering. apiContent is what the model sees; display
 * is what renders in the chat bubble (they differ for Deeper Dive, where the
 * exclusion list is sent to the model but the user just sees "Show me more").
 * @param {boolean} [excludeShown] - Passed through to _pgVerifyCandidates.
 *   Only _pgDeeperDive sets this true; an ordinary typed turn never does.
 */
async function _pgRunTurn(apiContent,display,sourceQuery,excludeShown){
  if(_pgLoading)return;
  if(!online){toast('Pilgrim Guide requires internet');return;}
  _pgMessages.push({role:'user',content:apiContent,display:display});
  _pgRenderMessages();
  _pgLoading=true;
  var sendBtn=document.getElementById('pg-send-btn');
  if(sendBtn)sendBtn.disabled=true;
  var el=document.getElementById('pg-messages');
  var loadingRow=document.createElement('div');
  loadingRow.className='pg-msg loading';
  loadingRow.id='pg-loading-row';
  loadingRow.innerHTML='<div class="spin"></div>Thinking...';
  el.appendChild(loadingRow);
  el.scrollTop=el.scrollHeight;
  try{
    var refDoc=await _pgFetchReference();
    var sysContent=refDoc+'\n\n---\n**Word counts:** if the message asks how many times or how often a word '+
      'is used, reply with {"mode":"word_count","word":"<the word exactly as the user typed it, never translated>",'+
      '"scope":"<book, or book and chapters such as Mark 1-3, or empty for the whole Bible>"}. For a follow-up such '+
      'as "and in Luke?", reuse the word the user typed earlier. The app does the counting: never state a count yourself.'+
      '\n\n**Build status note:** Apart from counting, Word Study (what a word means) is not connected to '+
      'this chat yet. If this message\'s intent is Word Study per the triage rules above, '+
      'reply with mode "word_study" and a one-sentence reply saying lookups like this '+
      'aren\'t available yet \u2014 never attempt one or answer from memory.';
    var apiMessages=[{role:'system',content:sysContent}].concat(
      _pgMessages.map(function(m){return{role:m.role,content:m.content};})
    );
    // reasoning_effort:'low' — gpt-oss-120b is a reasoning model; its chain-of-thought
    // (reasoning_content) counts against max_tokens same as the visible reply. Found live
    // Sep 8 2026: a Scripture Finder request burned all 700 tokens on reasoning_content and
    // returned empty content (finish_reason:'length'). 'low' cuts reasoning verbosity;
    // max_tokens raised to 1200 as a buffer for the larger candidate-list JSON payload.
    var res=await fetch(WORKER_URL+'/groq',{
      method:'POST',
      headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown','X-Tool-Name':'pilgrim_guide_help'},
      body:JSON.stringify({model:'openai/gpt-oss-120b-Turbo',messages:apiMessages,max_tokens:1200,temperature:0.3,frequency_penalty:0.3,reasoning_effort:'low'})
    });
    if(!res.ok){var err=await res.json().catch(function(){return{};});throw new Error(err.error?err.error.message:'HTTP '+res.status);}
    var data=await res.json();
    var raw=data.choices&&data.choices[0]&&data.choices[0].message&&data.choices[0].message.content||'';
    var env=_pgParseEnvelope(raw);
    if(env.mode==='word_count'){
      _pgMessages.push(await _pgReplyFromEnvelope(env));
    }else if(env.mode==='scripture_finder'&&env.candidates&&env.candidates.length){
      var v=await _pgVerifyCandidates(env.candidates,excludeShown);
      if(v.results.length){
        _pgMessages.push({role:'assistant',type:'scripture-results',
          content:'Proposed candidates: '+v.attempted.join('; ')+'.',
          results:v.results,sourceQuery:sourceQuery||display,altLoading:false,altLoaded:false});
      }else if(excludeShown){
        _pgMessages.push({role:'assistant',content:'No further matches found for that search. Try rephrasing it, or ask about something different.'});
      }else if(v.allAlreadyShown){
        _pgMessages.push({role:'assistant',content:'That\u2019s already been shown earlier in this conversation \u2014 scroll up to see it, or ask about something else.'});
      }else{
        _pgMessages.push({role:'assistant',content:'None of those references checked out against the real text \u2014 try rephrasing, or give me a bit more to go on.'});
      }
    }else if(excludeShown){
      _pgMessages.push({role:'assistant',content:'No further matches found for that search. Try rephrasing it, or ask about something different.'});
    }else{
      _pgMessages.push({role:'assistant',content:env.reply||'No response received.'});
    }
  }catch(e){
    logError('Pilgrim Guide: send',e);
    _pgMessages.push({role:'assistant',content:groqErrMsg(e.message)});
  }finally{
    _pgSaveChat();
    _pgLoading=false;
    if(sendBtn)sendBtn.disabled=false;
    var lr=document.getElementById('pg-loading-row');
    if(lr)lr.remove();
    _pgRenderMessages();
  }
}

// ── Canned self-intro reply (added Sep 12 2026) ─────────────────────────────
// Generic "what can you do" / greeting messages don't match any Quick
// Reference entry and don't ask to locate scripture or a word, so the model
// was triaging them to out_of_scope instead of answering. Intercepted here,
// before the /groq call, for a fixed, reliable answer with zero API cost.
// Exact-match list, not exhaustive by design — anything else still goes to
// the model unchanged.
var PG_CANNED_TRIGGERS=['what can you do','what do you do','who are you','what is this','help','hi','hello','hey'];
var PG_CANNED_REPLY='I can help two ways — ask me how to do something in the app (like backing up your studies or changing your translation), or ask me to help track down a passage of scripture by topic or a partial quote you remember. Every reference I suggest gets checked against the real text before you see it — I never rely on my own memory of scripture.';
/**
 * Returns the canned self-intro reply if text matches a known greeting/
 * help-request phrasing (case-insensitive, trailing punctuation stripped),
 * else null.
 */
function _pgCannedReply(text){
  var norm=text.trim().toLowerCase().replace(/[?!.]+$/,'');
  return PG_CANNED_TRIGGERS.indexOf(norm)>=0 ? PG_CANNED_REPLY : null;
}

/**
 * Sends the current input as a user message. Thin wrapper around _pgRunTurn
 * where apiContent, display, and sourceQuery are all the same typed text.
 */
function pilgrimGuideSend(){
  var input=document.getElementById('pg-input');
  var text=(input.value||'').trim();
  if(!text)return;
  input.value='';
  var canned=_pgCannedReply(text);
  if(canned){
    _pgMessages.push({role:'user',content:text,display:text});
    _pgMessages.push({role:'assistant',content:canned});
    _pgSaveChat();
    _pgRenderMessages();
    return;
  }
  if(wordCountParse(text)){
    _pgTryWordCount(text).then(function(done){if(!done)_pgRunTurn(text,text,text);});
    return;
  }
  _pgRunTurn(text,text,text);
}

document.addEventListener('click',function(e){
  var w=document.querySelector('.fab-wrap');
  if(w && !w.contains(e.target))closeFabMenu();
});

/**
 * Blurs whatever field currently has focus, deferred by one tick (v4.34.31).
 * Calling blur() synchronously in the same tick as the rest of a tab switch's
 * DOM work (class toggles, populateField/populateDeep, etc.) was
 * suspected of racing Android Chrome's IME/keyboard state machine -- after the
 * v4.34.30 rebuild fixed the actual stuck-focus bug, on-device testing still
 * intermittently found a field's caret blinking with no keyboard after a fast
 * tab switch. Pushing the blur to a fresh macrotask via setTimeout(...,0) gives
 * the browser a chance to settle the previous field's keyboard state before
 * the next tap's focus event arrives, instead of both fighting for the same
 * tick. Used by navTo(), switchStudyTab(), and toggleOutline() -- NOT by the
 * guided-tour system's own blur() calls (tourRenderStep, the focusin safety
 * net), which need to stay synchronous for the tour's own timing.
 */
function _deferBlur(){
  // Captures the element to blur NOW, at scheduling time -- not inside the
  // timeout callback (v4.34.37 fix). The original version re-read
  // document.activeElement fresh when the callback fired, one tick later.
  // If the user tapped into a new field (e.g. Outline, right after
  // switchStudyTab('tools')) before that tick elapsed, the stale callback
  // would blur the NEW field instead of the old one it was meant for --
  // Outline would genuinely gain focus (its rail would show) and then get
  // yanked away a moment later, right as the keyboard would have appeared.
  // That's exactly why it looked like "the toolbar shows but no keyboard,
  // no cursor" specifically on Outline/Conclusions (which need an extra
  // switchStudyTab('tools') hop, the only path that schedules this) and
  // never on Notes (the tab you land on first, before any deferred blur is
  // ever pending).
  var el=document.activeElement;
  setTimeout(function(){
    if(el&&el.blur)el.blur();
  },0);
}
/** Switches to a screen (tab) by id: blurs any editor, ends a reading-plan session when leaving Read, stops speech, saves the open study, then shows the screen and highlights its tab. The Study tab with no study open starts a new study instead. */
function navTo(id){
  // Tabs are CSS show/hide, not real navigation, so a focused Quill editor
  // (or plain input) from the previous screen can stay logically focused
  // even though its tab is now hidden -- explicitly blur before switching,
  // so its selection-change fires (hiding its floating rail) and the next
  // tap on the new screen cleanly acquires focus instead of contending
  // with a stuck-focused field somewhere off-screen.
  _deferBlur();
  trackEvent({screen:id}); // usage tracking — screen visit, no content (spec-usage-tracking-admin-v2.md)
  if(id!=='read')rpEndSession(); // leaving the Read tab ends a Reading Plan playback session (v4.60.0)
  dismissTabHints();
  // v4.68.2: the Study tab with no study open has nowhere to save notes, and Bible Tools has no passage to use
  // ("Load a passage first" even with a passage showing). Offer the template picker instead of an empty Study screen.
  if(id==='study'&&!cur){newStudy();return;}
  // Cancel any active TTS before navigating — avoids audio continuing on new screen
  if(window.speechSynthesis)window.speechSynthesis.cancel();
  if(window.setTtsActive)window.setTtsActive(false);if(window.setTtsPaused)window.setTtsPaused(false);
  if(cur)saveStudy(true); // Persist + queue debounced Gist sync before leaving the current screen
  document.querySelectorAll('.scr').forEach(function(s){s.classList.remove('on');});
  document.querySelectorAll('.navbtn').forEach(function(b){b.classList.remove('on');});
  document.getElementById('scr-'+id).classList.add('on');
  document.getElementById('nav-'+id).classList.add('on');
  _currentScreen=id; closeFabMenu(); // FAB is unified (Pilgrim Guide spec v2) — always visible, no per-screen hide
  var _fabBtn=document.getElementById('main-fab'); // tooltip reflects what a tap actually does on this screen — menu (Library) vs. direct-to-Guide (everywhere else)
  if(_fabBtn)_fabBtn.title=(id==='library')?'New Study / Pilgrim Guide':'Pilgrim Guide';
  if(id==='library')renderLib();
  // Study tab always lands on the Notes sub-tab (v1 — "remember last sub-tab" deferred, spec v4)
  if(id==='study')switchStudyTab('notes');
  if(id==='stats')renderStats();
  if(id==='settings'){renderTagManager();renderChangelog();renderErrorLog();renderTransSpectrum();renderStorageMeter();renderOfflineSection();renderOfflineAppSetting();if(!localStorage.getItem(SK_TOUR_SETTINGS_SEEN)&&!window._skipSettingsTourOnce)setTimeout(function(){startTour('settings');},300);}
}
/**
 * Switches between the Study tab's Notes and Study Tools sub-panels.
 * @param {string} tab - 'notes' or 'tools'.
 */
function switchStudyTab(tab){
  // Same reasoning as navTo() -- Notes and Study Tools (Conclusions/Outline)
  // are CSS show/hide, not real navigation, so blur explicitly before
  // switching or a focused editor can stay stuck focused after its sub-tab
  // is hidden.
  _deferBlur();
  trackEvent({screen:'study.'+tab}); // usage tracking — sub-tab visit (spec-usage-tracking-admin-v2.md)
  var notesOn=tab==='notes';
  document.getElementById('scr-field').classList.toggle('on',notesOn);
  document.getElementById('scr-deep').classList.toggle('on',!notesOn);
  document.getElementById('study-tab-notes').classList.toggle('on',notesOn);
  document.getElementById('study-tab-tools').classList.toggle('on',!notesOn);
  if(notesOn){if(cur)populateField();}
  else{
    // Collapse the field notes flyout when entering Study Tools
    if(window.setFnotesOpen)window.setFnotesOpen(false);var fb=document.getElementById('fnotes-body');if(fb)fb.classList.remove('open');var fc=document.getElementById('fnotes-chev');if(fc)fc.style.transform=''; // Reset chevron to point-down (closed) state
    populateDeep();
  }
}
/**
 * Saves the current study and navigates to the Library screen.
 */
function saveAndGoLib(){saveStudy();navTo('library');}
/**
 * Navigates to the Study tab (Notes sub-tab, the default landing).
 */
function goField(){navTo('study');}

/**
 * Opens the template selection overlay after a 50ms delay.
 * The short delay allows any active overlay to finish closing before the new one opens.
 */
function newStudy(){setTimeout(function(){document.getElementById('tpl-overlay').classList.add('on');},50);}
/**
 * Creates a new study from the given template key and navigates to Field Notes.
 * Resets Outline and Conclusions editors to empty. Tracks the new study as opened.
 * @param {string} tplKey - Template key: 'blank' | 'sermon' | 'devotion' | 'smallgroup'.
 */
function createFromTemplate(tplKey){
  closeOverlay('tpl-overlay');
  var tpl=TEMPLATES[tplKey]||TEMPLATES.blank;
  // If "Start a Study from this Passage" was tapped on the Read tab, use that
  // exact reference/translation/scriptureText as refs[0] — no re-fetch.
  var refs;
  if(_readHandoff){refs=[Object.assign(makeRef('primary'),_readHandoff)];_readHandoff=null;}
  else{refs=[makeRef()];}
  setCur({id:'bsn_'+Date.now(),date:todayStr(),title:tpl.title||'',series:'',teacher:'',fieldNotes:tpl.fieldNotes||'',tags:(tpl.tags||[]).slice(),resources:[],refs:refs,deep:{conclusions:'',outline:''}});
  setActiveRefIdx(0);setStudyScope('passage');
  // Reset Quill editors to empty — template content lives in fieldNotes, not the rich editors
  if(_qOutline)_qOutline.setText('');
  if(_qConcl)_qConcl.setText('');
  trackOpen(cur);
  populateField();navTo('study');
}


// ════════════════════════════════════════════════════════

// SECTION 09 — LIBRARY
// Study list rendering, sorting, and filtering. renderLib() rebuilds the card list.
// Supports a primary sort (date, ref, teacher, series, modified) and a secondary
// sub-filter dropdown that auto-populates from real study data for ref/teacher/series modes.
// Entry point for opening, duplicating, and deleting studies from the list.
// ════════════════════════════════════════════════════════

/**
 * Rebuilds the Library screen: secondary sub-filter bar, tag filter bar, study cards, and empty states.
 * Reloads studies from localStorage, applies search query, active tag filter, and active sub-filter,
 * then sorts by the current primary sort option (date, ref, teacher, series, or modified).
 * Sub-filter bar appears for ref/teacher/series sorts and auto-populates unique values from study data.
 * Series field included in search matching and shown on cards when present.
 * In 'words' tab mode, delegates entirely to renderWordList().
 */
function renderLib(){
  if(libTab==='words'){renderWordList();return;}
  if(libTab==='memory'){renderMemoryList();return;}
  loadStudies();
  var q=(document.getElementById('lib-search').value||'').toLowerCase();
  var sortBy=(document.getElementById('lib-sort')&&document.getElementById('lib-sort').value)||'date';

  // ── Secondary filter bar ──────────────────────────────────────────────────────────────────────────
  // Visible for ref/teacher/series sorts; hidden for date/modified
  var subBar=document.getElementById('lib-subfilter-bar');
  var subEl=document.getElementById('lib-sub-filter');
  var subLabel=document.getElementById('lib-sub-label');
  var hasSub=(sortBy==='ref'||sortBy==='teacher'||sortBy==='series');
  if(subBar)subBar.style.display=hasSub?'flex':'none';
  var activeSub='';
  if(hasSub&&subEl){
    // Collect unique non-empty values for the active dimension across all studies
    var subVals=[];
    studies.forEach(function(s){
      var v='';
      if(sortBy==='ref'){var r0=(s.refs&&s.refs[0]&&s.refs[0].reference)||s.reference||'';var bm=r0.match(/^(.*?)\s+\d/);v=bm?bm[1].trim():r0;}
      else if(sortBy==='teacher'){v=s.teacher||'';}
      else if(sortBy==='series'){v=s.series||'';}
      if(v&&subVals.indexOf(v)<0)subVals.push(v);
    });
    // Bible books in canonical order; others alphabetically
    if(sortBy==='ref'){subVals.sort(function(a,b){return bookOrder(a)-bookOrder(b);});}
    else{subVals.sort(function(a,b){return a.localeCompare(b);});}
    // Rebuild options, restoring selection if still valid
    var prevVal=subEl.value;
    subEl.innerHTML='<option value="">All</option>'+subVals.map(function(v){return '<option value="'+escHtml(v)+'">'+escHtml(v)+'</option>';}).join('');
    if(prevVal&&subVals.indexOf(prevVal)>=0)subEl.value=prevVal;
    activeSub=subEl.value;
    var labels={ref:'Book:',teacher:'Teacher:',series:'Series:'};
    if(subLabel)subLabel.textContent=labels[sortBy]||'Filter:';
  }

  // Build tag filter bar only from tags that appear on at least one study — avoids orphan filter buttons
  var usedTagIds={};studies.forEach(function(s){(s.tags||[]).forEach(function(t){usedTagIds[t]=true;});});
  var filterBar=document.getElementById('tag-filter-bar');
  if(filterBar){
    var usedTags=TAGS.filter(function(t){return usedTagIds[t.id];});
    if(usedTags.length){
      filterBar.innerHTML='<button class="tag-filter-btn'+(activeTagFilter===null?' on':'')+'" onclick="setTagFilter(null)">All</button>'+
        usedTags.map(function(t){return '<button class="tag-filter-btn'+(activeTagFilter===t.id?' on':'')+'" onclick="setTagFilter(\''+t.id+'\')" style="'+(activeTagFilter===t.id?'border-color:'+t.color+';color:'+t.color:'')+'"><span class="tag-dot" style="background:'+t.color+'"></span>'+escHtml(t.label)+'</button>';}).join('');
    } else {filterBar.innerHTML='';}
  }

  var el=document.getElementById('lib-list');
  var f=studies.filter(function(s){
    var ref0=(s.refs&&s.refs[0]&&s.refs[0].reference)||s.reference||'';
    // Search includes series field
    var matchQ=!q||(s.title||'').toLowerCase().includes(q)||ref0.toLowerCase().includes(q)||(s.teacher||'').toLowerCase().includes(q)||(s.series||'').toLowerCase().includes(q);
    var matchTag=activeTagFilter===null||((s.tags||[]).indexOf(activeTagFilter)>=0);
    // Secondary filter: exact match on selected sub-value
    var matchSub=true;
    if(hasSub&&activeSub){
      if(sortBy==='ref'){var r0b=(s.refs&&s.refs[0]&&s.refs[0].reference)||s.reference||'';var bm=r0b.match(/^(.*?)\s+\d/);matchSub=(bm?bm[1].trim():r0b)===activeSub;}
      else if(sortBy==='teacher'){matchSub=(s.teacher||'')===activeSub;}
      else if(sortBy==='series'){matchSub=(s.series||'')===activeSub;}
    }
    return matchQ&&matchTag&&matchSub;
  });
  f=f.slice().sort(function(a,b){
    var ra0=(a.refs&&a.refs[0]&&a.refs[0].reference)||a.reference||'';
    var rb0=(b.refs&&b.refs[0]&&b.refs[0].reference)||b.reference||'';
    // Canonical Bible order via bookOrder(); string tiebreak for multiple passages in the same book
    if(sortBy==='ref'){var ra=bookOrder(ra0),rb=bookOrder(rb0);return ra-rb||(ra0>rb0?1:-1);}
    if(sortBy==='teacher'){return (a.teacher||'').localeCompare(b.teacher||'');}
    if(sortBy==='series'){return (a.series||'').localeCompare(b.series||'')||(a.date||'').localeCompare(b.date||'');}
    if(sortBy==='modified'){return (b.updatedAt||b.date||'')>(a.updatedAt||a.date||'')?1:-1;}
    return (b.date||'')>(a.date||'')?1:-1;
  });
  if(!f.length){
    if(!q&&activeTagFilter===null&&!activeSub&&studies.length===0){
      el.innerHTML='<div class="empty" style="grid-column:1/-1;padding:60px 24px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg><h3 style="font-size:22px;margin-bottom:6px">Start Your First Study</h3><p style="margin-bottom:20px">Capture notes, look up words, and use AI tools — all in one place.</p><button class="btn btn-primary" onclick="newStudy()" style="margin:0 auto;display:block;padding:11px 28px;font-size:15px">+ New Study</button></div>';
    } else {
      el.innerHTML='<div class="empty" style="grid-column:1/-1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg><h3>No results</h3><p>Try different keywords or tags</p></div>';
    }
    return;
  }
  var newCard='<div class="studycard-new" onclick="newStudy()"><div class="studycard-new-icon">+</div><div class="studycard-new-label">New Study</div></div>';
  el.innerHTML=newCard+f.map(function(s){
    var tagChips=(s.tags||[]).map(function(tid){var t=tagById(tid);if(!t)return '';return '<span style="display:inline-flex;align-items:center;gap:3px;border-radius:50px;padding:2px 7px;font-size:10px;font-weight:600;background:'+(t.bg||(t.color?hexToRgba(t.color,.18):'transparent'))+';color:'+t.color+';border:1px solid '+t.color+'40"><span style="width:5px;height:5px;border-radius:50%;background:'+t.color+';flex-shrink:0;display:inline-block"></span>'+escHtml(t.label)+'</span>';}).join('');
    var ref0=(s.refs&&s.refs[0]&&s.refs[0].reference)||s.reference||'';
    var trans0=(s.refs&&s.refs[0]&&(s.refs[0].pastedTranslation||s.refs[0].translation))||(s.pastedTranslation||s.translation||'ESV');
    // Attachment badge (v4.58.1): resources (photos/docs) + transcript + recording; sync lookups only
    var attN=(s.resources&&s.resources.length||0)+(mediaHasTranscript(s.id)?1:0)+(mediaHasRecording(s.id)?1:0);
    var attBadge=attN?'<span class="sc-att" title="'+attN+' attachment'+(attN!==1?'s':'')+'" aria-label="'+attN+' attachment'+(attN!==1?'s':'')+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="11" height="11"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>'+attN+'</span>':'';
    var extraRefs=(s.refs&&s.refs.length>1)?'<span class="ttag" style="margin-left:4px">+'+( s.refs.length-1)+'</span>':''; // e.g. "+2" badge for multi-passage studies
    return '<div class="studycard" onclick="openStudy(\''+s.id+'\')">'+
      '<div class="sc-date">'+fmtDate(s.date)+attBadge+'</div>'+
      (s.series?'<div style="font-size:10px;color:var(--txt4);text-transform:uppercase;letter-spacing:.05em;margin-bottom:1px">'+escHtml(s.series)+'</div>':'')+
      '<div class="sc-title">'+escHtml(s.title||'Untitled Study')+'</div>'+
      '<div class="sc-ref">'+escHtml(ref0||'No reference')+' <span class="ttag">'+trans0.toUpperCase()+'</span>'+extraRefs+'</div>'+
      (s.teacher?'<div class="sc-teacher">'+escHtml(s.teacher)+'</div>':'')+
      (tagChips?'<div class="sc-tags" style="margin-top:5px;display:flex;gap:4px;flex-wrap:wrap">'+tagChips+'</div>':'')+
      '<div class="sc-card-actions">'+
        '<button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();shareStudyLinkById(\''+s.id+'\')" style="font-size:10px;padding:4px 8px;min-height:30px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="10" height="10"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg> Share</button>'+
        '<button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();duplicateStudy(\''+s.id+'\')" style="font-size:10px;padding:4px 8px;min-height:30px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="10" height="10"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Duplicate</button>'+
        '<button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();showDeleteById(\''+s.id+'\')" style="font-size:10px;padding:4px 8px;min-height:30px;color:var(--crimsonbright);border-color:transparent"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="10" height="10"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg> Delete</button>'+
      '</div>'+
    '</div>';
  }).join('');
}
/**
 * Sets the active tag filter and re-renders the Library.
 * Pass null to clear the filter and show all studies.
 * @param {string|null} id - Tag id to filter by, or null for "All".
 */
function setTagFilter(id){activeTagFilter=id;renderLib();}
/**
 * Called when the primary sort dropdown changes.
 * Resets the secondary sub-filter to "All" so switching sort modes starts fresh.
 */
function setLibSort(){var sub=document.getElementById('lib-sub-filter');if(sub)sub.value='';renderLib();}
var BIBLE_BOOKS=['Genesis','Exodus','Leviticus','Numbers','Deuteronomy','Joshua','Judges','Ruth','1 Samuel','2 Samuel','1 Kings','2 Kings','1 Chronicles','2 Chronicles','Ezra','Nehemiah','Esther','Job','Psalms','Proverbs','Ecclesiastes','Song of Solomon','Isaiah','Jeremiah','Lamentations','Ezekiel','Daniel','Hosea','Joel','Amos','Obadiah','Jonah','Micah','Nahum','Habakkuk','Zephaniah','Haggai','Zechariah','Malachi','Matthew','Mark','Luke','John','Acts','Romans','1 Corinthians','2 Corinthians','Galatians','Ephesians','Philippians','Colossians','1 Thessalonians','2 Thessalonians','1 Timothy','2 Timothy','Titus','Philemon','Hebrews','James','1 Peter','2 Peter','1 John','2 John','3 John','Jude','Revelation'];
window.BIBLE_BOOKS=BIBLE_BOOKS;


// ════════════════════════════════════════════════════════

// SECTION 10 — FIELD NOTES PANEL
// Field Notes panel population, tag picker, header/scripture toggle.
// populateField() is called every time a study is opened or switched.
// ════════════════════════════════════════════════════════

/**
 * Populates all Field Notes panel inputs from the current study (cur).
 * Handles header/scripture collapse state, Quill editor content, tag picker,
 * scripture display, ref pills, and bar label. No-op if no study is open.
 */
function populateField(){
  if(!cur)return;
  if(!cur.tags)cur.tags=[];
  var ar=activeRef();
  // Treat as new if no field notes and no scripture — expand header and reset scope so nothing looks pre-collapsed
  var isNew=!cur.fieldNotes&&!(ar&&ar.scriptureText);
  if(isNew){hdrCollapsed=false;scrCollapsed=false;setStudyScope('passage');}
  var body=document.getElementById('hdrfields-body'),summary=document.getElementById('hdr-summary'),panel=document.getElementById('scrpanel'),chev=document.getElementById('hdr-chevron'),barchev=document.getElementById('bar-scrchev'),barlbl=document.getElementById('bar-scrchev-lbl');
  if(hdrCollapsed){if(body)body.style.display='none';if(summary)summary.classList.add('show');if(chev)chev.textContent='v';}
  else{if(body)body.style.display='';if(summary)summary.classList.remove('show');if(chev)chev.textContent='^';}
  if(scrCollapsed){if(panel)panel.classList.add('collapsed');if(barchev)barchev.textContent='v';if(barlbl)barlbl.textContent='SHOW';}
  else{if(panel)panel.classList.remove('collapsed');if(barchev)barchev.textContent='^';if(barlbl)barlbl.textContent='HIDE';}
  document.getElementById('f-date').value=cur.date||'';
  document.getElementById('f-teacher').value=cur.teacher||'';
  document.getElementById('f-series').value=cur.series||'';
  document.getElementById('f-ref').value=ar?ar.reference||'':'';
  // v4.49.2 (S1-F2): re-create the pasted-translation option first, otherwise the dropdown blanks and the next save/blur refetches ESV
  var _ft=document.getElementById('f-trans');
  if(ar&&ar.pastedTranslation){
    var _pv=String(ar.pastedTranslation).toLowerCase(),_has=false;
    for(var _oi=0;_oi<_ft.options.length;_oi++){if(_ft.options[_oi].value===_pv){_has=true;break;}}
    if(!_has){var _old=document.getElementById('custom-trans-opt');if(_old)_old.remove();var _po=document.createElement('option');_po.value=_pv;_po.textContent=ar.pastedTranslation;_po.id='custom-trans-opt';_ft.appendChild(_po);}
  }else{var _old2=document.getElementById('custom-trans-opt');if(_old2)_old2.remove();}
  _ft.value=ar?ar.translation||'esv':'esv';
  document.getElementById('f-title').value=cur.title||'';
  // setContents(clipboard.convert(html),'silent') preserves formatting like dangerouslyPasteHTML did,
  // but WITHOUT the internal setSelection(0,SILENT) call dangerouslyPasteHTML makes -- that call
  // reaches Quill's Selection.setNativeRange(), which unconditionally does `if(!this.hasFocus())
  // this.root.focus()` regardless of the SILENT source flag, silently stealing real DOM focus back
  // onto this editor every time it repopulates (v4.34.28 fix -- root cause of the persistent
  // focus-stuck bug from v4.34.25-27; confirmed against actual Quill 1.3.7 source, not guessed).
  if(_qFN){if(cur.fieldNotes)_qFN.setContents(_qFN.clipboard.convert(plainNotesToHtml(cur.fieldNotes)),'silent');else _qFN.setText('');_qFNDirty=false;}
  renderStudyWords();
  renderTagPicker();
  renderFieldTiles();
  renderRefPills('f-ref-pills','field');
  updateBarRefLabel();
  if(ar&&ar.scriptureText){renderScrText(ar.scriptureText,ar.pastedTranslation||ar.translation);document.getElementById('scracts').style.display='flex';}
  else{document.getElementById('scrdisplay').innerHTML='<div class="empty" style="padding:14px 0"><p style="font-style:italic;font-size:13px">Enter a reference above to load the passage</p></div>';document.getElementById('scracts').style.display='none';}
}

/**
 * Renders tag chip buttons in the Field Notes tag picker.
 * Each chip reflects the selected state of the tag against cur.tags.
 */
function renderTagPicker(){
  var el=document.getElementById('f-tags-picker');if(!el||!cur)return;
  el.innerHTML=TAGS.map(function(t){
    var sel=(cur.tags||[]).indexOf(t.id)>=0;
    var bg=t.bg||hexToRgba(t.color,.18)||'rgba(150,150,150,.18)';
    return '<span class="tag-chip'+(sel?' selected':'')+'" onclick="toggleTag(\''+t.id+'\')" style="background:'+bg+';color:'+t.color+';border-color:'+(sel?t.color:t.color+'40')+'"><span class="tag-dot" style="background:'+t.color+'"></span>'+escHtml(t.label)+'</span>';
  }).join('');
}
/**
 * Toggles a tag on or off for the current study and re-renders the tag picker.
 * @param {string} id - The tag id to toggle in cur.tags.
 */
function toggleTag(id){
  if(!cur)return;if(!cur.tags)cur.tags=[];
  var i=cur.tags.indexOf(id);
  if(i>=0)cur.tags.splice(i,1);else cur.tags.push(id);
  renderTagPicker();
}

/**
 * Toggles the study header fields (date, teacher, title) between expanded and collapsed.
 * When collapsed, shows a summary pill row with date and reference. Updates chevron icons.
 */
function toggleHeader(){
  hdrCollapsed=!hdrCollapsed;
  var body=document.getElementById('hdrfields-body'),summary=document.getElementById('hdr-summary'),chev=document.getElementById('hdr-chevron');
  if(hdrCollapsed){body.style.display='none';summary.classList.add('show');var d=document.getElementById('f-date').value,r=document.getElementById('f-ref').value;document.getElementById('hdr-pill-date').textContent=d?fmtDate(d):'Today';document.getElementById('hdr-pill-ref').textContent=r||'No reference';if(chev)chev.textContent='v';document.getElementById('hdr-chevron-sum').textContent='v';}
  else{body.style.display='';summary.classList.remove('show');if(chev)chev.textContent='^';}
}
/**
 * Toggles the scripture panel between visible and collapsed states.
 * Updates the bar chevron icon and SHOW/HIDE label accordingly.
 */
function toggleScripture(){
  scrCollapsed=!scrCollapsed;
  var panel=document.getElementById('scrpanel'),chev=document.getElementById('bar-scrchev'),lbl=document.getElementById('bar-scrchev-lbl');
  if(scrCollapsed){panel.classList.add('collapsed');if(chev)chev.textContent='v';if(lbl)lbl.textContent='SHOW';}
  else{panel.classList.remove('collapsed');if(chev)chev.textContent='^';if(lbl)lbl.textContent='HIDE';}
}
/**
 * Updates the sticky bar reference label from the current f-ref input value.
 * Falls back to "Scripture" if the field is empty.
 */
function updateBarRefLabel(){var ref=document.getElementById('f-ref')?document.getElementById('f-ref').value:'';var el=document.getElementById('bar-ref-label');if(el)el.textContent=ref?ref:'Scripture';}


// ════════════════════════════════════════════════════════

// SECTION 17 — TAGS
// Tag CRUD, color management, swatch picker, and tombstone sync.
// Tags are stored in localStorage and merged on Gist pull.
// ════════════════════════════════════════════════════════

/**
 * Loads tags from localStorage into TAGS. Falls back to DEFAULT_TAGS if none saved.
 * Runs a color repair migration pass on every loaded tag; persists if any were repaired.
 */
function loadTags(){
  try{
    var saved=JSON.parse(localStorage.getItem(SK_TAGS));
    if(Array.isArray(saved)&&saved.length){setTags(saved);}
    else{setTags(DEFAULT_TAGS.slice());}
  }catch(e){setTags(DEFAULT_TAGS.slice());}
  // Migrate: repair any tag with missing, NaN, or non-hex color/bg value
  var dirty=false;
  TAGS.forEach(function(t){
    var prev=t.bg;
    repairTagColor(t);
    if(t.bg!==prev)dirty=true;
  });
  if(dirty)persistTags();
}
/** Writes the TAGS array to localStorage. */
function persistTags(){
  try{localStorage.setItem(SK_TAGS,JSON.stringify(TAGS));return true;}
  catch(e){logError('Persist Tags (quota)',e);notifyStorageFull();return false;} // v4.49.2: red "Not saved" banner instead of an uncaught error
}
var DELETED_TAGS=[];
/** Loads the DELETED_TAGS tombstone list from localStorage. */
function loadDeletedTags(){try{DELETED_TAGS=JSON.parse(localStorage.getItem(SK_TAGS_DEL))||[];}catch(e){DELETED_TAGS=[];}}
/** Writes the DELETED_TAGS tombstone list to localStorage. */
function persistDeletedTags(){localStorage.setItem(SK_TAGS_DEL,JSON.stringify(DELETED_TAGS));}
/**
 * Merges two deleted-tags arrays by keeping the most recent deletedAt timestamp per ID.
 * @param {Array} local - Tombstones from the local device.
 * @param {Array} remote - Tombstones from the Gist remote.
 * @returns {Array} Merged tombstone array with one entry per tag ID.
 */
function mergeDeletedTags(local,remote){
  // Seed the map from local tombstones keyed by tag ID
  var map={};local.forEach(function(d){map[d.id]=d;});
  // Remote wins if it carries a later deletedAt for the same tag ID
  remote.forEach(function(d){if(!map[d.id]||d.deletedAt>map[d.id].deletedAt)map[d.id]=d;});
  return Object.values(map);
}
/**
 * Filters a tags array by removing any tag that appears in the deleted tombstone list.
 * @param {Array} tags - The full TAGS array to filter.
 * @param {Array} deleted - DELETED_TAGS tombstone array.
 * @returns {Array} Tags with tombstoned entries removed.
 */
function applyTagTombstones(tags,deleted){
  // Build a lookup set of tombstoned IDs for O(1) filter membership checks
  var delIds={};deleted.forEach(function(d){delIds[d.id]=true;});
  return tags.filter(function(t){return !delIds[t.id];});
}
/**
 * Looks up a tag object by its ID.
 * @param {string} id - The tag ID to find.
 * @returns {Object|null} The matching tag object, or null if not found.
 */
function tagById(id){return TAGS.find(function(t){return t.id===id;})||null;}

/**
 * Renders the tag manager list UI inside #tagmgr-list.
 * Displays an empty-state message when no tags exist.
 */
function renderTagManager(){
  var el=document.getElementById('tagmgr-list');if(!el)return;
  // Empty state: show prompt message if no tags exist
  if(!TAGS.length){el.innerHTML='<p style="font-size:13px;color:var(--txt4);font-style:italic">No tags. Add one below.</p>';return;}
  // Map each tag to a row: color swatch + label + Edit/Delete actions
  el.innerHTML=TAGS.map(function(t){
    return '<div class="tagmgr-row">'+
      '<span class="tagmgr-swatch" style="background:'+t.color+'"></span>'+
      '<span class="tagmgr-label">'+escHtml(t.label)+'</span>'+
      '<div class="tagmgr-actions">'+
        '<button class="tagmgr-btn" onclick="openEditTagModal(\''+t.id+'\')">Edit</button>'+
        '<button class="tagmgr-btn danger" onclick="deleteTag(\''+t.id+'\')">Delete</button>'+
      '</div>'+
    '</div>';
  }).join('');
}

/**
 * Opens the tag creation modal, resetting all fields to defaults.
 */
function openNewTagModal(){
  _editingTagId=null;
  document.getElementById('tag-modal-title').textContent='New Tag';
  document.getElementById('tag-name-input').value='';
  renderColorSwatches(TAG_PALETTE[0]);
  document.getElementById('tag-overlay').classList.add('on');
  setTimeout(function(){document.getElementById('tag-name-input').focus();},200);
}
/**
 * Opens the tag edit modal pre-populated with the given tag's current values.
 * @param {string} id - The ID of the tag to edit.
 */
function openEditTagModal(id){
  var t=tagById(id);if(!t)return;
  _editingTagId=id;
  document.getElementById('tag-modal-title').textContent='Edit Tag';
  document.getElementById('tag-name-input').value=t.label;
  renderColorSwatches(t.color);
  document.getElementById('tag-overlay').classList.add('on');
  setTimeout(function(){document.getElementById('tag-name-input').focus();},200);
}
var _selectedSwatchColor=TAG_PALETTE[0];
/**
 * Renders the color swatch picker inside #color-swatches.
 * @param {string} selected - Hex color string of the currently selected swatch.
 */
function renderColorSwatches(selected){
  _selectedSwatchColor=selected||TAG_PALETTE[0];
  var el=document.getElementById('color-swatches');if(!el)return;
  el.innerHTML=TAG_PALETTE.map(function(c){
    return '<div class="color-swatch'+(c===selected?' on':'')+'" style="background:'+c+'" onclick="selectSwatch(this,\''+c+'\')"></div>';
  }).join('');
}
/**
 * Marks the clicked swatch as selected and updates _selectedSwatchColor.
 * @param {HTMLElement} el - The swatch element that was clicked.
 * @param {string} color - The hex color value of the clicked swatch.
 */
function selectSwatch(el,color){
  document.querySelectorAll('.color-swatch').forEach(function(s){s.classList.remove('on');});
  el.classList.add('on');
  _selectedSwatchColor=color;
}
/**
 * Returns the currently selected swatch color, falling back to the first palette entry.
 * @returns {string} Hex color string.
 */
function getSelectedSwatchColor(){
  return _selectedSwatchColor||TAG_PALETTE[0];
}
/**
 * Converts a 6-digit hex color and alpha value to an rgba() string.
 * @param {string} hex - Hex color string (e.g. '#3a86ff').
 * @param {number} a - Alpha value between 0 and 1.
 * @returns {string|null} rgba string, or null if the hex value is invalid.
 */
function hexToRgba(hex,a){
  if(!hex||typeof hex!=='string'||!/^#[0-9a-fA-F]{6}$/.test(hex))return null;
  // Extract R, G, B channels from successive 2-digit hex pairs
  var r=parseInt(hex.slice(1,3),16),g=parseInt(hex.slice(3,5),16),b=parseInt(hex.slice(5,7),16);
  return 'rgba('+r+','+g+','+b+','+a+')';
}
/**
 * Normalizes a tag's color and bg fields to valid hex + rgba format.
 * Handles legacy rgb() color values and falls back to the first palette color.
 * @param {Object} t - Tag object to repair in place.
 */
function repairTagColor(t){
  // Path 1: valid 6-digit hex — compute 18% alpha bg and return
  if(t.color&&/^#[0-9a-fA-F]{6}$/.test(t.color)){t.bg=hexToRgba(t.color,.18);return;}
  // Path 2: legacy rgb() string — extract channels and rebuild as rgba
  var m=t.color&&t.color.match(/rgb\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/);
  if(m){t.bg='rgba('+m[1]+','+m[2]+','+m[3]+',.18)';return;}
  // Path 3: unrecognized format — reset to first palette color
  t.color=TAG_PALETTE[0];t.bg=hexToRgba(TAG_PALETTE[0],.18);
}
/**
 * Saves the tag modal form — creates a new tag or updates the tag being edited.
 * Validates name input, persists to localStorage, and re-renders all tag UI.
 */
function saveTag(){
  var name=document.getElementById('tag-name-input').value.trim();
  if(!name){toast('Please enter a tag name');return;}
  var color=getSelectedSwatchColor();
  // Compute 18% alpha background from the selected swatch color
  var bg=hexToRgba(color,.18);
  if(_editingTagId){
    // Edit mode: mutate the existing tag object in place
    var t=tagById(_editingTagId);
    if(t){t.label=name;t.color=color;t.bg=bg;}
  } else {
    // Create mode: assign a timestamp-based ID and push a new tag
    var newId='tag_'+Date.now();
    TAGS.push({id:newId,label:name,color:color,bg:bg});
  }
  var tagSaved=persistTags();
  closeOverlay('tag-overlay');
  renderTagManager();
  renderTagPicker();
  renderLib();
  if(tagSaved)toast(_editingTagId?'Tag updated':'Tag created'); // on failure the red "Not saved" banner is already showing
}
/**
 * Opens the tag delete confirmation modal for the given tag ID.
 * @param {string} id - The ID of the tag to delete.
 */
function deleteTag(id){_pendingDeleteTagId=id;document.getElementById('deltag-overlay').classList.add('on');}
/**
 * Confirms tag deletion: removes from TAGS, pushes a tombstone to DELETED_TAGS,
 * strips the tag from all studies, persists all changes, and triggers a Gist sync.
 */
function confirmDeleteTag(){
  if(!_pendingDeleteTagId)return;
  var id=_pendingDeleteTagId;
  // Clear the pending ID immediately to prevent double-fire
  _pendingDeleteTagId=null;
  // Remove the tag from the live TAGS array
  setTags(TAGS.filter(function(t){return t.id!==id;}));
  // Push a tombstone so other devices know this deletion was intentional
  DELETED_TAGS.push({id:id,deletedAt:new Date().toISOString()});
  persistDeletedTags();
  // Strip this tag ID from every study's tags array
  studies.forEach(function(s){if(s.tags)s.tags=s.tags.filter(function(tid){return tid!==id;});});
  // Also strip from the currently open study if one is loaded
  if(cur&&cur.tags)cur.tags=cur.tags.filter(function(tid){return tid!==id;});
  persist();persistTags();
  closeOverlay('deltag-overlay');
  renderTagManager();renderTagPicker();renderLib();
  toast('Tag deleted');
  // 800ms debounce lets localStorage writes settle before the Gist push
  if(online){setTimeout(function(){syncToGist(true);},800);}
}

var _importPending=null;


// ════════════════════════════════════════════════════════

// SECTION 18 — EXPORT / PDF
// PDF generation, export modal, field/section selection, and download.
// Uses jsPDF to build multi-section study export documents.
// ════════════════════════════════════════════════════════
/**
 * Opens the export modal and populates the AI tools list based on the current study.
 * Only shows tool entries that have at least one passage or book result saved.
 */
function openExportModal(){
  if(!cur){toast('No study to export');return;}syncFromInputs(true);
  var allRefs=cur.refs&&cur.refs.length?cur.refs:[];
  var list=document.getElementById('exp-tools-list');list.innerHTML='';
  // Only render a tool row if at least one ref has a result saved for it
  ['lexical','grammar','historical','cultural','crossrefs','geography'].forEach(function(k){
    var hp=allRefs.some(function(r){return !!(r.deep&&r.deep[k]);});
    var hb=allRefs.some(function(r){return !!(r.deep&&r.deep[k+'_book']);});
    if(!hp&&!hb)return;
    var div=document.createElement('div');
    div.style.cssText='background:var(--bg3);border:1px solid var(--border);border-radius:var(--r);padding:11px 12px;margin-bottom:8px';
    div.innerHTML='<div style="font-size:14px;color:var(--txt1);font-family:Crimson Pro,serif;font-weight:500;margin-bottom:5px">'+TOOL_LABELS[k]+'</div><div style="font-size:11px;color:var(--txt3);margin-bottom:8px">'+TOOL_DESCS[k]+'</div><div class="exp-scope-pills">'+(hp?'<div class="exp-pill on" id="exp-'+k+'-passage" onclick="expToggle(this)"><div class="exp-pill-dot"></div><span>This Passage</span></div>':'')+(hb?'<div class="exp-pill on" id="exp-'+k+'-book" onclick="expToggle(this)"><div class="exp-pill-dot"></div><span>Whole Book</span></div>':'')+'</div>';
    list.appendChild(div);
  });
  if(!list.children.length)list.innerHTML='<p style="font-size:13px;color:var(--txt3);font-style:italic;padding:8px 0">No AI tools have been run yet.</p>';
  // v4.51.0 (finding X): Word Study is source-dictionary data, built when the PDF is made (nothing saved), so it is always offered
  if(allRefs.length){
    var wsDiv=document.createElement('div');
    wsDiv.style.cssText='background:var(--bg3);border:1px solid var(--border);border-radius:var(--r);padding:11px 12px;margin-bottom:8px';
    wsDiv.innerHTML='<div style="font-size:14px;color:var(--txt1);font-family:Crimson Pro,serif;font-weight:500;margin-bottom:5px">Word Study (dictionary)</div><div style="font-size:11px;color:var(--txt3);margin-bottom:8px">Strong\'s numbers, transliterations and definitions for each passage. Built when you export; needs a connection.</div><div class="exp-scope-pills"><div class="exp-pill" id="exp-wordstudy-passage" onclick="expToggle(this)"><div class="exp-pill-dot"></div><span>This Passage</span></div></div>';
    list.appendChild(wsDiv);
  }
  document.getElementById('export-overlay').classList.add('on');
}
/**
 * Toggles the selected state of an export pill or row.
 * @param {HTMLElement} el - The pill or row element to toggle.
 */
function expToggle(el){el.classList.toggle('on');}
/**
 * Selects or deselects all export rows and tool pills in the export overlay.
 * @param {boolean} val - True to select all; false to deselect all.
 */
function expSelectAll(val){document.querySelectorAll('#export-overlay .exp-row, #export-overlay .exp-pill').forEach(function(el){if(val)el.classList.add('on');else el.classList.remove('on');});}
/**
 * Selects or deselects only the AI tool scope pills within the export overlay.
 * @param {boolean} val - True to select all tools; false to deselect all.
 */
function expSelectAllTools(val){document.querySelectorAll('#exp-tools-list .exp-pill').forEach(function(el){if(val)el.classList.add('on');else el.classList.remove('on');});}
/**
 * Returns whether a given export option element is currently toggled on.
 * @param {string} id - The element ID to check.
 * @returns {boolean} True if the element exists and has the 'on' class.
 */
function expIsOn(id){var el=document.getElementById(id);return el&&el.classList.contains('on');}
/**
 * Deletes the currently active AI tool result from the study and clears its panel UI.
 * Saves the study, closes the AI panel, and updates tool dot indicators.
 */
function deleteAIResult(){
  if(!aiActiveTab)return;
  // v4.51.0 (finding AG): ask first; running the tool again costs another AI call and may read differently
  openConfirm('Clear this AI result?','This removes the saved result from this study. You can run the tool again, but that uses another AI call and the new wording may differ.','Clear','btn btn-danger',_doDeleteAIResult);
}
/** Performs the clear after the user confirms (see deleteAIResult). */
function _doDeleteAIResult(){
  if(!aiActiveTab)return;
  var ar=activeRef();
  if(ar&&ar.deep&&ar.deep.hasOwnProperty(aiActiveTab)){delete ar.deep[aiActiveTab];}
  delete aiPanelResults[aiActiveTab];
  // Strip _book suffix so passage and book tabs both resolve to the same toolbar button
  var btn=document.getElementById('btn-'+aiActiveTab.replace('_book',''));
  if(btn){btn.classList.remove('ready');var dot=btn.querySelector('.rdot');if(dot)dot.remove();}
  saveStudy(true);
  closeAIPanel();
  updateToolDots();
  toast('AI result cleared');
}
/**
 * Reads the export modal selections and calls exportPDF with the resulting options object.
 * Closes the export overlay before generating the PDF.
 */
function runExport(){
  closeOverlay('export-overlay');
  // Build opts from current pill toggle states; each AI tool has passage + book sub-flags
  var opts={scripture:expIsOn('exp-scripture'),fieldNotes:expIsOn('exp-fieldnotes'),outline:expIsOn('exp-outline'),resources:expIsOn('exp-resources'),conclusions:expIsOn('exp-conclusions'),tools:{}};
  ['lexical','grammar','historical','cultural','crossrefs','geography'].forEach(function(k){opts.tools[k]={passage:expIsOn('exp-'+k+'-passage'),book:expIsOn('exp-'+k+'-book')};});
  opts.wordStudy=expIsOn('exp-wordstudy-passage'); // v4.51.0 (finding X)
  exportPDF(opts);
}


/**
 * Builds and downloads a multi-section jsPDF document for the current study.
 * Renders header, metadata, outline, field notes, resources, AI tool results,
 * conclusions, and per-page footers based on the opts selections.
 * @param {Object} opts - Export options: which sections and AI tools to include.
 */
async function exportPDF(opts){
  if(!cur){toast('No study to export');return;}syncFromInputs(true);
  var ar=activeRef();
  if(!opts)opts={scripture:true,fieldNotes:true,outline:true,resources:true,conclusions:true,tools:{lexical:{passage:true,book:true},grammar:{passage:true,book:true},historical:{passage:true,book:true},cultural:{passage:true,book:true},crossrefs:{passage:true,book:true},geography:{passage:true,book:true}}};
  toast('Generating PDF...');
  try{
    var jsPDF=window.jspdf.jsPDF;
    var doc=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
    var pw=doc.internal.pageSize.getWidth(),ph=doc.internal.pageSize.getHeight();
    var mgL=13,mgR=13,mgT=15,mgB=28,footH=22,cw=pw-mgL-mgR,y=mgT;
    // pt → mm line-height: sz × 0.3528 mm/pt × 1.55 leading multiplier
    var lh=function(sz){return sz*0.3528*1.55;};
    // Needs-page: adds a new page if remaining space < 'need' mm (default 10)
    var np=function(need){need=need||10;if(y+need>ph-mgB-footH){doc.addPage();y=mgT;}};
    // Force page-break: unconditional new page and y cursor reset
    var pb=function(){doc.addPage();y=mgT;};
    // Text renderer: word-wraps str into the content column with indentation and gap spacing
    var txt=function(str,sz,style,rgb,gap){
      if(!str)return;doc.setFontSize(sz);doc.setFont('helvetica',style||'normal');doc.setTextColor.apply(doc,rgb||[30,25,15]);
      var lhv=lh(sz);
      String(str).split('\n').forEach(function(para){
        var m=para.match(/^([ \t]*)/);
        var spaces=m?(m[1].replace(/\t/g,'    ').length):0;
        var indMm=Math.min(spaces,24)*1.5;
        var content=para.replace(/^[ \t]+/,'');
        if(!content){np(lhv+1);y+=lhv;return;}
        doc.splitTextToSize(content,cw-indMm).forEach(function(line){np(lhv+1);doc.text(line,mgL+indMm,y);y+=lhv;});
      });
      y+=(gap!==undefined?gap:2);
    };
    // HTML renderer: walks Quill output and dispatches h1-h3/blockquote/ul/ol/p to txt()
    var htmlTxt=function(html,defaultSz,defaultRgb){
      if(!html)return;
      var _div=document.createElement('div');_div.innerHTML=html;
      _div.childNodes.forEach(function(node){
        if(node.nodeType===3){var t=node.textContent.trim();if(t)txt(pdfSafe(t),defaultSz||10,'normal',defaultRgb||[30,25,15]);return;}
        if(!node.tagName)return;
        var tag=node.tagName.toLowerCase();
        if(tag==='h1'){txt(pdfSafe(node.textContent),16,'bold',defaultRgb||[30,25,15]);}
        else if(tag==='h2'){txt(pdfSafe(node.textContent),14,'bold',defaultRgb||[30,25,15]);}
        else if(tag==='h3'){txt(pdfSafe(node.textContent),12,'bold',defaultRgb||[30,25,15]);}
        else if(tag==='blockquote'){txt(pdfSafe(node.textContent),10,'italic',[50,40,25]);}
        else if(tag==='ul'){
          node.querySelectorAll('li').forEach(function(li){
            var depth=0;var m=(li.className||'').match(/ql-indent-(\d)/);if(m)depth=parseInt(m[1]);
            var pad='';for(var _i=0;_i<(depth+1)*2;_i++)pad+=' ';
            txt(pdfSafe(pad+'\u2022 '+li.textContent.trim()),defaultSz||10,'normal',defaultRgb||[30,25,15]);
          });
        }
        else if(tag==='ol'){
          var _n=0;
          node.querySelectorAll('li').forEach(function(li){
            _n++;var depth=0;var m=(li.className||'').match(/ql-indent-(\d)/);if(m)depth=parseInt(m[1]);
            var pad='';for(var _i=0;_i<depth*2;_i++)pad+=' ';
            txt(pdfSafe(pad+_n+'. '+li.textContent.trim()),defaultSz||10,'normal',defaultRgb||[30,25,15]);
          });
        }
        else if(tag==='p'){
          var t=node.textContent.trim();if(!t){y+=lh(defaultSz||10)*0.4;return;}
          var hasBold=!!node.querySelector('strong,b');
          var hasItalic=!!node.querySelector('em,i');
          var style=(hasBold&&hasItalic)?'bolditalic':hasBold?'bold':hasItalic?'italic':'normal';
          txt(pdfSafe(t),defaultSz||10,style,defaultRgb||[30,25,15]);
        }
        else{var t=node.textContent.trim();if(t)txt(pdfSafe(t),defaultSz||10,'normal',defaultRgb||[30,25,15]);}
      });
    };
    // AI content block renderer: splits on literal "---" divider lines (used by the
    // AI tools to separate entries, e.g. WORD 1 / WORD 2) and, for any block short
    // enough to fit on one full page, forces a page break before it if it would
    // otherwise be split by the current page boundary — prevents an orphaned
    // heading (e.g. "WORD 2: living") stranded at the bottom with its definition
    // starting fresh on the next page.
    var txtBlocks=function(str,sz,style,rgb){
      if(!str)return;
      var lhv=lh(sz);
      var maxBlockH=ph-mgT-mgB-footH;
      var blocks=String(str).split(/\n[ \t]*-{3,}[ \t]*\n/);
      blocks.forEach(function(block,bi){
        block=block.replace(/^\s+|\s+$/g,'');
        if(!block)return;
        var estH=0;
        block.split('\n').forEach(function(para){
          var m=para.match(/^([ \t]*)/);
          var spaces=m?(m[1].replace(/\t/g,'    ').length):0;
          var indMm=Math.min(spaces,24)*1.5;
          var content=para.replace(/^[ \t]+/,'');
          if(!content){estH+=lhv;return;}
          estH+=doc.splitTextToSize(content,cw-indMm).length*lhv;
        });
        var remaining=(ph-mgB-footH)-y;
        if(estH<=maxBlockH&&estH>remaining)pb();
        if(bi>0){y+=2;doc.setDrawColor(180,160,110);doc.setLineWidth(0.2);doc.line(mgL,y,mgL+cw,y);y+=4;}
        txt(block,sz,style,rgb,3);
      });
    };
    // AI sub-section rule: requires 35mm clearance, thin gold line, small uppercase label
    var softsection=function(title){np(35);y+=3;doc.setFillColor(140,105,30);doc.rect(mgL,y-1,cw,0.5,'F');y+=4;doc.setFontSize(8);doc.setFont('helvetica','bold');doc.setTextColor(90,65,20);doc.text(pdfSafe(title.toUpperCase()),mgL,y);y+=5;};
    // Major section rule: requires 22mm clearance, gold line, bold uppercase label
    var section=function(title){np(22);y+=4;doc.setFillColor(140,105,30);doc.rect(mgL,y-1,cw,0.5,'F');y+=5;doc.setFontSize(8);doc.setFont('helvetica','bold');doc.setTextColor(90,65,20);doc.text(pdfSafe(title.toUpperCase()),mgL,y);y+=6;};
    // ── HEADER ───────────────────────────────────────────────────────
    doc.setFillColor(245,240,225);doc.rect(0,0,pw,36,'F');doc.setFillColor(140,105,30);doc.rect(0,34,pw,0.6,'F');
    doc.setFontSize(18);doc.setFont('helvetica','bold');doc.setTextColor(120,85,15);
    if(cur.series){doc.setFontSize(9);doc.setFont('helvetica','normal');doc.setTextColor(140,105,30);doc.text(pdfSafe(cur.series.toUpperCase()),mgL,9);doc.setFontSize(18);doc.setFont('helvetica','bold');doc.setTextColor(120,85,15);}
    doc.text(doc.splitTextToSize(pdfSafe(cur.title||'Arche Pilgrim Study'),cw),mgL,14);y=44;
    var activeRefText=ar&&ar.reference?ar.reference:(cur.refs&&cur.refs[0]&&cur.refs[0].reference)||'';
    var trans0=ar?(ar.pastedTranslation||ar.translation||'ESV').toUpperCase():'ESV';
    var meta=[['Date',fmtDate(cur.date)],['Reference',activeRefText],['Translation',trans0],['Teacher',cur.teacher]].filter(function(m){return m[1];});
    meta.forEach(function(m){np(7);doc.setFontSize(8.5);doc.setFont('helvetica','bold');doc.setTextColor(60,45,20);doc.text(m[0]+':',mgL,y);doc.setFont('helvetica','normal');doc.setTextColor(30,25,15);doc.text(pdfSafe(String(m[1])),mgL+44,y);y+=6;});y+=6;
    // ── REFERENCE LIST ────────────────────────────────────────────────
    var allRefs=cur.refs&&cur.refs.length?cur.refs:[];
    if(allRefs.length){
      section('References in This Study');
      allRefs.forEach(function(r,i){
        np(lh(10)+2);doc.setFontSize(10);doc.setFont('helvetica','normal');doc.setTextColor(45,35,18);
        doc.text(pdfSafe((i+1)+'.  '+(r.reference||'Untitled')),mgL+4,y);y+=lh(10)+1;
      });
      y+=4;
    }
    // ── OUTLINE (header block) ────────────────────────────────────────
    var outln=(_qOutline&&_qOutline.root.innerHTML)||( cur.deep&&cur.deep.outline)||'';
    if(opts.outline&&outln.replace(/<[^>]*>/g,'').trim()){section('Passage / Book Outline');htmlTxt(outln,10,[30,25,15]);}
    // ── FIELD NOTES ───────────────────────────────────────────────────
    if(opts.fieldNotes&&cur.fieldNotes&&cur.fieldNotes.replace(/<[^>]*>/g,'').trim()){section('Study Notes');htmlTxt(cur.fieldNotes,10,[30,25,15]);}
    // ── RESOURCES ─────────────────────────────────────────────────────
    if(opts.resources&&cur.resources&&cur.resources.length){var hasOcr=cur.resources.some(function(r){return r.ocrStatus==='done'&&r.ocrText;});if(hasOcr){section('Resources & Documents');cur.resources.forEach(function(r){if(r.ocrStatus!=='done'||!r.ocrText)return;np(14);doc.setFontSize(10);doc.setFont('helvetica','bold');doc.setTextColor(90,65,20);doc.text(pdfSafe(r.title+' - '+r.date),mgL,y);y+=6;txt(pdfSafe(r.ocrText),9,'normal',[35,28,18]);y+=2;});}}
    // ── PAGE BREAK — into reference groups ───────────────────────────
    pb();
    // ── PASS 1: ALL SCRIPTURE TEXTS TOGETHER ──────────────────────────
    if(opts.scripture!==false){
      allRefs.forEach(function(r,i){
        if(i>0){
          var pgBefore=doc.internal.getCurrentPageInfo().pageNumber;
          np(15);
          if(doc.internal.getCurrentPageInfo().pageNumber===pgBefore){
            // Stayed on same page — gold divider + extra breathing room between refs
            y+=5;doc.setFillColor(140,105,30);doc.rect(mgL,y,cw,0.4,'F');y+=7;
          }else{
            // Landed on a fresh page — the page break itself is the separator
            y+=2;
          }
        }
        // Ref heading
        np(14);doc.setFontSize(15);doc.setFont('helvetica','bold');doc.setTextColor(120,85,15);
        doc.text(pdfSafe(r.reference||'Passage'),mgL,y);y+=lh(15)+2;
        // Full verse text
        if(r.scriptureText){txt(pdfSafe(r.scriptureText.replace(/<[^>]+>/g,'').replace(/\n\n/g,'\n')),10,'italic',[45,35,20],1);}
      });
    }
    // ── PASS 2: AI STUDY TOOLS, GROUPED BY REFERENCE ──────────────────
    var refsWithTools=allRefs.filter(function(r){
      return ['lexical','grammar','historical','cultural','crossrefs','geography'].some(function(k){
        var cp=r.deep&&r.deep[k],cb=r.deep&&r.deep[k+'_book'];
        return (cp&&opts.tools[k]&&opts.tools[k].passage)||(cb&&opts.tools[k]&&opts.tools[k].book);
      });
    });
    if(refsWithTools.length){
      pb();
      section('AI Study Tools');
      refsWithTools.forEach(function(r,i){
        if(i>0){
          var pgBefore2=doc.internal.getCurrentPageInfo().pageNumber;
          np(15);
          if(doc.internal.getCurrentPageInfo().pageNumber===pgBefore2){y+=5;doc.setFillColor(140,105,30);doc.rect(mgL,y,cw,0.4,'F');y+=7;}
          else{y+=2;}
        }
        np(14);doc.setFontSize(13);doc.setFont('helvetica','bold');doc.setTextColor(120,85,15);
        doc.text(pdfSafe(r.reference||'Passage'),mgL,y);y+=lh(13)+3;
        ['lexical','grammar','historical','cultural','crossrefs','geography'].forEach(function(k){
          var cp=r.deep&&r.deep[k];
          var cb=r.deep&&r.deep[k+'_book'];
          if(cp&&opts.tools[k]&&opts.tools[k].passage){softsection(TOOL_LABELS[k]+' \u2013 Passage');txtBlocks(pdfSafe(pdfTablesToText(cp).replace(/^.*View on Map.*\n?/gm,'').replace(/\*\*(.*?)\*\*/g,'$1').replace(/\*(.*?)\*/g,'$1').replace(/^#+\s/gm,'')),9,'normal',[35,28,18]);}
          if(cb&&opts.tools[k]&&opts.tools[k].book){softsection(TOOL_LABELS[k]+' \u2013 Whole Book');txtBlocks(pdfSafe(pdfTablesToText(cb).replace(/^.*View on Map.*\n?/gm,'').replace(/\*\*(.*?)\*\*/g,'$1').replace(/\*(.*?)\*/g,'$1').replace(/^#+\s/gm,'')),9,'normal',[35,28,18]);}
        });
      });
    }
    // ── WORD STUDY (SOURCE DICTIONARY) ── v4.51.0 (finding X): built now from the same data as the panel; nothing is stored
    if(opts.wordStudy){
      var wsStarted=false;
      for(var wi=0;wi<allRefs.length;wi++){
        var wRef=allRefs[wi],wRows=[];
        try{wRows=await buildWordStudyExportRows(wRef.reference||'');}catch(wErr){wRows=null;}
        if(wRows&&!wRows.length)continue;
        if(!wsStarted){pb();section('Word Study (source dictionary)');wsStarted=true;}
        np(14);doc.setFontSize(13);doc.setFont('helvetica','bold');doc.setTextColor(120,85,15);
        doc.text(pdfSafe(wRef.reference||'Passage'),mgL,y);y+=lh(13)+3;
        if(!wRows){txtBlocks('Word Study data could not be loaded for this passage. Check your connection and export again.',9,'normal',[35,28,18]);continue;}
        txtBlocks(pdfSafe(wRows.map(function(e){return e.strongs+' ('+e.translit+') ['+e.ref+'] - '+e.strongsDef+(e.kjvDef?' KJV renderings: '+e.kjvDef:'');}).join('\n\n')),9,'normal',[35,28,18]);
      }
    }
    // ── MY CONCLUSIONS ────────────────────────────────────────────────
    var concl=(_qConcl&&_qConcl.root.innerHTML)||(cur.deep&&cur.deep.conclusions)||'';
    if(opts.conclusions&&concl.replace(/<[^>]*>/g,'').trim()){pb();section('My Conclusions');htmlTxt(concl,10,[30,25,15]);}
    // ── FOOTERS ───────────────────────────────────────────────────────
    var total=doc.internal.getNumberOfPages();
    for(var i=1;i<=total;i++){doc.setPage(i);doc.setFontSize(7.5);doc.setFont('helvetica','normal');doc.setTextColor(100,95,90);var footY=ph-26;doc.setFillColor(140,105,30);doc.rect(mgL,footY-4,cw,0.4,'F');doc.text('Arch\xe9 Pilgrim  \u2014  '+(activeRefText||'')+' \u2014 Page '+i+' of '+total,mgL,footY);}
    var fname=pdfSafe((cur.title||'study').replace(/[^a-z0-9]/gi,'_'))+'_'+(cur.date||'undated')+'.pdf';
    if(navigator.share&&/Mobi|Android/i.test(navigator.userAgent)){try{var blob=doc.output('blob'),file=new File([blob],fname,{type:'application/pdf'});await navigator.share({files:[file],title:cur.title||'Arche Pilgrim Study'});toast('PDF shared');return;}catch(e){ /* share failed or was cancelled: fall through to the normal download */ }}
    doc.save(fname);toast('PDF downloaded');
  }catch(e){logError('PDF Export',e);toast('PDF error: '+e.message);console.error(e);}
}

// ── SWIPE GESTURES ───────────────────────────────────────────────
/**
 * Attaches horizontal swipe gesture listeners to the main content area.
 * Within the Study tab, swipe left switches Notes → Study Tools; swipe right returns to Notes.
 */
function initSwipe(){
  var el=document.getElementById('desktop-main');
  if(!el)return;
  var sx=0,sy=0,threshold=60;
  el.addEventListener('touchstart',function(e){var t=e.touches[0];sx=t.clientX;sy=t.clientY;},{passive:true});
  el.addEventListener('touchend',function(e){
    var t=e.changedTouches[0];
    var dx=t.clientX-sx,dy=t.clientY-sy;
    if(Math.abs(dx)<threshold||Math.abs(dx)<Math.abs(dy)*1.5)return;
    if(!document.getElementById('scr-study').classList.contains('on'))return;
    var fieldOn=document.getElementById('scr-field').classList.contains('on');
    var deepOn=document.getElementById('scr-deep').classList.contains('on');
    if(dx<0&&fieldOn){if(cur)syncFromInputs();switchStudyTab('tools');}
    else if(dx>0&&deepOn){switchStudyTab('notes');}
  },{passive:true});
}


// ════════════════════════════════════════════════════════

// SECTION 19 — BACKUP & IMPORT
// Full data export to JSON, import from file, and clear-all data.
// Export includes studies, tags, and streak. Import merges by study ID.
// ════════════════════════════════════════════════════════

/** Triggers the hidden file input to open a file picker for JSON backup import. */
function importDataPrompt(){document.getElementById('import-file-input').click();}
/**
 * Reads a selected JSON backup file and merges studies, tags, and streak into the app.
 * Supports both legacy array format and the current object format {studies, tags, streak}.
 * Merges by study ID (updates existing; adds new). Uses tombstone merge for tags.
 * @param {HTMLInputElement} input - The file input element containing the selected file.
 */
function importDataFromFile(input){
  var file=input.files[0];if(!file)return;
  var reader=new FileReader();
  reader.onload=function(e){
    try{
      var payload=JSON.parse(e.target.result);
      // Support legacy array format and new object format {studies,tags,streak}
      var imported=(Array.isArray(payload)?payload:(Array.isArray(payload.studies)?payload.studies:[])).filter(function(s){return !s._tourDemo;}); // Study Tour samples are never restored (v4.49.2)
      if(!imported.length&&Array.isArray(payload))throw new Error('Invalid format');
      // v4.49.2: ask first, and save a safety copy so the restore can be undone from Settings > Data & Storage
      var _clash=imported.filter(function(s){return s.id&&studies.some(function(x){return x.id===s.id;});}).length;
      if(!confirm('Restore this backup file?\n\n'+imported.length+' stud'+(imported.length===1?'y':'ies')+' in the file: '+_clash+' will replace the matching stud'+(_clash===1?'y':'ies')+' on this device, the rest are added. Nothing else is deleted. Backups do not include AI results; the ones on this device are kept.\n\nA safety copy of your current data is saved first so you can undo.'))return;
      var _sc=makeSafetyCopy('Restore Backup file');
      if(_sc==='fail'&&!confirm('A safety copy could not be saved (device storage is nearly full), so this cannot be undone. Continue anyway?'))return;
      var added=0;
      imported.forEach(function(s){
        if(!s.id)return;
        migrateStudy(s);
        // Upsert: replace in-place if ID already exists, otherwise prepend as new
        var exists=studies.findIndex(function(x){return x.id===s.id;});
        if(exists>=0){carryAiResults(s,studies[exists]);studies[exists]=s;}else{studies.unshift(s);added++;} // keep this device's AI results (v4.49.2)
      });
      persist();
      // Restore tags if present
      if(!Array.isArray(payload)&&Array.isArray(payload.tags)&&payload.tags.length){
        var mergedTags=payload.tags.slice();
        TAGS.forEach(function(t){
          if(!mergedTags.find(function(r){return r.id===t.id;}))mergedTags.push(t);
        });
        var mergedDeleted=mergeDeletedTags(DELETED_TAGS,payload.deletedTags||[]);
        setTags(applyTagTombstones(mergedTags,mergedDeleted));
        DELETED_TAGS=mergedDeleted;
        persistDeletedTags();
        persistTags();
        // v4.63.5: an older backup can bring a deleted tag's id back onto a study; drop ids on the deleted list (only those)
        var _dead={};mergedDeleted.forEach(function(d){_dead[typeof d==='object'?d.id:d]=1;});
        var _tagFix=false;
        studies.forEach(function(s){if(Array.isArray(s.tags)&&s.tags.some(function(id){return _dead[id];})){s.tags=s.tags.filter(function(id){return !_dead[id];});_tagFix=true;}});
        if(_tagFix)persist();
        renderTagManager();
        renderTagPicker();
      }
      // Restore streak — most recent lastDay wins; tie goes to higher count
      if(!Array.isArray(payload)&&payload.streak&&payload.streak.lastDay){
        var localSk=JSON.parse(localStorage.getItem(SK_STREAK)||'{"lastDay":"","streak":0}');
        var fileSk=payload.streak;
        var winner;
        if(!localSk.lastDay||fileSk.lastDay>localSk.lastDay){winner=fileSk;}
        else if(fileSk.lastDay<localSk.lastDay){winner=localSk;}
        else{winner={lastDay:localSk.lastDay,streak:Math.max(localSk.streak||0,fileSk.streak||0)};}
        localStorage.setItem(SK_STREAK,JSON.stringify(winner));
      }
      // Scripture Memory: merged (never replaces), tombstone-aware. Old backups have no key.
      if(!Array.isArray(payload)&&payload.memoryVerses)memMergeRemote(payload.memoryVerses);
      // Reading Plans (v4.58.0): merged (never replaces), newest change per item wins. Old backups have no key.
      if(!Array.isArray(payload)&&payload.readingPlan)rpMergeRemote(payload.readingPlan);
      renderLib();
      // Transcripts: added only to studies that have none locally; never overwritten. Old backups have no key.
      var trP=(!Array.isArray(payload)&&payload.transcripts&&typeof payload.transcripts==='object')
        ?mediaImportTranscripts(payload.transcripts,studies.map(function(s){return s.id;})):Promise.resolve(0);
      trP.then(function(n){
        toast('Imported '+imported.length+' studies ('+(added)+' new)'+(n?' + '+n+' transcript'+(n===1?'':'s'):''));
        if(cur)trRefresh();
      });
    }catch(err){logError('Import Studies',err);toast('Import failed: '+err.message);}
  };
  reader.readAsText(file);
  input.value='';
}


// ════════════════════════════════════════════════════════

// SECTION 20 — SHARE & DEEP LINKS
// Share app via Web Share API; share individual studies via encoded URL hash.
// checkImportHash() handles incoming shared study links on app load.
// ════════════════════════════════════════════════════════

/**
 * Shares the Pilgrim app via the Web Share API, or falls back to clipboard copy.
 */
/**
 * Opens the Joshua 1:8 cornerstone verse modal.
 */
function openVerseModal(){var o=document.getElementById('verse-modal');if(o)o.classList.add('on');}
/**
 * Closes the Joshua 1:8 verse modal.
 */
function closeVerseModal(){var o=document.getElementById('verse-modal');if(o)o.classList.remove('on');}
/** Shares the app link: the phone's share sheet if available, then the clipboard, then a manual copy box. */
function shareApp(){
  // Three-tier fallback: native share API → clipboard write → manual copy modal
  var url=APP_SHARE_URL;
  var text='I\'ve been using Arché · Pilgrim for Bible study and thought you\'d love it. It\'s free, works right in your browser — no install needed, and includes AI-powered study tools.\n\nOpen the app here: '+url;
  if(navigator.share){navigator.share({title:'Arché · Pilgrim',text:text,url:url}).catch(function(){});
  }else if(navigator.clipboard){navigator.clipboard.writeText(text).then(function(){toast('Invite copied to clipboard!');}).catch(function(){promptCopyFallback(text);});
  }else{promptCopyFallback(text);}
}
/**
 * Shares a deep link for the currently open study.
 * Syncs form inputs before encoding to ensure the latest data is included.
 */
function shareStudyLink(){if(!cur){toast('No study open');return;}syncFromInputs(true);shareStudyLinkById(cur.id);}
/**
 * Encodes a study as a base64 URL hash and shares or copies the resulting deep link.
 * AI tool results are stubbed as '__shared__' and scripture text is stripped before encoding.
 * @param {string} id - The ID of the study to share.
 */
function shareStudyLinkById(id){
  var s=studies.find(function(x){return x.id===id;});if(!s){toast('Study not found');return;}
  var AI_KEYS=['lexical','grammar','historical','cultural','crossrefs','lexical_book','grammar_book','historical_book','cultural_book','crossrefs_book'];
  var copy=JSON.parse(JSON.stringify(s));
  if(copy.resources)copy.resources=copy.resources.map(function(r){return Object.assign({},r,{dataUrl:'',ocrStatus:r.ocrStatus==='done'?'done':'pending'});});
  // Stub AI results as '__shared__' and strip scripture text — keeps the payload short
  if(copy.refs)copy.refs=copy.refs.map(function(ref){var r=Object.assign({},ref);r.scriptureText='';if(r.deep){r.deep=Object.assign({},r.deep);AI_KEYS.forEach(function(k){if(r.deep[k])r.deep[k]='__shared__';});}return r;});
  try{
    var json=JSON.stringify(copy);
    // encodeURIComponent handles non-ASCII; unescape converts to Latin-1 for btoa
    var encoded=btoa(unescape(encodeURIComponent(json)));
    var title=s.title||'Bible Study';
    var ref0=(s.refs&&s.refs[0]&&s.refs[0].reference)||'';
    var shareText='Check out this study'+(ref0?' on '+ref0:'')+' from Arché · Pilgrim:';
    // Try a short server-side link first (fixes Gmail/native-target 400 on long URLs);
    // fall back to the raw base64 hash link if the proxy call fails for any reason.
    _getShortShareUrl(encoded).then(function(shortUrl){
      var url=shortUrl||(PRIVATE_APP_URL+'#study='+encoded);
      _dispatchShare(url,title,shareText);
    });
  }catch(e){logError('Generate Share Link',e);toast('Could not generate link: '+e.message);}
}
/**
 * Requests a short share slug from the arche-proxy /share route.
 * Returns null (never rejects) so the caller can fall back to the raw-hash URL.
 * @param {string} encoded - The base64-encoded study payload.
 * @returns {Promise<string|null>}
 */
function _getShortShareUrl(encoded){
  return fetch(WORKER_URL+'/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload:encoded})})
    .then(function(r){if(!r.ok)throw new Error('share http '+r.status);return r.json();})
    .then(function(d){return d&&d.slug?PRIVATE_APP_URL+'#share='+d.slug:null;})
    .catch(function(){return null;});
}
/**
 * Hands a finished share URL to the native share sheet, falling back to clipboard copy.
 * @param {string} url - The URL to share.
 * @param {string} title - Share sheet title.
 * @param {string} shareText - Share sheet body text.
 */
function _dispatchShare(url,title,shareText){
  // 1. Native share sheet — best on iOS and Android, handles URL cleanly
  if(navigator.share){
    navigator.share({title:title,text:shareText,url:url}).catch(function(e){
      if(e.name!=='AbortError'){
        // share failed for non-cancel reason — fall to clipboard
        _copyUrlToClipboard(url);
      }
    });
    return;
  }
  // 2. Clipboard — works on PC and Android Chrome
  _copyUrlToClipboard(url);
}
/**
 * Copies a URL to the clipboard, falling back to the copy-link modal if unavailable.
 * @param {string} url - The URL string to copy.
 */
function _copyUrlToClipboard(url){
  if(navigator.clipboard){
    navigator.clipboard.writeText(url).then(function(){toast('Link copied to clipboard!');}).catch(function(){promptCopyFallback(url);});
  } else {promptCopyFallback(url);}
}
/**
 * Opens the copy-link overlay and pre-fills the textarea for manual clipboard copy.
 * Used as a fallback when the Clipboard API is unavailable.
 * @param {string} url - The URL or text to display in the copy modal.
 */
function promptCopyFallback(url){
  var ta=document.getElementById('copylink-textarea');
  if(ta){ta.value=url;}
  document.getElementById('copylink-overlay').classList.add('on');
  setTimeout(function(){if(ta){ta.focus();ta.select();}},200);
}
/**
 * Copies the URL from the copy-link modal textarea to the clipboard and closes the overlay.
 */
function copyLinkFromModal(){
  var ta=document.getElementById('copylink-textarea');
  if(!ta)return;
  if(navigator.clipboard){
    navigator.clipboard.writeText(ta.value).then(function(){toast('Link copied!');closeOverlay('copylink-overlay');}).catch(function(){ta.select();toast('Select all and copy manually');});
  } else {ta.select();toast('Select all and copy manually');}
}
/**
 * Checks the URL hash on app load for an incoming shared study deep link.
 * If found, decodes the base64 payload and opens the import confirmation overlay.
 */
function checkImportHash(){
  var hash=window.location.hash||'';
  if(hash.indexOf('#share=')===0){_importFromShareSlug(hash.slice(7));return;}
  try{
    if(!hash.startsWith('#study='))return;
    // Reverse of the share encode: atob → escape → decodeURIComponent handles non-ASCII
    _openImportPreview(_decodeSharedStudy(hash.slice(7)));
  }catch(e){ // v4.56.0: a broken #study= link now says so (was silent)
    toast('That share link could not be opened. Ask for a new one.');window.location.hash='';
  }
}
/**
 * Decodes the base64 study payload of a share link. Throws if it is not a valid study.
 * @param {string} encoded - Base64 payload (from #study= or from the /share route).
 * @returns {Object} The shared study object.
 */
function _decodeSharedStudy(encoded){
  var s=JSON.parse(decodeURIComponent(escape(atob(encoded))));
  if(!s||!s.id)throw new Error('not a study');
  return s;
}
/**
 * Shows the import card for a shared study (title, reference, teacher, date). Text is escaped
 * because the study comes from another person (v4.57.0).
 * @param {Object} s - The decoded shared study.
 */
function _openImportPreview(s){
  _importPending=s;
  var preview=document.getElementById('import-preview');
  if(preview){var ref0=(s.refs&&s.refs[0]&&s.refs[0].reference)||s.reference||'';preview.innerHTML='<strong style="color:var(--txt1);font-family:\'EB Garamond\',serif;font-size:16px">'+escHtml(s.title||'Untitled Study')+'</strong><br><span style="color:var(--gold);font-size:13px">'+escHtml(ref0||'No reference')+'</span>'+(s.teacher?'<br><span style="font-size:12px;color:var(--txt3)">'+escHtml(s.teacher)+'</span>':'')+'<br><span style="font-size:11px;color:var(--txt4)">'+fmtDate(s.date)+'</span>';}
  document.getElementById('import-overlay').classList.add('on');
}
/**
 * Opens a short share link (#share=<slug>): fetches the study from the arche-proxy /share route
 * and shows the normal import card. Says so if the link has expired (14 days) or cannot be reached.
 * @param {string} slug - The 8-character share code from the link.
 */
function _importFromShareSlug(slug){
  if(!/^[a-z0-9]{8}$/.test(slug)){toast('That share link could not be opened. Ask for a new one.');window.location.hash='';return;}
  fetch(WORKER_URL+'/share/'+slug)
    .then(function(r){
      if(r.status===404){toast('This share link has expired. Ask for a new one.');window.location.hash='';return null;}
      if(!r.ok)throw new Error('share http '+r.status);
      return r.json();
    })
    .then(function(d){
      if(!d)return;
      _openImportPreview(_decodeSharedStudy(d.payload));
    })
    .catch(function(e){logError('Open Share Link',e);toast('Could not open that share link. Check your connection and try again.');window.location.hash='';});
}
/**
 * Confirms and saves the pending shared study import from _importPending.
 * Adds or replaces the study, persists, re-renders the library, and clears the URL hash.
 * Auto-fetches missing scripture for shared studies when online.
 */
function confirmImportLink(){
  if(!_importPending)return;
  var s=_importPending;_importPending=null;
  var exists=studies.findIndex(function(x){return x.id===s.id;});
  if(exists>=0)studies[exists]=s;else studies.unshift(s);
  persist();renderLib();closeOverlay('import-overlay');window.location.hash='';
  var ref0=(s.refs&&s.refs[0]&&s.refs[0].reference)||s.reference||'';
  toast('Study imported: '+(s.title||ref0||'Untitled'));

  // Auto-fetch missing scripture for all refs (shared studies have scriptureText stripped)
  if(online){setTimeout(function(){fetchAllMissingScripture(s);},600);}
}
/**
 * Fetches scripture text for all refs in a study that are missing it.
 * Used after importing a shared study where scripture was stripped before encoding.
 * @param {Object} s - The study object whose refs need scripture populated.
 */
async function fetchAllMissingScripture(s){
  if(!s||!s.refs||!s.refs.length)return;
  var fetched=0;
  for(var i=0;i<s.refs.length;i++){
    var r=s.refs[i];
    if(!r.reference||r.scriptureText)continue; // no ref string, or scripture already populated
    if(r.pastedTranslation)continue; // pasted text has no API ref — can't auto-fetch
    try{
      var trans=r.translation||'esv';
      var text=trans==='esv'?await getESV(r.reference):await getBibleAPI(r.reference,trans);
      if(text){r.scriptureText=text;fetched++;}
    }catch(e){/* silently skip failed refs */}
  }
  if(fetched>0){
    // Update in studies array and persist
    var idx=studies.findIndex(function(x){return x.id===s.id;});
    if(idx>=0)studies[idx]=s;
    persist();
    toast('Scripture loaded for '+fetched+' passage'+(fetched!==1?'s':''));
  }
}
/** Opens the clear-all confirmation overlay. */
function clearAll(){document.getElementById('clearall-overlay').classList.add('on');}
/**
 * Confirms clear-all (v4.49.2): saves one safety copy, then removes EVERYTHING stored for the active user
 * (studies, photos, Memory, reading plan progress, words, tags + tombstones, settings, TTS settings, streak, tour/onboarding flags,
 * error + diagnostic logs, transcripts/audio) and reloads so the app boots fresh. The login stays.
 * The safety copy is kept so Settings > Data & Storage can undo this.
 */
function confirmClearAll(){
  var sc=makeSafetyCopy('Clear All Data');
  if(sc==='fail'&&!confirm('A safety copy could not be saved (device storage is nearly full), so this cannot be undone. Delete everything anyway?'))return;
  closeOverlay('clearall-overlay');
  var suffix='_'+ACTIVE_USER,keep='bsn_safety_snapshot_'+ACTIVE_USER;
  try{
    var del=[];
    for(var i=0;i<localStorage.length;i++){
      var k=localStorage.key(i);
      if(k===keep)continue;
      // This user's namespaced keys only; never another user's, and never the login cache
      if(k.indexOf('bsn_')===0&&k.slice(-suffix.length)===suffix)del.push(k);
      else if(k.indexOf('bsn_')===0&&k.indexOf(suffix+'_')>0)del.push(k); // e.g. bsn_streak_<user>_tourbak, bsn_memverses_<user>_corrupt
    }
    del.forEach(function(k){localStorage.removeItem(k);});
  }catch(e){logError('Clear All Data',e);}
  mediaClearAll().then(function(){
    toast('All data cleared \u2014 reloading');
    setTimeout(function(){location.reload();},600);
  });
}

// ════════════════════════════════════════════════════════

// SECTION 21 — SETTINGS
// User settings read/write, scripture mode, and default translation.
// loadSett() initializes from localStorage; saveSettings() persists.
// ════════════════════════════════════════════════════════

/**
 * Loads user settings from localStorage into the sett object.
 * Applies defaults for scrMode, defaultTrans, and diagFeedback if missing, then updates UI.
 */
function loadSett(){try{var s=JSON.parse(localStorage.getItem(SK_SETT));if(s)Object.assign(sett,s);
  // Apply defaults for any settings key absent from the stored object
  if(!sett.scrMode)sett.scrMode='auto';if(!sett.defaultTrans)sett.defaultTrans='esv';if(typeof sett.diagFeedback==='undefined')sett.diagFeedback=false;
  if(!sett.theme)sett.theme='light';if(!sett.fontFamily)sett.fontFamily='original';if(typeof sett.fontScale!=='number')sett.fontScale=1;
  updateDefaultTransUI();applyAppearance();}catch(e){ /* unreadable saved settings: keep the defaults */ }}
/**
 * Sets the default Bible translation, persists settings, and updates the translation UI.
 * @param {string} val - Translation abbreviation (e.g. 'esv', 'nasb', 'nkjv').
 */
function setDefaultTrans(val){
  sett.defaultTrans=val;
  localStorage.setItem(SK_SETT,JSON.stringify(sett));
  updateDefaultTransUI();
  toast((val.charAt(0).toUpperCase()+val.slice(1))+' set as default translation');
}
/**
 * Highlights the active default translation tile in the settings panel.
 * Iterates all known translation IDs and toggles the 'trans-default' class.
 */
function updateDefaultTransUI(){
  var def=sett.defaultTrans||'esv';
  ['esv','kjv','nasb','nkjv','niv','nlt','csb','net','amp','msg','asv','web','ylt','darby'].forEach(function(t){
    var el=document.getElementById('trans-tile-'+t);
    if(el){if(t===def)el.classList.add('trans-default');else el.classList.remove('trans-default');}
  });
}
/** Persists the current sett object to localStorage and shows a confirmation toast. */
function saveSettings(){localStorage.setItem(SK_SETT,JSON.stringify(sett));toast('Settings saved');}

// ── APPEARANCE (theme, content font, content font-size) ──────────────────
// Added Sep 9 2026 in response to a real readability complaint (light gold
// text on a near-black background caused a halation/blur effect for at
// least one tester). Scope is deliberately split in two:
//   - Theme (light/dark) recolors the WHOLE app — cheap, it's one CSS
//     variable block swap via html[data-theme].
//   - Font family + size apply ONLY to reading/writing content — scripture
//     text, Field Notes/Outline/Conclusions editors (all share .ql-editor),
//     AI Study Tools output (.aicontent), Lexicon results (#lexicon-result
//     and its .lex-* classes, including the Word Study sense picker which
//     renders inside it), and Word List cards (.word-card-*). App chrome
//     (nav, buttons, headers, settings screens themselves) intentionally
//     keeps the fixed EB Garamond/Crimson Pro pair at fixed sizes — see
//     --font-display/--font-body vs --content-scale in the stylesheet.
// Parchment (light) is the default as of v4.34.0; dark is opt-in.

/** Applies sett.theme/fontFamily/fontScale to the document. Call after any load or change. */
function applyAppearance(){
  document.documentElement.setAttribute('data-theme',sett.theme==='dark'?'dark':'light');
  var f=FONT_OPTIONS.find(function(x){return x.key===sett.fontFamily;})||FONT_OPTIONS[0];
  document.documentElement.style.setProperty('--font-display',f.display);
  document.documentElement.style.setProperty('--font-body',f.body);
  document.documentElement.style.setProperty('--content-scale',String(sett.fontScale||1));
  updateThemeUI();updateFontFamilyUI();updateFontScaleUI();
}
/**
 * Sets the color theme ('light' parchment or 'dark' original), persists,
 * applies, and updates the toggle UI.
 * @param {string} val - 'light' or 'dark'.
 */
function setTheme(val){
  sett.theme=(val==='dark')?'dark':'light';
  localStorage.setItem(SK_SETT,JSON.stringify(sett));
  applyAppearance();
}
/**
 * Sets the content-area font family by FONT_OPTIONS key, persists, applies,
 * and updates the font-tile grid's active state.
 * @param {string} key - One of FONT_OPTIONS[].key.
 */
function setFontFamily(key){
  if(!FONT_OPTIONS.some(function(f){return f.key===key;}))return;
  sett.fontFamily=key;
  localStorage.setItem(SK_SETT,JSON.stringify(sett));
  applyAppearance();
}
/**
 * Steps the content font-size up or down through FONT_SCALE_STEPS, clamped
 * at the ends. Persists, applies, and updates the A-/A+ label + disabled state.
 * @param {number} dir - +1 to grow, -1 to shrink.
 */
function adjustFontScale(dir){
  var steps=FONT_SCALE_STEPS;
  var cur=typeof sett.fontScale==='number'?sett.fontScale:1;
  var i=steps.reduce(function(best,v,idx){return Math.abs(v-cur)<Math.abs(steps[best]-cur)?idx:best;},0);
  i=Math.max(0,Math.min(steps.length-1,i+(dir>0?1:-1)));
  sett.fontScale=steps[i];
  localStorage.setItem(SK_SETT,JSON.stringify(sett));
  applyAppearance();
}
/** Highlights the active theme button in Settings > Appearance. */
function updateThemeUI(){
  var isDark=sett.theme==='dark';
  var btnLight=document.getElementById('theme-btn-light'),btnDark=document.getElementById('theme-btn-dark');
  if(!btnLight||!btnDark)return;
  if(isDark){
    btnDark.style.background='var(--gold)';btnDark.style.color='var(--bg0)';btnDark.style.fontWeight='600';
    btnLight.style.background='none';btnLight.style.color='var(--txt3)';btnLight.style.fontWeight='400';
  } else {
    btnLight.style.background='var(--gold)';btnLight.style.color='var(--bg0)';btnLight.style.fontWeight='600';
    btnDark.style.background='none';btnDark.style.color='var(--txt3)';btnDark.style.fontWeight='400';
  }
}
/** Renders the 11-tile font-family grid in Settings > Appearance and marks the active choice. */
function renderFontTiles(){
  var grid=document.getElementById('font-tile-grid');if(!grid)return;
  grid.innerHTML=FONT_OPTIONS.map(function(f){
    var active=sett.fontFamily===f.key;
    return '<div class="font-tile'+(active?' font-default':'')+'" data-font-key="'+f.key+'" onclick="setFontFamily(\''+f.key+'\')">'+
      '<div class="font-tile-label">'+escHtml(f.label)+'</div>'+
      '<div class="font-tile-preview" style="font-family:'+f.body+'">Aa</div>'+
    '</div>';
  }).join('');
}
/** Updates font-tile active-state classes without a full re-render (cheap path for applyAppearance). */
function updateFontFamilyUI(){
  var grid=document.getElementById('font-tile-grid');if(!grid)return;
  if(!grid.children.length){renderFontTiles();return;}
  Array.prototype.forEach.call(grid.children,function(el){
    el.classList.toggle('font-default',el.getAttribute('data-font-key')===sett.fontFamily);
  });
}
/** Updates the font-scale percentage label and disables A-/A+ at the ends of FONT_SCALE_STEPS. */
function updateFontScaleUI(){
  var label=document.getElementById('font-scale-label');
  var minus=document.getElementById('font-scale-minus'),plus=document.getElementById('font-scale-plus');
  var notesMinus=document.getElementById('notes-font-minus-btn'),notesPlus=document.getElementById('notes-font-btn');
  var steps=FONT_SCALE_STEPS;
  var cur=typeof sett.fontScale==='number'?sett.fontScale:1;
  var i=steps.reduce(function(best,v,idx){return Math.abs(v-cur)<Math.abs(steps[best]-cur)?idx:best;},0);
  if(label)label.textContent=Math.round(steps[i]*100)+'%';
  if(minus)minus.disabled=(i===0);
  if(plus)plus.disabled=(i===steps.length-1);
  if(notesMinus)notesMinus.disabled=(i===0);
  if(notesPlus)notesPlus.disabled=(i===steps.length-1);
}

// ── TRANSLATION SPECTRUM ─────────────────────────────────────────
var TRANS_DATA=[
  {abbr:'YLT',name:"Young's Literal Translation",year:1862,available:true,philosophy:'Strictly Word-for-Word',producers:'Robert Young, Scottish theologian and lexicographer, working alone.',purpose:'Designed for serious scholars who wanted to study the Bible\'s original structure without knowing Hebrew or Greek. Extremely literal — even at the cost of natural English.',notes:'Young also produced Young\'s Analytical Concordance. The YLT renders Hebrew imperfect tense as present tense throughout, which is unusual and often jarring but theologically intentional.'},
  {abbr:'Darby',name:'Darby Bible',year:1890,available:true,philosophy:'Word-for-Word',producers:'John Nelson Darby, founder of the Plymouth Brethren movement, working largely alone.',purpose:'Produced for serious students of prophecy and dispensational theology. Darby wanted a translation stripped of ecclesiastical tradition and rendered with maximum precision.',notes:'Darby\'s translation work was influential in shaping dispensationalism and the modern understanding of the Rapture. His Greek and Hebrew scholarship was respected even by critics. Widely used in Brethren assemblies worldwide.'},
  {abbr:'ASV',name:'American Standard Version',year:1901,available:true,philosophy:'Word-for-Word',producers:'A large committee of American and British scholars, revising the 1881 Revised Version for American audiences.',purpose:'Built for scholarly accuracy and study. Aimed to correct perceived weaknesses of the KJV while retaining a formal, reverent tone.',notes:'Often called "the Rock of Biblical Honesty" for its precision. Became the base text for many later translations including the NASB and RSV. Uses "Jehovah" for the divine name.'},
  {abbr:'NASB',name:'New American Standard Bible',year:1971,available:true,philosophy:'Word-for-Word',producers:'The Lockman Foundation, a team of 58 evangelical scholars.',purpose:'Created to update the ASV with modern scholarship while maintaining strict word-for-word accuracy. Widely regarded as one of the most literal modern translations available.',notes:'Updated in 1995 and again in 2020 (NASB 2020). Preferred by many pastors and seminarians for verse-by-verse study. Known for its use of italics to indicate words added for English clarity.'},
  {abbr:'KJV',name:'King James Version',year:1611,available:true,philosophy:'Word-for-Word',producers:'47 Church of England scholars working in six committees, commissioned by King James I.',purpose:'Produced to be the authoritative English Bible for the Anglican Church, replacing earlier competing translations. Intended to be read aloud in public worship.',notes:'The most printed book in history. Its literary influence on English is unmatched — hundreds of common phrases originate in the KJV. Based on the Textus Receptus Greek text and Masoretic Hebrew text.'},
  {abbr:'NKJV',name:'New King James Version',year:1982,available:true,philosophy:'Word-for-Word',producers:'130 scholars commissioned by Thomas Nelson Publishers.',purpose:'Modernized the KJV\'s archaic language while preserving its literary style, theological tradition, and Textus Receptus base text. Aimed at KJV readers wanting updated readability.',notes:'Retains the traditional verse structure and style that KJV readers love while removing "thee," "thou," and archaic verb forms. Footnotes compare manuscript differences with other textual traditions.'},
  {abbr:'WEB',name:'World English Bible',year:2000,available:true,philosophy:'Word-for-Word',producers:'Michael Paul Johnson and a team of volunteers, revising the ASV.',purpose:'Created specifically to be a public domain modern English Bible — free to use, print, and distribute with no copyright restrictions anywhere in the world.',notes:'One of the few modern translations in the public domain. Based on the ASV but updates archaic language. Uses "Yahweh" for the divine name. Widely used in Bible software, apps, and international distribution where licensing is a barrier.'},
  {abbr:'RSV',name:'Revised Standard Version',year:1952,available:false,philosophy:'Essentially Literal',producers:'National Council of Churches — a large committee of Protestant scholars.',purpose:'An official revision of the ASV intended to be suitable for both private reading and public worship. Aimed at a broad Protestant audience.',notes:'Controversial in some evangelical circles for rendering Isaiah 7:14 as "young woman" rather than "virgin." Served as the base for the NRSV and ESV. Widely used in mainline Protestant and Catholic contexts.'},
  {abbr:'ESV',name:'English Standard Version',year:2001,available:true,philosophy:'Essentially Literal',producers:'Crossway — over 100 evangelical scholars led by J.I. Packer as general editor, revising the RSV.',purpose:'Created for evangelical Christians who wanted a rigorous, essentially literal translation rooted in Reformed theological tradition. Designed for both personal study and corporate worship.',notes:'Quickly became one of the most widely adopted modern translations in evangelical churches. Updated in 2007, 2011, and 2016. The 2016 revision was made permanent after controversy over changes to gender language.'},
  {abbr:'NET',name:'New English Translation',year:2005,available:true,philosophy:'Essentially Literal',producers:'Biblical Studies Press — a team of 25+ evangelical scholars.',purpose:'Designed as a digital-first translation built around transparency. The NET Bible is famous for its 60,000+ translator notes explaining every significant decision.',notes:'Freely available online under a generous license. The translator notes make it uniquely educational — readers can see exactly why a word was translated a particular way. Popular in academic and online study contexts.'},
  {abbr:'CSB',name:'Christian Standard Bible',year:2017,available:true,philosophy:'Optimal Equivalence',producers:'Holman Bible Publishers — over 100 scholars from 17 denominations.',purpose:'Aimed at the center of the spectrum — accurate enough for study, readable enough for everyday use. Replaces the HCSB with improved consistency and a wider ecumenical team.',notes:'Uses "Messiah" instead of "Christ" in the OT and "LORD" in all caps for the divine name. Designed to be the primary translation for LifeWay and Southern Baptist resources.'},
  {abbr:'HCSB',name:'Holman Christian Standard Bible',year:2004,available:false,philosophy:'Optimal Equivalence',producers:'Holman Bible Publishers with 90 scholars from 17 denominations.',purpose:'Sought a middle path between formal and dynamic equivalence. Introduced the term "Optimal Equivalence" to describe its philosophy.',notes:'Predecessor to the CSB (2017). Notable for rendering the divine name as "Yahweh" in the OT where contextually significant — a choice that influenced later translations.'},
  {abbr:'NIV',name:'New International Version',year:1978,available:true,philosophy:'Thought-for-Thought',producers:'Biblica (International Bible Society) — over 100 scholars from English-speaking countries.',purpose:'Created to be the most readable and broadly accessible modern translation for everyday Christians. Prioritizes natural English over structural similarity to the original.',notes:'The world\'s best-selling modern Bible translation. Updated in 1984, 2011. The 2011 revision introduced gender-inclusive language which was controversial in some evangelical circles. Excellent for devotional reading and new believers.'},
  {abbr:'AMP',name:'Amplified Bible',year:1965,available:true,philosophy:'Expanded / Thought-for-Thought',producers:'The Lockman Foundation, working from the ASV base text.',purpose:'Designed to "amplify" the text by including multiple English words to capture the range of meaning in a single original-language term. Intended to give readers a richer sense of the original without knowing Greek or Hebrew.',notes:'Brackets and parentheses contain alternate readings or explanatory additions. Updated in 2015. Particularly popular in Charismatic and Word of Faith circles for its expansive, layered readings.'},
  {abbr:'NLT',name:'New Living Translation',year:1996,available:true,philosophy:'Thought-for-Thought',producers:'Tyndale House Publishers — over 90 scholars revising The Living Bible paraphrase.',purpose:'Moved from a paraphrase to a full translation, aimed at making Scripture immediately understandable for modern readers, especially those new to the Bible or with limited reading backgrounds.',notes:'A revision of Kenneth Taylor\'s The Living Bible (1971). The NLT 2nd edition (2004) significantly improved accuracy. Widely used in children\'s ministry, devotionals, and outreach contexts.'},
  {abbr:'MSG',name:'The Message',year:2002,available:true,philosophy:'Paraphrase',producers:'Eugene H. Peterson, a pastor and scholar, working alone over 10 years.',purpose:'Written to recapture the original impact of Scripture — the surprise, challenge, and freshness it would have had for its first hearers. Aimed at people who have become numb to traditional Bible language.',notes:'Not a translation in the technical sense but a paraphrase — Peterson rendered meaning rather than words. Controversial in study contexts but widely appreciated for devotional and pastoral use. Peterson also wrote "A Long Obedience in the Same Direction."'}
];
window.TRANS_DATA=TRANS_DATA;
var TRANS_AVAILABLE_IDS=['YLT','ASV','KJV','ESV','Darby','WEB','NKJV','NET','AMP','CSB','NLT','MSG','NASB','NIV'];
window.TRANS_AVAILABLE_IDS=TRANS_AVAILABLE_IDS;


// ════════════════════════════════════════════════════════

// SECTION 23 — BOOK PICKER
// Three-stage passage picker: Testament → Book → Chapter.
// bpOpen() launches; bpConfirm() resolves to the f-ref input.
// ════════════════════════════════════════════════════════
var BP_BOOKS={
  OT:[
    {n:'Genesis',c:50},{n:'Exodus',c:40},{n:'Leviticus',c:27},{n:'Numbers',c:36},{n:'Deuteronomy',c:34},
    {n:'Joshua',c:24},{n:'Judges',c:21},{n:'Ruth',c:4},{n:'1 Samuel',c:31},{n:'2 Samuel',c:24},
    {n:'1 Kings',c:22},{n:'2 Kings',c:25},{n:'1 Chronicles',c:29},{n:'2 Chronicles',c:36},
    {n:'Ezra',c:10},{n:'Nehemiah',c:13},{n:'Esther',c:10},{n:'Job',c:42},{n:'Psalms',c:150},
    {n:'Proverbs',c:31},{n:'Ecclesiastes',c:12},{n:'Song of Solomon',c:8},{n:'Isaiah',c:66},
    {n:'Jeremiah',c:52},{n:'Lamentations',c:5},{n:'Ezekiel',c:48},{n:'Daniel',c:12},{n:'Hosea',c:14},
    {n:'Joel',c:3},{n:'Amos',c:9},{n:'Obadiah',c:1},{n:'Jonah',c:4},{n:'Micah',c:7},
    {n:'Nahum',c:3},{n:'Habakkuk',c:3},{n:'Zephaniah',c:3},{n:'Haggai',c:2},{n:'Zechariah',c:14},
    {n:'Malachi',c:4}
  ],
  NT:[
    {n:'Matthew',c:28},{n:'Mark',c:16},{n:'Luke',c:24},{n:'John',c:21},{n:'Acts',c:28},
    {n:'Romans',c:16},{n:'1 Corinthians',c:16},{n:'2 Corinthians',c:13},{n:'Galatians',c:6},
    {n:'Ephesians',c:6},{n:'Philippians',c:4},{n:'Colossians',c:4},{n:'1 Thessalonians',c:5},
    {n:'2 Thessalonians',c:3},{n:'1 Timothy',c:6},{n:'2 Timothy',c:4},{n:'Titus',c:3},
    {n:'Philemon',c:1},{n:'Hebrews',c:13},{n:'James',c:5},{n:'1 Peter',c:5},{n:'2 Peter',c:3},
    {n:'1 John',c:5},{n:'2 John',c:1},{n:'3 John',c:1},{n:'Jude',c:1},{n:'Revelation',c:22}
  ]
};
var _bpTestament='OT',_bpBook=null,_bpChapter=null,_bpMode='field';
/**
 * Opens the book picker overlay, resets selection state, and displays Stage 1 (Book).
 * @param {string} [mode] - 'field' (default, writes to Notes' #f-ref) or 'read' (writes to Read tab's #read-ref).
 */
function bpOpen(mode){
  _bpMode=mode||'field';
  _bpBook=null;_bpChapter=null;
  bpSetTestament(_bpTestament);
  bpGoStage(1);
  document.getElementById('bp-overlay').classList.add('on');
}
/** Closes the book picker overlay. */
function bpClose(){document.getElementById('bp-overlay').classList.remove('on');}
/**
 * Sets the active testament (OT/NT), highlights the tab, and renders the book grid.
 * @param {string} t - Testament identifier: 'OT' or 'NT'.
 */
function bpSetTestament(t){
  _bpTestament=t;
  document.getElementById('bp-ot-btn').classList.toggle('on',t==='OT');
  document.getElementById('bp-nt-btn').classList.toggle('on',t==='NT');
  var books=BP_BOOKS[t];
  // Escape single quotes in book names so they survive the inline onclick attribute
  document.getElementById('bp-book-grid').innerHTML=books.map(function(b){
    return '<button class="bp-pill" onclick="bpPickBook(\''+b.n.replace(/'/g,'\\\'')+'\')">'+b.n+'</button>';
  }).join('');
}
/**
 * Selects a book, builds the chapter grid, and advances to Stage 2.
 * @param {string} name - The canonical book name (e.g. 'John', '1 Corinthians').
 */
function bpPickBook(name){
  _bpBook=name;
  var book=BP_BOOKS[_bpTestament].find(function(b){return b.n===name;});
  document.getElementById('bp-hdr-title').textContent=name;
  var chs=[];for(var i=1;i<=book.c;i++)chs.push(i);
  document.getElementById('bp-ch-grid').innerHTML=chs.map(function(n){
    return '<button class="bp-ch-pill" onclick="bpPickChapter('+n+')">'+n+'</button>';
  }).join('');
  bpGoStage(2);
}
/**
 * Selects a chapter, updates the preview label, and advances to Stage 3 (verse input).
 * @param {number} n - The chapter number selected.
 */
function bpPickChapter(n){
  _bpChapter=n;
  document.getElementById('bp-hdr-title').textContent=_bpBook+' '+n;
  document.getElementById('bp-sel-preview').textContent=_bpBook+' '+n+':';
  document.getElementById('bp-verse-input').value='';
  bpGoStage(3);
  setTimeout(function(){document.getElementById('bp-verse-input').focus();},350);
}
/**
 * Updates the selection preview label in Stage 3 as the user types a verse range.
 */
function bpUpdatePreview(){
  var v=document.getElementById('bp-verse-input').value.trim();
  document.getElementById('bp-sel-preview').textContent=_bpBook+' '+_bpChapter+(v?':'+v:'');
}
/**
 * Confirms the book-picker selection, writes the reference to #f-ref,
 * updates the active ref object, re-renders pills, and triggers scripture fetch.
 */
function bpConfirm(){
  var v=document.getElementById('bp-verse-input').value.trim();
  if(!v){toast('Please enter a verse or range');return;}
  if(!/^\d+(\s*[-\u2013]\s*\d+)?$/.test(v)){toast('Enter a verse number (e.g. 1-5)');return;} // v4.55.0: block text like "xyz"
  var ref=_bpBook+' '+_bpChapter+':'+v;
  if(_bpMode==='read'){
    var rref=document.getElementById('read-ref');
    if(rref)rref.value=ref;
    bpClose();
    fetchReadChapter();
    return;
  }
  var fref=document.getElementById('f-ref');
  if(fref){fref.value=ref;var ar=activeRef();if(ar)ar.reference=ref;}
  // Re-render pills, update the bar ref label, then fetch scripture for the new reference
  renderRefPills('f-ref-pills','field');updateBarRefLabel();
  bpClose();
  fetchScr();
}
/**
 * Navigates back one stage in the book picker (Stage 3 → 2 → 1).
 */
function bpBack(){
  // Stage 3 → 2: restore book title; Stage 2 → 1: restore default header
  if(document.getElementById('bp-stage3').classList.contains('on')){bpGoStage(2);document.getElementById('bp-hdr-title').textContent=_bpBook;}
  else if(document.getElementById('bp-stage2').classList.contains('on')){bpGoStage(1);document.getElementById('bp-hdr-title').textContent='Choose Book';}
}
/**
 * Shows the given stage panel and hides the others; toggles the back button visibility.
 * @param {number} n - Stage number to display (1 = book, 2 = chapter, 3 = verse).
 */
function bpGoStage(n){
  // Toggle each stage panel; hide the back button on Stage 1 (no previous stage)
  [1,2,3].forEach(function(i){document.getElementById('bp-stage'+i).classList.toggle('on',i===n);});
  document.getElementById('bp-back-btn').style.display=n===1?'none':'flex';
}
// ── END BOOK PICKER ───────────────────────────────────────────

// ── READ TAB — Bible Reader (standalone chapter view) ───────────────────────
// Fetches the FULL chapter containing the requested reference (not just the
// verse range) so the user can read in context, then scrolls to and briefly
// highlights the specific verse that was the entry point. Translation choice
// here is session-only — never written back to sett.defaultTrans. TTS plays
// back verse-by-verse (not sentence-chunked) so Skip Prev/Next Verse and the
// karaoke-style highlight can track a specific verse index.
//
// RANGE MODE: if the typed reference specifies an explicit range — same-chapter
// ("Romans 8:28-30") or cross-chapter ("John 1:1-2:5" / "John 1:1 - John 2:5") —
// the exact range is fetched and shown as-is (matching Notes/ESV behavior),
// instead of widening to the full containing chapter. Prev/Next Chapter paging
// doesn't apply to an arbitrary range, so it's disabled while in range mode.
// ════════════════════════════════════════════════════════
var _bpFlatBooks=BP_BOOKS.OT.concat(BP_BOOKS.NT); // BOLLS_BOOKS ids 1-66 map 1:1 to this order
var _readBook=null,_readChapter=null,_readTargetVerse=null,_readRangeMode=false;
var _readSelectedIdx=null; // set by readSelectVerse() (tap verse to focus/jump WITHOUT auto-playing) — cleared on new chapter/range load
var _readReference='',_readTranslation='esv',_readScriptureText='';
var _readVerses=[]; // [{num:'1',text:'...'}, ...] — parsed once per fetch, shared by render + TTS
var _readChapterBoundaries=[]; // range mode only: [{atIndex, book, chapter, newBook}, ...] — see computeReadChapterBoundaries()
var _readHandoff=null; // set by startStudyFromReading(), consumed once by createFromTemplate()
var _readPlanLoading=false; // true only for the synchronous start of a load requested by a Reading Plan session (v4.60.0)

/**
 * Splits a verse-numbered chapter/range text (e.g. "[1] In the beginning...") into an
 * ordered array of {num, text} verse objects. Shared by renderReadChapter() and
 * the verse-level TTS chunk builder so both agree on exactly the same verse split.
 * Note: verse numbers reset at each chapter boundary in a cross-chapter range (this
 * mirrors exactly how the Notes screen already renders such ranges) — DOM element
 * ids use the array index rather than v.num so they stay unique even when a range
 * spans chapters and a verse number repeats.
 * @param {string} text - Raw verse-numbered chapter/range text.
 * @returns {{num:string,text:string}[]}
 */
function parseReadVerses(text){return parseVerseChunks(text);}
/**
 * Computes chapter/book boundary markers for a multi-chapter Read-tab range, so
 * renderReadChapter() can insert a divider between chapters/books. Walks the
 * parsed verse array and treats each reset to verse "1" (after the first verse)
 * as a new chapter start — verse numbers reliably reset at chapter boundaries in
 * a range (see parseReadVerses() note). Starting book/chapter comes from parsing
 * the range's opening reference; forward progression uses BP_BOOKS chapter counts
 * to detect book rollovers (e.g. John 21 -> Acts 1).
 * @param {string} ref - The raw typed range reference.
 * @param {{num:string,text:string}[]} verses - Parsed verse array for the range.
 * @returns {{atIndex:number,book:string,chapter:number,newBook:boolean}[]}
 */
function computeReadChapterBoundaries(ref,verses){
  var p=parseRef(ref);
  if(!p||!verses.length)return[];
  var bookIdx=p.book-1,chapter=p.chapter;
  var out=[];
  for(var i=1;i<verses.length;i++){
    if(parseInt(verses[i].num,10)===1){
      chapter++;
      var newBook=false;
      var bookDef=_bpFlatBooks[bookIdx];
      if(bookDef&&chapter>bookDef.c){bookIdx++;chapter=1;newBook=true;}
      var curBook=_bpFlatBooks[bookIdx];
      out.push({atIndex:i,book:curBook?curBook.n:'',chapter:chapter,newBook:newBook});
    }
  }
  return out;
}
/**
 * Determines whether a typed Read-tab reference specifies an explicit scripture
 * range — same-chapter ("Romans 8:28-30") or cross-chapter/cross-book ("John
 * 1:1-2:5", "John 1:1 - John 2:5") — as opposed to a bare chapter or single-verse
 * entry point. Range refs are fetched and shown exactly as typed; non-range refs
 * widen to the full containing chapter.
 * @param {string} ref - Raw typed reference string.
 * @returns {boolean}
 */
function isReadRangeRef(ref){
  var p=parseRef(ref);
  if(!p)return false;
  if(p.endVerse)return true; // parseRef already captured a same-chapter "16-18" style range
  // Anything left over after the first book/chapter[:verse] match, starting with
  // a dash, indicates a cross-chapter/cross-book range parseRef doesn't capture.
  var m=ref.trim().match(/^(\d?\s*[a-zA-Z]+(?:\s+[a-zA-Z]+)*)\s+(\d+)(?::(\d+))?/);
  if(!m)return false;
  var rest=ref.slice(m[0].length).trim();
  return /^-/.test(rest)&&rest.length>1;
}
/**
 * Auto-pulls verse text into the manual Add-a-Verse form (Library > Memory) as
 * soon as a reference is entered — same fetch-on-blur/onchange pattern as the Read
 * tab (fetchReadChapter below), same translation routing (getESV/getBibleAPI), and
 * the same memJoinVerses normalization Save-to-Memory-from-Read/Study already use,
 * so a manually-added verse's text format always matches one pulled from elsewhere
 * in the app. Overwrites whatever is currently in the Verse Text box — same as
 * changing the Read tab's reference always replaces its display regardless of
 * prior content.
 */
async function memAutoFetchVerseText(){
  var refInput=document.getElementById('mem-in-ref');
  var textInput=document.getElementById('mem-in-text');
  if(!refInput||!textInput)return;
  var ref=refInput.value.trim();
  if(!ref)return;
  var transSel=document.getElementById('mem-in-trans');
  var t=transSel?transSel.value:'esv';
  // v4.67.1: a downloaded Bible pack still answers while offline
  if(!online&&!(await offlineCanRead(t))){toast('Offline \u2014 verse text requires a connection');return;}
  var prevPh=textInput.placeholder;
  textInput.value='';
  textInput.placeholder='Loading\u2026';
  textInput.disabled=true;
  try{
    var raw=t==='esv'?await getESV(ref):await getBibleAPI(ref,t);
    if(!raw)throw new Error('Empty response');
    var verses=parseVerseChunks(raw);
    textInput.value=verses.length?memJoinVerses(verses):raw.trim();
  }catch(e){
    logError('Memory: auto-fetch verse text',e);
    toast('Could not find that reference \u2014 you can type the verse text manually');
  }finally{
    textInput.disabled=false;
    textInput.placeholder=prevPh;
  }
}

/**
 * Fetches and renders the reference typed/picked into #read-ref. A bare chapter
 * or single-verse reference widens to the full containing chapter (reading "in
 * context"); an explicit range fetches and shows exactly that range — see RANGE
 * MODE note above. Auto-scrolls to the specific verse requested as the entry
 * point (chapter mode only — an explicit range has no single "entry point").
 */
async function fetchReadChapter(){
  var refInput=document.getElementById('read-ref');
  var ref=refInput?refInput.value.trim():'';
  if(!ref)return;
  // Reading Plans playback (v4.60.0): a reference the reader typed or picked (anything but the plan's own load) ends the plan session.
  var planLoad=_readPlanLoading;
  if(!planLoad&&rpSessionActive()&&ref!==rpSessionRef())rpEndSession();
  var transEl=document.getElementById('read-trans');
  _readTranslation=transEl?transEl.value:'esv';
  var disp=document.getElementById('read-display');
  disp.innerHTML='<div style="display:flex;align-items:center;gap:10px;color:var(--txt3);font-style:italic;font-size:14px;padding:8px 0"><div class="spin"></div>Loading...</div>';
  var btn=document.getElementById('read-start-study-btn');if(btn)btn.style.display='none';
  readSetPlayerEnabled(false);
  // v4.67.1: a downloaded Bible pack still answers while offline
  if(!online&&!(await offlineCanRead(_readTranslation))){disp.innerHTML='<div class="empty" style="padding:14px 0"><p style="font-style:italic;font-size:13px">Offline — reading requires a connection</p></div>';return;}

  // A plan passage that is a single verse (e.g. "Luke 2:39") must load as just that verse, not widen to its chapter.
  if(isReadRangeRef(ref)||(planLoad&&/:\d+$/.test(ref))){
    _readRangeMode=true;_readBook=null;_readChapter=null;_readTargetVerse=null;_readSelectedIdx=null;_readReference=ref;
    readSetChapterNavEnabled(false);
    try{
      var rtext=_readTranslation==='esv'?await getESV(ref):await getBibleAPI(ref,_readTranslation);
      if(!rtext)throw new Error('Empty response');
      _readScriptureText=rtext;
      _readVerses=parseReadVerses(rtext);
      _readChapterBoundaries=computeReadChapterBoundaries(ref,_readVerses);
      renderReadChapter(null);
      if(btn)btn.style.display='';
      readSetPlayerEnabled(true);
    }catch(e){
      logError('Load Reading Range',e);
      disp.innerHTML='<div style="padding:10px"><p style="color:var(--crimsonbright);font-size:13px">Could not load that range.</p></div>';
    }
    return;
  }

  _readRangeMode=false;readSetChapterNavEnabled(true);
  var p=parseRef(ref);
  var book=p?_bpFlatBooks[p.book-1]:null;
  if(!p||!book){toast('Could not understand that reference');return;}
  _readBook=book.n;_readChapter=p.chapter;_readTargetVerse=p.startVerse||null;_readSelectedIdx=null;_readReference=ref;
  var chapterRef=book.n+' '+p.chapter;
  try{
    var text=_readTranslation==='esv'?await getESV(chapterRef):await getBibleAPI(chapterRef,_readTranslation);
    if(!text)throw new Error('Empty response');
    _readScriptureText=text;
    _readVerses=parseReadVerses(text);
    _readChapterBoundaries=[];
    renderReadChapter(_readTargetVerse);
    if(btn)btn.style.display='';
    readSetPlayerEnabled(true);
  }catch(e){
    logError('Load Reading Chapter',e);
    disp.innerHTML='<div style="padding:10px"><p style="color:var(--crimsonbright);font-size:13px">Could not load passage.</p></div>';
  }
}
/**
 * Renders the parsed _readVerses into #read-display. Each verse is wrapped in its
 * own span, keyed by array index (id="read-v-<i>") so ids stay unique even when a
 * cross-chapter range repeats a verse number. Tapping a verse number jumps TTS
 * playback to that verse. The index-keyed span is also what the karaoke-style
 * highlight and the initial "scroll to entry verse" target during playback. In
 * range mode, a "Chapter N" (or "Book N" on a book change) divider is inserted
 * before the verse at each boundary in _readChapterBoundaries.
 * @param {?number} targetVerse - Verse NUMBER to scroll/highlight (chapter mode only), or null.
 */
function renderReadChapter(targetVerse){
  var boundaries=_readChapterBoundaries||[];
  var html=_readVerses.map(function(v,i){
    var divider='';
    var b=boundaries.find(function(x){return x.atIndex===i;});
    if(b){
      var label=b.newBook?(b.book+' '+b.chapter):('Chapter '+b.chapter);
      divider='<div class="read-chapter-break">'+label+'</div>';
    }
    return divider+'<span class="readverse" id="read-v-'+i+'" onclick="readVerseTap('+i+')"><sup class="vnum" title="Select verse">'+v.num+'</sup>'+v.text.replace(/\n\n/g,'<br><br>')+'</span>';
  }).join(' ');
  document.getElementById('read-display').innerHTML='<div class="scrtext">'+html+'</div>';
  var scr=document.getElementById('read-scroll');
  var targetIdx=targetVerse?_readVerses.findIndex(function(v){return v.num===String(targetVerse);}):-1;
  if(targetIdx>=0){
    setTimeout(function(){
      var el=document.getElementById('read-v-'+targetIdx);
      if(el){
        el.scrollIntoView({behavior:'smooth',block:'center'});
        el.classList.add('readverse-hl');
        setTimeout(function(){el.classList.remove('readverse-hl');},2200);
      }
    },50);
  }else if(scr){scr.scrollTop=0;}
}
/**
 * Pages to the previous chapter. Rolls into the prior book's last chapter at a
 * book boundary (e.g. Matthew 1 → Malachi 4), wrapping Genesis 1 → Revelation 22.
 * No-ops in range mode (_readBook is null there) — returns the fetch promise so
 * readAutoAdvance() can await the new chapter being ready.
 * @returns {Promise|undefined}
 */
function readPrevChapter(){
  if(!_readBook)return;
  var idx=_bpFlatBooks.findIndex(function(b){return b.n===_readBook;});
  var ch=_readChapter-1,book=_bpFlatBooks[idx];
  if(ch<1){idx=idx>0?idx-1:_bpFlatBooks.length-1;book=_bpFlatBooks[idx];ch=book.c;}
  document.getElementById('read-ref').value=book.n+' '+ch;
  return fetchReadChapter();
}
/**
 * Pages to the next chapter. Rolls into the next book's first chapter at a
 * book boundary (e.g. John 21 → Acts 1), wrapping Revelation 22 → Genesis 1.
 * No-ops in range mode (_readBook is null there) — returns the fetch promise so
 * readAutoAdvance() can await the new chapter being ready.
 * @returns {Promise|undefined}
 */
function readNextChapter(){
  if(!_readBook)return;
  var idx=_bpFlatBooks.findIndex(function(b){return b.n===_readBook;});
  var book=_bpFlatBooks[idx],ch=_readChapter+1;
  if(ch>book.c){idx=idx<_bpFlatBooks.length-1?idx+1:0;book=_bpFlatBooks[idx];ch=1;}
  document.getElementById('read-ref').value=book.n+' '+ch;
  return fetchReadChapter();
}
/**
 * Enables or disables the Prev/Next Chapter buttons. Disabled in range mode,
 * where "chapter" isn't a well-defined concept for an arbitrary passage range.
 * @param {boolean} enabled
 */
function readSetChapterNavEnabled(enabled){
  ['read-prev-chapter-btn','read-next-chapter-btn'].forEach(function(id){
    var el=document.getElementById(id);if(el)el.disabled=!enabled;
  });
}
/**
 * Stores the currently-read passage as a handoff object and opens the template
 * picker to start a new study from it — no re-fetch, consumed once by createFromTemplate().
 * Works the same in range mode — the exact typed range hands off to the new study.
 */
function startStudyFromReading(){
  if(!_readScriptureText){toast('Load a passage first');return;}
  _readHandoff={reference:_readReference,translation:_readTranslation,scriptureText:_readScriptureText,type:'primary'};
  newStudy();
}
/**
 * Cross-module accessor so tts.js can read the Read tab's loaded chapter text
 * without a circular import (same pattern as _qFN/_aiResults on window.*).
 * @returns {string} The currently loaded Read tab scripture text, or empty string.
 */
function getReadText(){return _readScriptureText||'';}
/**
 * Returns the plain text of each verse currently loaded, in order — the TTS
 * engine's playback chunk array for the 'read' source (one utterance per verse).
 * @returns {string[]}
 */
function getReadVerseChunks(){return _readVerses.map(function(v){return v.text;});}
/**
 * Returns the chunk index Play should start from — a manually tapped verse
 * (_readSelectedIdx) takes priority if one is set, else the requested entry
 * verse (_readTargetVerse) if one was specified, else the first verse loaded.
 * Always 0/selection-only in range mode, since _readTargetVerse is cleared there.
 * @returns {number}
 */
function getReadStartIdx(){
  if(_readSelectedIdx!=null)return _readSelectedIdx;
  if(!_readTargetVerse)return 0;
  var idx=_readVerses.findIndex(function(v){return v.num===String(_readTargetVerse);});
  return idx>=0?idx:0;
}
/**
 * Tapping a verse number now selects/focuses it WITHOUT starting playback —
 * only the Play button starts audio. Sets _readSelectedIdx so the next Play
 * press (ttsToggleRead -> getReadStartIdx) begins from this verse, and applies
 * the same visual focus effect (readverse-focus) used during active playback
 * so the selected verse is easy to find.
 * @param {number} idx - Index into _readVerses / the TTS chunk array.
 */
function readSelectVerse(idx){
  var chunks=getReadVerseChunks();
  if(idx<0||idx>=chunks.length)return;
  _readSelectedIdx=idx;
  var bt=document.getElementById('read-bibletools-btn');if(bt){bt.disabled=false;bt.style.color='var(--gold)';bt.style.borderColor='var(--gold)';}
  highlightReadVerse(idx);
}
/**
 * v4.55.0: click/tap handler for the whole verse (text and number). Selects the verse like the
 * number used to; tapping the selected verse again clears the selection (Bible Tools goes back
 * to disabled). Does nothing while the user is dragging/holding to select text, so copying still
 * works, and never deselects while Read audio is playing.
 * @param {number} idx - Index into the Read verse list.
 */
function readVerseTap(idx){
  var sel=window.getSelection&&window.getSelection();
  if(sel&&String(sel).length>0)return;
  var playing=(_ttsSource==='read'&&_ttsActive);
  if(!playing&&_readSelectedIdx===idx){readDeselectVerse();return;}
  readSelectVerse(idx);
}
/** Clears the Read tab's selected verse and disables Bible Tools (it needs a selected verse). */
function readDeselectVerse(){
  _readSelectedIdx=null;
  clearReadFocus();
  var bt=document.getElementById('read-bibletools-btn');
  if(bt){bt.disabled=true;bt.style.color='var(--txt3)';bt.style.borderColor='var(--border)';}
}
/**
 * Scrolls to and visually "focuses" the verse at the given TTS chunk index — called
 * by tts.js during 'read' playback so the visible text tracks the spoken verse.
 * Focus is a 3x font-size bump on just the active verse (readverse-focus), not a
 * background highlight — easier to visually track while listening than a color
 * change. Clears any previous focus first so exactly one verse is enlarged at a time.
 * XP: scrollIntoView() used to fire in the same tick as the class toggle, i.e.
 * before the .25s font-size transition had grown the box — so it centered against
 * the OLD (small) size, then the verse grew underneath that stale scroll position
 * and the top edge could end up clipped above the viewport. Now waits for the
 * transition to actually finish (transitionend, with a timeout fallback in case it
 * doesn't fire) before scrolling, so centering always runs against the final size.
 * @param {number} idx - Index into _readVerses / the TTS chunk array.
 */
function highlightReadVerse(idx){
  var el=document.getElementById('read-v-'+idx);
  if(!el)return;
  document.querySelectorAll('#read-display .readverse-focus').forEach(function(e){e.classList.remove('readverse-focus');});
  el.classList.add('readverse-focus');
  var scrolled=false;
  // Scrolls the element to the middle of the screen, once only.
  function doScroll(){
    if(scrolled)return;
    scrolled=true;
    el.scrollIntoView({behavior:'smooth',block:'center'});
  }
  el.addEventListener('transitionend',doScroll,{once:true});
  setTimeout(doScroll,280); // fallback in case transitionend never fires (reduced-motion, already-focused verse re-selected, etc.)
}
/**
 * Clears the Read tab's active-verse focus effect (readverse-focus), if any.
 * Called by ttsStop() so the text returns to normal size once playback fully stops.
 */
function clearReadFocus(){
  document.querySelectorAll('#read-display .readverse-focus').forEach(function(e){e.classList.remove('readverse-focus');});
}
/**
 * Moves the Read tab's verse focus forward or backward by one verse.
 * If Read-tab TTS is actively speaking, this continues that playback from the
 * adjacent verse (podcast-style skip, unchanged). Otherwise — nothing playing,
 * or only paused/selected — it just moves the enlarged/focused verse like
 * tapping a verse number does, WITHOUT starting audio. (Was: always started
 * playback, which unexpectedly began reading aloud when the user only meant
 * to browse verses after enlarging one.)
 * @param {number} dir - +1 for next verse, -1 for previous verse.
 */
function readSkipVerse(dir){
  var chunks=getReadVerseChunks();
  if(!chunks.length)return;
  var curIdx=(_ttsSource==='read')?_ttsIdx:getReadStartIdx();
  var nextIdx=curIdx+dir;
  if(nextIdx<0||nextIdx>=chunks.length)return;
  if(_ttsSource==='read'&&_ttsActive){ttsPlayReadFrom(nextIdx);return;}
  readSelectVerse(nextIdx);
}
/**
 * Toggles the Read tab player bar's volume popout (a vertical slider anchored
 * below the speaker icon). Uses position:fixed with a JS-computed location —
 * the player row has overflow-x:auto for its horizontal-scroll fallback, and a
 * plain position:absolute popout nested inside it would get clipped by that;
 * position:fixed escapes ancestor overflow clipping entirely. Position is
 * recomputed on a rAF tick after becoming visible so popout.offsetWidth is
 * accurate (it's 0 before first paint). Opening attaches a one-shot document
 * click listener (deferred via setTimeout so it doesn't catch the same click
 * that opened the popout) to close it on any tap/click outside.
 * @param {MouseEvent} [e] - The triggering click event, stopped from bubbling.
 */
function toggleVolumePopout(e){
  if(e)e.stopPropagation();
  var p=document.getElementById('read-volume-popout');
  var btn=document.getElementById('read-volume-btn');
  if(!p||!btn)return;
  var opening=p.style.display==='none'||!p.style.display;
  if(!opening){p.style.display='none';return;}
  var r=btn.getBoundingClientRect();
  p.style.left=Math.round(r.right-70)+'px'; // rough guess before first paint (~70px popout width)
  p.style.top=Math.round(r.bottom+6)+'px';
  p.style.display='flex';
  requestAnimationFrame(function(){
    var r2=btn.getBoundingClientRect();
    p.style.left=Math.round(r2.right-p.offsetWidth)+'px';
    p.style.top=Math.round(r2.bottom+6)+'px';
  });
  setTimeout(function(){document.addEventListener('click',closeVolumePopoutOnce,{once:true});},0);
}
/**
 * Closes the volume popout if the click landed outside it and outside the
 * speaker button that opens it. Bound as a one-shot listener by toggleVolumePopout().
 * @param {MouseEvent} e
 */
function closeVolumePopoutOnce(e){
  var p=document.getElementById('read-volume-popout');
  var btn=document.getElementById('read-volume-btn');
  if(p&&!p.contains(e.target)&&e.target!==btn)p.style.display='none';
}
/**
 * Enables or disables the Read tab's player bar transport buttons (Skip Prev/Next,
 * Play/Pause). Speed and Voice controls stay enabled always — they're global settings.
 * @param {boolean} enabled
 */
function readSetPlayerEnabled(enabled){
  ['read-skip-prev','read-playpause-btn','read-skip-next'].forEach(function(id){
    var el=document.getElementById(id);if(el)el.disabled=!enabled;
  });
  if(!enabled){var bt=document.getElementById('read-bibletools-btn');if(bt){bt.disabled=true;bt.style.color='var(--txt3)';bt.style.borderColor='var(--border)';}} // Bible Tools needs a selected verse (re-enabled by readSelectVerse)
  var mb=document.getElementById('read-save-mem-btn');if(mb)mb.style.display=enabled?'':'none'; // Save to Memory follows the same "passage loaded" state (v4.36.0)
}
/**
 * Opens Bible Tools (Cross-References) from the Read tab. Chapter mode: the whole chapter,
 * with the selected verse auto-expanded. Range mode: the typed range (cross-book ranges are
 * declined by openBibleTools). Enabled only once a verse is selected.
 */
function openBibleToolsFromRead(){
  if(!_readVerses.length||_readSelectedIdx==null){toast('Tap a verse number first');return;}
  var focus=null,m=_readVerseRef(_readSelectedIdx).match(/(\d+):(\d+)$/);
  if(m)focus=m[1]+':'+m[2];
  var ref=_readReference,nums=null;
  if(!_readRangeMode&&_readBook&&_readChapter){
    ref=_readBook+' '+_readChapter;
    nums={c:_readChapter,nums:_readVerses.map(function(v){return +v.num;})};
  }
  openBibleTools(ref,_readTranslation,focus,nums);
}
/**
 * Builds the full "Book Chapter:Verse" reference for one verse of the Read tab's loaded text.
 * Chapter mode: book/chapter are known. Range mode: start from the typed reference, then
 * follow the chapter boundaries computed at load (handles cross-chapter/cross-book ranges).
 * @param {number} idx - Index into _readVerses.
 * @returns {string}
 */
function _readVerseRef(idx){
  var v=_readVerses[idx];if(!v)return '';
  if(!_readRangeMode)return _readBook+' '+_readChapter+':'+v.num;
  var p=parseRef(_readReference),b=p?_bpFlatBooks[p.book-1]:null;
  var book=b?b.n:'',chapter=p?p.chapter:0;
  _readChapterBoundaries.forEach(function(bd){if(bd.atIndex<=idx){book=bd.book;chapter=bd.chapter;}});
  if(!book||!chapter)return memBuildVerseRef(_readReference,_readVerses,idx);
  return book+' '+chapter+':'+v.num;
}
/**
 * Saves the passage currently loaded on the Read tab to Scripture Memory as ONE item, exactly as
 * the reference box was typed: a range saves the whole range, a single verse saves just that
 * verse (even though the tab displays its whole chapter), a bare chapter saves the whole chapter.
 * Multi-verse text keeps [n] verse numbers.
 */
function saveReadVerseToMemory(){
  if(!_readVerses.length){toast('Load a passage first, then Save to Memory');return;}
  var ref,verses;
  if(_readRangeMode){
    verses=_readVerses;
    ref=memRangeLabel(_readVerseRef(0),_readVerseRef(verses.length-1));
  }else if(_readTargetVerse){
    var ti=_readVerses.findIndex(function(v){return v.num===String(_readTargetVerse);});
    if(ti<0){toast('Could not find that verse in the loaded chapter');return;}
    verses=[_readVerses[ti]];
    ref=_readVerseRef(ti);
  }else{
    verses=_readVerses;
    ref=_readBook+' '+_readChapter;
  }
  memAddWithToast({reference:ref,translation:_readTranslation,text:memJoinVerses(verses),source:'read'});
}
/**
 * Auto-continues Read tab TTS playback into the next chapter when the current
 * chapter's last verse finishes speaking naturally — called by tts.js via the
 * window.readAutoAdvance hook. No-ops in range mode: Prev/Next Chapter paging
 * (and therefore "what's next") isn't well-defined for an arbitrary passage range.
 */
async function readAutoAdvance(){
  // Reading Plans playback (v4.60.0): while a plan session drives the Read tab, "what's next" is the next plan passage or item.
  if(rpSessionActive()){await rpOnPassageEnd();return;}
  if(_readRangeMode)return;
  await readNextChapter();
  if(!_readVerses.length)return; // fetch failed (offline/error) — stop quietly rather than throw
  ttsPlayReadFrom(0);
}
/**
 * Loads one plan passage into the Read tab for a Reading Plan session (v4.60.0). Resolves true when verses loaded.
 * Clears the previous verses first so a failed load can never be mistaken for the old passage.
 */
function readPlanLoad(ref){
  var inp=document.getElementById('read-ref');
  if(!inp)return Promise.resolve(false);
  inp.value=ref;_readVerses=[];_readPlanLoading=true;
  var p;
  try{p=fetchReadChapter();}finally{_readPlanLoading=false;}
  return p.then(function(){return _readVerses.length>0;},function(){return false;});
}
rpWireRead({
  navRead:function(){navTo('read');},
  load:readPlanLoad,
  play:function(){ttsPlayReadFrom(0);},
  stop:function(){if(window.ttsStop)window.ttsStop();},
  isPlaying:function(){return !!_ttsActive;}
});
// ── END READ TAB ───────────────────────────────────────────────
/**
 * Opens the export backup modal and renders a checkbox list of all studies.
 * Pre-selects all studies and initializes the selection count display.
 */
async function openExportBackupModal(){
  if(!studies.length){toast('No studies to export');return;}
  var list=document.getElementById('export-study-list');
  // Render a checkbox row per study, all pre-checked; count is updated after render
  list.innerHTML=studies.map(function(s,i){
    var ref=(s.refs&&s.refs[0]&&s.refs[0].reference)||s.reference||'';
    var lbl=escHtml(s.title||(ref?'Untitled — '+ref:'Untitled'));
    return '<label style="display:flex;align-items:flex-start;gap:10px;background:var(--bg3);border:1px solid var(--border);border-radius:var(--r);padding:9px 12px;cursor:pointer">'+
      '<input type="checkbox" class="export-study-cb" data-idx="'+i+'" checked onclick="updateExportSelCount()" style="margin-top:3px;flex-shrink:0">'+
      '<div><div style="font-size:13px;color:var(--txt1);line-height:1.3">'+lbl+'</div>'+
      (ref?'<div style="font-size:11px;color:var(--gold);margin-top:2px">'+escHtml(ref)+'</div>':'')+
      '<div style="font-size:11px;color:var(--txt4);margin-top:1px">'+fmtDate(s.date)+'</div></div></label>';
  }).join('');
  updateExportSelCount();
  document.getElementById('export-backup-overlay').classList.add('on');
}
/**
 * Updates the selection count label, confirm button state, and select-all button
 * text in the export backup modal based on the current checkbox states.
 */
function updateExportSelCount(){
  var cbs=document.querySelectorAll('.export-study-cb');
  var checked=0;cbs.forEach(function(c){if(c.checked)checked++;});
  var lbl=document.getElementById('export-sel-count');
  var btn=document.getElementById('export-confirm-btn');
  var sall=document.getElementById('export-selall-btn');
  if(lbl)lbl.textContent=checked===cbs.length?'All selected':checked+' of '+cbs.length+' selected';
  if(btn)btn.disabled=checked===0;
  if(sall)sall.textContent=checked===cbs.length?'Deselect All':'Select All';
}
/**
 * Toggles all study checkboxes in the export backup modal between selected and deselected.
 */
function toggleExportSelectAll(){
  var cbs=document.querySelectorAll('.export-study-cb');
  // If every checkbox is already on, this becomes a deselect-all; otherwise select-all
  var allChecked=Array.from(cbs).every(function(c){return c.checked;});
  cbs.forEach(function(c){c.checked=!allChecked;});
  updateExportSelCount();
}
/**
 * Reads checked studies from the export modal and downloads (or shares) them as a JSON backup.
 * Uses the Web Share API on capable devices; falls back to anchor download.
 */
async function confirmExport(){
  var cbs=document.querySelectorAll('.export-study-cb');
  var selected=[];
  cbs.forEach(function(c){if(c.checked)selected.push(studies[parseInt(c.dataset.idx)]);});
  if(!selected.length){toast('Select at least one study');return;}
  var streak=JSON.parse(localStorage.getItem(SK_STREAK)||'{"lastDay":"","streak":0}');
  var isAll=selected.length===studies.length;
  var payload={studies:stripAiResultsForBackup(selected),tags:TAGS,deletedTags:DELETED_TAGS,streak:streak}; // AI results are not included in backups (v4.49.2)
  var trs=await mediaExportTranscripts(selected.map(function(s){return s.id;}));
  if(Object.keys(trs).length)payload.transcripts=trs;
  if(isAll&&memHasData())payload.memoryVerses=memExportStore(); // Scripture Memory rides along only with a full (all-studies) export (v4.36.0)
  if(isAll&&rpHasData())payload.readingPlan=rpExportStore(); // Reading Plans progress rides along only with a full export (v4.58.0)
  var fname=isAll?'arche-pilgrim-backup.json':'arche-pilgrim-backup-'+selected.length+'-studies.json';
  var json=JSON.stringify(payload,null,2);
  var blob=new Blob([json],{type:'application/json'});
  var file=new File([blob],fname,{type:'application/json'});
  closeOverlay('export-backup-overlay');
  if(navigator.canShare&&navigator.canShare({files:[file]})){
    // AbortError = user cancelled share sheet; only fall to download on real failures
    try{navigator.share({files:[file],title:'Arché · Pilgrim Backup'}).then(function(){toast('Backup shared');}).catch(function(e){if(e.name!=='AbortError'){var url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=fname;a.click();URL.revokeObjectURL(url);toast('Backup downloaded');}});return;}
    catch(e){/* fall through */}
  }
  // Anchor download fallback: create an object URL, trigger click, revoke immediately
  var url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=fname;a.click();URL.revokeObjectURL(url);
  toast(isAll?'Full backup downloaded':'Backup of '+selected.length+' studies downloaded');
}
/**
 * Exports all studies, tags, deleted-tag tombstones, and streak as a JSON backup file.
 * Uses the Web Share API on capable devices; falls back to anchor download.
 */
/**
 * Settings > Data & Storage: approximate device-storage meter (localStorage ~5M chars/origin).
 * Warns at 80%. Read-only — touches no data.
 */
function renderStorageMeter(){
  var el=document.getElementById('storage-meter');if(!el)return;
  var u=computeStorageUsage(),pct=Math.min(100,Math.round(u.total/u.limit*100));
  // Converts bytes to megabytes with one decimal.
  var mb=function(n){return (n/1000000).toFixed(1);};
  var col=pct>=90?'var(--crimsonbright)':pct>=80?'var(--gold)':'var(--sagebright)';
  el.innerHTML='<div style="display:flex;justify-content:space-between;font-size:13px;color:var(--txt2);margin-bottom:5px"><span>Device storage (approx.)</span><span>'+mb(u.total)+' of ~5 MB &middot; '+pct+'%</span></div>'
   +'<div style="height:8px;background:var(--bg3);border-radius:6px;overflow:hidden"><div style="height:100%;width:'+pct+'%;background:'+col+'"></div></div>'
   +'<div style="font-size:12px;color:var(--txt3);margin-top:5px">Studies '+mb(u.studies)+' MB &middot; Photos '+mb(u.photos)+' MB &middot; Other '+mb(u.other)+' MB'
   +(pct>=80?'<br><strong style="color:var(--gold)">Nearly full \u2014 export a backup and remove large photos.</strong>':'')+'</div>';
  // v4.49.2: one-tap undo of the last restore / Clear All (safety copy)
  var sr=document.getElementById('safety-copy-row');
  if(sr){var si=safetyCopyInfo();sr.innerHTML=si?'<button class="btn btn-ghost btn-full" style="margin-bottom:10px" onclick="undoSafetyCopy()">&#8630; Undo "'+escHtml(si.label||'last change')+'" \u2014 safety copy from '+escHtml(new Date(si.t).toLocaleString())+'</button>':'';}
}
/** Builds the backup JSON (studies without AI results, tags, deleted tags, streak, plus transcripts, memory verses and reading-plan progress when present) and shares it as a file, or downloads it where sharing is not available. */
async function exportData(){
  var streak=JSON.parse(localStorage.getItem(SK_STREAK)||'{"lastDay":"","streak":0}');
  var payload={studies:stripAiResultsForBackup(studies),tags:TAGS,deletedTags:DELETED_TAGS,streak:streak}; // AI results are not included in backups (v4.49.2)
  // Transcript text rides along in the backup (audio never does). Key only present when there is one.
  var trs=await mediaExportTranscripts(studies.map(function(s){return s.id;}));
  if(Object.keys(trs).length)payload.transcripts=trs;
  if(memHasData())payload.memoryVerses=memExportStore(); // Scripture Memory (v4.36.0) — key only present when there is data
  if(rpHasData())payload.readingPlan=rpExportStore(); // Reading Plans (v4.58.0) — key only present when there is progress
  var json=JSON.stringify(payload,null,2);
  var blob=new Blob([json],{type:'application/json'});
  var fname='arche-pilgrim-backup.json';
  var file=new File([blob],fname,{type:'application/json'});
  if(navigator.canShare&&navigator.canShare({files:[file]})){
    try{await navigator.share({files:[file],title:'Arché · Pilgrim Backup'});toast('Backup shared');return;}
    catch(e){if(e.name==='AbortError')return; // user dismissed share sheet — do nothing
    /* fall through */}
  }
  var url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=fname;a.click();URL.revokeObjectURL(url);toast('Backup downloaded');
}


// ════════════════════════════════════════════════════════

// SECTION 24 — ONBOARDING
// First-run walkthrough (5 steps) and tab hint animations.
// Gated by SK_OB and SK_TAB_HINTS localStorage flags.
// ════════════════════════════════════════════════════════
/**
 * Shows the navigation tab hint animations if the user has not yet dismissed them.
 */
function checkTabHints(){
  if(!localStorage.getItem(SK_TAB_HINTS)){
    document.querySelector('nav').classList.add('tab-hints-on');
  }
}
/**
 * Dismisses the navigation tab hints, removes the CSS class, and marks them as seen.
 */
function dismissTabHints(){
  if(document.querySelector('nav').classList.contains('tab-hints-on')){
    document.querySelector('nav').classList.remove('tab-hints-on');
    try{localStorage.setItem(SK_TAB_HINTS,'1');}catch(e){} // v4.63.5: a full device must not break tab switching (the hints may show again next launch)
  }
}
/**
 * Shows the onboarding overlay on first run: no prior flag, no studies, and no shared link hash.
 */
function checkOnboarding(){
  // Three-gate: no prior flag AND no studies AND no incoming shared link
  if(!localStorage.getItem(SK_OB)&&studies.length===0&&!window.location.hash.startsWith('#study=')){
    obStep=0;renderObStep();
    var _obOv=document.getElementById('ob-overlay'); // null-guarded: a boot-time reload can tear the page down while this runs (v4.73.2)
    if(_obOv)_obOv.classList.add('on');
  }
}
/**
 * Renders the current onboarding step by toggling step and dot visibility.
 * Updates the Next button label to "Get Started" on the final step.
 */
function renderObStep(){
  // Toggle each step panel and its dot indicator; only the current step gets 'on'
  for(var i=0;i<3;i++){
    var stepEl=document.getElementById('ob-step-'+i),dotEl=document.getElementById('ob-dot-'+i);
    if(stepEl)stepEl.classList.toggle('on',i===obStep); // null-guarded (v4.73.2): during a boot-time reload the old page's DOM can already be gone
    if(dotEl)dotEl.classList.toggle('on',i===obStep);
  }
  var btn=document.getElementById('ob-next-btn');
  if(btn)btn.textContent=obStep===2?'Get Started':'Next';
}
/**
 * Advances to the next onboarding step, or completes onboarding on the final step.
 */
function obNext(){
  if(obStep<2){obStep++;renderObStep();}
  else{showTourOffer();}
}
/**
 * Replaces the final onboarding step's Next/Skip row with a one-time offer
 * to start Tour A immediately, instead of closing onboarding straight away.
 */
function showTourOffer(){
  var s2=document.getElementById('ob-step-2');if(s2)s2.classList.remove('on');
  var offer=document.getElementById('ob-offer');if(offer)offer.classList.add('on');
  var dots=document.getElementById('ob-dots');if(dots)dots.style.display='none';
  var actions=document.getElementById('ob-actions');if(actions)actions.style.display='none';
  var offerActions=document.getElementById('ob-offer-actions');if(offerActions)offerActions.style.display='flex';
}
/**
 * Skips or completes onboarding: sets the SK_OB flag and hides the overlay.
 */
function skipOnboarding(){
  localStorage.setItem(SK_OB,'1');
  document.getElementById('ob-overlay').classList.remove('on');
}

// ── TRACK OPENS (for streak) ─────────────────────────────────────
/**
 * Records a study open event for daily streak tracking.
 * Increments the streak if the last open was yesterday; resets it otherwise.
 * @param {Object} s - The study object being opened.
 */
function trackOpen(s){
  if(!s)return;
  s.lastOpened=todayStr(); // v4.55.0: local date (was UTC)
  // Update streak tracking key
  var today=todayStr();
  var sk=JSON.parse(localStorage.getItem(SK_STREAK)||'{"lastDay":"","streak":0}');
  // Cases: same day (no-op), consecutive day (increment), gap (reset to 1).
  // v4.55.0: a stored lastDay AHEAD of local today (saved earlier as a UTC date) is pulled back to today, keeping the streak.
  if(sk.lastDay===today){/* already tracked today */}
  else if(sk.lastDay>today){sk.lastDay=today;}
  else if(sk.lastDay===prevDay(today)){sk.streak=(sk.streak||0)+1;sk.lastDay=today;}
  else{sk.streak=1;sk.lastDay=today;}
  localStorage.setItem(SK_STREAK,JSON.stringify(sk));
}

// ── STATS ────────────────────────────────────────────────────────
/**
 * Renders the Stats page: study count, word count, AI run count, streak,
 * most-studied books with progress bars, and recent activity list.
 */
function renderStats(){
  // Reload studies from localStorage so stats reflect any changes since last render
  loadStudies();
  var sk=JSON.parse(localStorage.getItem(SK_STREAK)||'{"lastDay":"","streak":0}');
  var today=todayStr();
  // Streak expires if lastDay wasn't today or yesterday
  var streakVal=sk.streak||0;
  if(sk.lastDay&&sk.lastDay<prevDay(today))streakVal=0; // v4.55.0: ISO dates compare as text; a lastDay ahead of local today still counts

  var totalWords=studies.reduce(function(a,s){var w=(s.fieldNotes||'').trim().split(/\s+/).filter(function(x){return x.length>0;});return a+(s.fieldNotes&&s.fieldNotes.trim()?w.length:0);},0);

  // Most studied book — count all refs across all studies
  var bookCounts={};
  studies.forEach(function(s){
    var refs=s.refs&&s.refs.length?s.refs:[{reference:s.reference||''}];
    refs.forEach(function(r){var b=getBookFromRef(r.reference||'');if(b)bookCounts[b]=(bookCounts[b]||0)+1;});
  });
  var topBook=Object.keys(bookCounts).sort(function(a,b){return bookCounts[b]-bookCounts[a];})[0]||'—';

  var rps=rpStatsSummary(); // v4.63.0: plans started / completed + reading streak (replaces the AI Tools Run card)
  document.getElementById('stats-grid').innerHTML=
    statCard(streakVal,'Day Streak','🔥','Reading streak: '+rps.streak+(rps.streak===1?' day':' days'))+
    statCard(studies.length,'Total Studies','','Across all time')+
    statCard(totalWords.toLocaleString(),'Words Written','','In field notes')+
    statCard(rps.enrolled,'Plans Started','','Completed: '+rps.completed);

  // Most studied books
  var sortedBooks=Object.keys(bookCounts).sort(function(a,b){return bookCounts[b]-bookCounts[a];}).slice(0,6);
  var booksEl=document.getElementById('stats-books');
  if(sortedBooks.length){
    booksEl.innerHTML=sortedBooks.map(function(b){
      var pct=Math.round((bookCounts[b]/studies.length)*100);
      return '<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><span style="font-size:14px;color:var(--txt2);font-family:\'EB Garamond\',serif">'+b+'</span><span style="font-size:12px;color:var(--txt3)">'+bookCounts[b]+' '+(bookCounts[b]===1?'study':'studies')+'</span></div><div style="height:5px;background:var(--bg3);border-radius:50px;overflow:hidden"><div style="height:100%;width:'+pct+'%;background:linear-gradient(90deg,var(--gold),var(--golddim));border-radius:50px;transition:width .5s ease"></div></div></div>';
    }).join('');
  } else {booksEl.innerHTML='<p style="font-size:13px;color:var(--txt4);font-style:italic">No studies yet.</p>';}

  // Recent activity — last 7 studies
  var recent=studies.slice().sort(function(a,b){return (b.lastOpened||b.date||'')>(a.lastOpened||a.date||'')?1:-1;}).slice(0,7);
  var recentEl=document.getElementById('stats-recent');
  if(recent.length){
    recentEl.innerHTML=recent.map(function(s){
      var ref0=(s.refs&&s.refs[0]&&s.refs[0].reference)||s.reference||'';
      return '<div onclick="openStudy(\''+s.id+'\')" style="display:flex;align-items:center;gap:11px;padding:9px 0;border-bottom:1px solid var(--border);cursor:pointer"><div style="width:3px;align-self:stretch;background:linear-gradient(180deg,var(--gold),var(--golddim));border-radius:2px;flex-shrink:0"></div><div style="flex:1;min-width:0"><div style="font-family:\'EB Garamond\',serif;font-size:15px;color:var(--txt1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+escHtml(s.title||'Untitled Study')+'</div><div style="font-size:11px;color:var(--gold)">'+escHtml(ref0||'No reference')+'</div></div><div style="font-size:10px;color:var(--txt4);flex-shrink:0">'+fmtDate(s.lastOpened||s.date||'')+'</div></div>';
    }).join('');
  } else {recentEl.innerHTML='<p style="font-size:13px;color:var(--txt4);font-style:italic">No activity yet.</p>';}
  rpRenderCard(); // Reading Plan card (v4.58.0)
}
/**
 * Returns the HTML string for a single stat card widget.
 * @param {string|number} val - The primary display value.
 * @param {string} label - The label shown below the value.
 * @param {string} icon - Optional emoji icon shown above the value.
 * @param {string} sub - Optional subtext shown at the bottom of the card.
 * @returns {string} HTML string for the stat card.
 */
function statCard(val,label,icon,sub){
  return '<div class="stat-card">'+(icon?'<div class="streak-flame">'+icon+'</div>':'')+
    '<div class="stat-val">'+val+'</div>'+
    '<div class="stat-label">'+label+'</div>'+
    (sub?'<div class="stat-sub">'+sub+'</div>':'')+
    '</div>';
}


// ════════════════════════════════════════════════════════

// SECTION 25 — GUIDED TOURS
// Coach-mark engine (dimmed spotlight + message bubble + Next/Back/Skip +
// progress dots) shared by Tour A ("Create Your First Study") and Tour B
// ("Settings Walkthrough"). Tour A drives real navTo() calls and builds its
// main demo study entirely in `cur` — never persisted, never saved through
// saveStudy()/addRef() (which would trigger a Gist cloud sync) — plus a
// small set of tagged (_tourDemo:true) seed studies and one saved demo word
// for the Progress-tab preview. Everything is auto-removed on tour end,
// skip, or next app launch (see tourCleanupDemoData, the crash-safety net
// called from startPilgrim in Section 28).
// ════════════════════════════════════════════════════════

var _tourActive=null; // null | 'study' | 'settings'
var _tourStep=0;
var _tourSteps=[];

/**
 * Global safety net: blurs any input/textarea/contenteditable the instant it
 * gains focus while a tour is active, regardless of what caused the focus
 * (click-through, a production function's own deferred .focus() call, Quill
 * internals, etc.). Per-step blur() calls in tourRenderStep() couldn't catch
 * focus that happens asynchronously mid-step, so this listens for the actual
 * focus event itself instead of guessing when to check. Capture phase so it
 * fires before the element has a chance to keep focus or show the keyboard.
 */
document.addEventListener('focusin',function(e){
  if(!_tourActive)return;
  var t=e.target;
  if(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.isContentEditable))t.blur();
},true);

/**
 * Computes the union bounding rect of every element matched by a selector
 * (comma-separated selectors let one step spotlight several controls at
 * once, e.g. both Library tabs). Skips zero-size matches so a hidden
 * element can't collapse the union to nothing.
 * @param {string} sel - CSS selector, or falsy for "no target" (centered step).
 * @returns {{top:number,left:number,width:number,height:number}|null}
 */
function tourTargetRect(sel){
  if(!sel)return null;
  var els=document.querySelectorAll(sel);
  if(!els.length)return null;
  var top=Infinity,left=Infinity,right=-Infinity,bottom=-Infinity,found=false;
  els.forEach(function(el){
    var r=el.getBoundingClientRect();
    if(r.width===0&&r.height===0)return;
    found=true;
    top=Math.min(top,r.top);left=Math.min(left,r.left);
    right=Math.max(right,r.right);bottom=Math.max(bottom,r.bottom);
  });
  if(!found)return null;
  var rect={top:top,left:left,width:right-left,height:bottom-top};
  // Defensive guard: a selector that resolves to a full-viewport wrapper (e.g. an
  // overlay backdrop instead of the card inside it) produces a rect that covers
  // ~the whole screen. Spotlighting/anchoring a bubble to that collapses the
  // placement math to a screen corner instead of framing the actual control.
  // Treat near-viewport-sized rects as "no usable target" so the step falls back
  // to the centered/no-target presentation instead of mispositioning.
  if(rect.width>=window.innerWidth*0.95&&rect.height>=window.innerHeight*0.95)return null;
  return rect;
}
/**
 * Positions the spotlight cutout over a target rect using the box-shadow
 * trick (transparent box, oversized box-shadow dims everything outside it).
 * With no rect, collapses to a zero-size point at viewport center so the
 * same box-shadow uniformly dims the whole screen for centered steps.
 * @param {Object|null} rect - Rect from tourTargetRect(), or null.
 */
function tourPositionSpotlight(rect){
  var sp=document.getElementById('tour-spotlight');if(!sp)return;
  var pad=6;
  if(rect){
    sp.style.top=(rect.top-pad)+'px';sp.style.left=(rect.left-pad)+'px';
    sp.style.width=(rect.width+pad*2)+'px';sp.style.height=(rect.height+pad*2)+'px';
  }else{
    sp.style.top='50%';sp.style.left='50%';sp.style.width='0px';sp.style.height='0px';
  }
  sp.classList.toggle('nofocus',!rect); // no target: dim only lightly so the page behind stays readable
}
/**
 * Positions the message bubble near a target rect — on whichever side (below
 * or above) actually has room for it, falling back to whichever side has
 * more space if neither fully fits, so the edge-clamp below can't slide the
 * bubble back over the target it's describing. With no rect, centers the
 * bubble in the viewport.
 * @param {Object|null} rect - Rect from tourTargetRect(), or null.
 */
function tourPositionBubble(rect){
  var b=document.getElementById('tour-bubble');if(!b)return;
  var vw=window.innerWidth,vh=window.innerHeight;
  b.style.width=''; // reset any sidebar-docked width from the previous step
  var bw=b.offsetWidth||300,bh=b.offsetHeight||180;
  if(!rect){
    // no target: sit near the bottom (not dead center) so the page being described stays visible above the bubble
    b.style.top=Math.max(16,vh-bh-24)+'px';
    b.style.left=Math.max(16,(vw-bw)/2)+'px';
    return;
  }
  var spaceBelow=vh-rect.top-rect.height,spaceAbove=rect.top;
  // v4.47.1: target too tall for the bubble above or below it (short desktop windows). Rather than
  // covering the section it describes, dock the bubble in the left sidebar, which is not part of it.
  if(spaceBelow<bh+18&&spaceAbove<bh+18){
    var nav=document.querySelector('.botnav');
    var nr=nav?nav.getBoundingClientRect():null;
    if(nr&&nr.left<=1&&nr.width<=320&&nr.height>=vh*0.8&&rect.left>=nr.right-4){
      b.style.width=Math.max(180,nr.width-16)+'px';
      var dh=b.offsetHeight||bh;
      b.style.top=Math.max(16,vh-dh-16)+'px';b.style.left='8px';
      return;
    }
  }
  var top=(spaceBelow>=bh+18||spaceBelow>=spaceAbove)?(rect.top+rect.height+18):(rect.top-bh-18);
  top=Math.max(16,Math.min(top,vh-bh-16));
  var left=Math.max(16,Math.min(rect.left,vw-bw-16));
  b.style.top=top+'px';b.style.left=left+'px';
}
/**
 * Starts a guided tour by name. Resets step state, backs up the real streak
 * value (Tour A only — see tourCleanupDemoData for why this needs to happen
 * up front rather than lazily), shows the overlay, and renders the first step.
 * @param {string} name - 'study' for Tour A, 'settings' for Tour B.
 */
function startTour(name){
  trackEvent({tour:name});
  _tourActive=name;
  _tourSteps=(name==='study')?TOUR_A_STEPS:TOUR_B_STEPS;
  _tourStep=0;
  if(name==='study'){
    var backupKey=SK_STREAK+'_tourbak';
    if(localStorage.getItem(backupKey)===null){
      var existing=localStorage.getItem(SK_STREAK);
      localStorage.setItem(backupKey,existing===null?'__none__':existing);
    }
  }
  document.getElementById('tour-overlay').classList.add('on');
  tourRenderStep();
}
/**
 * Renders the current tour step: navigates screens if the step specifies
 * one, runs the step's before() setup (field pre-fills, modal opens, demo
 * data), updates the bubble text and dots, then — after blurring any
 * focused element so the on-screen keyboard can't intercept the step —
 * scrolls the target into view and positions the spotlight and bubble
 * against its post-scroll position once the DOM has settled.
 */
function tourRenderStep(){
  var step=_tourSteps[_tourStep];
  if(!step){endTour();return;}
  if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();
  var changedScreen=!!step.screen&&!document.getElementById('scr-'+step.screen).classList.contains('on');
  if(step.screen)navTo(step.screen);
  if(step.before)step.before();
  document.getElementById('tour-bubble-title').textContent=step.title;
  document.getElementById('tour-bubble-body').textContent=step.body;
  tourRenderDots();
  document.getElementById('tour-back-btn').style.visibility=(_tourStep===0)?'hidden':'visible';
  document.getElementById('tour-next-btn').textContent=(_tourStep===_tourSteps.length-1)?'Done':'Next';
  setTimeout(function(){
    var targetEl=step.target?document.querySelector(step.target):null;
    if(targetEl&&targetEl.scrollIntoView)targetEl.scrollIntoView({block:'center'});
    var rect=tourTargetRect(step.target);
    tourPositionSpotlight(rect);
    tourPositionBubble(rect);
  },changedScreen?90:20);
}
/** Advances to the next tour step, or ends the tour if already on the last step. */
function tourNext(){if(_tourStep>=_tourSteps.length-1){endTour();return;}_tourStep++;tourRenderStep();}
/** Returns to the previous tour step. No-ops on the first step. */
function tourBack(){if(_tourStep<=0)return;_tourStep--;tourRenderStep();}
/** Jumps directly to a step via its progress dot. */
function tourJump(i){_tourStep=i;tourRenderStep();}
/** Skip button handler — ends the tour immediately from any step. */
function skipTour(){endTour();}
/**
 * Ends the active tour: hides the overlay, closes any modal a step may have
 * left open, marks the appropriate "seen" flag so it doesn't auto-offer
 * again, and — for Tour A — clears the in-memory demo study and runs the
 * full demo-data cleanup (safe no-op for anything that was never created).
 */
function endTour(){
  document.getElementById('tour-overlay').classList.remove('on');
  ['tpl-overlay','bp-overlay','lexicon-overlay'].forEach(function(id){var ov=document.getElementById(id);if(ov)ov.classList.remove('on');});
  if(_tourActive==='study'){
    localStorage.setItem(SK_TOUR_STUDY_SEEN,'1');
    setCur(null);setActiveRefIdx(0);
    tourCleanupDemoData();
    navTo('library');
  }
  if(_tourActive==='settings'){
    localStorage.setItem(SK_TOUR_SETTINGS_SEEN,'1');
  }
  _tourActive=null;_tourSteps=[];_tourStep=0;
}
/** Renders the clickable progress dots for the active tour's step list. */
function tourRenderDots(){
  var d=document.getElementById('tour-dots');if(!d)return;
  d.innerHTML=_tourSteps.map(function(s,i){return '<span class="tour-dot'+(i===_tourStep?' on':'')+'" onclick="tourJump('+i+')"></span>';}).join('');
}
window.addEventListener('resize',function(){
  if(!_tourActive)return;
  var step=_tourSteps[_tourStep];if(!step)return;
  var rect=tourTargetRect(step.target);
  tourPositionSpotlight(rect);tourPositionBubble(rect);
});

// ── TOUR A DEMO DATA ─────────────────────────────────────────────────────
/**
 * Returns a YYYY-MM-DD date string N days before today, for backdating the
 * Progress-tab seed studies so they look like real recent activity.
 * @param {number} daysAgo - Number of days before today.
 */
function tourOffsetDate(daysAgo){var dt=new Date();dt.setDate(dt.getDate()-daysAgo);return localDateStr(dt);}
/**
 * Saves a canned "Archē" word-study result to the global Word List, tagged
 * _tourDemo:true. Uses fixed demo content rather than a live Groq lookup so
 * the tour is instant, free, and works offline. Replaces any prior demo
 * entry first so re-running the tour can't stack duplicates.
 */
function tourSaveDemoWord(){
  var gWords=[];try{gWords=JSON.parse(localStorage.getItem(SK_WORDS)||'[]');}catch(e){ /* unreadable saved words: treat as none */ }
  gWords=gWords.filter(function(w){return !w._tourDemo;});
  gWords.push({id:'tourdemo_word',query:"Archē",html:'<p><strong>Arch\u0113 (\u1f00\u03c1\u03c7\u03ae)</strong> \u2014 Greek for "beginning" or "origin." Strong\u2019s G746.</p><p>Used in John 1:1, "In the beginning was the Word," and Genesis 1:1 (LXX). Carries a double sense: a starting point in time, and a governing first principle.</p>',reference:'John 1:1',savedAt:new Date().toISOString(),inGlobal:true,inStudy:false,_studyId:null,_studyTitle:'(no study)',_tourDemo:true});
  try{localStorage.setItem(SK_WORDS,JSON.stringify(gWords));}catch(e){ /* the demo word is optional: a full device just skips it */ }
}
/**
 * Seeds five tagged demo studies across different books, dates, and AI tool
 * usage so the Progress tab shows what a populated account actually looks
 * like, then sets a 6-day streak. The real streak value was already backed
 * up by startTour() before any of this ran, and is restored by
 * tourCleanupDemoData(). Called lazily, right before the Progress step is
 * shown, and guarded so re-entering that step twice in one run of the tour
 * doesn't seed duplicates.
 */
function tourSeedProgressData(){
  if(studies.some(function(s){return s._tourDemo;}))return;
  var teacherName=(cur&&cur.teacher)||'Jesse';
  var defs=[
    {title:'Genesis 1 — Creation',ref:'Genesis 1:1-5',days:6,tools:['historical','lexical']},
    {title:'Romans 8 — No Condemnation',ref:'Romans 8:1-4',days:5,tools:['grammar','crossrefs']},
    {title:'Psalm 23 — The Shepherd',ref:'Psalm 23:1-6',days:4,tools:['cultural']},
    {title:'Ephesians 2 — By Grace',ref:'Ephesians 2:8-10',days:2,tools:['lexical','crossrefs','grammar']},
    {title:'James 1 — Trials',ref:'James 1:2-4',days:1,tools:['historical','geography']}
  ];
  defs.forEach(function(d){
    var r=makeRef('primary');r.reference=d.ref;
    d.tools.forEach(function(t){r.deep[t]='Demo content for the Progress tab preview.';});
    var dateStr=tourOffsetDate(d.days);
    studies.push({id:'bsn_tourdemo_'+d.title.replace(/[^a-z0-9]/gi,'').toLowerCase(),date:dateStr,title:d.title,series:'',teacher:teacherName,fieldNotes:'',tags:[],resources:[],refs:[r],deep:{conclusions:'',outline:''},words:[],_tourDemo:true,lastOpened:dateStr});
  });
  persist();
  localStorage.setItem(SK_STREAK,JSON.stringify({lastDay:todayStr(),streak:6}));
}
/**
 * Removes everything Tour A may have created: tagged studies, the tagged
 * demo word, and restores the real streak value from its backup if one is
 * pending. Subtractive only — filters by the _tourDemo flag, never targets
 * IDs directly, so it cannot touch real data even if called repeatedly.
 * Called on normal tour end/skip AND unconditionally on every app boot (see
 * startPilgrim, Section 28) as a safety net in case the browser closed
 * mid-tour before cleanup could run normally.
 */
function tourCleanupDemoData(){
  var before=studies.length;
  setStudies(studies.filter(function(s){return !s._tourDemo;}));
  if(studies.length!==before)persist();
  try{
    var gw=JSON.parse(localStorage.getItem(SK_WORDS)||'[]');
    var kept=gw.filter(function(w){return !w._tourDemo;});
    if(kept.length!==gw.length)localStorage.setItem(SK_WORDS,JSON.stringify(kept));
  }catch(e){ /* unreadable saved words: leave them alone */ }
  var backupKey=SK_STREAK+'_tourbak';
  var backup=localStorage.getItem(backupKey);
  if(backup!==null){
    if(backup==='__none__')localStorage.removeItem(SK_STREAK);else localStorage.setItem(SK_STREAK,backup);
    localStorage.removeItem(backupKey);
  }
}

// ── TOUR A — "CREATE YOUR FIRST STUDY" ───────────────────────────────────
var TOUR_A_STEPS=[
  {screen:'library',target:'.botnav',title:'Getting Around',body:'On a phone or tablet the navigation bar runs along the top of the screen. On a desktop it becomes a sidebar on the left. Tap any section — Library, Read, Study, Progress, or Settings — to switch screens.'},
  {screen:'library',target:'#lib-tab-studies,#lib-tab-words,#lib-tab-memory',title:'Studies, Words & Memory',body:"Studies holds every Bible study you create. Words holds every word you've looked up and saved, across all of your studies. Memory holds the verses you're learning by heart, with spaced-recall quizzes."},
  {screen:'library',target:'.studycard-new,.empty button[onclick="newStudy()"]',title:'Start a New Study',body:'Tap the New Study card to begin a study. You\'ll pick a template next.'},
  {screen:'library',target:'.fab-wrap',title:'The Round Button',body:'On Library this button offers New Study or Pilgrim Guide. On every other screen it skips straight to Pilgrim Guide — the tooltip always tells you which one it\'ll do.'},
  {screen:'library',before:function(){var ov=document.getElementById('tpl-overlay');if(ov)ov.classList.add('on');},target:'.tpl-card[onclick*="blank"]',title:'Choose a Template',body:"Pick Blank to start from scratch, or choose a guided template like Sermon or Devotion. We'll use Blank for this walkthrough."},
  {before:function(){var ov=document.getElementById('tpl-overlay');if(ov)ov.classList.remove('on');createFromTemplate('blank');cur._tourDemo=true;},target:null,title:'Your New Study',body:"This is the Study Notes screen — where you'll build out a study from start to finish. Let's fill it in together."},
  {screen:'study',before:function(){switchStudyTab('notes');cur.teacher='Jesse';populateField();},target:'#f-date,#f-teacher',title:'Date & Teacher',body:"Today's date fills in automatically. Add who taught or preached — we've filled in an example name."},
  {screen:'study',before:function(){switchStudyTab('notes');cur.series="How to Use Archē";cur.title='First-Time Study';cur.tags=['study'];populateField();renderTagPicker();},target:'#f-series,#f-title,#f-tags-picker',title:'Series, Title & Tags',body:"Group related studies under a series, give this one a specific title, and tag it to filter and sort later — we filled in examples for all three."},
  {screen:'study',before:function(){switchStudyTab('notes');var ar=activeRef();if(ar)ar.reference='Genesis 1:1';var inp=document.getElementById('f-ref');if(inp)inp.value='Genesis 1:1';renderRefPills('f-ref-pills','field');fetchScr();},target:'#f-ref',title:'Scripture Reference',body:'Type a reference like "Genesis 1:1" directly — we\u2019ve filled it in for you.'},
  {screen:'study',before:function(){switchStudyTab('notes');},target:'.bp-open-btn',title:'Or Browse for It',body:'Prefer not to type? Tap this book icon to open the Reference Picker — browse by Testament, Book, Chapter, and Verse, then tap Load Scripture.'},
  {screen:'study',before:function(){switchStudyTab('notes');bpOpen();},target:'#bp-overlay .bp-sheet',title:'Reference Picker',body:'Choose Old or New Testament → Book → Chapter → Verse — the reference fills in automatically. Tap Load Scripture to pull the passage.'},
  {screen:'study',before:function(){switchStudyTab('notes');closeOverlay('bp-overlay');var r=makeRef('secondary');r.reference='Romans 8:28';cur.refs.push(r);switchRef(cur.refs.length-1);fetchScr();},target:'.ref-pill-add',title:'Add Another Passage',body:"Tap + Add Passage to study multiple passages in one study. We've added a second one — Romans 8:28 — to show how it works."},
  {screen:'study',before:function(){switchStudyTab('notes');switchRef(0);},target:'#scrpanel',title:'Read the Passage',body:'This is where the loaded scripture text appears for you to read.'},
  {screen:'study',before:function(){switchStudyTab('notes');switchRef(0);},target:'button[onclick*="openBibleToolsFromStudy"]',title:'Bible Tools',body:'Tap Bible Tools to look into this passage with fixed data, no AI: Cross-References (related verses), Translation Comparison, and Interlinear (every Greek or Hebrew word with its meaning and parsing).'},
  {screen:'study',before:function(){switchStudyTab('notes');if(typeof _qFN!=='undefined'&&_qFN){_qFN.clipboard.dangerouslyPasteHTML('<p>In the beginning — God\u2019s first act was creation. Who is the subject? God. What did He do? Created. Why does that matter?</p>');updateWordCount();}},target:'#f-notes-editor',title:'Observations & Notes',body:'A full rich-text editor: bold, italic, underline, strikethrough, lists, indent, blockquote, and a clear-format eraser. We filled in a quick example note.'},
  {screen:'study',before:function(){switchStudyTab('notes');},target:'#listen-fn-btn',title:'Listen',body:'Tap Listen to have your notes read aloud — handy for review or while your hands are busy.'},
  {screen:'study',before:function(){switchStudyTab('notes');},target:'#field-lookupword-btn',title:'Look Up a Word',body:'Tap ✦ Look Up Word (top of the Study Notes card) and type an English word or a Strong’s number (like G26 or H430). Results include Strong’s number, definition, transliteration, KJV usage, and where it appears in Scripture. Save to this study or your Words library.'},
  {screen:'study',before:function(){switchStudyTab('notes');var ov=document.getElementById('lexicon-overlay');if(ov)ov.classList.add('on');var sb=document.getElementById('lex-save-bar');if(sb)sb.style.display='none';var inp=document.getElementById('lexicon-input');if(inp)inp.value="Archē";var res=document.getElementById('lexicon-result');if(res)res.innerHTML='<p><strong>Arch\u0113 (\u1f00\u03c1\u03c7\u03ae)</strong> \u2014 Greek for "beginning" or "origin." Strong\u2019s G746.</p><p>Used in John 1:1 and Genesis 1:1 (LXX). A starting point in time, and a governing first principle.</p>';tourSaveDemoWord();},target:'#lexicon-overlay .modal',title:'Word Lookup Result',body:'Results include Strong’s number, pronunciation, definitions, and usage across Scripture. Save a word to this study, or to the global Word List for later.'},
  {before:function(){var ov=document.getElementById('lexicon-overlay');if(ov)ov.classList.remove('on');},target:'#study-tab-tools',title:'Getting to Study Tools',body:'Tap Study Tools any time to dig deeper — it sits right alongside Notes under the Study tab.'},
  {screen:'study',before:function(){switchStudyTab('tools');},target:null,title:'Study Tools',body:'The same Genesis 1:1 passage and your notes are already here — Study Tools is where you dive deeper: word meanings straight from the source dictionary, plus AI-written background on history, culture, and places.'},
  {screen:'study',before:function(){switchStudyTab('tools');},target:'#btn-lexical,#btn-historical,#btn-cultural,#btn-geography',title:'Four Study Tools',body:"Word Study (word meanings straight from the source dictionary), Historical Context, Cultural Context, and Places & Geography (these three are AI-generated). Each button's subtitle explains what it covers — tap any one to open it. For word-by-word grammar, use Bible Tools > Interlinear."},
  {screen:'study',before:function(){switchStudyTab('tools');},target:'#scope-passage,#scope-book',title:'This Passage vs. Whole Book',body:'Toggle the scope before running a tool — This Passage studies just the loaded verses; Whole Book studies the entire book they belong to.'},
  {screen:'study',before:function(){switchStudyTab('tools');},target:'#btn-snapshot',title:'Study Snapshot',body:'Runs all three AI tools at once — Places & Geography analyzes this specific passage, and Historical Context and Cultural Context study the entire book.'},
  {screen:'study',before:function(){switchStudyTab('tools');},target:'#outline-collapsible',title:'Passage / Book Outline',body:'Write a structural outline of the passage or book here — your own organization, not AI-generated.'},
  {screen:'study',before:function(){switchStudyTab('tools');},target:'#d-conclusions-editor',title:'My Conclusions',body:'This space is entirely yours — no AI involved. Record your own theological conclusions, insights, and application.'},
  {screen:'study',before:function(){switchStudyTab('tools');},target:'[onclick*="openExportModal"]',title:'Export Study to PDF',body:'Export the whole study — scripture, notes, outline, resources, conclusions, and any AI tool results — to a shareable PDF.'},
  {screen:'study',before:function(){switchStudyTab('tools');},target:'[onclick*="shareStudyLink"]',title:'Share Study Link',body:'You can also share a study as a link — useful for sending a single study to someone without exporting a file.'}
];

// ── TOUR B — "SETTINGS WALKTHROUGH" ──────────────────────────────────────
var TOUR_B_STEPS=[
  {target:'#settings-sec-sync',title:'Study Sync',body:'Studies sync automatically after every save. Tap Backup to save your studies now, or Restore to bring your saved backup onto this device.'},
  {target:'#settings-sec-appearance',title:'Appearance',body:'Choose the Parchment (light) or Original (dark) theme, then pick a font and text size for scripture, notes and study results. The preview shows how it will look.'},
  {target:'#settings-sec-tts',title:'Text-to-Speech',body:'Pick a voice and adjust the reading speed, then tap Test Voice to preview it.'},
  {target:'#settings-sec-trans',title:'Available Translations',body:'Tap any translation to set it as your default — it will be pre-selected whenever you start a new study or add a passage.'},
  {target:'#settings-sec-about-trans',title:'About Translations',body:'Tap any translation here for full detail — history, translation philosophy, producers, and intended audience — arranged from most literal to most interpretive.'},
  {target:'#settings-sec-tags',title:'Tags',body:'Add, edit, or remove the tags you use to organize studies. Deleting a tag removes it from any existing studies too.'},
  {target:'#settings-sec-share',title:'Share Archē · Pilgrim',body:'Sharing sends the Public version link, not this Private tester build — your tester access is PIN-gated and limited to the approved list only.'},
  {target:'#settings-sec-backup',title:'Manual JSON Backup',body:'Your data syncs automatically, but since Pilgrim is in active beta development we recommend downloading a manual backup every so often — just in case. Tap Download Backup to save a copy to your device any time.'},
  {target:'#settings-sec-about',title:'About',body:'See which version you are on, tap Check for updates to find out if a newer one is live, or Force refresh to clear cached app files if the app looks out of date. Force refresh never touches your studies or settings. Data-source credits are at the bottom.'},
  {target:'#settings-sec-changelog',title:'What\u2019s New',body:'The full history of changes to Arch\u0113 \u00b7 Pilgrim, newest first — tap to expand.'},
  {target:'#diag-settings-section',title:'Diagnostics',body:"Quick connection checks for AI Study Tools, text extraction, Study Sync and the ESV text, plus a full check and an error list you can copy. Use the feedback form below to report a problem directly — it goes straight to the developer."}
];

// ════════════════════════════════════════════════════════

// SECTION 26 — DIAGNOSTICS & FEEDBACK
// Diagnostics test panel, feedback form, diagnostic log, and pill selectors.
// runQuickTest() tests all connected services; initDiagSection() initializes.
// ════════════════════════════════════════════════════════

/**
 * Toggles the changelog section body collapsed/expanded and updates the toggle button label.
 */
function clSectionToggle(){
  _clSectionOpen=!_clSectionOpen;
  var body=document.getElementById('cl-body');
  var btn=document.getElementById('cl-section-btn');
  if(body){body.style.maxHeight=_clSectionOpen?body.scrollHeight+'px':'0';}
  if(btn)btn.textContent=_clSectionOpen?'Hide ⌄':'Show ⌄';
}

/* ── DIAGNOSTICS ── */
var _diagSectionOpen=false;
/**
 * Toggles the diagnostics section body and renders the diagnostic log when opened.
 */
function toggleDiagSection(){
  _diagSectionOpen=!_diagSectionOpen;
  var body=document.getElementById('diag-section-body');
  var btn=document.getElementById('diag-section-btn');
  if(body)body.style.display=_diagSectionOpen?'block':'none';
  if(btn)btn.textContent=_diagSectionOpen?'Hide ⌄':'Show ⌄';
  if(_diagSectionOpen)renderDiagLog();
}
/**
 * Toggles the diagFeedback preference, persists it to settings, and updates the toggle UI.
 */
/**
 * Flips the "This is a test" switch in the feedback form (in memory only, never saved).
 */
function toggleFbTest(){_fbTest=!_fbTest;updateFbTestUI();}
/**
 * Redraws the "This is a test" switch. A div, not a checkbox (Android WebView checkbox rule).
 */
function updateFbTestUI(){
  var row=document.getElementById('diag-fb-test'),box=document.getElementById('diag-fb-test-box');
  if(box)box.textContent=_fbTest?'\u2713':'';
  if(row)row.setAttribute('aria-checked',_fbTest?'true':'false');
}
/** Turns the diagnostics-feedback setting on or off, saves it and updates the toggle. */
function toggleDiagFeedback(){
  sett.diagFeedback=!sett.diagFeedback;
  localStorage.setItem(SK_SETT,JSON.stringify(sett));
  updateDiagFeedbackToggleUI();
}
/**
 * Updates the feedback toggle switch visual state and controls submit button visibility.
 */
function updateDiagFeedbackToggleUI(){
  var tog=document.getElementById('diag-feedback-toggle');
  var knob=document.getElementById('diag-feedback-knob');
  var sbtn=document.getElementById('diag-submit-feedback-btn');
  if(tog)tog.style.background=sett.diagFeedback?'var(--gold)':'var(--border)';
  if(knob)knob.style.left=sett.diagFeedback?'21px':'3px';
  if(sbtn)sbtn.style.display=sett.diagFeedback?'':'none';
}
/**
 * Opens the diagnostics modal and resets it to its initial ready state.
 */
function openDiagModal(){
  var overlay=document.getElementById('diag-overlay');
  if(overlay)overlay.style.display='flex';
  document.getElementById('diag-test-list').innerHTML='<div style="font-size:13px;color:var(--txt4);text-align:center;padding:20px 0">Tap <em>Run Tests</em> to begin.</div>';
  if(Date.now()<_diagCooldownUntil){
    document.getElementById('diag-modal-status').textContent='Please wait before running again';
  }else{
    document.getElementById('diag-modal-status').textContent='Ready to run';
    document.getElementById('diag-run-btn').disabled=false;
    document.getElementById('diag-run-btn').textContent='Run Tests';
  }
  var fb=document.getElementById('diag-feedback-form');
  if(fb)fb.style.display='none';
  _diagResults=[];
}
/**
 * Closes the diagnostics modal and re-renders the diagnostic log.
 */
function closeDiagModal(){
  var overlay=document.getElementById('diag-overlay');
  if(overlay)overlay.style.display='none';
  renderDiagLog();
}
/**
 * Returns the HTML string for a diagnostics test row in the running/waiting state.
 * @param {string} id - Unique test identifier used for DOM targeting.
 * @param {string} name - Display name of the test.
 * @returns {string} HTML string for the row.
 */
function diagRow(id,name){
  return '<div class="diag-test-row diag-running" id="drow-'+id+'"><div class="diag-icon">&#8987;</div><div><div class="diag-name">'+name+'</div><div class="diag-detail" id="ddetail-'+id+'">Waiting...</div></div></div>';
}
/**
 * Updates a diagnostics row with a new status icon and detail text.
 * @param {string} id - Test identifier matching the row created by diagRow().
 * @param {string} status - Status class: 'pass', 'fail', 'running', or 'skip'.
 * @param {string} detail - Detail message to display below the test name.
 */
function diagUpdate(id,status,detail){
  var row=document.getElementById('drow-'+id);
  var det=document.getElementById('ddetail-'+id);
  if(!row)return;
  row.className='diag-test-row diag-'+status;
  if(det)det.textContent=detail;
  var icon=row.querySelector('.diag-icon');
  // ✓ pass | ✗ fail | ⧖ running | — skip
  if(icon)icon.textContent=status==='pass'?'\u2713':status==='fail'?'\u2717':status==='running'?'\u29d6':'\u2014';
}
/**
 * Runs a quick connectivity test for a single named service and updates the status dot.
 * @param {string} service - The service to test (e.g. 'groq', 'esv', 'gist').
 */
async function runQuickTest(service){
  // Dispatch table: maps service key → label + async test function
  var serviceMap={
    groq:{label:'AI Study Tools',fn:async function(){var r=await fetch(WORKER_URL+'/groq',{method:'POST',headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown','X-Tool-Name':'diag_ping'},body:JSON.stringify({model:'openai/gpt-oss-120b',max_tokens:5,messages:[{role:'user',content:'ping'}]})});return{pass:r.ok,detail:r.ok?'AI Study Tools responded normally':'HTTP '+r.status};}},
    // OCR: pings its own /gemini-ocr endpoint with an empty body (no image sent, no OCR run). A 400-type reply still proves the endpoint is up; only 404 or 5xx counts as a failure.
    ocr:{label:'Text Extraction',fn:async function(){var r=await fetch(WORKER_URL+'/gemini-ocr',{method:'POST',headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown','X-Tool-Name':'diag_ping'},body:'{}'});var up=r.status!==404&&r.status<500;return{pass:up,detail:up?'Text extraction endpoint reachable (HTTP '+r.status+')':'HTTP '+r.status};}},
    sync:{label:'Study Sync',fn:async function(){var r=await fetch(WORKER_URL+'/gist?cb='+Date.now()+'&ping=1');return{pass:r.ok||r.status===404||r.status===401,detail:'HTTP '+r.status+(r.ok?' — Sync reachable':'')};}},
    esv:{label:'ESV Bible API',fn:async function(){var r=await fetch(WORKER_URL+'/esv?q=John+1:1&include-headings=false&include-footnotes=false&include-verse-numbers=false');return{pass:r.ok,detail:r.ok?'ESV API responded normally':'HTTP '+r.status};}}
  };
  var s=serviceMap[service];if(!s)return;
  var btn=document.getElementById('qbtn-'+service);
  var dot=document.getElementById('qdot-'+service);
  var res=document.getElementById('qres-'+service);
  if(btn){btn.disabled=true;btn.textContent='...';}
  if(dot)dot.style.background='var(--txt4)';
  if(res){res.style.display='block';res.style.color='var(--txt4)';res.textContent='Testing\u2026';}
  var t0=Date.now();
  try{
    var result=await s.fn();
    var ms=Date.now()-t0;
    var pass=result.pass;
    if(dot)dot.style.background=pass?'var(--sagebright)':'var(--crimsonbright)';
    if(res){res.style.color=pass?'var(--sagebright)':'var(--crimsonbright)';res.textContent=(pass?'\u2713 ':'\u2717 ')+result.detail+' ('+ms+'ms)';}
    if(btn){btn.disabled=false;btn.textContent='Test';}
    // Log to Recent Runs
    var log=loadDiagLog();
    log.unshift({id:'quick-'+Date.now(),ts:new Date().toISOString(),results:[{name:'Quick Test \u2014 '+s.label,status:pass?'pass':'fail',detail:result.detail,ms:ms}],summary:{pass:pass?1:0,fail:pass?0:1}});
    // Cap log at 20 entries to avoid localStorage bloat
    if(log.length>20)log=log.slice(0,20);
    saveDiagLog(log);
    renderDiagLog();
  }catch(e){
    if(dot)dot.style.background='var(--crimsonbright)';
    if(res){res.style.color='var(--crimsonbright)';res.textContent='\u2717 Error: '+e.message;}
    if(btn){btn.disabled=false;btn.textContent='Test';}
  }
}
/**
 * Opens the feedback form section directly without requiring a full diagnostics run.
 */
function openFeedbackDirect(){
  var overlay=document.getElementById('diag-overlay');
  if(overlay)overlay.style.display='flex';
  document.getElementById('diag-test-list').innerHTML='<div style="font-size:13px;color:var(--txt4);text-align:center;padding:20px 0">Tap <em>Run Tests</em> to run a full diagnostic.</div>';
  document.getElementById('diag-modal-status').textContent='Feedback mode';
  if(Date.now()>=_diagCooldownUntil){
    document.getElementById('diag-run-btn').disabled=false;
    document.getElementById('diag-run-btn').textContent='Run Tests';
  }
  _diagResults=[];
  var fb=document.getElementById('diag-feedback-form');
  if(fb){fb.style.display='block';}
  diagFbReset();
}
/**
 * Runs the full diagnostics suite, tests all services, saves results to the log,
 * and enables the feedback form for submission.
 */
var _diagCooldownUntil=0,_diagCooldownTimer=null;
var DIAG_COOLDOWN_SEC=30; // min gap between full diagnostic runs — Groq ping inside gets rate-limited (429) if re-triggered too fast
/**
 * Disables the diagnostics button for DIAG_COOLDOWN_SEC and updates its label with a live countdown.
 * @param {HTMLElement} btn - The diagnostics run button.
 */
function startDiagCooldown(btn){
  _diagCooldownUntil=Date.now()+DIAG_COOLDOWN_SEC*1000;
  if(_diagCooldownTimer)clearInterval(_diagCooldownTimer);
  // Counts down the diagnostics cooldown each second and re-enables the Run button when it ends.
  function tick(){
    var remain=Math.ceil((_diagCooldownUntil-Date.now())/1000);
    if(remain<=0){
      clearInterval(_diagCooldownTimer);_diagCooldownTimer=null;
      if(btn){btn.disabled=false;btn.textContent='Run Again';}
      return;
    }
    if(btn){btn.disabled=true;btn.textContent='Wait '+remain+'s';}
  }
  tick();
  _diagCooldownTimer=setInterval(tick,1000);
}
/** Runs the connectivity diagnostics (server, AI tools, ESV, backup/restore checks and more) with a cooldown between runs, then reports the results and sends a summary to the diagnostic log. */
async function runDiagnostics(){
  if(Date.now()<_diagCooldownUntil){
    var waitSec=Math.ceil((_diagCooldownUntil-Date.now())/1000);
    toast('Please wait '+waitSec+'s before running diagnostics again');
    return;
  }
  var btn=document.getElementById('diag-run-btn');
  if(btn){btn.disabled=true;btn.textContent='Running...';}
  document.getElementById('diag-modal-status').textContent='Running tests\u2026';
  var tests=[
    {id:'worker',name:'Server Connection'},
    {id:'groq',name:'AI Study Tools'},
    {id:'esv',name:'ESV Bible API'},
    {id:'gist_pull',name:'Restore Check'},
    {id:'gist_push',name:'Backup Check'},
    {id:'gist_verify',name:'Backup Verification'},
    {id:'tts',name:'Text-to-Speech'},
    {id:'network',name:'Network Status'}
  ];
  document.getElementById('diag-test-list').innerHTML=tests.map(function(t){return diagRow(t.id,t.name);}).join('');
  _diagResults=[];
  // runId written to Gist and read back in gist_verify to confirm round-trip integrity
  var runId='diag-'+Date.now();
  var allPass=true;
  /**
   * Runs a single named diagnostic test, records timing and pass/fail status, and updates the UI row.
   * @param {string} id - DOM id of the diagnostic row to update.
   * @param {Function} fn - Async test function; must return {pass:boolean, detail:string}.
   */
  async function runTest(id,fn){
    diagUpdate(id,'running','Testing\u2026');
    var t0=Date.now();
    try{
      var result=await fn();
      var ms=Date.now()-t0;
      diagUpdate(id,result.pass?'pass':'fail',result.detail+(result.pass?' ('+ms+'ms)':''));
      _diagResults.push({name:tests.find(function(t){return t.id===id;}).name,status:result.pass?'pass':'fail',detail:result.detail,ms:ms});
      if(!result.pass)allPass=false;
    }catch(e){
      diagUpdate(id,'fail','Error: '+e.message);
      _diagResults.push({name:tests.find(function(t){return t.id===id;}).name,status:'fail',detail:'Error: '+e.message,ms:Date.now()-t0});
      allPass=false;
    }
  }
  await runTest('network',async function(){
    var on=navigator.onLine;
    return {pass:on,detail:on?'Online':'Offline — no network connection'};
  });
  await runTest('worker',async function(){
    var r=await fetch(WORKER_URL+'/gist?cb='+Date.now()+'&ping=1');
    return {pass:r.ok||r.status===404||r.status===401,detail:'HTTP '+r.status};
  });
  await runTest('groq',async function(){
    var r=await fetch(WORKER_URL+'/groq',{method:'POST',headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown','X-Tool-Name':'diag_ping'},body:JSON.stringify({model:'openai/gpt-oss-120b',max_tokens:5,messages:[{role:'user',content:'ping'}]})});
    return {pass:r.ok,detail:r.ok?'AI Study Tools responded normally':'HTTP '+r.status};
  });
  await runTest('esv',async function(){
    var r=await fetch(WORKER_URL+'/esv?q=John+1:1&include-headings=false&include-footnotes=false&include-verse-numbers=false');
    return {pass:r.ok,detail:r.ok?'ESV API responded normally':'HTTP '+r.status};
  });
  var diagTs=Date.now();
  await runTest('gist_pull',async function(){
    var r=await fetch(WORKER_URL+'/gist?cb='+Date.now());
    if(!r.ok)return{pass:false,detail:'HTTP '+r.status};
    var meta=await r.json();
    return{pass:true,detail:'Backup storage reached — '+(Object.keys(meta.files||{}).length)+' file(s)'};
  });
  await runTest('gist_push',async function(){
    var payload=JSON.stringify({diagnostic:true,ts:diagTs,id:runId});
    var body={description:'Arché Diagnostic',public:false,files:{'arche-pilgrim-diagnostic.json':{content:payload}}};
    var r=await fetch(WORKER_URL+'/gist',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    return{pass:r.ok,detail:r.ok?'Test backup written':'HTTP '+r.status};
  });
  await runTest('gist_verify',async function(){
    // 1.2s settle: Gist CDN propagation can lag behind the write
    await new Promise(function(res){setTimeout(res,1200);});
    var metaR=await fetch(WORKER_URL+'/gist?cb='+Date.now());
    if(!metaR.ok)return{pass:false,detail:'Could not reach backup storage'};
    var meta=await metaR.json();
    var file=meta.files&&meta.files['arche-pilgrim-diagnostic.json'];
    if(!file||!file.raw_url)return{pass:false,detail:'Test backup not found'};
    var rawR=await fetch(WORKER_URL+'/gist-raw?url='+encodeURIComponent(file.raw_url));
    if(!rawR.ok)return{pass:false,detail:'Could not fetch diagnostic file content'};
    var data=await rawR.json();
    var match=data.id===runId;
    return{pass:match,detail:match?'Backup verified — data round-tripped correctly':'ID mismatch — data may be stale'};
  });
  await runTest('tts',async function(){
    var avail=!!(window.speechSynthesis);
    if(!avail)return{pass:false,detail:'speechSynthesis not available on this device'};
    var voices=window.speechSynthesis.getVoices();
    return{pass:true,detail:'Available — '+voices.length+' voice(s) loaded'};
  });
  var passCount=_diagResults.filter(function(r){return r.status==='pass';}).length;
  var failCount=_diagResults.filter(function(r){return r.status==='fail';}).length;
  var summary=passCount+' passed, '+failCount+' failed';
  document.getElementById('diag-modal-status').textContent='Complete — '+summary;
  startDiagCooldown(btn);
  // Save to log
  var log=loadDiagLog();
  log.unshift({id:runId,ts:new Date().toISOString(),results:_diagResults,summary:{pass:passCount,fail:failCount}});
  // Cap log at 20 entries
  if(log.length>20)log=log.slice(0,20);
  saveDiagLog(log);
  beaconDiagnostics(_diagResults,{pass:passCount,fail:failCount});
  // Feedback form is intentionally NOT auto-shown here — it should only open
  // via the explicit Submit Feedback button (openFeedbackDirect()), never as
  // a side effect of running diagnostics.
}
/**
 * Loads the diagnostic history log from localStorage.
 * @returns {Array} Array of diagnostic log entry objects.
 */
function loadDiagLog(){try{return JSON.parse(localStorage.getItem(SK_DIAG)||'[]');}catch(e){return [];}}
/**
 * Saves the diagnostic log array to localStorage.
 * @param {Array} log - The full log array to persist.
 */
function saveDiagLog(log){localStorage.setItem(SK_DIAG,JSON.stringify(log));}
/**
 * Renders the diagnostic history log into the diagnostics panel.
 * Shows the most recent entries first with toggle support.
 */
function renderDiagLog(){
  var el=document.getElementById('diag-log-list');if(!el)return;
  var log=loadDiagLog();
  if(!log.length){el.innerHTML='<div style="font-size:12px;color:var(--txt4)">No diagnostics run yet.</div>';return;}
  el.innerHTML=log.map(function(entry,i){
    var d=new Date(entry.ts);
    var dateStr=d.toLocaleDateString()+' '+d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
    var allPass=entry.summary.fail===0;
    var badge=allPass?'<span class="diag-log-badge diag-log-pass">'+entry.summary.pass+' passed</span>':'<span class="diag-log-badge diag-log-fail">'+entry.summary.fail+' failed</span>';
    var detail=entry.results.map(function(r){
      var icon=r.status==='pass'?'\u2713':'\u2717';
      var col=r.status==='pass'?'var(--sagebright)':'var(--crimsonbright)';
      return '<div style="display:flex;gap:8px;font-size:11px;padding:3px 0"><span style="color:'+col+';flex-shrink:0">'+icon+'</span><span style="color:var(--txt2);flex:1">'+r.name+'</span><span style="color:var(--txt4)">'+r.ms+'ms</span></div>';
    }).join('');
    return '<div class="diag-log-entry" onclick="diagToggleEntry(this,\''+i+'\')"><div class="diag-log-hdr"><span class="diag-log-ts">'+dateStr+'</span>'+badge+'</div><div class="diag-log-detail" id="diag-log-det-'+i+'">'+detail+'</div></div>';
  }).join('');
}
/**
 * Toggles a diagnostic log entry open or closed.
 * @param {HTMLElement} el - The toggle trigger element.
 * @param {number} i - The index of the log entry to toggle.
 */
function diagToggleEntry(el,i){
  var det=document.getElementById('diag-log-det-'+i);
  if(det)det.classList.toggle('open');
}
/**
 * Selects a feedback pill in the given group and deselects all others in that group.
 * @param {string} groupId - The pill group container element ID.
 * @param {HTMLElement} btn - The pill button that was clicked.
 */
function diagPillSelect(groupId,btn){
  var group=document.getElementById(groupId);
  if(!group)return;
  // Deselect all sibling pills before activating the clicked one
  group.querySelectorAll('.diag-pill').forEach(function(p){p.classList.remove('active');});
  btn.classList.add('active');
  // Clear error state on parent group
  var grpEl=group.closest('.diag-fb-group');
  if(grpEl)grpEl.classList.remove('error');
}
/**
 * Returns the currently selected pill value for the given feedback group.
 * @param {string} groupId - The pill group container element ID.
 * @returns {string|null} The data-value of the selected pill, or null if none selected.
 */
function diagGetPill(groupId){
  var group=document.getElementById(groupId);
  if(!group)return'';
  var active=group.querySelector('.diag-pill.active');
  return active?active.textContent:'';
}
/**
 * Clears the error highlight on the description field when the user starts typing.
 */
function diagFbInput(){
  var ta=document.getElementById('diag-fb-text');
  var counter=document.getElementById('diag-fb-counter');
  var extended=document.getElementById('diag-fb-extended').checked;
  if(counter&&!extended)counter.textContent=ta.value.length.toLocaleString()+' / 2,000';
  var grp=document.getElementById('fbg-desc');
  if(grp&&ta.value.trim())grp.classList.remove('error');
}
/**
 * Toggles the extended description checkbox and updates the description field placeholder.
 */
function diagFbToggleExtended(){
  var ext=document.getElementById('diag-fb-extended').checked;
  var ta=document.getElementById('diag-fb-text');
  var counter=document.getElementById('diag-fb-counter');
  if(ext){ta.maxLength=999999;if(counter)counter.textContent='';}
  else{ta.maxLength=2000;if(ta.value.length>2000)ta.value=ta.value.slice(0,2000);if(counter)counter.textContent=ta.value.length+' / 2,000';}
}
var _fbImages=[];
var _fbTest=false; // v4.57.0: in-memory only; 'This is a test' sends nothing to GitHub
/**
 * Triggers the image picker input for attaching screenshots to feedback (max 3 images).
 */
function diagFbPickImage(){
  if(_fbImages.length>=3)return;
  // Create a temporary hidden file input, trigger it, and clean up after selection
  var tmp=document.createElement('input');
  tmp.type='file';
  tmp.accept='image/*';
  tmp.multiple=true;
  tmp.style.display='none';
  tmp.onchange=function(){
    if(tmp.files&&tmp.files.length){
      // Push files into _fbImages up to the 3-image cap
      Array.from(tmp.files).forEach(function(f){
        if(_fbImages.length<3)_fbImages.push(f);
      });
      diagFbRenderThumbs();
    }
    // Remove the temporary input immediately — it has served its purpose
    document.body.removeChild(tmp);
  };
  document.body.appendChild(tmp);
  tmp.click();
}
/**
 * Renders thumbnail previews for all currently attached feedback images.
 */
function diagFbRenderThumbs(){
  var thumbsEl=document.getElementById('diag-fb-thumbs');
  var label=document.getElementById('diag-fb-img-label');
  if(!thumbsEl)return;
  if(!_fbImages.length){thumbsEl.innerHTML='';thumbsEl.style.display='none';if(label)label.style.display='flex';return;}
  thumbsEl.innerHTML='';
  thumbsEl.style.display='flex';
  _fbImages.forEach(function(f,i){
    // Object URL is revoked implicitly when the wrap div is garbage collected
    var url=URL.createObjectURL(f);
    var wrap=document.createElement('div');
    wrap.style.cssText='position:relative;width:70px;height:70px;border-radius:6px;overflow:hidden;border:1px solid var(--borderlit)';
    var img=document.createElement('img');
    img.src=url;img.style.cssText='width:100%;height:100%;object-fit:cover';
    var rm=document.createElement('button');
    rm.textContent='\u00d7';
    rm.style.cssText='position:absolute;top:2px;right:2px;width:18px;height:18px;border-radius:50%;background:rgba(0,0,0,.7);color:#fff;border:none;font-size:13px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0';
    rm.onclick=function(){diagFbRemoveImage(i);};
    wrap.appendChild(img);wrap.appendChild(rm);
    thumbsEl.appendChild(wrap);
  });
  if(label)label.style.display=_fbImages.length<3?'flex':'none';
}
/**
 * Removes the image at the given index from the feedback attachment list and re-renders thumbnails.
 * @param {number} idx - Index of the image to remove from _fbImages.
 */
function diagFbRemoveImage(idx){
  _fbImages.splice(idx,1);
  diagFbRenderThumbs();
}
/**
 * Resets the feedback form: clears all pill selections, text fields, images, and error states.
 */
function diagFbReset(){
  ['fb-device','fb-os','fb-browser','fb-category','fb-when','fb-freq'].forEach(function(id){
    var g=document.getElementById(id);
    if(g)g.querySelectorAll('.diag-pill').forEach(function(p){p.classList.remove('active');});
  });
  ['fbg-device','fbg-os','fbg-browser','fbg-category','fbg-desc'].forEach(function(id){
    var g=document.getElementById(id);
    if(g)g.classList.remove('error');
  });
  document.getElementById('diag-fb-text').value='';
  document.getElementById('diag-fb-counter').textContent='0 / 2,000';
  document.getElementById('diag-fb-extended').checked=false;
  _fbTest=false;updateFbTestUI();
  _fbImages=[];
  diagFbRenderThumbs();
  document.getElementById('diag-send-status').textContent='';
  document.getElementById('diag-fb-text').maxLength=2000;
}
/**
 * Resizes and compresses an image File down to a JPEG data URL, capping the
 * longest dimension at 1280px and iterating quality downward until the
 * result is under ~1MB (or quality bottoms out at 0.5). Keeps screenshot
 * uploads small and fast regardless of the original phone-camera resolution.
 * @param {File} file - Source image file.
 * @returns {Promise<string>} data:image/jpeg;base64,... string.
 */
function compressImageFile(file){
  return new Promise(function(resolve,reject){
    var img=new Image();
    var url=URL.createObjectURL(file);
    img.onload=function(){
      URL.revokeObjectURL(url);
      var maxDim=1280;
      var scale=Math.min(1,maxDim/Math.max(img.width,img.height));
      var canvas=document.createElement('canvas');
      canvas.width=Math.round(img.width*scale);
      canvas.height=Math.round(img.height*scale);
      var ctx=canvas.getContext('2d');
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      var quality=0.7;
      var dataUrl=canvas.toDataURL('image/jpeg',quality);
      // Rough size check on the base64 payload; step quality down if still large.
      while(dataUrl.length*0.75>1024*1024&&quality>0.5){
        quality-=0.1;
        dataUrl=canvas.toDataURL('image/jpeg',quality);
      }
      resolve(dataUrl);
    };
    img.onerror=function(){URL.revokeObjectURL(url);reject(new Error('Could not load image for compression'));};
    img.src=url;
  });
}
/**
 * Posts a feedback payload to the arche-proxy /feedback route, which files
 * a GitHub Issue (screenshots committed to feedback-attachments/, diagnostic
 * JSON embedded in the issue body). Isolated on purpose — this is the swap
 * point if the feedback destination changes again before public launch.
 * @param {Object} payload - Feedback payload built by submitFeedback().
 * @returns {Promise<Object>} Parsed JSON response from the worker.
 */
async function sendFeedback(payload){
  var r=await fetch(WORKER_URL+'/feedback',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payload)
  });
  var data=await r.json();
  if(!r.ok||data.ok===false)throw new Error(data.error||'HTTP '+r.status);
  return data;
}
/**
 * Validates and submits the feedback form, filing a GitHub Issue via arche-proxy.
 * Compresses up to 3 screenshots client-side before send; includes the full
 * diagnostic JSON and description in the issue body.
 */
async function submitFeedback(){
  var btn=document.getElementById('diag-send-btn');
  var statusEl=document.getElementById('diag-send-status');
  // Validate required fields
  var device=diagGetPill('fb-device');
  var os=diagGetPill('fb-os');
  var browser=diagGetPill('fb-browser');
  var category=diagGetPill('fb-category');
  var desc=document.getElementById('diag-fb-text').value.trim();
  var valid=true;
  if(!device){document.getElementById('fbg-device').classList.add('error');valid=false;}
  if(!os){document.getElementById('fbg-os').classList.add('error');valid=false;}
  if(!browser){document.getElementById('fbg-browser').classList.add('error');valid=false;}
  if(!category){document.getElementById('fbg-category').classList.add('error');valid=false;}
  if(!desc){document.getElementById('fbg-desc').classList.add('error');valid=false;}
  if(!valid){statusEl.style.color='var(--crimsonbright)';statusEl.textContent='Please complete all required fields.';return;}
  var imageFiles=_fbImages.slice(0,3);
  btn.disabled=true;
  statusEl.style.color='var(--txt3)';
  statusEl.textContent='Sending\u2026';
  try{
    var passCount=_diagResults.filter(function(r){return r.status==='pass';}).length;
    var failCount=_diagResults.filter(function(r){return r.status==='fail';}).length;
    var appVersion=CHANGELOG&&CHANGELOG[0]?CHANGELOG[0].version:'unknown';
    // Try to get version from CHANGELOG var
    try{appVersion=CHANGELOG[0].version;}catch(e){ /* keep the 'unknown' version */ }
    var systemInfo={
      appVersion:appVersion,
      device:device,os:os,browser:browser,
      userAgent:navigator.userAgent,
      screen:window.innerWidth+'x'+window.innerHeight,
      pixelRatio:window.devicePixelRatio||1,
      online:navigator.onLine,
      language:navigator.language,
      ts:new Date().toISOString()
    };
    // Compress screenshots (if any) before sending
    var images=[];
    for(var i=0;i<imageFiles.length;i++){
      var dataUrl=await compressImageFile(imageFiles[i]);
      images.push({name:imageFiles[i].name,dataUrl:dataUrl});
    }
    var payload={
      app:'pilgrim-private',
      systemInfo:systemInfo,
      category:category,
      when:diagGetPill('fb-when')||'not specified',
      frequency:diagGetPill('fb-freq')||'not specified',
      diagnosticSummary:{pass:passCount,fail:failCount},
      diagnosticResults:_diagResults,
      description:desc,
      images:images,
      errorLog:loadErrorLog().slice(0,20),
      test:_fbTest
    };
    var sent=await sendFeedback(payload);
    statusEl.style.color='var(--sagebright)';
    statusEl.textContent=sent&&sent.test?'\u2713 Test complete. Nothing was sent.':'\u2713 Feedback sent!';
    // Reset pills/text/images after a brief delay so the confirmation is visible first.
    // diagFbReset() also clears diag-send-status — that's fine once the 2s window has passed.
    setTimeout(diagFbReset,2000);
  }catch(e){logError('Submit Feedback',e);statusEl.style.color='var(--crimsonbright)';statusEl.textContent='Failed: '+e.message;}
  finally{btn.disabled=false;}
}
/* show feedback toggle row only in private (diagFeedback toggle exists) */
/**
 * Initializes the diagnostics section UI: shows the feedback toggle row and syncs its state.
 */
function initDiagSection(){
  var row=document.getElementById('diag-feedback-toggle-row');
  if(row)row.style.display='block';
  updateDiagFeedbackToggleUI();
}
/**
 * Renders the CHANGELOG array into the changelog list in the settings panel.
 * Respects per-entry open/closed state from the _clOpen map.
 */
function renderChangelog(){
  var el=document.getElementById('changelog-list');if(!el)return;
  el.innerHTML=CHANGELOG.map(function(v,i){
    // Default to closed; _clOpen tracks which entries the user has manually toggled
    var isOpen=_clOpen.hasOwnProperty(i)?_clOpen[i]:false;
    return '<div class="cl-version">'+
      '<div class="cl-version-hdr" onclick="clToggle('+i+')">'+
        '<span class="cl-version-num">v'+v.version+'</span>'+
        '<span class="cl-version-date">'+v.date+'</span>'+
        (v.label?'<span class="cl-version-badge">'+v.label+'</span>':'')+
        '<span class="cl-chev'+(isOpen?' open':'')+'">&#8964;</span>'+
      '</div>'+
      '<div class="cl-items'+(isOpen?' open':'')+'">'+
        v.items.map(function(item){return '<div class="cl-item">'+escHtml(item)+'</div>';}).join('')+
      '</div>'+
    '</div>';
  }).join('');
  // Sync the section body max-height after render so CSS transition plays correctly
  var body=document.getElementById('cl-body');
  if(body){body.style.maxHeight=_clSectionOpen?body.scrollHeight+'px':'0';}
}
/**
 * Toggles a single changelog version entry open or closed and re-renders the list.
 * @param {number} i - Index of the changelog entry in the CHANGELOG array.
 */
function clToggle(i){
  _clOpen[i]=!(_clOpen.hasOwnProperty(i)?_clOpen[i]:false);
  renderChangelog();
}

/**
 * Toggles the Error Log section open/closed in Settings and re-renders it.
 */
function errorLogSectionToggle(){
  _errorLogSectionOpen=!_errorLogSectionOpen;
  var btn=document.getElementById('errorlog-section-btn');
  if(btn)btn.innerHTML=_errorLogSectionOpen?'Hide &#8963;':'Show &#8964;';
  renderErrorLog();
}
/**
 * Renders the persistent error log into the Settings panel, newest first.
 * Each entry shows its timestamp, the action being attempted, and the error message.
 */
function renderErrorLog(){
  var el=document.getElementById('errorlog-list');if(!el)return;
  var log=loadErrorLog();
  el.innerHTML=log.length?log.map(function(e){
    var d=new Date(e.ts);
    var when=isNaN(d.getTime())?e.ts:d.toLocaleString();
    return '<div style="padding:8px 0;border-bottom:1px solid var(--border);font-size:12px">'+
      '<div style="color:var(--txt4)">'+when+'</div>'+
      '<div style="color:var(--gold);margin-top:2px">'+escHtml(e.action)+'</div>'+
      '<div style="color:var(--txt3);margin-top:2px">'+escHtml(e.message)+'</div>'+
    '</div>';
  }).join(''):'<div class="setsub" style="padding:8px 0">No errors logged.</div>';
  var body=document.getElementById('errorlog-body');
  if(body){body.style.maxHeight=_errorLogSectionOpen?body.scrollHeight+'px':'0';}
}
/**
 * Copies the full error log to the clipboard as plain text (one line per entry).
 */
function copyErrorLog(){
  var log=loadErrorLog();
  if(!log.length){toast('No errors to copy');return;}
  var text=log.map(function(e){return e.ts+' | '+e.action+' | '+e.message;}).join('\n');
  navigator.clipboard.writeText(text).then(function(){toastSuccess('Error log copied');}).catch(function(){toast('Copy failed');});
}
/**
 * Clears the error log after a native confirm dialog.
 */
function clearErrorLogUI(){
  if(!confirm('Clear the error log? This cannot be undone.'))return;
  clearErrorLog();
  renderErrorLog();
  toast('Error log cleared');
}


// ════════════════════════════════════════════════════════

// SECTION 27 — PIN AUTH & MULTI-USER NAMESPACE
// 4-digit PIN gate, validated against PILGRIM_USERS KV via /auth/pin.
// activateUser() re-namespaces all SK_* storage keys per user so every
// existing localStorage call elsewhere in the file needs zero changes.
// ════════════════════════════════════════════════════════

/**
 * One-time legacy-data migration helper. If the per-user namespaced key has never
 * been written yet but a pre-v4.10.0 (un-suffixed) legacy key holds data, copies the
 * legacy value into the namespaced key. Non-destructive — the legacy key is left in
 * place untouched. No-ops for new testers who never had pre-namespace data, since
 * their legacy keys never existed in the first place.
 * @param {string} legacyKey - The original, pre-namespacing storage key.
 * @param {string} namespacedKey - The per-user namespaced key to migrate into.
 */

/**
 * v4.47.0 — one-time notice after the AI tools lockdown was lifted. Shown once per account
 * (per-user localStorage flag 'bsn_ai_lockdown_ack_'+userId). The flag is only a "seen" marker:
 * it is not part of studies, sync or backups.
 */
function checkAiLockdownNotice(){
  try{
    if(!ACTIVE_USER)return;
    if(localStorage.getItem('bsn_ai_lockdown_ack_'+ACTIVE_USER))return;
    var ov=document.getElementById('ai-lockdown-overlay');
    if(ov)ov.classList.add('on');
  }catch(e){/* never block boot over a notice */}
}
/**
 * Acknowledge button on the lockdown notice: saves the flag, closes the notice, and opens
 * Settings > What's New with the newest entry expanded.
 */
function ackAiLockdownNotice(){
  try{localStorage.setItem('bsn_ai_lockdown_ack_'+ACTIVE_USER,'1');}catch(e){ /* a full device only means the notice may show again */ }
  var ov=document.getElementById('ai-lockdown-overlay');
  if(ov)ov.classList.remove('on');
  window._skipSettingsTourOnce=true; // v4.47.1: don't let the Settings tour cover What's New; it still auto-offers on the next Settings visit
  navTo('settings');
  setTimeout(function(){window._skipSettingsTourOnce=false;},1000);
  _clOpen[0]=true;
  renderChangelog();
  if(!_clSectionOpen)clSectionToggle();
  setTimeout(function(){
    var sec=document.getElementById('settings-sec-changelog');
    if(sec&&sec.scrollIntoView)sec.scrollIntoView({behavior:'smooth',block:'start'});
  },350);
}

/** Startup gate: if a user is already cached on this device, activates them and boots the app; otherwise shows the PIN screen. */
function initPinGate(){
  var cached=localStorage.getItem('bsn_active_user');
  if(cached){
    setUserDisplay(localStorage.getItem('bsn_active_display_name')||cached);
    activateUser(cached);
    window.startPilgrim();
  }else{
    var ov=document.getElementById('pin-gate-overlay');
    if(ov)ov.classList.add('on');
  }
}
/**
 * Validates the entered PIN against the Worker's /auth/pin route. On success, caches
 * the returned userId, activates that user's namespace, hides the gate, and boots
 * the app. On failure, shows an inline error and lets the user retry.
 */
async function submitPin(){
  var input=document.getElementById('pin-input');
  var pin=((input&&input.value)||'').trim();
  var errEl=document.getElementById('pin-error');
  if(errEl)errEl.textContent='';
  if(pin.length!==4){if(errEl)errEl.textContent='Enter a 4-digit PIN';return;}
  var btn=document.getElementById('pin-submit-btn');
  if(btn)btn.disabled=true;
  try{
    var res=await fetch(WORKER_URL+'/auth/pin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:pin})});
    var data=await res.json();
    if(!res.ok||!data.userId){
      if(errEl)errEl.textContent='Incorrect PIN — try again';
      if(input){input.value='';input.focus();}
      return;
    }
    localStorage.setItem('bsn_active_user',data.userId);
    // displayName is cosmetic only — never used for storage/sync keying (that's
    // userId, above). Cached alongside it so the cached-session boot path in
    // initPinGate() can show it without an extra network round-trip. See
    // pilgrim-pin-identity-bug.md for why these two are kept strictly separate.
    var dn=data.displayName||data.userId;
    localStorage.setItem('bsn_active_display_name',dn);
    setUserDisplay(dn);
    activateUser(data.userId);
    var ov=document.getElementById('pin-gate-overlay');
    if(ov)ov.classList.remove('on');
    window.startPilgrim();
  }catch(e){
    if(errEl)errEl.textContent=(navigator.onLine===false)
      ?'You are offline. Connect once to sign in with your PIN; after that Pilgrim opens without internet.'
      :'Connection error — check your internet and try again';
  }finally{
    if(btn)btn.disabled=false;
  }
}
/**
 * Populates the Settings > Account "Signed in as ___" line. Was a dead,
 * always-empty element before this fix (#settings-user-display existed in
 * index.html but nothing ever wrote to it).
 */
function setUserDisplay(name){
  var el=document.getElementById('settings-user-display');
  if(el)el.textContent=name||'';
}
/**
 * Logs out the active user — clears the cached session flag and reloads the page so
 * initPinGate() shows the PIN gate fresh on next load.
 */
function switchUser(){
  localStorage.removeItem('bsn_active_user');
  localStorage.removeItem('bsn_active_display_name');
  location.reload();
}

// ════════════════════════════════════════════════════════

// SECTION 28 — APP STARTUP
// Boots the app after PIN auth succeeds: initializes studies, tags, settings,
// editors, and listeners. resize and orientationchange listeners also live here.
// ════════════════════════════════════════════════════════

/**
 * Boots the app proper. Only ever called after a user is authenticated — either from
 * a cached session (initPinGate) or a fresh PIN entry (submitPin). Body is identical
 * to the original unconditional window.load handler; it's just deferred now.
 */

// WORD COUNT
/**
 * Updates the saved-words counter in the Observations & Notes header for the current study.
 */
function updateWordCount(){
  var el=document.getElementById('notes-wc');if(!el)return;
  // Counter shows saved (in-study) words for the current study, not notes word count (v4.35.5)
  var n=(cur&&cur.words)?cur.words.filter(function(w){return w.inStudy;}).length:0;
  el.textContent=n+(n===1?' saved word':' saved words');
}

// ── UPDATE AVAILABLE BANNER ────────────────────────────────────────────
// Cache-busted re-fetch of utils.js (where CHANGELOG actually lives, post-ES-
// Modules extraction) to detect a newer deployed version. Checked on app boot
// (startPilgrim) and tab-focus-regain (listener above). Replaces the old
// standalone APP_VER constant in Section 30 as the single source of truth
// for "what version is actually live."
// XP: this fetched index.html until v4.28.1 — silently broken since the ES
// Modules migration moved CHANGELOG out of index.html into utils.js. The regex
// never matched, so the banner never showed and no error surfaced (fails
// silently by design on fetch failure/no-match alike). Caught by Boss asking
// why the "new version available" prompt had stopped appearing.
/**
 * Re-fetches utils.js with a cache-busting query param, extracts the first
 * CHANGELOG entry's version string via regex (cheaper and safer than eval'ing
 * the fetched JS), and compares it to the version running in memory. Shows
 * the update banner if a newer version is live and the user hasn't already
 * skipped that exact version. Fails silently on network errors (e.g. offline)
 * — no banner, no error shown to the user.
 */
function checkForUpdate(){
  checkWorkerUpdate(); // v4.69.0: ask the offline app-shell worker to look for a new release too (silent; the banner follows if one installs)
  fetch('./utils.js?t='+Date.now(),{cache:'no-store'})
    .then(function(r){return r.text();})
    .then(function(html){
      var m=html.match(/CHANGELOG\s*=\s*\[\s*\{\s*version\s*:\s*'([^']+)'/);
      if(!m)return;
      var latest=m[1];
      var current=(CHANGELOG&&CHANGELOG[0])?CHANGELOG[0].version:'';
      if(latest===current)return; // already on the latest version
      if(localStorage.getItem(SK_UPDATE_SKIP)===latest)return; // user already skipped this exact version
      _pendingUpdateVersion=latest;
      var b=document.getElementById('update-banner');
      if(b)b.classList.add('on');
    })
    .catch(function(){/* offline or fetch failed — fail silently, never block the app */});
}
/**
 * "Refresh Now" handler — reloads the page to load the newer version detected
 * by checkForUpdate().
 */
function refreshForUpdate(){
  // v4.69.0: with the offline app shell installed, a plain reload would serve the OLD cached shell. Activate the waiting
  // worker instead (the page reloads once when it takes over); with no worker, reload on a ?fresh= URL.
  applyUpdate().then(function(handled){if(!handled)goFresh();});
}
/**
 * Called by shell.js when a new app-shell worker has installed and is waiting. Shows the same "Update ready" banner
 * unless the person already skipped that exact version.
 * @param {string} version - the waiting worker's version ('' if it did not answer)
 */
function onShellUpdateReady(version){
  if(version&&localStorage.getItem(SK_UPDATE_SKIP)===version)return;
  _pendingUpdateVersion=version||_pendingUpdateVersion;
  var b=document.getElementById('update-banner');
  if(b)b.classList.add('on');
}
/**
 * "Skip" handler — dismisses the banner for the specific version that was
 * detected. Stored un-namespaced (device-level, not per-user) since this is
 * browser cache state, not study data. The banner reappears automatically the
 * moment a genuinely newer version ships, since the comparison is always
 * against the latest fetched version, not "any skip ever."
 */
function dismissUpdateBanner(){
  if(_pendingUpdateVersion)localStorage.setItem(SK_UPDATE_SKIP,_pendingUpdateVersion);
  var b=document.getElementById('update-banner');
  if(b)b.classList.remove('on');
}

// ── Settings > Offline Downloads: "Offline app" switch (v4.69.0) ────────────────────────────────────────────
var _offlineAppPoll=null;
/**
 * Draws the "Offline app" line in Settings > Offline Downloads: current status plus a Turn off / Turn on button.
 * While the worker is still installing it re-checks once a second (up to 15 times). Never throws.
 */
function renderOfflineAppSetting(){
  var el=document.getElementById('offline-app-box');
  if(!el)return Promise.resolve();
  return getOfflineAppStatus().then(function(st){
    var text={
      ready:'On. Pilgrim opens with no signal once it has been opened online.',
      starting:'Turning on. Keep Pilgrim open online for a moment while it saves itself.',
      off:'Off. Pilgrim needs a connection to open.',
      killed:'Switched off remotely for now. Pilgrim works as usual when online.',
      unsupported:'This browser cannot open Pilgrim offline.'
    }[st]||'';
    var btn='';
    if(st==='off')btn='<button class="btn btn-sec" id="offline-app-btn" onclick="toggleOfflineApp()">Turn on</button>';
    else if(st==='ready'||st==='starting'||st==='killed')btn='<button class="btn btn-ghost" id="offline-app-btn" onclick="toggleOfflineApp()">Turn off</button>';
    el.innerHTML='<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border)">'
      +'<div style="flex:1;min-width:0"><div style="font-size:14px;color:var(--txt1)">Offline app</div>'
      +'<div id="offline-app-status" class="setsub" style="margin:2px 0 0">'+text+'</div></div>'+btn+'</div>';
    clearTimeout(_offlineAppPoll);
    if(st==='starting'){
      _offlineAppPoll=setTimeout(function(){
        _offlineAppTries=(_offlineAppTries||0)+1;
        if(_offlineAppTries<=15)renderOfflineAppSetting();
      },1000);
    }else{_offlineAppTries=0;}
  }).catch(function(){});
}
var _offlineAppTries=0;
/**
 * Settings "Turn off" / "Turn on" for the offline app shell. Off removes the worker and its shell caches (studies,
 * downloads and settings are never touched) and keeps it off; On registers it again.
 */
function toggleOfflineApp(){
  var btn=document.getElementById('offline-app-btn');
  if(btn)btn.disabled=true;
  getOfflineAppStatus().then(function(st){
    var turnOn=(st==='off');
    return setOfflineAppEnabled(turnOn,onShellUpdateReady).then(function(){
      toast(turnOn?'Offline app turned on':'Offline app turned off');
      _offlineAppTries=0;
      return renderOfflineAppSetting();
    });
  });
}

// ── Settings > About (v4.45.0) ──────────────────────────────────────────────
// Manual "Check for updates" and "Force refresh". Neither reads nor writes any
// localStorage key: the manual check ignores the Skip key (SK_UPDATE_SKIP) on
// purpose so it always reports what is actually live, and Force refresh only
// touches service workers and CacheStorage, then reloads via ?fresh=<timestamp>.
var _aboutBusy=false;
/** Sets the update-check status line in Settings > About (its style and message). */
function _aboutSetStatus(kind,html){
  var el=document.getElementById('about-update-status');
  if(!el)return;
  el.className='about-status'+(kind?' '+kind:'');
  el.innerHTML=html;
}
/** Compares dotted version strings numerically: returns 1 if a>b, -1 if a<b, 0 if equal. */
function _aboutVerCmp(a,b){
  var x=String(a).split('.'),y=String(b).split('.'),n=Math.max(x.length,y.length);
  for(var i=0;i<n;i++){
    var p=parseInt(x[i],10)||0,q=parseInt(y[i],10)||0;
    if(p>q)return 1;
    if(p<q)return -1;
  }
  return 0;
}
/** Reloads on a brand-new URL (?fresh=<timestamp>, hash kept) so mobile browsers refetch index.html itself. */
function _aboutGoFresh(){
  try{
    var u=new URL(window.location.href);
    u.searchParams.set('fresh',String(Date.now()));
    window.location.replace(u.toString());
  }catch(e){window.location.reload();}
}
/** Reloads the app on the newest version (wrapper for `_aboutGoFresh`). */
function aboutReload(){_aboutGoFresh();}
/**
 * "Check for updates" — fetches the live utils.js (no-store, cache-busted),
 * reads the first CHANGELOG version with the same regex checkForUpdate() uses,
 * and reports the result on screen. Unlike the background check it never fails
 * silently: a network or parse failure is shown as "Couldn't check: <reason>".
 */
function checkAboutUpdate(){
  if(_aboutBusy)return;
  _aboutBusy=true;
  var btn=document.getElementById('about-check-btn');
  if(btn)btn.disabled=true;
  _aboutSetStatus('','Checking…');
  var current=(CHANGELOG&&CHANGELOG[0])?CHANGELOG[0].version:'';
  fetch('./utils.js?t='+Date.now(),{cache:'no-store'})
    .then(function(r){
      if(!r.ok)throw new Error('server answered '+r.status);
      return r.text();
    })
    .then(function(txt){
      var m=txt.match(/CHANGELOG\s*=\s*\[\s*\{\s*version\s*:\s*'([^']+)'/);
      if(!m)throw new Error('could not read the version from the live file');
      var latest=m[1],cmp=_aboutVerCmp(latest,current);
      if(cmp===0){
        _aboutSetStatus('ok','You’re on the latest (v'+escHtml(current)+')');
      }else if(cmp>0){
        _aboutSetStatus('ok','v'+escHtml(latest)+' is available <button class="btn btn-primary btn-sm" onclick="aboutReload()">Reload</button>');
      }else{
        _aboutSetStatus('ok','You’re on v'+escHtml(current)+'; the live site still shows v'+escHtml(latest)+' (a new release can take a few minutes to publish).');
      }
    })
    .catch(function(e){
      _aboutSetStatus('err','Couldn’t check: '+escHtml(e&&e.message?e.message:'no connection?'));
    })
    .then(function(){
      _aboutBusy=false;
      if(btn)btn.disabled=false;
    });
}
/**
 * "Force refresh" — removes leftover Pilgrim Private workers/caches (scoped, see shell.js), asks the app's
 * own service worker to check for a newer release, then reloads via ?fresh=<timestamp>. Keeps the offline
 * app shell and never touches other apps' caches. Touches NO localStorage or
 * IndexedDB data (studies, settings, sync, backups, transcripts all stay).
 */
function forceRefreshApp(){
  if(_aboutBusy)return;
  _aboutBusy=true;
  var b1=document.getElementById('about-check-btn'),b2=document.getElementById('about-force-btn');
  if(b1)b1.disabled=true;
  if(b2)b2.disabled=true;
  _aboutSetStatus('','Clearing cached app files…');
  // v4.69.0: scoped cleanup. Removes only leftover Pilgrim Private workers/caches (shell.js) and asks OUR worker
  // to check for a newer release. It no longer wipes every cache on the origin, so the offline app shell,
  // Scribe and Pilgrim Public keep theirs. The ?fresh= reload is answered network-first by sw.js.
  var swP=cleanupLegacyWorkers().then(function(){
    return ('serviceWorker' in navigator)
      ?navigator.serviceWorker.getRegistration().then(function(r){return r?r.update():null;})
      :null;
  });
  Promise.all([swP])
    .catch(function(){/* still reload — the ?fresh= URL alone bypasses most stale copies */})
    .then(function(){_aboutGoFresh();});
}

// ════════════════════════════════════════════════════════

// ── Export block ────────────────────────────────────────────────────────────
// v4.55.0: Esc closes the Bible Tools sheet (outside tap and the Close button already did).
document.addEventListener('keydown',function(e){
  if(e.key!=='Escape')return;
  var bt=document.getElementById('bt-overlay');
  if(bt&&bt.classList.contains('on'))closeOverlay('bt-overlay');
});

export {
  // S05 — Editor Setup: Quill instances + dirty flags (read by storage.js, tts.js via window.*)
  _qFN, _qConcl, _qOutline,
  _qFNDirty, _qConclDirty, _qOutlineDirty,
  setQFNDirty, setQConclDirty, setQOutlineDirty,
  initEditors,
  // S06 — Navigation
  navTo, saveAndGoLib, goField, newStudy, createFromTemplate, switchStudyTab,
  fabTap, toggleFabMenu, closeFabMenu, fabMenuNewStudy, fabMenuPilgrimGuide, openPilgrimGuide,
  // S09 — Library
  renderLib, setTagFilter, setLibSort,
  // S10 — Field Notes Panel
  populateField, renderTagPicker, toggleTag, toggleHeader, toggleScripture, updateBarRefLabel,
  // S17 — Tags
  loadTags, persistTags, loadDeletedTags, persistDeletedTags,
  DELETED_TAGS, setDeletedTags, mergeDeletedTags, applyTagTombstones, tagById,
  renderTagManager, openNewTagModal, openEditTagModal,
  renderColorSwatches, selectSwatch, getSelectedSwatchColor, hexToRgba,
  repairTagColor, saveTag, deleteTag, confirmDeleteTag,
  // S18 — Export / PDF
  openExportModal, expToggle, expSelectAll, expSelectAllTools, expIsOn,
  deleteAIResult, runExport, exportPDF, initSwipe,
  // S19 — Backup & Import
  importDataPrompt, importDataFromFile, openVerseModal, closeVerseModal,
  // S20 — Share & Deep Links
  shareApp, shareStudyLink, shareStudyLinkById, _getShortShareUrl, _dispatchShare,
  copyLinkFromModal, promptCopyFallback, checkImportHash, confirmImportLink,
  fetchAllMissingScripture, clearAll, confirmClearAll,
  // S21 — Settings
  loadSett, setDefaultTrans, updateDefaultTransUI,
  applyAppearance, setTheme, setFontFamily, adjustFontScale, renderFontTiles,
  updateThemeUI, updateFontFamilyUI, updateFontScaleUI,
  saveSettings,
  // S23 — Book Picker
  bpOpen, bpClose, bpSetTestament, bpPickBook, bpPickChapter, bpUpdatePreview,
  bpConfirm, bpBack, bpGoStage,
  // S23a — Read Tab (Bible Reader)
  fetchReadChapter, readPrevChapter, readNextChapter, startStudyFromReading, saveReadVerseToMemory, getReadText,
  memAutoFetchVerseText,
  getReadVerseChunks, getReadStartIdx, readSelectVerse, readVerseTap, readDeselectVerse, openBibleToolsFromRead, highlightReadVerse, clearReadFocus, readSkipVerse, readAutoAdvance,
  toggleVolumePopout, closeVolumePopoutOnce,
  // S24 — Onboarding
  openExportBackupModal, updateExportSelCount, toggleExportSelectAll, confirmExport,
  exportData, renderStorageMeter, checkTabHints, dismissTabHints, checkOnboarding, renderObStep,
  obNext, showTourOffer, skipOnboarding, trackOpen, renderStats,
  // S25 — Guided Tours
  startTour, tourNext, tourBack, tourJump, skipTour, endTour,
  tourOffsetDate, tourSaveDemoWord, tourSeedProgressData, tourCleanupDemoData,
  TOUR_A_STEPS, TOUR_B_STEPS,
  // S26 — Diagnostics & Feedback
  _clOpen, _clSectionOpen, clSectionToggle, toggleDiagSection, toggleDiagFeedback, toggleFbTest,
  updateDiagFeedbackToggleUI, openDiagModal, closeDiagModal,
  runQuickTest, openFeedbackDirect, runDiagnostics,
  loadDiagLog, saveDiagLog, renderDiagLog, diagToggleEntry,
  diagPillSelect, diagGetPill, diagFbInput, diagFbToggleExtended,
  diagFbPickImage, diagFbRenderThumbs, diagFbRemoveImage, diagFbReset,
  submitFeedback, initDiagSection, renderChangelog, clToggle,
  // S28a — Error Log
  errorLogSectionToggle, renderErrorLog, copyErrorLog, clearErrorLogUI,
  // S27-partial — PIN Auth UI
  initPinGate, submitPin, switchUser, checkAiLockdownNotice, ackAiLockdownNotice,
  // S28-partial — Startup helpers
  updateWordCount, checkForUpdate, onShellUpdateReady, renderOfflineAppSetting, toggleOfflineApp,
  refreshForUpdate, dismissUpdateBanner,
  checkAboutUpdate, forceRefreshApp, aboutReload,
  // Pilgrim Guide — App Help mode (added Sep 7 2026)
  closePilgrimGuide, pilgrimGuideSend, _pgPickWord, _pgMoreWords, _pgOpenWordCount,
  // Pilgrim Guide — Scripture Finder result actions (added Sep 8 2026, export
  // gap fixed Sep 10 2026 — these were unreachable from onclick= until now)
  _pgOpenInRead, _pgDeeperDive, _pgSearchAllTranslations,
  _pgToggleResultMenu, _pgCloseResultMenus, _pgStartStudyFromResult,
};
