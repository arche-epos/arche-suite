// studyTools.js — Pilgrim Private ES Module
// Extracted from index.html (v4.13.2) — ES Session 4
// Sections: 11 (Bible API), 12 (Study Tools Panel), 13 (Study Snapshot),
//           14-partial (expand/copy/share — spec boundary), 15 (Lexicon), 16 (Resources)
// See pilgrim-es-modules-plan-v1.md for full module map

import {
  WORKER_URL,
  BOLLS_TRANS, BOLLS_BOOKS, parseRef,
  SK_WORDS, SK_TAGS, SK_TTS_SETT, SK_SETT,
  TAGS, ACTIVE_USER, TOOL_LABELS, trackEvent,
  cur, studies, sett, activeRef,
  online, studyScope, setStudyScope,
  closeOverlay, escHtml, mdToHtml, htmlToText, plainNotesToHtml,
  toast, toastSuccess, parseVerseChunks, logError, CHANGELOG
} from './utils.js?v=4.73.4';

import { saveStudy, persist, syncFromInputs } from './storage.js?v=4.73.4';
import { offlineBibleText, offlineGroundData, offlineHasPack, offlineCanRead, OFFLINE_DATA_CDN } from './offline.js?v=4.73.4';
import { openConfirm } from './media.js?v=4.73.4';
import { syncToGist } from './sync.js?v=4.73.4';
import { memAddWithToast, memBuildVerseRef, memRangeLabel, memJoinVerses, renderMemoryList } from './memory.js?v=4.73.4';
import { _ttsActive, _ttsSource, _ttsIdx, ttsStop, ttsGetVoice } from './tts.js?v=4.73.4';
import { decodeMorph } from './morph.js?v=4.73.4';
import { hebrewVerses } from './versemap.js?v=4.73.4';
import { normOriginal, scriptOf, buildTranslitMap, findForms, findFormsByTranslit, formCandidates, joinRefs, engLookup, defStems, parseCountScope, parseCountQuestion, findNamePron, pronSpeakText } from './wordlookup-core.js?v=4.73.4';

// ── Cross-module accessors (window.* during extraction phase) ───────────────
// These live in ui.js. Replaced with direct imports in Session 5.
/** Re-renders the reference pill tab bar inside a given container. */
function _renderRefPills(cId,mode){ if(window.renderRefPills)window.renderRefPills(cId,mode); }
/** Updates the reference label in the top bar. */
function _updateBarRefLabel(){ if(window.updateBarRefLabel)window.updateBarRefLabel(); }
/** Recalculates and displays Field Notes word count. */
function _updateWordCount(){ if(window.updateWordCount)window.updateWordCount(); }

// DOMPurify loaded via CDN — accessible as window.DOMPurify (no import needed)

// ── studyTools state ────────────────────────────────────────────────────────
// S12 — panel toggle state
export var _fnotesOpen  = false;
// _renameResId: local to studyTools — tracks pending resource rename (resEditTitle/confirmRenameRes)
var _renameResId = null;
export var _outlineOpen = false;
export var _deepScrOpen = false;
// S13 — AI panel state
export var aiPanelResults = {};
export var aiActiveTab    = null;
// v2 structured-display facts cache (spec-ai-tools-grounding-v2-structured-display.md
// §8.2) -- ck -> facts panel HTML. Deliberately NOT persisted to ar.deep or synced:
// it's fully deterministic from ar.reference + scope, so it's rebuilt fresh from
// data/*.json every time a panel opens, same as re-fetching an ESV lookup. This is
// what avoids any data-model/localStorage change for this build. Add a tool key here
// as its facts panel gets built (grammar/crossrefs are next per the spec's build order).
export var aiFactsResults = {};
var TOOLS_WITH_FACTS_PANEL = ['lexical'];
// v4.46.0: AI commentary retired for these tools. Word Study now shows only its source-data facts panel
// (no /groq call, nothing written to ar.deep); Language & Structure's button is gone (Bible Tools >
// Interlinear replaces it). Anything already saved in ar.deep.lexical/_book and ar.deep.grammar/_book is
// left exactly as saved: still shown as a tab, still exported/synced/backed up. This list only stops
// NEW commentary from being requested (Go Deeper / Continue are hidden for these tabs).
var RETIRED_AI_TOOLS = ['lexical', 'grammar', 'crossrefs']; // crossrefs added to the guard in v4.46.2 (retired in v4.41.0)
var _snapshotRunning = false;
var _snapshotCancelled = false;
var _snapshotAbortControllers = {}; // tool -> AbortController, one per in-flight parallel request
// S14-partial
var _expandRunning = false;
// Tracks which AI result keys (ck) were cut off by the model's max_tokens cap
// (finish_reason==='length'), so the Continue button can be shown/hidden per tab.
var _truncatedTabs = {};
var _continueRunning = false;
// S15 — Lexicon / Word List state
var libTab = 'studies';
var _lexLastResult  = null;
var _lexSaveContext = null;
var _wlCache = [];
var _swCache = [];
// Word Study — holds the query + candidate senses between _lexClassify
// flagging ambiguity and the user tapping a sense card (pickWordSense).
var _lexPendingQuery = null;
var _lexPendingSenses = null;
var _scrVerses = []; // {num,text}[] for the currently rendered Scripture panel passage — TTS chunk source
var _scrSelectedIdx = null; // set by scrSelectVerse() (tap verse to focus/jump WITHOUT auto-playing) — cleared on new passage render
// S16 — Resource methods lookup (populated at bottom of section)
var RES_METHODS;

// Setters for cross-module writes
export function setAiPanelResults(obj){ aiPanelResults=obj; }
/** Sets which AI result tab is active. */
export function setAiActiveTab(k){ aiActiveTab=k; }

// SECTION 11 — BIBLE API
// Scripture fetching from ESV API, bolls.life, and bible-api.com.
// fetchScr() is the entry point; renderScrText() renders the verse output.
// ════════════════════════════════════════════════════════

/**
 * Main entry point for loading scripture into the Field Notes panel.
 * Reads the f-ref and f-trans inputs, validates the reference, then fetches from
 * the appropriate API (ESV worker, bolls.life, or bible-api.com). Renders the result,
 * or opens the Try Again / Paste It In recovery popup on error.
 */
async function fetchScr(){
  var ar=activeRef();
  var ref=document.getElementById('f-ref').value.trim(),trans=document.getElementById('f-trans').value;
  if(!ref)return;
  // Require at least "Book Chapter" (a digit after a space) before attempting fetch
  // Prevents mobile keyboard blur mid-typing from triggering "Could not load passage"
  if(!/\s\d/.test(ref))return;
  // v4.49.2 (S1-F/F2): pasted Scripture is kept. Only a changed reference or a deliberately chosen translation replaces it.
  if(ar&&ar.pastedTranslation&&ar.scriptureText&&(trans===String(ar.pastedTranslation).toLowerCase()||trans==='')&&(!ar.pastedRef||ar.pastedRef===ref)){
    renderScrText(ar.scriptureText,ar.pastedTranslation);document.getElementById('scracts').style.display='flex';return;
  }
  if(ar){ar.reference=ref;ar.translation=trans;}
  _updateBarRefLabel();
  var disp=document.getElementById('scrdisplay');
  disp.innerHTML='<div style="display:flex;align-items:center;gap:10px;color:var(--txt3);font-style:italic;font-size:14px;padding:8px 0"><div class="spin"></div>Loading...</div>';
  // v4.67.1: a downloaded Bible pack still answers while offline, so only refuse when none could
  if(!online&&!(await offlineCanRead(trans))){disp.innerHTML='<div class="empty" style="padding:14px 0"><p style="font-style:italic;font-size:13px">Enter a reference above to load the passage</p></div>';openScrErrorModal("You're offline \u2014 check your connection, try again, or paste the passage in yourself.");return;}
  try{
    var text=trans==='esv'?await getESV(ref):await getBibleAPI(ref,trans);
    if(!text)throw new Error('Empty response');
    if(ar){ar.scriptureText=text;ar.pastedTranslation='';ar.pastedRef='';} // fetched text replaces any pasted text (v4.49.2)
    renderScrText(text,trans);document.getElementById('scracts').style.display='flex';
  }catch(e){logError('Load Scripture Passage',e);disp.innerHTML='<div class="empty" style="padding:14px 0"><p style="font-style:italic;font-size:13px">Enter a reference above to load the passage</p></div>';openScrErrorModal('Could not load that passage \u2014 check the reference, try again, or paste it in yourself.');}
}
/**
 * Opens the scripture-load-error popup with a given message, offering Try Again or Paste It In.
 * Does not change the persisted scrMode setting \u2014 this is a one-time recovery choice, not a mode switch.
 * @param {string} msg - The error message to display.
 */
function openScrErrorModal(msg){
  var el=document.getElementById('scr-error-msg');if(el)el.textContent=msg;
  var ov=document.getElementById('scr-error-overlay');if(ov)ov.classList.add('on');
}
/**
 * Fetches a passage from the ESV API via the arche-proxy Cloudflare Worker.
 * Requests plain text without headings, footnotes, or copyright lines.
 * @param {string} ref - A Bible reference string (e.g. "Romans 8:1-4").
 * @returns {Promise<string>} The passage text, or empty string if not found.
 */
async function getESV(ref){
  var p=new URLSearchParams({q:ref,'include-headings':'false','include-footnotes':'false','include-verse-numbers':'true','include-short-copyright':'false','include-passage-references':'false'});
  var r=await fetch(WORKER_URL+'/esv?'+p);
  if(!r.ok)throw new Error('ESV '+r.status);
  var d=await r.json();return d.passages?d.passages.join('\n\n'):'';
}
/**
 * Fetches a passage from api.bible via the arche-proxy Cloudflare Worker.
 * @param {string} ref - A Bible reference string.
 * @param {string} bibleId - The api.bible Bible ID for the desired translation.
 * @returns {Promise<string>} The passage text.
 */
async function getApiBible(ref,bibleId){
  var r=await fetch(WORKER_URL+'/bible',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ref:ref,bibleId:bibleId})});
  if(!r.ok)throw new Error('api.bible '+r.status);
  var d=await r.json();return d.text||'';
}
/**
 * Fetches a passage from the bolls.life API (no key required).
 * Parses the reference to extract book, chapter, and verse range or discrete list.
 * Supports comma-separated verse lists (e.g. "1 Cor 10:6,11") in addition to ranges.
 * bolls.life always returns the full chapter; results are filtered client-side.
 * @param {string} ref - A Bible reference string.
 * @param {string} trans - bolls.life translation code (e.g. "NASB").
 * @returns {Promise<string>} Verse-numbered passage text.
 */
async function getBollsBible(ref,trans){
  var p=parseRef(ref);
  if(!p)throw new Error('Could not parse reference: '+ref);
  var url='https://bolls.life/get-text/'+trans+'/'+p.book+'/'+p.chapter+'/';
  var r=await fetch(url);
  if(!r.ok)throw new Error('Bolls '+r.status);
  var verses=await r.json();
  // Comma-separated discrete verse list (e.g. "10:6,11") — parseRef only captures the first
  var commaMatch=ref.match(/:(\d+(?:,\d+)+)$/);
  if(commaMatch){
    var listed=commaMatch[1].split(',').map(Number);
    // Filter to exactly the listed verse numbers, preserving the listed order
    verses=verses.filter(function(v){return listed.indexOf(v.verse)>=0;});
    verses.sort(function(a,b){return listed.indexOf(a.verse)-listed.indexOf(b.verse);});
  } else if(p.startVerse){
    var end=p.endVerse||p.startVerse; // Single verse: end = start; range: end = parsed endVerse
    // bolls.life returns the full chapter — filter down to the requested verse range
    verses=verses.filter(function(v){return v.verse>=p.startVerse&&v.verse<=end;});
  }
  return verses.map(function(v){return '['+v.verse+'] '+v.text.replace(/<[^>]+>/g,'').trim();}).join(' ');
}
/**
 * Routes a scripture fetch to the correct backend based on translation.
 * Bolls.life translations (in BOLLS_TRANS map) go to getBollsBible();
 * all others go to bible-api.com directly.
 * Supports comma-separated verse lists for all backends (e.g. "John 1:1,14").
 * A downloaded offline pack (offline.js) is checked before any network call.
 * For bible-api.com, comma lists are split into individual fetches and concatenated.
 * @param {string} ref - A Bible reference string.
 * @param {string} trans - Translation code (e.g. "nkjv", "kjv").
 * @returns {Promise<string>} Verse-numbered passage text.
 */
async function getBibleAPI(ref,trans){
  // v4.64.0: a downloaded pack on this phone is used first; null means "no pack / not found", so fall through to the network
  var offText=await offlineBibleText(ref,trans);
  if(offText!==null)return offText;
  if(BOLLS_TRANS[trans])return getBollsBible(ref,BOLLS_TRANS[trans]);
  // bible-api.com does not support comma-separated verse lists — split and fetch individually
  var commaMatch=ref.match(/^(.+):(\d+(?:,\d+)+)$/);
  if(commaMatch){
    var bookChap=commaMatch[1];
    var verseNums=commaMatch[2].split(',');
    var parts=[];
    for(var i=0;i<verseNums.length;i++){
      var sr=await fetch('https://bible-api.com/'+encodeURIComponent(bookChap+':'+verseNums[i].trim())+'?translation='+trans);
      if(!sr.ok)throw new Error('BibleAPI '+sr.status);
      var sd=await sr.json();if(sd.error)throw new Error(sd.error);
      if(sd.verses&&sd.verses.length)parts.push('['+sd.verses[0].verse+'] '+sd.verses[0].text.trim());
      else if(sd.text)parts.push(sd.text.trim());
    }
    return parts.join(' ');
  }
  var r=await fetch('https://bible-api.com/'+encodeURIComponent(ref)+'?translation='+trans);
  if(!r.ok)throw new Error('BibleAPI '+r.status);
  var d=await r.json();if(d.error)throw new Error(d.error);
  if(d.verses&&d.verses.length)return d.verses.map(function(v){return '['+v.verse+'] '+v.text.trim();}).join(' ');
  return d.text||'';
}
/**
 * Renders fetched scripture text into the scrdisplay element, one tappable span
 * per verse (mirrors the Read tab's renderReadChapter). Tapping a verse number
 * jumps TTS playback to that verse via ttsPlayScrFrom(). Stores the parsed verse
 * array in _scrVerses as the TTS chunk source for this passage.
 * @param {string} text - Raw verse-numbered passage text.
 * @param {string} trans - Translation code (unused in rendering; reserved for future use).
 */
function renderScrText(text,trans){
  _scrVerses=parseVerseChunks(text);
  _scrSelectedIdx=null;
  // v4.49.2 (S1-F): pasted text usually has no [n] verse markers, which used to draw an empty panel. Show it as one unnumbered block.
  if(!_scrVerses.length&&text&&String(text).trim()){
    _scrVerses=[{num:'',text:String(text).replace(/<[^>]+>/g,'').trim(),plain:true}];
  }
  var html=_scrVerses.map(function(v,i){
    if(v.plain)return '<span class="readverse" id="scr-v-'+i+'">'+escHtml(v.text).replace(/\n\n/g,'<br><br>').replace(/\n/g,'<br>')+'</span>';
    return '<span class="readverse" id="scr-v-'+i+'" onclick="scrVerseTap('+i+')"><sup class="vnum" title="Select verse">'+v.num+'</sup>'+v.text.replace(/\n\n/g,'<br><br>')+'</span>';
  }).join(' ');
  document.getElementById('scrdisplay').innerHTML='<div class="scrtext">'+html+'</div>';
}
/**
 * Returns the plain text of each verse currently loaded in the Scripture panel,
 * in order — the TTS engine's playback chunk array for the 'scr' source (one
 * utterance per verse, no verse numbers spoken).
 * @returns {string[]}
 */
function getScrVerseChunks(){return _scrVerses.map(function(v){return v.text;});}
/**
 * Scrolls to and visually "focuses" the verse at the given TTS chunk index — called
 * by tts.js during 'scr' playback so the visible text tracks the spoken verse.
 * Uses the same readverse-focus enlarge effect as the Read tab (unified — see
 * highlightReadVerse() in ui.js) rather than a separate background highlight, so
 * both panels behave identically. Clears any previous focus first so exactly one
 * verse is enlarged at a time. Scroll is deferred until the font-size transition
 * finishes (transitionend, with a timeout fallback) — same clipping-prevention fix
 * as the Read tab, since scrolling before the box has grown centers against the
 * stale (small) size and can leave the top of a long verse clipped.
 * @param {number} idx - Index into _scrVerses / the TTS chunk array.
 */
function highlightScrVerse(idx){
  var el=document.getElementById('scr-v-'+idx);
  if(!el)return;
  document.querySelectorAll('#scrdisplay .readverse-focus').forEach(function(e){e.classList.remove('readverse-focus');});
  el.classList.add('readverse-focus');
  var scrolled=false;
  // Scrolls the highlighted verse to the middle of the screen, once only.
  function doScroll(){
    if(scrolled)return;
    scrolled=true;
    el.scrollIntoView({behavior:'smooth',block:'center'});
  }
  el.addEventListener('transitionend',doScroll,{once:true});
  setTimeout(doScroll,280);
}
/**
 * Clears the Scripture panel's active-verse focus effect (readverse-focus), if any.
 * Called by ttsStop() so the text returns to normal size once playback fully stops
 * — mirrors clearReadFocus() in ui.js. Fixes a bug where stopping Scripture panel
 * playback left the last-spoken verse enlarged/highlighted indefinitely.
 */
function clearScrFocus(){
  document.querySelectorAll('#scrdisplay .readverse-focus').forEach(function(e){e.classList.remove('readverse-focus');});
}
/**
 * Returns the chunk index Play should start from — a manually tapped verse
 * (_scrSelectedIdx) if one is set, else the first verse loaded.
 * @returns {number}
 */
function getScrStartIdx(){
  return _scrSelectedIdx!=null?_scrSelectedIdx:0;
}
/**
 * Tapping a verse number now selects/focuses it WITHOUT starting playback —
 * only the Play button starts audio. Sets _scrSelectedIdx so the next Play
 * press (ttsToggleScr -> getScrStartIdx) begins from this verse, and applies
 * the same highlight used during active playback so the selection is visible.
 * @param {number} idx - Index into _scrVerses / the TTS chunk array.
 */
function scrSelectVerse(idx){
  var chunks=getScrVerseChunks();
  if(idx<0||idx>=chunks.length)return;
  _scrSelectedIdx=idx;
  highlightScrVerse(idx);
}
/**
 * v4.68.3: click/tap handler for the whole verse in the Scripture panel (text and number), matching the Read tab
 * (readVerseTap, v4.55.0). Selects the verse; tapping the selected verse again clears the selection. Does nothing
 * while the user is dragging/holding to select text (copying still works), and never deselects while the panel's
 * audio is playing.
 * @param {number} idx - Index into _scrVerses / the TTS chunk array.
 */
function scrVerseTap(idx){
  var sel=window.getSelection&&window.getSelection();
  if(sel&&String(sel).length>0)return;
  var playing=(_ttsSource==='scr'&&_ttsActive);
  if(!playing&&_scrSelectedIdx===idx){scrDeselectVerse();return;}
  scrSelectVerse(idx);
}
/** v4.68.3: clears the Scripture panel's selected verse and its focus effect. */
function scrDeselectVerse(){
  _scrSelectedIdx=null;
  clearScrFocus();
}
/**
 * Skips Scripture-panel TTS playback forward or backward by one verse.
 * If nothing is currently playing/paused, starts playback from the selected
 * verse (or the beginning, if none selected) instead of no-op'ing — matches
 * the Read tab's Skip Verse behavior.
 * @param {number} dir - +1 for next verse, -1 for previous verse.
 */
function scrSkipVerse(dir){
  var chunks=getScrVerseChunks();
  if(!chunks.length)return;
  var curIdx=(_ttsSource==='scr')?_ttsIdx:getScrStartIdx();
  var nextIdx=curIdx+dir;
  if(nextIdx<0||nextIdx>=chunks.length)return;
  window.ttsPlayScrFrom(nextIdx);
}
/**
 * Copies the current study's scripture text to the clipboard.
 * No-op if no study is open or scripture text is empty.
 */
function copyScrip(){var ar=activeRef();if(ar&&ar.scriptureText)navigator.clipboard&&navigator.clipboard.writeText(ar.scriptureText.replace(/<[^>]+>/g,'')).then(function(){toast('Copied');});}
/**
 * Opens the paste scripture overlay and pre-fills the translation field.
 * Focuses the translation input if empty, otherwise focuses the text area.
 */
function openPasteModal(){
  document.getElementById('paste-input').value='';
  var ar=activeRef();
  var ref=ar&&ar.reference?ar.reference:'';
  var hint=document.getElementById('paste-ref-hint');
  if(hint)hint.textContent=ref||'';
  var transEl=document.getElementById('paste-trans');
  if(transEl){
    var prefill=sett.lastPasteTrans||'';
    transEl.value=prefill||'';
  }
  document.getElementById('paste-overlay').classList.add('on');
  setTimeout(function(){var te=document.getElementById('paste-trans');if(te&&!te.value)te.focus();else{document.getElementById('paste-input').focus();}},200);
}
/**
 * Saves manually pasted scripture to the active reference and closes the overlay.
 * Persists the pasted translation label to settings as lastPasteTrans.
 * Injects a custom <option> into the translation dropdown if the label is not standard.
 */
function confirmPaste(){
  var t=document.getElementById('paste-input').value.trim();
  if(!t){toast('Paste the verse text first');return;} // v4.55.0: was a silent no-op
  var transEl=document.getElementById('paste-trans');
  var pastedTrans=(transEl&&transEl.value.trim())||'';
  if(pastedTrans){sett.lastPasteTrans=pastedTrans;localStorage.setItem(SK_SETT,JSON.stringify(sett));} // Remember last pasted label so the next paste modal pre-fills it
  var ar=activeRef();
  var label=pastedTrans||'Pasted text'; // v4.49.2: always label pasted text so it is never mistaken for a fetchable translation
  if(ar){
    ar.scriptureText=t;
    ar.pastedTranslation=label;ar.translation=label.toLowerCase();
    ar.pastedRef=(document.getElementById('f-ref').value||ar.reference||'').trim();
  }
  renderScrText(t,label);
  var dtrans=document.getElementById('d-trans');
  if(dtrans)dtrans.textContent=label;
  var ftrans=document.getElementById('f-trans');
  if(ftrans){
    // Inject the pasted translation label as a custom <option> if it doesn't already exist in the dropdown
    var found=false;
    for(var i=0;i<ftrans.options.length;i++){if(ftrans.options[i].value===label.toLowerCase()){found=true;break;}}
    // Remove any prior custom option before adding the new one to prevent duplicates
    if(!found){var opt=document.createElement('option');opt.value=label.toLowerCase();opt.textContent=label;opt.id='custom-trans-opt';var existing=document.getElementById('custom-trans-opt');if(existing)existing.remove();ftrans.appendChild(opt);}
    ftrans.value=label.toLowerCase();
  }
  document.getElementById('scracts').style.display='flex';
  closeOverlay('paste-overlay');
  saveStudy(true); // v4.49.2: save right away so the pasted text is stored with its label
  toast('Scripture set ('+label+')');
}
/**
 * Renders the translation spectrum dot row in the Settings panel.
 * Each translation gets a gold dot if available in Pilgrim, grey if reference-only.
 */
function renderTransSpectrum(){
  var row=document.getElementById('trans-spectrum-row');if(!row)return;
  row.innerHTML=TRANS_DATA.map(function(t){
    var isAvail=TRANS_AVAILABLE_IDS.indexOf(t.abbr)>=0;
    return '<div onclick="openTransDetail(\''+t.abbr+'\')" style="display:flex;flex-direction:column;align-items:center;cursor:pointer;flex:1;min-width:0">'
      +'<div style="width:7px;height:7px;border-radius:50%;background:'+(isAvail?'var(--gold)':'var(--txt4)')+';margin-bottom:4px;flex-shrink:0"></div>'
      +'<div style="font-size:9px;color:'+(isAvail?'var(--gold)':'var(--txt4)')+';font-family:\'Crimson Pro\',serif;font-weight:'+(isAvail?'700':'400')+';text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100%">'+t.abbr+'</div>'
      +'</div>';
  }).join('');
}

/**
 * Opens the translation detail overlay for the given translation abbreviation.
 * Populates all detail fields (name, year, philosophy, producers, purpose, notes)
 * and styles the availability badge based on whether it is in TRANS_AVAILABLE_IDS.
 * @param {string} abbr - Translation abbreviation (e.g. "NASB", "NIV").
 */
function openTransDetail(abbr){
  var t=TRANS_DATA.find(function(x){return x.abbr===abbr;});if(!t)return;
  var isAvail=TRANS_AVAILABLE_IDS.indexOf(abbr)>=0;
  document.getElementById('tdm-abbr').textContent=t.abbr;
  document.getElementById('tdm-name').textContent=t.name;
  document.getElementById('tdm-year').textContent=t.year;
  document.getElementById('tdm-philosophy').textContent=t.philosophy;
  document.getElementById('tdm-producers').textContent=t.producers;
  document.getElementById('tdm-purpose').textContent=t.purpose;
  document.getElementById('tdm-notes').textContent=t.notes;
  var badge=document.getElementById('tdm-badge');
  badge.textContent=isAvail?'● Available in Pilgrim':'Reference Only';
  badge.style.background=isAvail?'color-mix(in srgb,var(--bg3),var(--sagebright) 25%)':'var(--bg3)';
  badge.style.color=isAvail?'var(--sagebright)':'var(--txt4)';
  badge.style.border=isAvail?'1px solid var(--sagebright)40':'1px solid var(--border)';
  document.getElementById('trans-detail-overlay').classList.add('on');
}


// ════════════════════════════════════════════════════════

// SECTION 11B — AI STUDY TOOLS GROUNDING DATA (spec-ai-tools-grounding-v1.md, Phase 2)
// Real source data (MACULA/OSHB word-level tags, OpenBible.info cross-refs, Strong's
// dictionaries) fetched from the arche-suite repo's data/ folder and injected into AI
// prompts as ground truth, so the model explains real facts instead of recalling them.
// buildPrompt() (below, Section 12) is the main consumer. _lexClassify/_lexFullLookup
// (Section 15) consume the strongs/gloss-index/occurrences files directly, without an
// AI call for the factual lookup itself.
// ════════════════════════════════════════════════════════
var GROUND_CDN=OFFLINE_DATA_CDN; // one URL, defined in offline.js (the download uses the same one)
// Per-session in-memory cache — a study session commonly runs 3-4 grounded tools
// against the same book, so this avoids re-fetching the same per-book file repeatedly.
var _groundCache={};
// Caps — keep grounded prompts/responses bounded for whole-BOOK scope (passage scope
// never approaches these). Tunable constants, not spec-mandated numbers.
var GROUND_BOOK_WORD_CAP=40;      // max distinct words sent to the model for book-scope Word Study
var GROUND_BOOK_CROSSREF_CAP=30;  // max cross-refs sent to the model for book-scope Cross-References
var GROUND_PASSAGE_CROSSREF_CAP=15; // max cross-refs sent to the model for passage-scope Cross-References
var LEX_OCCURRENCE_PAGE=10;       // v4.49.4/.5: every verse where a word occurs is listed 10 per page; verse text is fetched one page at a time
var LEX_OCC_STORED_CAP=30;        // the older occurrences.json (fallback only) and the copy saved with a word hold at most this many verses
// v2 (spec-ai-tools-grounding-v2-structured-display.md §4, Boss decision Sep 26 2026):
// Word Study's facts panel and prompt reference list are filtered to content words only
// (noun/verb/adjective/adverb/untranslated-term) -- articles, conjunctions, prepositions,
// pronouns, and particles are excluded. Without this, a passage's facts panel shows every
// distinct Strong's-tagged word including function words like "the"/"and"/"in" -- accurate,
// but far less useful for study than the same panel filtered to content words, and not what
// a student expects from a "Word Study" list. Derived from MACULA's actual morph-tag prefix
// set (sampled directly from data/macula/44.json): A=Adjective, ADV=Adverb, ARAM=untranslated
// Aramaic term (e.g. "Pascha"), N=Noun, V=Verb are kept; C/COND/CONJ (conjunctions/
// conditionals), D/F/I/K/P/Q/R/S/X (pronoun classes), PREP (preposition), PRT (particle),
// T (article), INJ (interjection) are excluded.
var CONTENT_WORD_MORPH_PREFIXES=['A','ADV','ARAM','N','V'];
/** True if a morph tag belongs to a content-word class (§ above). Greek (MACULA, e.g. "V-2ADP-GSF"): the class before the first dash.
 *  Old Testament (OSHB Hebrew/Aramaic, e.g. "HTd/Ncmsa", "HVhc", "AVqp3ms"): tags are '/'-joined segments whose first
 *  character is the language letter (H/A); a word is a content word if any segment is a Noun, Verb, Adjective or aDverb.
 *  v4.46.0 fix: before this, every OT tag failed the Greek-style test, so Word Study's facts panel was empty for the whole OT. */
function _isContentWordMorph(morph,isOT){
  var m=String(morph||'');
  if(isOT){
    var segs=m.split('/');
    if(segs.length&&segs[0])segs[0]=segs[0].slice(1); // drop the language letter (H = Hebrew, A = Aramaic)
    return segs.some(function(s){var p=s.charAt(0);return p==='N'||p==='V'||p==='A'||p==='D';});
  }
  return CONTENT_WORD_MORPH_PREFIXES.indexOf(m.split('-')[0])>-1;
}

/**
 * Fetches and caches one grounding data file from the arche-suite repo's data/ folder
 * via jsDelivr. Fails loudly (throws) rather than silently degrading to an ungrounded
 * prompt — a failed grounding fetch should surface as a normal AI-tool error, not a
 * quiet return to fabrication risk.
 * @param {string} path - Path under data/, e.g. 'macula/44.json'.
 * @returns {Promise<Object>} Parsed JSON.
 */
async function fetchGroundData(path){
  if(_groundCache[path])return _groundCache[path];
  // v4.65.0: a downloaded word-study pack on this phone is used first; null means not downloaded, so use the network
  var offData=await offlineGroundData(path);
  if(offData!==null){_groundCache[path]=offData;return offData;}
  // v4.60.3: the app version in the URL makes the phone's browser re-download this data after every release
  // (a changed data file used to stay cached on the phone for up to 12 h). jsDelivr ignores the query string.
  var r=await fetch(GROUND_CDN+path+'?v='+((CHANGELOG&&CHANGELOG[0]&&CHANGELOG[0].version)||'0'));
  if(!r.ok)throw new Error('Grounding data unavailable: '+path+' (HTTP '+r.status+')');
  var d=await r.json();
  _groundCache[path]=d;
  return d;
}
/** Pads a book number to two digits (e.g. 5 becomes 05) to match the data file names. */
function _padBookNum(n){return n<10?'0'+n:''+n;}
/** Per-verse word-level data (Greek NT / Hebrew OT) for a whole book. */
async function getMaculaBook(bookNum){return fetchGroundData('macula/'+_padBookNum(bookNum)+'.json');}
/** Per-verse ranked cross-references for a whole book. */
async function getCrossrefsBook(bookNum){return fetchGroundData('crossrefs/'+_padBookNum(bookNum)+'.json');}
/** Full Strong's dictionary — 'greek' or 'hebrew'. */
async function getStrongsDict(testament){return fetchGroundData('strongs/'+testament+'.json');}
/** English word -> real candidate Strong's numbers (built from the dictionaries' own KJV renderings). */
async function getGlossIndex(){return fetchGroundData('strongs/gloss-index.json');}
/** Strong's number -> up to 30 real verse references where it occurs. */
async function getOccurrenceIndex(){return fetchGroundData('strongs/occurrences.json');}
var _occFlat=null;
/**
 * v4.70.0: the occurrence index plus the list of every verse in order ("Genesis 1:1" ... "Revelation 22:21"), built once.
 * A verse number in occurrence-index.json (and in the form indexes) is a position in this list.
 * @returns {Promise<{d:Object, flat:string[]}>} Throws when the file cannot load.
 */
async function getOccurrenceFlat(){
  var d=await fetchGroundData('strongs/occurrence-index.json');
  if(!_occFlat){
    _occFlat=[];
    d.t.forEach(function(chs,bi){
      var bn=_BT_BOOK_NAMES_OCC[bi];
      chs.forEach(function(n,ci){for(var v=1;v<=n;v++)_occFlat.push(bn+' '+(ci+1)+':'+v);});
    });
  }
  return {d:d,flat:_occFlat};
}
/**
 * v4.49.5: every verse where a Strong's number occurs, as English (KJV) references like "Genesis 43:32".
 * strongs/occurrence-index.json holds only compact verse numbers (see data/build-occurrence-index.py); this decodes
 * one word's list on demand. Throws if the file cannot be loaded, so the caller can fall back to the older 30-verse file.
 */
async function getOccurrenceRefs(sn){
  var o=await getOccurrenceFlat();
  var enc=o.d.o[sn];if(!enc)return [];
  var a=0;
  return enc.split(',').map(function(x){a+=+x;return o.flat[a];});
}
/**
 * v4.71.0: how many times a word is used in each verse of its list (same order as getOccurrenceRefs).
 * strongs/occurrence-counts.json stores only the verses with more than one use. Throws if the file cannot load.
 * @param {string} sn - Strong's number. @param {number} verses - Length of that word's verse list.
 * @returns {Promise<number[]>}
 */
async function getOccurrenceCounts(sn,verses){
  var d=await fetchGroundData('strongs/occurrence-counts.json');
  var n=[];for(var i=0;i<verses;i++)n.push(1);
  if(d.x[sn])d.x[sn].split(',').forEach(function(p){var a=p.split(':');n[+a[0]]+=+a[1];});
  return n;
}
/** v4.70.0: Greek or Hebrew word forms -> Strong's numbers, parsing and first verses (data/build-form-index.py). lang = 'greek'|'hebrew'. */
async function getFormIndex(lang){return fetchGroundData('strongs/form-index-'+lang+'.json');}
/** v4.70.0: English glosses printed in the text (stemmed, filler words dropped) -> Strong's numbers. */
async function getPhraseIndex(){return fetchGroundData('strongs/phrase-index.json');}
/** v4.73.0: Bible name and place pronunciations (Oxford 'Helps to the Study of the Bible', public domain) for the Look Up Word "Pronounced" line. */
async function getNamesPron(){return fetchGroundData('names/names-pron.json');}
var _translitMap=null;
/** v4.70.0: Latin spelling -> Greek forms, built once from the Greek form index (no second data file). */
async function getTranslitMap(){
  if(_translitMap)return _translitMap;
  var g=await getFormIndex('greek');
  _translitMap=buildTranslitMap(Object.keys(g.f));
  return _translitMap;
}
var _BT_BOOK_NAMES_OCC=['Genesis','Exodus','Leviticus','Numbers','Deuteronomy','Joshua','Judges','Ruth','1 Samuel','2 Samuel','1 Kings','2 Kings','1 Chronicles','2 Chronicles','Ezra','Nehemiah','Esther','Job','Psalms','Proverbs','Ecclesiastes','Song of Solomon','Isaiah','Jeremiah','Lamentations','Ezekiel','Daniel','Hosea','Joel','Amos','Obadiah','Jonah','Micah','Nahum','Habakkuk','Zephaniah','Haggai','Zechariah','Malachi','Matthew','Mark','Luke','John','Acts','Romans','1 Corinthians','2 Corinthians','Galatians','Ephesians','Philippians','Colossians','1 Thessalonians','2 Thessalonians','1 Timothy','2 Timothy','Titus','Philemon','Hebrews','James','1 Peter','2 Peter','1 John','2 John','3 John','Jude','Revelation'];
/** Resolves the correct dictionary ('greek'|'hebrew') for a Strong's number string like "G26"/"H430". */
function _dictForStrongs(sn){return /^H/i.test(sn)?'hebrew':'greek';}

/**
 * Slices a per-book macula/crossrefs object down to the verses in scope.
 * @param {Object} bookData - The full per-book object, keyed "chap:verse".
 * @param {Object|null} parsed - parseRef() result, or null for whole-book scope.
 * @returns {Array<{chapter:number, verse:number, data:*}>} Sorted verse entries in scope.
 */
function sliceBookData(bookData,parsed){
  var out=[];
  Object.keys(bookData).forEach(function(key){
    var parts=key.split(':');
    var c=parseInt(parts[0]),v=parseInt(parts[1]);
    if(!parsed || (c===parsed.chapter && v>=(parsed.startVerse||1) && v<=(parsed.endVerse||parsed.startVerse||9999))){
      out.push({chapter:c,verse:v,data:bookData[key]});
    }
  });
  out.sort(function(a,b){return a.chapter-b.chapter||a.verse-b.verse;});
  return out;
}

/**
 * Like sliceBookData, but for data/macula, which follows the ORIGINAL-language verse numbering.
 * New Testament: identical to sliceBookData. Old Testament passages are given in English numbering
 * (Psalm 51:1-3, Joel 2:28-32), so each English verse is translated through the verse map to the
 * Hebrew verse(s) that hold its words (v4.46.2). Each entry's chapter/verse is the Hebrew key (what
 * the data is filed under); ref is the English verse the reader asked for, used as the display label.
 * @returns {Array<{chapter:number, verse:number, ref:string, data:*}>}
 */
function sliceMaculaData(bookData,parsed,bookNum){
  if(!parsed||Number(bookNum)>39){
    return sliceBookData(bookData,parsed).map(function(ve){ve.ref=ve.chapter+':'+ve.verse;return ve;});
  }
  var out=[],seen={};
  var first=parsed.startVerse||1;
  var last=Math.min(parsed.endVerse||parsed.startVerse||176,176); // 176 = longest OT chapter (Psalm 119)
  for(var v=first;v<=last;v++){
    hebrewVerses(Number(bookNum),parsed.chapter,v).verses.forEach(function(m){
      var key=m.c+':'+m.v;
      if(seen[key]||!bookData[key])return;
      seen[key]=true;
      out.push({chapter:m.c,verse:m.v,ref:parsed.chapter+':'+v,data:bookData[key]});
    });
  }
  return out;
}

/**
 * Builds the Word Study (lexical) ground-truth block: distinct words in scope, each
 * with its real Strong's number and dictionary definition. Deduplicates by Strong's
 * number (first occurrence's word form kept) — a passage repeating a word doesn't need
 * repeated ground-truth lines. Caps to GROUND_BOOK_WORD_CAP for book scope.
 * @returns {Promise<{text:string, allowedStrongs:string[], allowedWords:string[]}>}
 */
async function buildLexicalGround(bookNum,parsed,isBook){
  var bookData=await getMaculaBook(bookNum);
  var verses=sliceMaculaData(bookData,isBook?null:parsed,bookNum);
  var seen={},entries=[];
  verses.forEach(function(ve){
    ve.data.forEach(function(w){
      if(!w.strongs||seen[w.strongs])return;
      seen[w.strongs]=true;
      entries.push({ref:ve.ref,word:w.word,strongs:w.strongs,morph:w.morph||''});
    });
  });
  if(isBook&&entries.length>GROUND_BOOK_WORD_CAP)entries=entries.slice(0,GROUND_BOOK_WORD_CAP);
  var greek=null,hebrew=null;
  var lines=[],wordEntries=[];
  for(var i=0;i<entries.length;i++){
    var e=entries[i];
    var dictName=_dictForStrongs(e.strongs);
    if(dictName==='greek'){if(!greek)greek=await getStrongsDict('greek');}else{if(!hebrew)hebrew=await getStrongsDict('hebrew');}
    var dict=dictName==='greek'?greek:hebrew;
    var def=dict[e.strongs];
    if(!def)continue; // Strong's number tagged in the text but absent from our dictionary copy — skip rather than guess
    lines.push('[' + e.ref + '] ' + e.word + ' (' + (def.translit||'') + ', ' + e.strongs + ') \u2014 ' + def.strongs_def + (def.kjv_def?' [KJV renderings: '+def.kjv_def+']':''));
    // v2 (spec-ai-tools-grounding-v2-structured-display.md \u00a73/\u00a74): full per-word data,
    // kept alongside the prompt-text lines above, for the facts panel to render
    // directly -- never regenerated by the AI, so there's nothing for a model to
    // mistype, re-accent, wrong-case, or substitute.
    // isContent: whether this word is a noun/verb/adjective/adverb/untranslated-term
    // (§ above) vs. a function word (article, conjunction, preposition, pronoun,
    // particle) -- unfiltered here (allowedStrongs/lines stay permissive for the
    // verifyGroundedOutput backstop); the facts panel and prompt reference list each
    // filter to isContent===true words at their own call sites.
    wordEntries.push({ref:e.ref,word:e.word,strongs:e.strongs,lemma:def.lemma||'',translit:def.translit||'',strongsDef:def.strongs_def||'',kjvDef:def.kjv_def||'',isContent:_isContentWordMorph(e.morph,Number(bookNum)<=39)});
  }
  return {text:lines.join('\n'),allowedStrongs:Object.keys(seen),wordEntries:wordEntries};
}

/**
 * Builds the Word Study "facts panel" HTML -- one BLB-style expandable row per
 * distinct Strong's-tagged word in scope, collapsed to word + reference + Strong's
 * number, expanding (native <details>) to the transliteration and full dictionary
 * definition. Pure data -> HTML, no AI call involved. This is the v2 fix
 * (spec-ai-tools-grounding-v2-structured-display.md \u00a74): these facts used to be
 * retyped by the AI and policed after the fact by verifyGroundedOutput(); now
 * they're rendered straight from data/strongs/ and data/macula/, the same way
 * Blue Letter Bible displays Thayer's/Strong's text -- verbatim, not summarized.
 * @param {string} ref - Passage reference (e.g. "Acts 2:1-13").
 * @param {string} scope - 'passage'|'book'.
 * @returns {Promise<string>} HTML, or '' if the reference can't be parsed or no words are tagged.
 */
async function buildLexicalFactsHtml(ref,scope){
  var parsed=parseRef(ref);
  if(!parsed)return '';
  var isBook=scope==='book';
  var lg=await buildLexicalGround(parsed.book,parsed,isBook);
  var contentWords=(lg.wordEntries||[]).filter(function(e){return e.isContent;});
  if(!contentWords.length)return '';
  var rows=contentWords.map(function(e){
    return '<details style="border:1px solid var(--border);border-radius:var(--r);margin-bottom:6px;background:var(--bg3)">'
      +'<summary style="cursor:pointer;padding:8px 11px;display:flex;align-items:center;gap:10px;list-style:none;font-family:\'EB Garamond\',serif">'
        +'<span style="font-size:16px;color:var(--gold)">'+escHtml(e.word)+'</span>'
        +'<span style="font-size:11px;color:var(--txt4);flex:1">['+escHtml(e.ref)+']</span>'
        +'<span style="font-size:11px;color:var(--txt4)">'+escHtml(e.strongs)+'</span>'
      +'</summary>'
      +_dictCardBodyHtml(e)
    +'</details>';
  }).join('');
  return '<div style="margin-bottom:14px">'+rows+'</div>';
}

/**
 * v4.51.0 (finding X): the Word Study rows for the Study PDF, built from the same source dictionary data as the panel.
 * Nothing is stored. Passage scope only.
 * @param {string} ref - Passage reference.
 * @returns {Promise<Array<{ref:string,strongs:string,translit:string,strongsDef:string,kjvDef:string}>>} Content words only; [] if the reference cannot be parsed.
 */
async function buildWordStudyExportRows(ref){
  var parsed=parseRef(ref);if(!parsed)return [];
  var lg=await buildLexicalGround(parsed.book,parsed,false);
  return (lg.wordEntries||[]).filter(function(e){return e.isContent;});
}

/**
 * The dictionary card body (transliteration, Strong's definition, KJV renderings) shared by
 * the Word Study facts panel above and the Interlinear rows in Bible Tools (v4.43.0). Pure
 * data -> HTML; output is identical to what the facts panel rendered before it was extracted.
 * @param {{translit:string, strongsDef:string, kjvDef:string}} e
 * @returns {string} HTML
 */
function _dictCardBodyHtml(e){
  var kjv=e.kjvDef?'<div style="margin-top:5px;font-size:12px;color:var(--txt3)"><strong style="color:var(--txt2)">KJV renderings:</strong> '+escHtml(e.kjvDef)+'</div>':'';
  return '<div style="padding:0 11px 11px 11px;font-size:13px;color:var(--txt2);line-height:1.55">'
    +'<div><strong style="color:var(--goldpale)">'+escHtml(e.translit)+'</strong></div>'
    +'<div style="margin-top:4px">'+escHtml(e.strongsDef)+'</div>'
    +kjv
  +'</div>';
}

/**
 * Dispatches to the right facts-panel builder for tools that have one (v2
 * structured display, spec-ai-tools-grounding-v2-structured-display.md). Returns
 * an empty-string promise for any tool without a facts panel yet -- grammar and
 * crossrefs join TOOLS_WITH_FACTS_PANEL as their own builders are added.
 * @param {string} base - Tool key with any '_book' suffix already stripped.
 * @param {string} ref - Passage reference.
 * @param {string} scope - 'passage'|'book'.
 * @returns {Promise<string>}
 */
function buildFactsHtmlForTool(base,ref,scope){
  if(base==='lexical')return buildLexicalFactsHtml(ref,scope);
  return Promise.resolve('');
}

/**
 * Builds the Language & Structure (grammar) ground-truth block: the real original-
 * language text plus each word's actual morphology tag, verse by verse.
 * @returns {Promise<{text:string, allowedStrongs:string[], allowedWords:string[]}>}
 */
async function buildGrammarGround(bookNum,parsed,isBook){
  var bookData=await getMaculaBook(bookNum);
  var verses=sliceBookData(bookData,isBook?null:parsed);
  var allowedStrongs={},allowedWords={};
  var lines=verses.map(function(ve){
    var wordLine=ve.data.map(function(w){
      if(w.strongs)allowedStrongs[w.strongs]=true;
      allowedWords[w.word]=true;
      return w.word+'/'+w.morph;
    }).join(' ');
    return '['+ve.chapter+':'+ve.verse+'] '+wordLine;
  });
  return {text:lines.join('\n'),allowedStrongs:Object.keys(allowedStrongs),allowedWords:Object.keys(allowedWords)};
}

/**
 * Builds the Cross-References ground-truth block: the real ranked cross-refs for the
 * verses in scope, deduplicated and capped.
 * @returns {Promise<{text:string, allowedRefs:string[]}>}
 */
async function buildCrossrefsGround(bookNum,parsed,isBook){
  var bookData=await getCrossrefsBook(bookNum);
  var verses=sliceBookData(bookData,isBook?null:parsed);
  var best={}; // ref -> highest vote seen
  verses.forEach(function(ve){
    (ve.data||[]).forEach(function(pair){
      var ref=pair[0],votes=pair[1];
      if(!best[ref]||votes>best[ref])best[ref]=votes;
    });
  });
  var cap=isBook?GROUND_BOOK_CROSSREF_CAP:GROUND_PASSAGE_CROSSREF_CAP;
  var sorted=Object.keys(best).sort(function(a,b){return best[b]-best[a];}).slice(0,cap);
  var lines=sorted.map(function(ref){return ref+' (vote weight: '+best[ref]+')';});
  return {text:lines.join('\n'),allowedRefs:sorted};
}

/**
 * Extracts every Strong's-number token (G####/H####) from AI response text.
 * @param {string} text
 * @returns {string[]} Unique tokens found.
 */
function extractStrongsTokens(text){
  var m=(text||'').match(/\b[GH]\d{1,4}\b/g);
  return m?Array.from(new Set(m)):[];
}
/**
 * Extracts runs of Greek or Hebrew script from AI response text.
 * @param {string} text
 * @returns {string[]} Unique original-language word tokens found.
 */
function extractOriginalScriptWords(text){
  var m=(text||'').match(/[\u0370-\u03FF\u1F00-\u1FFFa-zA-Z]*[\u0370-\u03FF\u1F00-\u1FFF][\u0370-\u03FF\u1F00-\u1FFFa-zA-Z]*|[\u0590-\u05FF]+/g);
  return m?Array.from(new Set(m)):[];
}
/**
 * Extracts Bible-reference-shaped tokens ("Book Ch:V" or "Book Ch:V-V") from AI
 * response text, for checking against the supplied cross-reference list.
 * @param {string} text
 * @returns {string[]} Reference tokens found (not deduplicated — position doesn't matter for checking).
 */
function extractRefTokens(text){
  // Verse-range dash: match ASCII hyphen and the Unicode dash variants AI-generated
  // text commonly uses (non-breaking hyphen U+2011, en/em dash, minus sign) -- a
  // mismatch here left partial ref tokens (e.g. just "Acts 2:1" out of "Acts 2:1-13")
  // un-stripped downstream (spec-ai-tools-grounding-v1.md Phase 3 finding, Sep 23 2026).
  var re=/\b([1-3]\s?[A-Za-z]+|[A-Za-z]+)\s+(\d{1,3}):(\d{1,3})(?:[-\u2010\u2011\u2012\u2013\u2014\u2212](\d{1,3}))?/g;
  var out=[],mm;
  while((mm=re.exec(text||'')))out.push(mm[0]);
  return out;
}
/**
 * The verification pass (spec §5) — the mechanical guarantee behind grounding. Scans
 * a grounded tool's AI response for any Strong's number, original-language word, or
 * cross-reference NOT present in the data actually sent for that request; strips each
 * unmatched token from the rendered text and logs it via the existing error-log beacon
 * (tool, passage, unmatched token) so drift is visible rather than silently rendered.
 * @param {string} tool - 'lexical'|'grammar'|'crossrefs'.
 * @param {string} content - Raw AI response text.
 * @param {{allowedStrongs?:string[], allowedWords?:string[], allowedRefs?:string[]}} ground
 * @param {string} passageRef - The passage/book this call was for, for the log entry.
 * @returns {string} Cleaned content, safe to render/store.
 */
function _escapeRegexLiteral(s){return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}

/**
 * Replaces tok in text only where it appears as a complete, isolated match --
 * not embedded inside a larger run of boundaryClass characters. Plain
 * String.split(tok).join(replacement) replaces every occurrence of tok as a
 * bare substring anywhere in the whole text; for a short or common token (a
 * single Greek letter like "\u03c3", say) that silently corrupts every OTHER
 * word in the response that merely contains that letter, not just the one
 * genuinely-unverified occurrence (spec-ai-tools-grounding-v1.md Phase 3
 * finding, Sep 23 2026 -- observed wiping every sigma in a Language &
 * Structure response). The negative lookaround mirrors the character class
 * the token was extracted with, so it only fires on a true standalone match.
 */
function _replaceIsolatedToken(text,tok,replacement,boundaryClass){
  var re=new RegExp('(?<!['+boundaryClass+'])'+_escapeRegexLiteral(tok)+'(?!['+boundaryClass+'])','g');
  return text.replace(re,replacement);
}

/**
 * Folds a Greek/Hebrew word down to a diacritic- and case-insensitive key for
 * comparison only (never used for display/replacement -- the original token text
 * is always what gets matched/replaced in the rendered output). Strips all
 * combining marks (accents, breathing, iota subscript -- U+0300-036F, what a
 * precomposed polytonic Greek character decomposes into under NFD) and folds
 * final sigma (\u03C2) to medial sigma (\u03C3). This absorbs legitimate
 * accent-placement variance the AI provider produces (citation-form acute vs.
 * a word's actual in-context grave, or a missed enclitic accent shift) that is
 * NOT fabrication -- the word itself is correct, only its accent mark differs
 * from the source dictionary's exact recorded form (spec-ai-tools-grounding-v1.md
 * Phase 3 finding, Sep 23 2026 -- verified against live MACULA data: Ἰερουσαλήμ,
 * οὗτοι, λαλούντων, ἐδίδου, φερομένης, and ΚΑΙ/καί all flagged unverified purely
 * on accent/case, never on the underlying word). A genuinely different word or
 * wrong inflected case (e.g. accusative for a dative in the source) still fails
 * this comparison and is correctly stripped.
 */
function _foldGreekWord(s){
  // v4.50.0: also strips Hebrew vowel points and cantillation (U+0591-05C7) so a pointed source word
  // matches the same word written unpointed (Greek is unaffected -- no characters in that range).
  return (s||'').normalize('NFD').replace(/[\u0300-\u036F\u0591-\u05C7]/g,'').toLowerCase().replace(/\u03C2/g,'\u03C3');
}

/**
 * v4.50.0: folds a Latin-script transliteration (e.g. Strong's "t\u1D49h\u00F4wm", or a model's "tehom") to bare
 * lowercase a-z so two spellings of the same word compare equal. Comparison only -- never used for display.
 */
function _foldTranslit(s){
  return String(s||'').normalize('NFKD').replace(/[\u0300-\u036F]/g,'').toLowerCase().replace(/[^a-z]/g,'');
}
/** True when strings a and b are equal or differ by exactly one inserted, deleted or changed character. */
function _within1(a,b){
  if(a===b)return true;
  var la=a.length,lb=b.length;
  if(Math.abs(la-lb)>1)return false;
  var i=0;while(i<la&&i<lb&&a.charAt(i)===b.charAt(i))i++;
  if(la===lb)return a.slice(i+1)===b.slice(i+1);
  return la>lb?a.slice(i+1)===b.slice(i):b.slice(i+1)===a.slice(i);
}
/**
 * v4.50.0: true if every part of a transliteration the AI wrote matches a transliteration from the verified
 * word list (allowed = folded list entries and their parts). Parts of 1-2 letters (wa, ha, ah) always pass --
 * they are prefixes/endings, not words; parts of 4+ letters may differ from a list entry by one character
 * (Strong's spells H8415 "tehowm", writers spell it "tehom").
 */
function _translitAllowed(tok,allowed){
  var parts=String(tok||'').split(/[\s\-\u2010-\u2015\/\u00B7]+/).map(_foldTranslit).filter(Boolean);
  if(!parts.length)return true;
  // A transliteration part passes if it is 1-2 letters, is in the allowed list, or (4+ letters) is one character away from an allowed entry.
  function ok(p){
    if(p.length<=2||allowed.indexOf(p)>-1)return true;
    if(p.length>=4)for(var i=0;i<allowed.length;i++){if(allowed[i].length>=4&&_within1(allowed[i],p))return true;}
    return false;
  }
  return parts.every(ok);
}
/**
 * v4.50.0: finds transliteration-shaped terms the AI wrote next to the words Hebrew / Greek / Aramaic.
 * Deliberately narrow (a backstop, not a parser) so ordinary English is left alone:
 *  - an italic term (*tehom*) directly after the keyword (within ~30 characters, same sentence), or
 *  - any italic, quoted or parenthesised term within ~80 characters that contains a hyphen, accent mark or
 *    modifier letter (te-shar, \u1E6Dehom) -- the shapes a transliteration takes and plain English does not.
 * @param {string} text
 * @returns {string[]} Unique candidate terms.
 */
function _findTranslitCandidates(text){
  var out=[],seen={},kw=/\b(?:Hebrew|Greek|Aramaic)\b/g,m;
  var LATIN="A-Za-z\\u00C0-\\u024F\\u02B0-\\u02FF\\u1D00-\\u1DBF\\u1E00-\\u1EFF";
  var onlyLatin=new RegExp('^['+LATIN+'\'\\u2019\\-\\u2010-\\u2015\\s\\/]+$');
  var marked=new RegExp('[\\-\\u2010-\\u2015\\u00C0-\\u024F\\u02B0-\\u02FF\\u1D00-\\u1DBF\\u1E00-\\u1EFF]');
  while((m=kw.exec(text))){
    var after=text.slice(m.index+m[0].length,m.index+m[0].length+80).split(/[.\n]/)[0];
    var near=after.slice(0,30);
    var re=/(\*|_)([^*_\n]{2,40}?)\1|["\u201C\u2018(]([^"\u201D\u2019)\n]{2,40})["\u201D\u2019)]/g,s;
    var firstItalic=/(\*|_)([^*_\n]{2,40}?)\1/.exec(near);
    var cands=[];
    if(firstItalic)cands.push(firstItalic[2]);
    while((s=re.exec(after))){var t=s[2]||s[3];if(marked.test(t))cands.push(t);}
    cands.forEach(function(raw){
      var tok=String(raw||'').trim();
      if(!tok||tok.indexOf('[unverified')>-1||!onlyLatin.test(tok)||seen[tok])return;
      seen[tok]=true;out.push(tok);
    });
  }
  return out;
}
/**
 * v4.50.0: true if text contains a runaway repetition (the Go Deeper "L. W. G. M. M. M. M." failure, finding AB):
 * a short unit repeated 8+ times in a row, or a 15-80 character phrase repeated 3+ times in a row.
 * Rules of dashes/equals/spaces are ignored (a unit must start with a letter or digit).
 */
function _looksLooping(text){
  var t=String(text||'');
  return /([A-Za-z0-9].{0,11}?)\1{7,}/s.test(t)||/([A-Za-z0-9].{14,79}?)\1{2,}/s.test(t);
}

/**
 * TEMP DIAGNOSTIC (Sep 23 2026) -- returns ~15 characters of raw surrounding
 * context for a stripped word token, so a hidden formatting character or
 * mid-word split (like the ἐγένετο -> "ἐ" + "γένετο" bug fixed in v4.38.2) can
 * be identified by inspection next time it recurs, via the existing
 * pilgrim-admin error log, instead of guessed at. Purely additive to the log
 * payload -- does not affect matching or rendered output. Remove once the
 * open γένετο-type finding (spec-ai-tools-grounding-v1.md Phase 3) is
 * resolved or confirmed non-recurring.
 */
function _contextSnippet(text,tok,boundaryClass){
  var re=new RegExp('(?<!['+boundaryClass+'])'+_escapeRegexLiteral(tok)+'(?!['+boundaryClass+'])');
  var m=re.exec(text);
  if(!m)return null;
  var start=Math.max(0,m.index-15),end=Math.min(text.length,m.index+tok.length+15);
  return text.slice(start,end);
}

/** Checks AI tool output against the verified source data (`ground`) and replaces anything not backed by it (Strong's numbers, Greek/Hebrew words, transliterations, cross-references) with an "unverified ... removed" marker. Returns the cleaned text and the list of what was stripped. */
function verifyGroundedOutput(tool,content,ground,passageRef){
  // Normalize to NFC before extracting tokens -- the AI provider can emit accented
  // Greek/Hebrew as decomposed base+combining-mark sequences (\u0300-\u036F) even
  // when the source dictionaries store precomposed characters. Without this, a
  // genuinely-grounded word fails the exact string match and gets wrongly stripped
  // (spec-ai-tools-grounding-v1.md Phase 3 finding, Sep 23 2026).
  // Strip invisible/zero-width Unicode artifacts (zero-width space/joiner/non-joiner,
  // word joiner, BOM, soft hyphen) before matching -- some AI providers insert these
  // between reassembled sub-word tokens in Greek/Hebrew output, splitting a single
  // real word into two extracted tokens and causing a false "unverified" strip on
  // the tail half (spec-ai-tools-grounding-v1.md Phase 3 finding, Sep 23 2026).
  content=(content||'').normalize('NFC').replace(/[\u200B\u200C\u200D\u2060\uFEFF\u00AD]/g,'');
  var cleaned=content,stripped=[];
  var GREEK_HEBREW_CLASS='\\u0370-\\u03FF\\u1F00-\\u1FFFa-zA-Z\\u0590-\\u05FF';
  var WORD_CLASS='A-Za-z0-9';
  if(ground.allowedStrongs){
    extractStrongsTokens(content).forEach(function(tok){
      if(ground.allowedStrongs.indexOf(tok)===-1){
        cleaned=_replaceIsolatedToken(cleaned,tok,'[unverified Strong\'s number removed]',WORD_CLASS);
        stripped.push({type:'strongs',token:tok});
      }
    });
  }
  if(ground.allowedWords){
    var allowedWordsFold=ground.allowedWords.map(_foldGreekWord);
    extractOriginalScriptWords(content).forEach(function(tok){
      if(allowedWordsFold.indexOf(_foldGreekWord(tok))===-1){
        cleaned=_replaceIsolatedToken(cleaned,tok,'[unverified original-language text removed]',GREEK_HEBREW_CLASS);
        stripped.push({type:'word',token:tok,context:_contextSnippet(content,tok,GREEK_HEBREW_CLASS)});
      }
    });
  }
  // v4.50.0 (fix-plan 3a, finding Z): transliterations the AI wrote beside "Hebrew"/"Greek"/"Aramaic" that are
  // not in the verified word list (e.g. "te-shar" for tehom) are removed. Backstop only -- see _findTranslitCandidates.
  if(ground.allowedTranslits){
    _findTranslitCandidates(cleaned).forEach(function(tok){
      if(!_translitAllowed(tok,ground.allowedTranslits)){
        cleaned=_replaceIsolatedToken(cleaned,tok,'[unverified transliteration removed]','A-Za-z\\u00C0-\\u024F\\u02B0-\\u02FF\\u1D00-\\u1DBF\\u1E00-\\u1EFF');
        stripped.push({type:'translit',token:tok});
      }
    });
  }
  if(ground.allowedRefs){
    var normAllowed=ground.allowedRefs.map(function(r){return r.toLowerCase().replace(/\s+/g,' ').trim();});
    // The passage's own reference (or any verse within it) is not a cross-reference --
    // exclude it before checking, so the tool's self-citation of the passage under
    // study doesn't get flagged as an unverified cross-reference (Phase 3 finding).
    var selfRef=passageRef?parseRef(passageRef):null;
    extractRefTokens(content).forEach(function(tok){
      var norm=tok.toLowerCase().replace(/\s+/g,' ').trim();
      if(normAllowed.indexOf(norm)!==-1)return;
      if(selfRef){
        var tokRef=parseRef(tok);
        if(tokRef&&tokRef.book===selfRef.book&&tokRef.chapter===selfRef.chapter){
          var tokStart=tokRef.startVerse||1,tokEnd=tokRef.endVerse||tokRef.startVerse||1;
          var selfStart=selfRef.startVerse||1,selfEnd=selfRef.endVerse||selfRef.startVerse||9999;
          if(tokStart>=selfStart&&tokEnd<=selfEnd)return;
        }
      }
      cleaned=_replaceIsolatedToken(cleaned,tok,'[unverified cross-reference removed]',WORD_CLASS);
      stripped.push({type:'ref',token:tok});
    });
  }
  if(stripped.length)beaconError('AI Grounding Verification: '+tool,JSON.stringify({passage:passageRef,stripped:stripped}));
  return cleaned;
}

// ════════════════════════════════════════════════════════

// SECTION 12 — STUDY TOOLS PANEL
// AI Study Tools panel: scope toggle, tool buttons, and AI result display.
// populateDeep() populates results; buildPrompt() constructs the AI prompt.
// ════════════════════════════════════════════════════════

/**
 * Populates the Study Tools (Deep Study) screen from the current study.
 * Loads saved AI results into aiPanelResults, sets ref/trans/title/teacher labels,
 * populates Field Notes preview, syncs Quill editors, and resets scripture collapsible.
 * Shows empty state if no study is open.
 */
function populateDeep(){
  var emptyEl=document.getElementById('deep-empty');
  var colsEl=document.getElementById('deep-cols');
  if(!cur){
    if(emptyEl)emptyEl.style.display='flex';
    if(colsEl)colsEl.style.display='none';
    return;
  }
  if(emptyEl)emptyEl.style.display='none';
  if(colsEl)colsEl.style.display='';
  var ar=activeRef();
  // Load AI results for current ref into session cache
  aiPanelResults={};aiActiveTab=null;
  // Load all cached AI results (both passage and book scope) into the session cache object
  // '','_book' suffix pattern generates both 'lexical' and 'lexical_book' keys per tool
  if(ar&&ar.deep){['lexical','grammar','historical','cultural','crossrefs'].forEach(function(k){['','_book'].forEach(function(s){var ck=k+s;if(ar.deep[ck])aiPanelResults[ck]=ar.deep[ck];});});}
  document.getElementById('d-ref').textContent=(ar&&ar.reference)||'No reference';
  var dispTrans=ar?(ar.pastedTranslation||(ar.translation||'ESV')):'ESV';document.getElementById('d-trans').textContent=dispTrans.toUpperCase();
  var dSeries=document.getElementById('d-series');if(dSeries)dSeries.textContent=cur.series||'';
  document.getElementById('d-title').textContent=cur.title||'';
  document.getElementById('d-teacher').textContent=cur.teacher||'';
  var notes=cur.fieldNotes||'';
  var _notesPlain=htmlToText(notes);
  document.getElementById('d-fnotes').textContent=_notesPlain||'No study notes recorded.';
  // Word count badge
  var wc=_notesPlain.trim()?_notesPlain.trim().split(/\s+/).length:0;
  var badge=document.getElementById('fnotes-wc-badge');
  if(badge)badge.textContent=wc?'('+wc+' words)':'';
  // setContents(clipboard.convert(html),'silent') instead of dangerouslyPasteHTML -- avoids the
  // internal setSelection(0,SILENT) call that silently steals real DOM focus via Quill's
  // Selection.setNativeRange() (v4.34.28 fix -- see matching comment in populateField(), ui.js).
  if(_qConcl){var _cd=cur.deep?(cur.deep.conclusions||''):'';if(_cd)_qConcl.setContents(_qConcl.clipboard.convert(plainNotesToHtml(_cd)),'silent');else _qConcl.setText('');if(window.setQConclDirty)window.setQConclDirty(false);}
  if(_qOutline){var _od=cur.deep?(cur.deep.outline||''):'';if(_od)_qOutline.setContents(_qOutline.clipboard.convert(plainNotesToHtml(_od)),'silent');else _qOutline.setText('');if(window.setQOutlineDirty)window.setQOutlineDirty(false);}
  _outlineOpen=false;var ob=document.getElementById('outline-body');var oc=document.getElementById('outline-chev');if(ob)ob.classList.remove('open');if(oc)oc.style.transform='';
  setStudyScope((ar&&ar.deep&&ar.deep.studyScope)||'passage');
  updateScopeBtnLabel();
  _renderRefPills('d-ref-pills','deep');
  // Snapshot ready indicator
  var snapSub=document.getElementById('snapshot-sub');
  if(snapSub){
    var _sd=ar&&ar.deep;
    // Ready = the three remaining snapshot tools are present: geography (passage) + historical+cultural (book).
    // v4.46.0: Word Study and Language & Structure no longer run in the Snapshot (retired AI commentary).
    var _allReady=_sd&&_sd.geography&&_sd.historical_book&&_sd.cultural_book;
    if(_snapshotRunning){/* leave as-is */}
    else if(_allReady){snapSub.textContent='All tools ready \u2014 tap to refresh';}
    else{snapSub.textContent='Places & Geography + Historical \u00b7 Cultural (book)';}
  }
  // Scripture collapsible
  var scrEl=document.getElementById('d-scrtext');
  var scrPanel=document.getElementById('deep-scr-collapsible');
  var scrLabel=document.getElementById('deep-scr-label');
  if(scrEl&&scrPanel){
    var scrText=ar&&ar.scriptureText?ar.scriptureText:'';
    if(scrText){
      // Ports the Read tab's verse-numbered .scrtext formatting into this panel
      // (previously plain italic text) — same parseVerseChunks pattern as
      // renderReadChapter()/renderScrText(), minus TTS wiring (read-only here).
      var _dVerses=parseVerseChunks(scrText);
      var _dHtml=_dVerses.map(function(v){
        return '<span class="readverse"><sup class="vnum">'+v.num+'</sup>'+v.text.replace(/\n\n/g,'<br><br>')+'</span>';
      }).join(' ');
      scrEl.innerHTML='<div class="scrtext">'+_dHtml+'</div>';
      if(scrLabel)scrLabel.textContent=(ar&&ar.reference)||'Scripture';
    } else {
      // Always show the section — an empty, unexplained hidden panel reads as a missing
      // feature. Show a clear empty-state with a direct path to fix it instead.
      scrEl.innerHTML='<p style="font-style:normal;color:var(--txt3);font-size:14px;line-height:1.6;margin:0">No scripture loaded yet. <a href="#" onclick="event.preventDefault();navTo(\'field\')" style="color:var(--gold);text-decoration:underline">Add a reference in Notes</a> to see it here.</p>';
      if(scrLabel)scrLabel.textContent='Scripture';
    }
    scrPanel.style.display='';
    // Reset collapsed state each time a new study or ref is loaded — prevents stale open state
    _deepScrOpen=false;
    var sb=document.getElementById('deep-scr-body');var sc=document.getElementById('deep-scr-chev');
    if(sb)sb.classList.remove('open');if(sc)sc.style.transform='';
  }
  closeAIPanel();updateToolDots();renderResources();setScope(studyScope);
}
// _fnotesOpen declared in module header
// _outlineOpen declared in module header
// _deepScrOpen declared in module header
/**
 * Toggles the Field Notes collapsible panel in the Study Tools screen.
 * Rotates the chevron icon to reflect open/closed state.
 */
function toggleFnotes(){
  _fnotesOpen=!_fnotesOpen;
  var body=document.getElementById('fnotes-body');
  var chev=document.getElementById('fnotes-chev');
  if(body)body.classList.toggle('open',_fnotesOpen);
  if(chev)chev.style.transform=_fnotesOpen?'rotate(180deg)':'';
}
/**
 * Toggles the Scripture collapsible panel in the Study Tools screen.
 * Rotates the chevron icon to reflect open/closed state.
 */
function toggleDeepScripture(){
  _deepScrOpen=!_deepScrOpen;
  var body=document.getElementById('deep-scr-body');
  var chev=document.getElementById('deep-scr-chev');
  if(body)body.classList.toggle('open',_deepScrOpen);
  if(chev)chev.style.transform=_deepScrOpen?'rotate(180deg)':'';
}
/**
 * Toggles the Outline editor collapsible panel in the Study Tools screen.
 * Rotates the chevron icon to reflect open/closed state.
 */
function toggleOutline(){
  // Collapsing this accordion sets max-height:0/overflow:hidden on its body
  // without blurring anything inside it -- if the Outline editor is
  // currently focused, it can stay stuck focused (and its floating rail
  // stuck visible) after the section visually collapses. Blur defensively
  // either direction; harmless on open, since nothing inside is focused yet.
  // Deferred by one tick (v4.34.31, same reasoning as ui.js's _deferBlur()) --
  // a synchronous blur() here was suspected of racing Android Chrome's
  // IME/keyboard state machine on a fast open/close. Element captured NOW,
  // at scheduling time, not re-read inside the callback (v4.34.37 fix) --
  // see _deferBlur() in ui.js for why re-reading document.activeElement a
  // tick later can blur whatever the user tapped into in the meantime
  // instead of the field this was meant for.
  var _elToBlur=document.activeElement;
  setTimeout(function(){
    if(_elToBlur&&_elToBlur.blur)_elToBlur.blur();
  },0);
  _outlineOpen=!_outlineOpen;
  var body=document.getElementById('outline-body');
  var chev=document.getElementById('outline-chev');
  if(body)body.classList.toggle('open',_outlineOpen);
  if(chev)chev.style.transform=_outlineOpen?'rotate(180deg)':'';
}
/**
 * Opens the Resources overlay and closes any open resource popout panel.
 */
function openResourcesModal(){
  document.getElementById('resources-overlay').classList.add('on');
  closeResPopout();
}
/**
 * Closes the resource popout panel by removing its 'on' class.
 */
function closeResPopout(){
  var p=document.getElementById('res-popout');
  if(p)p.classList.remove('on');
}
/**
 * Fetches and displays ESV text for a cross-reference in the resource popout panel.
 * Shows a spinner during load and an error message on failure.
 * Scrolls the popout into view after content is rendered.
 * @param {string} ref - A Bible reference string to fetch and display.
 */
async function showResScripture(ref){
  var panel=document.getElementById('res-popout');
  var title=document.getElementById('res-popout-title');
  var body=document.getElementById('res-popout-body');
  if(!panel||!title||!body)return;
  title.textContent=ref;
  body.innerHTML='<div style="display:flex;align-items:center;gap:10px;color:var(--txt3);font-style:italic;font-size:14px;padding:8px 0"><div class="spin"></div>Loading ESV...</div>';
  panel.classList.add('on');
  // scroll panel into view
  setTimeout(function(){panel.scrollIntoView({behavior:'smooth',block:'nearest'});},100);
  try{
    var text=await getESV(ref);
    if(!text)throw new Error('empty');
    var clean=text.replace(/\[(\d+)\]/g,'<sup style="color:var(--golddim);font-size:10px;vertical-align:super;">$1</sup>').replace(/\n\n/g,'<br><br>');
    body.innerHTML='<div style="font-family:\'EB Garamond\',serif;font-size:17px;line-height:1.9;color:var(--txt1);font-style:italic;">'+clean+'</div><div style="font-size:11px;color:var(--txt4);margin-top:10px;font-style:italic;">ESV — English Standard Version</div>';
  }catch(e){
    logError('Load Scripture (Resources)',e);
    body.innerHTML='<div style="color:var(--txt3);font-size:14px;font-style:italic;">Could not load ESV text. Check your connection or use Paste mode.</div>';
  }
}
var RES_METHODS={
  analytical:{name:'Analytical Method',desc:'The master framework for deep Bible study.',how:'This method moves from the whole to the parts — like using a microscope. Begin by selecting the book and reading it multiple times. Diagram the book\'s structure (line or phrase diagramming). Make unaided observations asking "what does the text say?" Then draw a preliminary outline and add commentary insights. Finally write your own commentary and revise it over time. Numbers 1–5 are background work; 6–12 are interpretive work.',steps:['Select the passage or book','Read it through several times','Diagram the structure','Make unaided observations — what does the text say?','Add cross-references and commentary','Draw a preliminary outline','Write your own notes and conclusions']},
  critical:{name:'Critical Method',desc:'Identify the interpretive problems a book poses before you study it.',how:'This is one of the first steps in understanding any book of the Bible. You are not criticizing Scripture — you are identifying the challenges scholars face when interpreting it so you can work through them honestly.',steps:['List the main interpretive problems the book poses','Research the range of scholarly positions on each problem','Select the most important problem and research it deeply','Write out your own position and the reasons for it','Begin reading the book repeatedly until thoroughly acquainted with it']},
  historical:{name:'Historical Method',desc:'Understand the world behind the text.',how:'Scripture was written in specific historical, cultural, and geographical settings. This method gathers the background data that illuminates what the text meant in its original context. You are not interpreting — you are collecting facts.',steps:['Identify the author, audience, and approximate date','Research the political and social situation at the time','Note cultural practices, customs, and social norms referenced','Identify geographical places and their significance','Record historical events that provide background to the text']},
  topical:{name:'Topical Method',desc:'Trace a word, topic, or theme throughout Scripture.',how:'Select a significant topic or word from your passage. Use a concordance to trace every occurrence across Scripture. Note the various ways it is used. This method is especially useful for word studies and for understanding how a concept develops from OT to NT.',steps:['Select the topic or word to study','Use a concordance to find all occurrences in the range you are studying','Make notes on how the topic or word is used in each passage','Summarize the various usages','Apply your findings to understand the book or passage better']},
  theological:{name:'Theological Method',desc:'Identify the doctrinal content of the passage — Your Notes Only.',how:'This method develops your theological worldview. It asks: what does this passage contribute to our understanding of God, Christ, humanity, salvation, and other doctrines? All conclusions are yours — no AI. Work through the 14 theological categories and mark which ones appear.',steps:['Identify which theological categories are present (Christology, Soteriology, etc.)','Use a concordance to find other passages addressing the same doctrine','Classify your findings under the appropriate theological category','Summarize what the passage teaches about each doctrine found','Draw your own conclusions — this is entirely AI-free']},
  comparative:{name:'Comparative Method',desc:'Compare translations and parallel passages.',how:'Place multiple translations of your passage side by side and observe the differences. Look for parallel passages, rare or unique words (hapax legomena), and any ancient parallels. The goal is to collect data — not to decide which translation is best.',steps:['Compare the passage in NASB, ESV, KJV, NIV, and NLT','Note where translations differ and what Greek or Hebrew word underlies the difference','Identify any parallel passages within Scripture','Look for hapax legomena — words used only once or rarely','Note any Ancient Near Eastern or Greco-Roman parallels']},
  rhetorical:{name:'Rhetorical Method',desc:'Identify the literary and persuasive devices the author uses.',how:'Every biblical author was a skilled communicator. This method identifies the specific figures of speech and literary structures used to convey meaning. You identify and define them — you do not interpret what they mean. That belongs to you.',steps:['Read the passage looking for figures of speech (metaphor, simile, hyperbole, irony, etc.)','Look for structural devices (chiasm, parallelism, anaphora, inclusio)','Note any rhetorical appeals (ethos, pathos, logos)','For each device found: name it, quote the text, define it','Record your findings — do not yet interpret their significance']},
  devotional:{name:'Devotional Method',desc:'Personal reflection and prayer — Your Notes Only.',how:'This is the Homiletics stage — application. After all the scholarly work is done, this method brings the text home. It is entirely personal and entirely AI-free. Work through the four areas: what does this mean theologically, personally, for teaching, and for illustration?',steps:['Theological — what truth about God can I affirm right now?','Personal Devotion — what is God personally showing me in this season?','Exposition — if I were teaching this, what is the one central truth?','Illustration — what story or image makes this truth concrete?','Response — what specific change is this passage calling me to make?','Prayer — write a personal prayer in response to what God has shown you']}
};
/**
 * Displays a study method's description, overview, and step list in the resource popout.
 * Scrolls the popout into view after rendering.
 * @param {string} id - Key from RES_METHODS (e.g. "analytical", "topical", "devotional").
 */
function showResMethod(id){
  var m=RES_METHODS[id];if(!m)return;
  var panel=document.getElementById('res-popout');
  var title=document.getElementById('res-popout-title');
  var body=document.getElementById('res-popout-body');
  if(!panel||!title||!body)return;
  title.textContent=m.name;
  var stepsHtml=m.steps.map(function(s,i){return'<div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px solid var(--border);"><span style="color:var(--golddim);font-size:13px;flex-shrink:0;">'+(i+1)+'.</span><span style="font-size:14px;color:var(--txt2);line-height:1.6;">'+s+'</span></div>';}).join('');
  body.innerHTML='<div style="font-size:13px;color:var(--gold);font-weight:600;text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px;">'+m.desc+'</div>'
    +'<div style="font-size:14px;color:var(--txt2);line-height:1.7;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border);">'+m.how+'</div>'
    +'<div style="font-size:10px;font-weight:600;color:var(--txt3);text-transform:uppercase;letter-spacing:.1em;margin-bottom:4px;">How to Use It</div>'
    +stepsHtml;
  panel.classList.add('on');
  setTimeout(function(){panel.scrollIntoView({behavior:'smooth',block:'nearest'});},100);
}
/**
 * Toggles a collapsible section in the Resources overlay between open and closed.
 * Rotates the chevron element to reflect the new state.
 * @param {string} sectionId - DOM id of the collapsible content element.
 * @param {string} chevId - DOM id of the chevron icon element.
 */
function toggleResSection(sectionId,chevId){
  var s=document.getElementById(sectionId);
  var c=document.getElementById(chevId);
  if(!s)return;
  var isOpen=s.style.display!=='none';
  s.style.display=isOpen?'none':'block';
  if(c)c.style.transform=isOpen?'':'rotate(180deg)';
}
// insertOutlinePrefix removed — Quill toolbar handles formatting
/**
 * Updates the "This Passage" scope toggle button to show the currently loaded
 * scripture reference (e.g. "This Passage: Joshua 1:8") instead of a static
 * label, so scope is verifiable before running AI Study Tools.
 */
function updateScopeBtnLabel(){
  var lbl=document.getElementById('scope-passage-label');
  if(!lbl)return;
  var ar=activeRef();
  lbl.textContent=(ar&&ar.reference)?'This Passage: '+ar.reference:'This Passage';
}
/**
 * Sets the AI tool scope to 'passage' or 'book' and updates the UI accordingly.
 * Updates studyScope, the active reference's deep.studyScope, scope toggle buttons,
 * and the scope context label. Closes the AI panel and refreshes tool dot indicators.
 * @param {string} s - Scope: 'passage' | 'book'.
 */
function setScope(s){
  setStudyScope(s);
  if(activeRef()&&activeRef().deep)activeRef().deep.studyScope=s;
  document.getElementById('scope-passage').classList.toggle('on',s==='passage');
  document.getElementById('scope-book').classList.toggle('on',s==='book');
  var book=cur?getBookFromRef((activeRef()&&activeRef().reference)||''):'';
  var lbl=document.getElementById('scope-context-label');
  if(lbl)lbl.textContent=s==='book'?'the book of '+book:'this passage';
  updateScopeBtnLabel();
  closeAIPanel();updateToolDots();
}
/**
 * Extracts the book name from a Bible reference string.
 * Matches against BIBLE_BOOKS; handles numbered books (e.g. "1 Samuel").
 * @param {string} ref - A passage reference string (e.g. "Romans 8:1").
 * @returns {string} The canonical book name, or the first word if no match found.
 */
function getBookFromRef(ref){if(!ref)return '';var r=ref.trim().toLowerCase();if(/^psalm\b/.test(r))return 'Psalms'; // v4.56.0: "Psalm 23" and "Psalms 23" are one book
  for(var i=0;i<BIBLE_BOOKS.length;i++){if(r.startsWith(BIBLE_BOOKS[i].toLowerCase()))return BIBLE_BOOKS[i];}var parts=ref.trim().split(' ');
  // Numbered book (e.g. '1 Samuel', '2 Kings'): first token is a single digit
  var isNum=parts[0].length===1&&!isNaN(parseInt(parts[0]));
  if(isNum&&parts.length>=2)return parts[0]+' '+parts[1];
  return parts[0]; // Unnumbered book: return first word
}
/**
 * Refreshes the ready-dot indicators on all AI tool buttons.
 * A dot is shown when the current scope's result is already cached in the active reference.
 */
function updateToolDots(){
  var ar=activeRef();
  ['lexical','grammar','historical','cultural','crossrefs','geography'].forEach(function(k){
    var btn=document.getElementById('btn-'+k);if(!btn)return;
    // Append '_book' suffix for book-scope keys (e.g. 'historical_book'); passage scope uses bare key
    var ck=studyScope==='book'?k+'_book':k;
    var has=!!(ar&&ar.deep&&ar.deep[ck]); // !! coerces to boolean — dot presence, not content
    btn.classList.toggle('ready',has);
    var dot=btn.querySelector('.rdot');
    if(has&&!dot){var d=document.createElement('div');d.className='rdot';btn.appendChild(d);}
    else if(!has&&dot){dot.remove();}
  });
}

/**
 * Builds the full AI prompt for a given tool, reference, and scope. For the three
 * grounded tools (lexical/grammar/crossrefs — spec-ai-tools-grounding-v1.md), fetches
 * real source data first and appends it as ground truth the model may explain but not
 * contradict or supplement; returns the allowed-token sets the caller must pass to
 * verifyGroundedOutput() after the AI responds. Historical/Cultural/Geography are
 * explicitly out of scope for grounding (spec §7) and behave as before.
 * @param {string} tool - Tool key: 'lexical'|'grammar'|'historical'|'cultural'|'crossrefs'|'geography'.
 * @param {string} ref - The passage reference (e.g. "Romans 8:1-4").
 * @param {string} trans - Translation code (e.g. "NASB").
 * @param {string} scope - 'passage' or 'book'.
 * @returns {Promise<{prompt:string, ground:Object|null}>} ground is null for ungrounded tools.
 */
/**
 * Per-tool reasoning effort and max_tokens for the /groq (DeepInfra gpt-oss-120b)
 * call. Every tool ran at "Reasoning: low" / max_tokens:6000 (or 2048 for the
 * Go Deeper/Continue follow-ups). Language & Structure ("grammar") is bumped to
 * "medium" with a larger token budget -- live error-log review (Sep 23 2026)
 * showed it, specifically, reproducing quoted original-language text in the
 * wrong grammatical case or as a different word entirely (spec-ai-tools-
 * grounding-v1.md Phase 3, Category B/C), consistent with the model reciting a
 * remembered form instead of checking against the supplied word tags -- exactly
 * what more reasoning effort should help with. Every other tool showed no such
 * pattern and stays at "low" to avoid the added latency/cost where it isn't
 * needed. max_tokens is raised alongside it so the extra reasoning phase can't
 * eat into the visible-answer budget and cause truncation. UNTESTED as of this
 * push -- watch completion_tokens/finish_reason on the next live grammar runs.
 * @param {string} toolName - 'lexical'|'grammar'|'historical'|'cultural'|'crossrefs'|'geography'
 * @param {number} baseMaxTokens - the max_tokens this call site uses for every non-grammar tool
 * @returns {{reasoning:string, maxTokens:number}}
 */
function _reasoningConfigFor(toolName,baseMaxTokens){
  if(toolName==='grammar')return {reasoning:'medium',maxTokens:Math.round(baseMaxTokens*1.8)};
  return {reasoning:'low',maxTokens:baseMaxTokens};
}

/**
 * v4.50.0 (fix-plan Batch 3a, finding Z): the verified original-language words for a passage or book, used to
 * ground the three AI tools that have no dataset of their own (Historical, Cultural, Places & Geography).
 * Layer 1: listText goes into the prompt, and the model may name only these words. Layer 2: the allowed sets
 * feed verifyGroundedOutput(), which removes any Strong's number, Hebrew/Greek text or transliteration not on
 * the list. Reuses buildLexicalGround (same source data as Word Study). Never throws: if the data cannot load,
 * the sets stay empty, which makes the scan stricter (every original-language word is removed), not looser.
 * Book scope uses the same 40-word cap as Word Study.
 * @param {string} ref - Passage or book reference.
 * @param {string} scope - 'passage' | 'book'.
 * @returns {Promise<{listText:string, allowedStrongs:string[], allowedWords:string[], allowedTranslits:string[]}>}
 */
async function buildOrigLangGuard(ref,scope){
  var g={listText:'(no original-language data could be loaded for this reference)',allowedStrongs:[],allowedWords:[],allowedTranslits:[]};
  try{
    var parsed=parseRef(ref);
    if(!parsed)return g;
    var lg=await buildLexicalGround(parsed.book,parsed,scope==='book');
    var seenT={},lines=[];
    // Adds a transliteration (and each of its parts) to the allowed list, folded to plain letters, without duplicates.
    function addT(t){var f=_foldTranslit(t);if(f&&g.allowedTranslits.indexOf(f)<0)g.allowedTranslits.push(f);String(t||'').split(/[^A-Za-zÀ-ɏʰ-˿ᴀ-ᶿḀ-ỿ]+/).forEach(function(p){var pf=_foldTranslit(p);if(pf&&g.allowedTranslits.indexOf(pf)<0)g.allowedTranslits.push(pf);});}
    (lg.wordEntries||[]).forEach(function(e){
      if(e.word)g.allowedWords.push(e.word);
      if(e.lemma)g.allowedWords.push(e.lemma);
      if(e.translit)addT(e.translit);
      if(e.isContent&&e.translit&&!seenT[e.translit]){
        seenT[e.translit]=true;
        var gloss=String(e.kjvDef||e.strongsDef||'').replace(/\s+/g,' ').slice(0,70);
        lines.push(e.translit+(gloss?' — '+gloss:''));
      }
    });
    g.allowedStrongs=lg.allowedStrongs||[];
    if(lines.length)g.listText=lines.join('\n');
  }catch(e){ /* grounding list is best-effort; a failure keeps what was built so far */ }
  return g;
}
/**
 * v4.50.0: the prompt block that carries the verified word list and the rule that goes with it (layer 1 of Z).
 * Appended to Historical, Cultural, Places & Geography prompts and to their Go Deeper prompt.
 * @param {{listText:string}} g - Result of buildOrigLangGuard().
 * @returns {string}
 */
function _origLangPromptBlock(g){
  return '\n\n--- VERIFIED ORIGINAL-LANGUAGE WORDS IN THIS TEXT ---\n'+g.listText+'\n--- END ---\nORIGINAL-LANGUAGE RULE: If you mention a Hebrew, Greek, or Aramaic word, it must be one from the list above, written exactly as the transliteration shown there. Never write Hebrew or Greek script, never give a Strong\'s number, and never give a transliteration or meaning for any original-language word that is not on the list — describe such things in plain English instead.';
}
/**
 * v4.50.0: wording shared by Historical, Cultural, Places & Geography and their Go Deeper (findings R/AA): the model
 * may not cite scholars or works. Earlier prompts asked for named scholars and atlases, and it invented them.
 */
var NO_CITATIONS_RULE=' Do not name or cite any specific scholar, author, book, article, atlas, commentary, or publication date. Describe positions in general terms instead (for example "a traditional view" or "many archaeologists"), and note that these points should be checked against a trusted reference.';

/** Builds the full AI prompt for a study tool: the passage or book, the translation, the tool's own instructions and the standing rule against theological conclusions. */
async function buildPrompt(tool,ref,trans,scope){
  var isBook=(scope||studyScope)==='book',book=getBookFromRef(ref);
  var subject=isBook?'the book of '+book+' as a whole':ref; // Governs whether prompts say 'this passage' or 'the book of X'
  var base='You are a scholarly biblical reference tool. The student is studying '+subject+' ('+trans.toUpperCase()+' translation). Scripture is the sole and infallible Word of God — the primary authority. Where the text speaks plainly, the text takes precedence over scholarly consensus.\n\n';
  // Appended to every prompt — blocks the AI from drawing theological conclusions
  var noC='\n\nCRITICAL: Provide ONLY the data requested. Do NOT draw theological conclusions, make doctrinal interpretations, or express any theological opinion. The student draws all conclusions.';
  // Shared structural constraint for all three grounded tools (spec §4.4)
  var groundRule='\n\nYou are given the verified source data below. You may explain, categorize, and describe it. You may NOT state a Strong\'s number, original-language word, or cross-reference that does not appear in the supplied data. If the supplied data doesn\'t cover something, say so — do not fill the gap.';
  var intro=isBook?'Provide a complete analysis of the book of '+book+'.':'Provide a complete analysis of '+ref+'.';

  if(tool==='lexical'||tool==='grammar'||tool==='crossrefs'){
    var parsed=parseRef(ref);
    if(!parsed)throw new Error('Could not parse reference for grounding: '+ref);
    var bookNum=parsed.book;
    if(tool==='lexical'){
      var lg=await buildLexicalGround(bookNum,parsed,isBook);
      // v2 (spec-ai-tools-grounding-v2-structured-display.md §2.1/§8): the word,
      // lemma, Strong's number, and full dictionary definition are now rendered
      // directly from data/strongs/ into the facts panel above this commentary
      // (buildLexicalFactsHtml()) -- the model is never asked to restate them, so
      // there's nothing left for it to mistype, re-accent, wrong-case, or
      // substitute. Its job narrows to commentary only.
      var lgContentWords=(lg.wordEntries||[]).filter(function(e){return e.isContent;}); // match the facts panel's content-word filter (spec-ai-tools-grounding-v2-structured-display.md §4)
      var wordList=lgContentWords.length?lgContentWords.map(function(e){return '['+e.ref+'] '+(e.translit||e.word)+' ('+e.strongs+')';}).join('\n'):'(no tagged words found)';
      var prompt=base+intro+' The student is already shown, directly from the source dictionary, the original word, Strong\'s number, transliteration, and full definition for the 4-5 most exegetically significant words in '+(isBook?'this book':'this passage')+' (listed below by transliteration, for your reference only). For EACH word, in the same order, write 2-4 sentences of interpretive commentary:\n\n- The word\'s plain, most natural meaning as used in THIS specific context (not just the dictionary\'s general range)\n- Where genuinely relevant, any real interpretive nuance or disputed reading\n\nDo NOT restate the Strong\'s number, the original-language spelling, or the dictionary definition text — the student already sees all of that above your commentary. Refer to each word only by its transliteration or English gloss (e.g. "the word for \'love,\' agape") or by position — never write the Greek/Hebrew script or a Strong\'s number yourself.\n\n--- WORDS ALREADY SHOWN TO THE STUDENT (for your reference only) ---\n'+wordList+'\n--- END ---'+noC;
      return {prompt:prompt,ground:{allowedStrongs:lg.allowedStrongs}};
    }
    if(tool==='grammar'){
      var gg=await buildGrammarGround(bookNum,parsed,isBook);
      var prompt=base+intro+' Provide a plain-language grammar and syntax overview -- readable for someone without Greek/Hebrew training, do not truncate:\n\nSUMMARY\n[2-3 sentence plain-language overview of what stands out grammatically in this passage]\n\nSENTENCE STRUCTURE\n[Overall syntax and logical flow, explained plainly, based on the actual word order and tags below]\n\nKEY VERBS\n[The 2-3 most significant verbs from the data and how their ACTUAL tense/mood/voice/case (as tagged below) shapes the meaning — explain in plain terms, not a technical catalog]\n\nNOTABLE CONSTRUCTIONS\n[Any participles, infinitives, or conditionals visible in the tags below that meaningfully affect how the passage should be read — brief]\n\nComplete all sections in plain language.'+groundRule+' The original-language text and morphology tags below are the real, already-tagged text — explain what the tags mean; do not alter, invent, or contradict them. Whenever you write an original-language word, copy it character-for-character from the data below — never retype it from memory, even a form you are confident is the standard one, since accent placement and grammatical case here are exact and can differ from the form you recall. Reference individual words or short phrases from the data one at a time; do not write out a full continuous clause or verse from memory.\n\n--- VERIFIED SOURCE DATA (real word/morphology tags, verse by verse) ---\n'+(gg.text||'(no tagged words found)')+'\n--- END VERIFIED SOURCE DATA ---'+noC;
      return {prompt:prompt,ground:{allowedStrongs:gg.allowedStrongs,allowedWords:gg.allowedWords}};
    }
    // crossrefs
    var cg=await buildCrossrefsGround(bookNum,parsed,isBook);
    var prompt=base+intro+' Cross-references for this passage, using ONLY the references in the VERIFIED DATA below -- do not truncate:\n\nDIRECT SCRIPTURAL REFERENCES\n[Reference] - [connection explicit in the text itself or clear authorial intent]\n\nTHEMATIC CONNECTIONS\n[Reference] - [thematic link, explained plainly]\n\nNARRATIVE OR PROPHETIC CONNECTIONS (if applicable)\n[Reference] - [narrative parallel/contrast, or prophetic fulfillment/typology]\n\nGroup the supplied references into whichever categories apply — you do not need to force references into every category. Complete all sections that apply.'+groundRule+'\n\n--- VERIFIED SOURCE DATA (real ranked cross-references) ---\n'+(cg.text||'(no cross-references found)')+'\n--- END VERIFIED SOURCE DATA ---'+noC;
    return {prompt:prompt,ground:{allowedRefs:cg.allowedRefs}};
  }

  // Ungrounded tools (spec §7 — no equivalent structured dataset; unchanged, scholarly debate framing retained)
  var base2=base.replace(/\n\n$/,' When scholarly debate exists, present the main positions and the range of dates or readings each one holds — never state a debated matter as settled fact.'+NO_CITATIONS_RULE+'\n\n');
  var prompts={
    historical:base2+intro+' Provide a solid historical overview -- accessible to a general reader but substantive, not superficial. Do not truncate:\n\nSUMMARY\n[3-5 sentence overview: when this was likely written, by whom, and the key historical backdrop]\n\nTIME PERIOD & AUTHOR\n[If the date or authorship is genuinely debated, list the main positions, each with its approximate date range and a general description of who holds it (e.g., \"a traditional view\", \"many critical scholars\"), in 3-5 sentences. Do not call any single date \"the conservative position\" — conservative and evangelical scholars themselves hold more than one. Keep the date of the events described separate from the date the text was written or compiled. State a date or author as settled only where there is broad scholarly consensus and no significant debate]\n\nPOLITICAL & HISTORICAL LANDSCAPE\n[The empires, rulers, and major historical events shaping this period — a full paragraph]\n\nAUTHOR BACKGROUND\n[What is known or traditionally held about the author\'s identity and relationship to the events, in 2-3 sentences]\n\nORIGINAL AUDIENCE\n[Who originally received this and why it mattered to them, in 2-3 sentences]\n\nARCHAEOLOGICAL ATTESTATION\n[Brief note on well-established archaeological findings relevant to this book, if any]\n\nComplete all sections with real substance, in accessible language. Reserve extended scholarly debate, minority positions, and exhaustive named-scholar citations for a follow-up request.'+noC,
    cultural:base2+intro+' Provide a concise cultural overview -- readable for someone without seminary background, do not truncate:\n\nSUMMARY\n[2-4 sentence plain-language overview of the cultural setting most relevant to understanding this text]\n\nCULTURAL CUSTOMS & IDIOMS\n[The 2-3 most important customs or idioms in the passage, briefly explained]\n\nSOCIAL STRUCTURES\n[Brief note on hierarchies or social dynamics relevant to the text]\n\nComplete all sections in plain, accessible language.'+noC,
    geography:base2+intro+' Identify and describe every geographical location, region, or landmark mentioned in '+subject+' (if more than 6 locations appear, cover the 6 most significant and note that others exist without detailing them).\n\nIf the passage involves travel between locations, START with a JOURNEY SUMMARY section, before any individual locations:\n- Route: [most attested ancient path between the points]\n- Total distance: [miles and km]\n- Terrain: [what a traveler would encounter]\n\nThen, for EACH location covered, provide ALL of the following:\n\nLOCATION: [Name as it appears in the text]\n- Ancient names: [all known names in biblical literature]\n- Modern identification: [modern country and site name]\n- 📍 [View on Map](https://maps.google.com/?q=LOCATION+NAME+COUNTRY)\n- Terrain & description: [elevation, topography, water features, notable physical characteristics]\n- Archaeological attestation: [physical evidence confirming identification — clearly note if absent or limited]\n- Certainty: CONFIRMED | PROBABLE | CONTESTED\n  — If CONTESTED or PROBABLE: list each proposed identification and describe in general terms who holds it (e.g. "a traditional identification", "many archaeologists"). Do not name specific scholars, books, or atlases. Do not present any contested identification as settled.\n\nFor the View on Map link, replace LOCATION+NAME+COUNTRY with the actual location name using + for spaces (e.g. Mount+of+Olives+Jerusalem or Antioch+Turkey). Include the View on Map line ONLY for a real, specific place (a city, mountain, river, sea, region or building). For the heavens, the sky, the earth, the deep, the waters, darkness or any other cosmic, conceptual or non-place term, leave the View on Map line out entirely.\n\nPresent only confirmed geographical and archaeological data. Do not infer routes or distances not supported by sources. Complete all covered locations.'+noC
  };
  // v4.50.0 (finding Z): ground the original-language words these three tools may mention (layer 1 = the verified
  // list in the prompt, layer 2 = the sets verifyGroundedOutput() checks the answer against).
  var og=await buildOrigLangGuard(ref,isBook?'book':'passage');
  var pt=prompts[tool]||'';
  if(pt){
    var ogBlock=_origLangPromptBlock(og);
    pt=(pt.slice(-noC.length)===noC)?pt.slice(0,-noC.length)+ogBlock+noC:pt+ogBlock;
  }
  return {prompt:pt,ground:pt?{allowedStrongs:og.allowedStrongs,allowedWords:og.allowedWords,allowedTranslits:og.allowedTranslits}:null};
}

/**
 * Maps a Gemini API error message to a user-friendly string.
 * Handles quota/rate-limit and invalid-key cases. Dead code — Gemini removed in favour of Groq.
 * @param {string} msg - Raw error message from the API.
 * @returns {string} User-facing error string.
 */
function geminiErrMsg(msg){
  if(!msg)return'Error fetching analysis. Please try again.';
  if(msg.toLowerCase().includes('quota')||msg.toLowerCase().includes('rate')||msg.toLowerCase().includes('exhausted'))
    return'Rate limit reached — please wait 1–2 minutes and try again.';
  if(msg.toLowerCase().includes('expired')||msg.toLowerCase().includes('api key')||msg.toLowerCase().includes('invalid')||msg.includes('403'))
    return'Text extraction service error — please try again in a moment.';
  return'Text Extraction Error: '+msg;
}

/**
 * Maps a Groq API error message to a user-friendly string.
 * Handles rate-limit (429) and authentication (401) cases with actionable copy.
 * @param {string} msg - Raw error message from the Groq API response.
 * @returns {string} User-facing error string.
 */
function groqErrMsg(msg){
  if(!msg)return'Error fetching analysis. Please try again.';
  if(msg.toLowerCase().includes('rate')||msg.toLowerCase().includes('quota')||msg.toLowerCase().includes('429'))
    return'Rate limit reached — the free tier allows 30 requests/min. Please wait 1–2 minutes and try again.';
  if(msg.toLowerCase().includes('expired')||msg.toLowerCase().includes('invalid')||msg.toLowerCase().includes('api key')||msg.includes('401'))
    return'AI service error — please try again in a moment or check your connection.';
  return'Error: '+msg;
}
/**
 * Runs a single AI study tool for the active reference and scope.
 * Returns cached result immediately if available. Otherwise fetches from the Groq
 * API via arche-proxy, stores the result in ar.deep[ck], saves, and shows the panel.
 * @param {string} tool - Tool key: 'lexical'|'grammar'|'historical'|'cultural'|'crossrefs'|'geography'.
 */
async function runTool(tool){
  if(!cur){toast('Open a study first');return;}
  var ar=activeRef();
  if(!ar||!ar.reference){toast('Add a scripture reference first');return;}
  var ck=studyScope==='book'?tool+'_book':tool;
  // v4.46.0: retired AI tools never call the model or write to the study. Word Study opens its
  // source-data facts panel (plus any commentary already saved on this study, unchanged).
  if(tool==='lexical'){
    var _savedLex=ar.deep&&ar.deep[ck]&&ar.deep[ck]!=='__shared__'?ar.deep[ck]:'';
    showAIPanel('lexical',_savedLex);
    return;
  }
  if(tool==='grammar'){toast('Language & Structure has been retired — see Bible Tools > Interlinear');return;}
  if(ar.deep&&ar.deep[ck]&&ar.deep[ck]!=='__shared__'){showAIPanel(tool,ar.deep[ck]);return;}
  if(!online){toast('AI tools require internet');return;}
  var btn=document.getElementById('btn-'+tool);btn.classList.add('busy');
  document.getElementById('aipanel-title').innerHTML=TOOL_LABELS[tool];
  document.getElementById('aipanel-content').innerHTML='<div style="display:flex;align-items:center;gap:11px;color:var(--txt3);padding:6px 0"><div class="spin"></div>Analyzing '+ar.reference+'...</div>';
  document.getElementById('aipanel').classList.add('on');
  setTimeout(function(){document.getElementById('aipanel').scrollIntoView({behavior:'smooth',block:'nearest'});},120);
  try{
    var trans=ar.pastedTranslation||ar.translation||'ESV';
    var built=await buildPrompt(tool,ar.reference,trans,studyScope);
    var _rc=_reasoningConfigFor(tool,6000);
    var res=await fetch(WORKER_URL+'/groq',{method:'POST',headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown','X-Tool-Name':tool,'X-Tool-Scope':studyScope},body:JSON.stringify({model:'openai/gpt-oss-120b-Turbo',messages:[{role:'system',content:'Reasoning: '+_rc.reasoning},{role:'user',content:built.prompt}],max_tokens:_rc.maxTokens,temperature:0.2,frequency_penalty:0.3})});
    if(!res.ok){var err=await res.json().catch(function(){return{};});throw new Error(err.error?err.error.message:'HTTP '+res.status);}
    var data=await res.json();
    var content=data.choices&&data.choices[0]&&data.choices[0].message&&data.choices[0].message.content||'No response received.';
    var finishReason=data.choices&&data.choices[0]&&data.choices[0].finish_reason;
    _truncatedTabs[ck]=(finishReason==='length');
    if(built.ground)content=verifyGroundedOutput(tool,content,built.ground,ar.reference);
    if(!ar.deep)ar.deep={};
    ar.deep[ck]=content;saveStudy();
    showAIPanel(tool,content);
    btn.classList.remove('busy');btn.classList.add('ready');
    if(!btn.querySelector('.rdot')){var d=document.createElement('div');d.className='rdot';btn.appendChild(d);}
  }catch(e){
    logError('AI Study Tool: '+tool,e);
    document.getElementById('aipanel-content').innerHTML='<p style="color:var(--crimsonbright);font-size:14px;margin-bottom:8px">'+escHtml(groqErrMsg(e.message))+'</p>';
    btn.classList.remove('busy');
  }
}

// ════════════════════════════════════════════════════════

// SECTION 13 — STUDY SNAPSHOT
// Runs the remaining AI tools (Places & Geography, Historical, Cultural) for the active study.
// Results are cached; saved results appear as tabs in the AI results panel.
// ════════════════════════════════════════════════════════
var _snapshotRunning=false;var _snapshotLastRun=null;
// tool -> {start:timestamp, intervalId} — drives the live elapsed-time counter per row
var _snapRowTimers={};
// Fixed ordering of the snapshot tools — used by the progress modal to identify rows
var SNAPSHOT_TOOL_ORDER=['geography','historical','cultural']; // crossrefs retired in v4.41.0 (replaced by Bible Tools); lexical + grammar retired in v4.46.0 (Word Study is source-data only, Interlinear replaces Language & Structure)
/**
 * Entry point for the Study Snapshot button.
 * On mobile (≤900px), opens the snapshot confirmation overlay before running.
 * On desktop, runs the snapshot immediately.
 */
function snapshotIntent(){
  if(window.innerWidth<=900){
    document.getElementById('snapshot-overlay').classList.add('on');
  } else {
    runSnapshot();
  }
}
/**
 * Resolves after `ms` milliseconds, but resolves early (within one 100ms tick) if
 * _snapshotCancelled becomes true — lets Cancel interrupt the inter-request pause
 * immediately instead of waiting out the full delay.
 * @param {number} ms - Delay duration in milliseconds.
 * @returns {Promise<void>}
 */
function snapshotDelay(ms){
  return new Promise(function(resolve){
    var elapsed=0,step=100;
    var iv=setInterval(function(){
      elapsed+=step;
      if(_snapshotCancelled||elapsed>=ms){clearInterval(iv);resolve();}
    },step);
  });
}
/**
 * Opens the Snapshot progress modal and renders one row per tool in `all`.
 * All rows start in the 'pending' state; Cancel is shown, Close is hidden.
 * @param {Array<{tool:string,scope:string}>} all - Ordered list of tool/scope items to run.
 */
function openSnapshotProgressModal(all){
  var list=document.getElementById('snap-progress-list');
  if(!list)return;
  // Defensive cleanup — clear any timers left running from a prior interrupted run
  Object.keys(_snapRowTimers).forEach(function(t){if(_snapRowTimers[t].intervalId)clearInterval(_snapRowTimers[t].intervalId);});
  _snapRowTimers={};
  list.innerHTML=all.map(function(item){
    var scopeLbl=item.scope==='book'?'Whole Book':'This Passage';
    return '<div class="snap-row" id="snap-row-'+item.tool+'" style="display:flex;align-items:center;gap:10px;padding:9px 12px;background:var(--bg3);border:1px solid var(--border);border-radius:var(--r)">'
      +'<span class="snap-icon" id="snap-icon-'+item.tool+'" style="width:16px;text-align:center;color:var(--txt4);flex-shrink:0">&#9675;</span>'
      +'<span style="flex:1;font-size:14px;color:var(--txt2)">'+(TOOL_LABELS[item.tool]||item.tool)+' <span style="font-size:11px;color:var(--txt4)">('+scopeLbl+')</span></span>'
      +'<span class="snap-time" id="snap-time-'+item.tool+'" style="font-size:11px;color:var(--txt4);min-width:42px;text-align:right;font-variant-numeric:tabular-nums"></span>'
      +'<span class="snap-tokens" id="snap-tokens-'+item.tool+'" style="font-size:11px;color:var(--txt4);min-width:62px;text-align:right"></span>'
      +'<span class="snap-status" id="snap-status-'+item.tool+'" style="font-size:12px;color:var(--txt4)">Pending</span>'
      +'</div>';
  }).join('');
  var cancelBtn=document.getElementById('snap-cancel-btn');
  var closeBtn=document.getElementById('snap-close-btn');
  if(cancelBtn){cancelBtn.style.display='';cancelBtn.disabled=false;cancelBtn.textContent='Cancel';}
  if(closeBtn)closeBtn.style.display='none';
  var ov=document.getElementById('snapshot-progress-overlay');
  if(ov)ov.classList.add('on');
}
/**
 * Starts a live counting-up timer for a Snapshot row, updating its #snap-time-{tool}
 * span every 100ms with elapsed seconds (e.g. "3.2s"). Clears any pre-existing timer
 * for the same tool first (defensive — guards against a stale interval surviving a
 * skipped 'done' transition).
 * @param {string} tool - Tool key.
 */
function startSnapRowTimer(tool){
  if(_snapRowTimers[tool]&&_snapRowTimers[tool].intervalId)clearInterval(_snapRowTimers[tool].intervalId);
  var start=Date.now();
  var el=document.getElementById('snap-time-'+tool);
  if(el)el.textContent='0.0s';
  var iv=setInterval(function(){
    var t=document.getElementById('snap-time-'+tool);
    if(t)t.textContent=((Date.now()-start)/1000).toFixed(1)+'s';
  },100);
  _snapRowTimers[tool]={start:start,intervalId:iv};
}
/**
 * Stops a Snapshot row's live timer and freezes its #snap-time-{tool} span at the
 * final elapsed value. No-op if the row never had a running timer (e.g. cached-skip
 * or never-started rows).
 * @param {string} tool - Tool key.
 */
function stopSnapRowTimer(tool){
  var t=_snapRowTimers[tool];
  if(!t)return;
  if(t.intervalId)clearInterval(t.intervalId);
  var el=document.getElementById('snap-time-'+tool);
  if(el)el.textContent=((Date.now()-t.start)/1000).toFixed(1)+'s';
  delete _snapRowTimers[tool];
}
/**
 * Updates a single tool row's icon and status label in the Snapshot progress modal.
 * @param {string} tool - Tool key (e.g. 'lexical').
 * @param {'pending'|'running'|'done'|'failed'|'cancelled'} status - New row status.
 */
function setSnapshotRowStatus(tool,status){
  var icon=document.getElementById('snap-icon-'+tool);
  var label=document.getElementById('snap-status-'+tool);
  if(!icon||!label)return;
  var map={
    pending:{ic:'&#9675;',color:'var(--txt4)',txt:'Pending'},
    running:{ic:'<div class="spin" style="width:13px;height:13px;border-width:2px;margin:0 auto"></div>',color:'var(--gold)',txt:'Running\u2026'},
    done:{ic:'&#10003;',color:'var(--sagebright)',txt:'Done'},
    failed:{ic:'&#10005;',color:'var(--crimsonbright)',txt:'Failed'},
    cancelled:{ic:'&#8211;',color:'var(--txt4)',txt:'Cancelled'}
  };
  var m=map[status]||map.pending;
  icon.innerHTML=m.ic;icon.style.color=m.color;
  label.textContent=m.txt;label.style.color=m.color;
  if(status==='running')startSnapRowTimer(tool);
  else if(status==='done'||status==='failed'||status==='cancelled')stopSnapRowTimer(tool);
}
/**
 * Finalizes the Snapshot progress modal once the run loop ends.
 * Swaps Cancel for Close, and marks any rows still 'Pending' as cancelled
 * (covers tools that never started because the run was cancelled early).
 * @param {boolean} cancelled - Whether the run ended via cancellation.
 */
function finishSnapshotProgressModal(cancelled){
  var cancelBtn=document.getElementById('snap-cancel-btn');
  var closeBtn=document.getElementById('snap-close-btn');
  if(cancelBtn)cancelBtn.style.display='none';
  if(closeBtn)closeBtn.style.display='';
  if(cancelled){
    SNAPSHOT_TOOL_ORDER.forEach(function(tool){
      var label=document.getElementById('snap-status-'+tool);
      if(label&&label.textContent==='Pending')setSnapshotRowStatus(tool,'cancelled');
    });
  }
}
/**
 * Cancels an in-progress Snapshot run. Aborts every in-flight fetch immediately via
 * each tool's AbortController and sets _snapshotCancelled so any not-yet-started
 * (staggered) requests bail out before firing. Disables the Cancel button to prevent
 * duplicate clicks while the run unwinds.
 */
function cancelSnapshot(){
  if(!_snapshotRunning)return;
  _snapshotCancelled=true;
  Object.keys(_snapshotAbortControllers).forEach(function(tool){
    _snapshotAbortControllers[tool].abort();
  });
  var cancelBtn=document.getElementById('snap-cancel-btn');
  if(cancelBtn){cancelBtn.disabled=true;cancelBtn.textContent='Cancelling\u2026';}
}
/**
 * Runs all six AI study tools in PARALLEL for the active reference, driving the
 * Snapshot progress modal (per-tool status + Cancel/Close control).
 * Passage-scope tools: lexical, grammar, crossrefs, geography.
 * Book-scope tools: historical, cultural.
 * Skips any tool with a cached result. Non-cached tools fire concurrently, each
 * staggered by 150ms purely to avoid a literal single-instant burst — not for
 * rate-limit pacing (DeepInfra's paid tier has no need for that, unlike the old
 * Groq free tier). Total wall-clock is now bounded by the slowest single tool
 * rather than the sum of all six (migrated from sequential Aug 25 2026).
 * Sets _snapshotRunning to prevent concurrent runs. Cancel aborts every in-flight
 * fetch immediately via its own AbortController.
 */
async function runSnapshot(){
  if(_snapshotRunning){toast('Snapshot already running');return;}
  if(!cur){toast('Open a study first');return;}
  var ar=activeRef();
  if(!ar||!ar.reference){toast('Add a scripture reference first');return;}
  if(!online){toast('AI tools require internet');return;}
  trackEvent({tool:'snapshot'}); // usage tracking — batch-mode counter, separate from per-tool tags (spec-usage-tracking-admin-v2.md)
  var _snapT0=Date.now(),_snapFailCount=0;
  _snapshotRunning=true;
  _snapshotCancelled=false;
  _snapshotAbortControllers={};
  var btn=document.getElementById('btn-snapshot');
  var sub=document.getElementById('snapshot-sub');
  if(btn){btn.style.opacity='.6';btn.style.pointerEvents='none';}
  var passageTools=['geography']; // v4.46.0: lexical + grammar retired from the snapshot
  var bookTools=['historical','cultural'];
  var all=passageTools.map(function(t){return {tool:t,scope:'passage'};}).concat(bookTools.map(function(t){return {tool:t,scope:'book'};}));
  openSnapshotProgressModal(all);
  var trans=ar.pastedTranslation||ar.translation||'ESV';
  // First pass (synchronous): mark cached tools done immediately, collect the rest to run.
  var toRun=[];
  for(var i=0;i<all.length;i++){
    var item=all[i];
    var ck=item.scope==='book'?item.tool+'_book':item.tool; // Storage key matching the tool+scope combination
    // Skip if cached — but NOT if the value is '__shared__' (placeholder from an imported study that needs real data)
    if(ar.deep&&ar.deep[ck]&&ar.deep[ck]!=='__shared__'){
      var cachedTokEl=document.getElementById('snap-tokens-'+item.tool);
      if(cachedTokEl)cachedTokEl.textContent='cached';
      setSnapshotRowStatus(item.tool,'done');
    }else{
      toRun.push({item:item,ck:ck});
    }
  }
  /**
   * Runs a single Snapshot tool call. Prompt/cache-key scope is passed explicitly
   * (never read from the global studyScope) so concurrent calls can't clobber each other.
   */
  async function runOneSnapshotTool(entry,startDelayMs){
    var item=entry.item,ck=entry.ck;
    if(startDelayMs)await snapshotDelay(startDelayMs);
    if(_snapshotCancelled){setSnapshotRowStatus(item.tool,'cancelled');return;}
    setSnapshotRowStatus(item.tool,'running');
    var controller=new AbortController();
    _snapshotAbortControllers[item.tool]=controller;
    try{
      var built2=await buildPrompt(item.tool,ar.reference,trans,item.scope);
      var _rc2=_reasoningConfigFor(item.tool,6000);
      var res=await fetch(WORKER_URL+'/groq',{method:'POST',headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown','X-Tool-Name':item.tool},body:JSON.stringify({model:'openai/gpt-oss-120b-Turbo',messages:[{role:'system',content:'Reasoning: '+_rc2.reasoning},{role:'user',content:built2.prompt}],max_tokens:_rc2.maxTokens,temperature:0.2,frequency_penalty:0.3}),signal:controller.signal});
      if(!res.ok){var err=await res.json().catch(function(){return{};});throw new Error(err.error?err.error.message:'HTTP '+res.status);}
      var data=await res.json();
      var content2=data.choices&&data.choices[0]&&data.choices[0].message&&data.choices[0].message.content||'';
      var finishReason2=data.choices&&data.choices[0]&&data.choices[0].finish_reason;
      _truncatedTabs[ck]=(finishReason2==='length');
      if(built2.ground)content2=verifyGroundedOutput(item.tool,content2,built2.ground,ar.reference);
      if(content2){if(!ar.deep)ar.deep={};ar.deep[ck]=content2;saveStudy(true);}
      var toolBtn=document.getElementById('btn-'+item.tool);
      if(toolBtn){toolBtn.classList.add('ready');if(!toolBtn.querySelector('.rdot')){var d=document.createElement('div');d.className='rdot';toolBtn.appendChild(d);}}
      var _usage2=data.usage||{};
      showAIPanel(item.tool,content2);
      var tokEl=document.getElementById('snap-tokens-'+item.tool);
      if(tokEl)tokEl.textContent=(_usage2.completion_tokens!=null?_usage2.completion_tokens.toLocaleString()+' tok':'');
      setSnapshotRowStatus(item.tool,'done');
    }catch(e){
      if(e.name==='AbortError'){
        setSnapshotRowStatus(item.tool,'cancelled');
      }else{
        logError('Snapshot: '+item.tool,e);
        setSnapshotRowStatus(item.tool,'failed');
        toast('Snapshot: '+item.tool+' failed \u2014 '+e.message);
        _snapFailCount++;
      }
    }finally{
      delete _snapshotAbortControllers[item.tool];
    }
  }
  // Fire all non-cached tools concurrently, each staggered 150ms purely to avoid
  // a literal same-millisecond burst. Promise.allSettled so one failure/cancel
  // doesn't stop the others from completing.
  await Promise.allSettled(toRun.map(function(entry,idx){return runOneSnapshotTool(entry,idx*150);}));
  _snapshotRunning=false;
  _snapshotAbortControllers={};
  var wasCancelled=_snapshotCancelled;
  _snapshotCancelled=false;
  // Full-batch wall-clock timing beacon — separate from per-tool timings, which
  // are recorded server-side in the Worker for each sub-call's own /groq round-trip.
  // This is the end-to-end Snapshot duration as the tester experienced it.
  trackEvent({toolTiming:{name:'snapshot',ms:Date.now()-_snapT0,status:wasCancelled?'cancelled':(_snapFailCount>0?'partial':'pass')}});
  finishSnapshotProgressModal(wasCancelled);
  if(btn){btn.style.opacity='';btn.style.pointerEvents='';}
  if(!wasCancelled){
    _snapshotLastRun=new Date();
    if(sub){var fmtT=_snapshotLastRun.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});sub.textContent='Last run: '+fmtT+' \u2014 tap to refresh any tool';}
    // Restore passage scope after snapshot — book-scope tools temporarily override it during the run
    if(ar&&ar.deep)ar.deep.studyScope='passage';
    setStudyScope('passage');
    persist();
    toast('Snapshot complete \u2014 all tools loaded');
  } else {
    setStudyScope('passage');
    toast('Snapshot cancelled');
  }
}
/**
 * Caches an AI result, sets it as the active tab, and renders the AI panel.
 * Scrolls the panel into view after a short delay.
 * @param {string} tool - Tool key (e.g. 'lexical', 'grammar').
 * @param {string} content - AI-generated markdown content to display.
 */
function showAIPanel(tool,content){
  var ck=studyScope==='book'?tool+'_book':tool;
  aiPanelResults[ck]=content;
  aiActiveTab=ck;
  renderAITabs();
  renderAIPanelContent(ck);
  updateExpandBtn();
  updateContinueBtn();
  document.getElementById('aipanel').classList.add('on');
  setTimeout(function(){document.getElementById('aipanel').scrollIntoView({behavior:'smooth',block:'nearest'});},120);
}
/**
 * Renders the tab strip for the AI results panel.
 * Shows a tab for each cached result (from aiPanelResults and ar.deep).
 * The active tab is highlighted in gold; others are muted.
 */
function renderAITabs(){
  var tabs=document.getElementById('aipanel-tabs');if(!tabs)return;
  var ar=activeRef();
  var available=[];
  ['lexical','grammar','historical','cultural','crossrefs'].forEach(function(k){
    ['','_book'].forEach(function(suffix){
      var ck=k+suffix;
      if(ar&&ar.deep&&ar.deep[ck])available.push(ck);
    });
  });
  // Include session-cached results not yet written to ar.deep (e.g. tool ran but save hasn't flushed yet)
  Object.keys(aiPanelResults).forEach(function(ck){if(available.indexOf(ck)<0)available.push(ck);});
  if(!available.length){tabs.innerHTML='';return;}
  tabs.innerHTML=available.map(function(ck){
    var base=ck.replace('_book','');
    var label=(TOOL_LABELS[base]||base).replace(' Context','').replace('Language & Structure','Lang & Structure').replace('Cross-References','X-Refs').replace('Word Study','Word Study');
    var scopeTag=ck.endsWith('_book')?' <span style="font-size:9px;opacity:.7">book</span>':'';
    var isActive=ck===aiActiveTab;
    return '<button onclick="switchAITab(\''+ck+'\')" style="border:none;border-radius:50px;padding:4px 11px;font-family:\'Crimson Pro\',serif;font-size:12px;cursor:pointer;transition:all .15s;white-space:nowrap;background:'+(isActive?'var(--gold)':'var(--bg3)')+';color:'+(isActive?'var(--bg0)':'var(--txt3)')+';border:1px solid '+(isActive?'var(--gold)':'var(--border)')+'">'+label+scopeTag+'</button>';
  }).join('');
}
/**
 * Switches the AI results panel to the given result key tab.
 * Stops TTS if it is reading from the AI panel.
 * @param {string} ck - Result key (e.g. 'lexical', 'historical_book').
 */
function switchAITab(ck){
  if(_ttsActive&&_ttsSource==='ai')ttsStop();
  aiActiveTab=ck;
  renderAITabs();
  renderAIPanelContent(ck);
  updateExpandBtn();
  updateContinueBtn();
}
/** v4.51.0 (finding T): names the AI sometimes lists as "locations" that are not places. Whole-name match only. */
var NON_PLACE_NAMES=['heavens','heaven','sky','firmament','expanse','earth','deep','abyss','waters','water','darkness','light','void','chaos','formlessness','sun','moon','stars','day','night','evening','morning','dry land','seas'];
/** v4.51.0: true if every part of a location name (split on / , ; and) is a non-place word like "The Heavens". */
function _isNonPlaceName(name){
  var parts=String(name).toLowerCase().replace(/\([^)]*\)/g,' ').split(/[\/,;]|\band\b/);
  var clean=parts.map(function(p){return p.replace(/[*_\[\]]/g,'').replace(/^\s*(the|a|an)\s+/,'').replace(/[^a-z ]/g,'').trim();}).filter(Boolean);
  return clean.length>0&&clean.every(function(p){return NON_PLACE_NAMES.indexOf(p)>-1;});
}
/**
 * v4.51.0 (finding T): removes the "View on Map" line under a LOCATION entry whose name is not a place. Display only;
 * the stored result is never changed, so old saved results get the same cleanup.
 * @param {string} md - Places & Geography markdown.
 * @returns {string}
 */
function _stripNonPlacePins(md){
  var curName=null;
  return String(md).split('\n').filter(function(line){
    var m=line.match(/^\s*[#*\s-]*LOCATION\s*:\s*(.+)$/i);
    if(m){curName=m[1];return true;}
    if(curName!==null&&/View on Map/i.test(line)&&_isNonPlaceName(curName))return false;
    return true;
  }).join('\n');
}
/**
 * Renders the markdown content for the given result key into the AI panel body.
 * Adds a scope suffix ("— Whole Book" or "— This Passage") to the panel title.
 * @param {string} ck - Result key (e.g. 'lexical', 'cultural_book').
 */
function renderAIPanelContent(ck){
  var ar=activeRef();
  var base=ck.replace('_book','');
  var sl=ck.endsWith('_book')?' <span style="font-size:11px;color:var(--golddim)">— Whole Book</span>':' <span style="font-size:11px;color:var(--golddim)">— This Passage</span>';
  var titleEl=document.getElementById('aipanel-title');if(titleEl)titleEl.innerHTML=(TOOL_LABELS[base]||base)+sl;
  var content=aiPanelResults[ck]||(ar&&ar.deep&&ar.deep[ck])||'';
  var html=mdToHtml(base==='geography'?_stripNonPlacePins(content):content);
  var contentEl=document.getElementById('aipanel-content');if(!contentEl)return;
  // v2 structured display (spec-ai-tools-grounding-v2-structured-display.md §4/§8):
  // for tools with a facts panel, render it above the AI commentary. Facts are never
  // stored (§8.2) -- only session-cached in aiFactsResults -- so the first time a
  // given ck is opened this session, show a brief loading state, fetch+build it, cache
  // it, and re-render. The aiActiveTab guard stops a fast tab-switch mid-fetch from
  // clobbering whatever tab the user has actually landed on by the time it resolves.
  var hasFactsPanel=TOOLS_WITH_FACTS_PANEL.indexOf(base)>-1;
  // v4.46.0 fix: the session cache is keyed by tool+scope AND the reference. It used to be keyed by tool+scope only,
  // so after opening Word Study on one study, every other study showed the FIRST study's words until a reload.
  var fkey=ck+'|'+((ar&&ar.reference)||'');
  var factsHtml=hasFactsPanel?(aiFactsResults[fkey]!=null?aiFactsResults[fkey]:'<div style="font-size:12px;color:var(--txt4);padding:2px 0 10px">Loading source data…</div>'):'';
  // v4.46.0: notes for the retired tools. A saved Word Study/Language & Structure result is shown
  // exactly as saved, with a one-line label; a Word Study panel with nothing saved and no source
  // data (offline, or no tagged words) says so instead of looking empty.
  var _noteStyle='font-size:11px;color:var(--txt4);font-style:italic;margin:6px 0 10px;line-height:1.5';
  var retiredNote='';
  if(base==='lexical'&&content)retiredNote='<div style="'+_noteStyle+'">Saved AI commentary from before Word Study became source-data only. It is kept exactly as you saved it.</div>';
  else if(base==='grammar')retiredNote='<div style="'+_noteStyle+'">Saved result. Language &amp; Structure has been retired — Bible Tools &gt; Interlinear shows word-by-word parsing for any verse.</div>';
  else if(hasFactsPanel&&aiFactsResults[fkey]===''&&!content)retiredNote='<div style="'+_noteStyle+'">No source-dictionary data was found for this reference, or it could not load. Check your connection and try again.</div>';
  // v4.50.0 (fix-plan 3a, findings R/AA): drawn at display time, never stored, so results saved before this version get it too.
  var verifyNote=((base==='historical'||base==='cultural'||base==='geography')&&content)?'<div style="'+_noteStyle+'">AI-generated. Dates, names, places and archaeological claims can be wrong or disputed. Verify before relying on this.</div>':'';
  contentEl.innerHTML='<div>'+(factsHtml&&typeof DOMPurify!=='undefined'?DOMPurify.sanitize(factsHtml):factsHtml)+retiredNote+(typeof DOMPurify!=='undefined'?DOMPurify.sanitize(html):html)+verifyNote+'</div>';
  if(hasFactsPanel&&aiFactsResults[fkey]==null&&ar&&ar.reference){
    var scope=ck.endsWith('_book')?'book':'passage';
    buildFactsHtmlForTool(base,ar.reference,scope).then(function(fh){
      aiFactsResults[fkey]=fh||'';
      if(aiActiveTab===ck)renderAIPanelContent(ck);
    }).catch(function(){
      // Show the "could not load" note once, then forget the failure so the next tap retries (a failed fetch is not cached).
      aiFactsResults[fkey]='';
      if(aiActiveTab===ck)renderAIPanelContent(ck);
      delete aiFactsResults[fkey];
    });
  }
}
/**
 * Closes the AI results panel and clears the active tab state.
 * Stops TTS if it is currently reading from the AI panel.
 */
function closeAIPanel(){if(window.speechSynthesis&&_ttsActive&&_ttsSource==='ai')ttsStop();document.getElementById('aipanel').classList.remove('on');aiActiveTab=null;updateExpandBtn();updateContinueBtn();}

// ════════════════════════════════════════════════════════

// _expandRunning declared in module header
/**
 * Per-tool guidance for what "Go Deeper" should prioritize — i.e. what each tool's
 * scaled-back (Aug 25 2026) default prompt leaves out. Doubles as the source of truth
 * for which tools show the Go Deeper button (updateExpandBtn reads its keys).
 */
var EXPAND_TIMEOUT_MS=120000; // v4.50.0 (AB): longest Go Deeper / Continue request is allowed to run
var DEEP_PRIORITIES={
  // NOTE: no 'lexical' key here (v2, spec-ai-tools-grounding-v2-structured-display.md
  // §5, Boss decision Sep 28 2026) -- Word Study's Go Deeper button is deliberately
  // DISABLED for this release, not reworked. updateExpandBtn() hides the button
  // whenever DEEP_PRIORITIES[base] is missing, and expandCurrentTool() no-ops the
  // same way, so this one line fully turns it off with no other code changes needed.
  // Ship the facts panel + commentary-only main prompt alone, live-verify that in
  // isolation, THEN scope Go Deeper's grounded rework as its own separate follow-up
  // rather than testing two behavior changes to the same tool at once.
  grammar:'disputed grammatical readings where two or more valid readings exist, citing Wallace, Moulton, or BDF by name; a full conjunction-and-particle breakdown; any grammatical nuance not yet covered',
  historical:'additional positions on dating and authorship not yet mentioned, described in general terms; minority scholarly views; additional archaeological evidence; early church testimony on dating or authorship, described generally; any internal textual evidence not yet discussed',
  cultural:'additional customs and practices; archaeological finds not yet mentioned; comparative material from surrounding cultures (Greek, Roman, Jewish); details about specific locations, social groups, or economic practices referenced in the text not yet covered',
  crossrefs:'linguistic connections (shared words or phrases in the original language); additional thematic, narrative, or prophetic connections not yet covered',
  geography:'additional locations in the passage beyond those already covered (if more than 6 exist); deeper archaeological detail; a full listing of contested or probable identifications, describing in general terms who holds each proposed view'
};
/**
 * Shows or hides the "Go Deeper" button row based on whether the active AI tab's
 * tool has deep-priorities defined (all six tools, any scope, since Aug 25 2026).
 */
function updateExpandBtn(){var row=document.getElementById('expand-btn-row');if(!row)return;var base=aiActiveTab?aiActiveTab.replace('_book',''):'';row.style.display=(base&&DEEP_PRIORITIES[base]&&RETIRED_AI_TOOLS.indexOf(base)<0)?'block':'none';var lbl=document.getElementById('expand-btn-label');if(lbl)lbl.textContent='Go Deeper \u2014 full scholarly detail';}
/**
 * Shows or hides the "Continue" button row based on whether the active AI tab's
 * result was cut off by the model's max_tokens cap (finish_reason==='length').
 * Applies to all six AI Study Tools, any scope.
 */
function updateContinueBtn(){var row=document.getElementById('continue-btn-row');if(!row)return;row.style.display=(aiActiveTab&&_truncatedTabs[aiActiveTab]&&RETIRED_AI_TOOLS.indexOf(aiActiveTab.replace('_book',''))<0)?'block':'none';}
/**
 * "Go Deeper" — appends genuinely new, full-scholarly-depth content to the current
 * (now plain-language-first) AI result using a follow-up Groq prompt. Since Aug 25
 * 2026 all six AI Study Tools' default prompts were scaled back for general
 * readability; this button is how a user pulls the fuller scholarly treatment
 * (named scholars, disputed readings, archaeological detail, etc.) back in, per
 * tool, on demand. What to prioritize is looked up per-tool from DEEP_PRIORITIES.
 * Merges the expansion into ar.deep and re-renders the panel. Guards against
 * concurrent runs via _expandRunning flag.
 */
async function expandCurrentTool(){
  if(_expandRunning){toast('Go Deeper already running');return;}
  if(!aiActiveTab)return;
  var base=aiActiveTab.replace('_book','');
  if(!DEEP_PRIORITIES[base])return;
  if(RETIRED_AI_TOOLS.indexOf(base)>=0)return; // retired tools never get new AI text (v4.46.2)
  var ar=activeRef();if(!ar)return;
  var existing=aiPanelResults[aiActiveTab]||(ar.deep&&ar.deep[aiActiveTab])||'';
  if(!existing){toast('Run the tool first');return;}
  _expandRunning=true;
  var btn=document.getElementById('btn-expand');var lbl=document.getElementById('expand-btn-label');
  btn.style.opacity='.5';btn.style.pointerEvents='none';lbl.textContent='Going deeper...';
  var toolLabel=TOOL_LABELS[base]||base;
  var expandPrompt='The following '+toolLabel+' has already been provided for '+ar.reference+':\n\n--- EXISTING CONTENT ---\n'+existing+'\n--- END EXISTING CONTENT ---\n\nYour task: provide ONLY genuinely new information not present above. Do NOT restate, rephrase, summarize, or echo anything already covered.\n\nPrioritize: '+DEEP_PRIORITIES[base]+'.\n\nScripture is the sole and infallible Word of God — the primary authority. Where the text itself speaks plainly, state that as primary evidence. When scholarly debate exists, present the main positions in general terms.'+NO_CITATIONS_RULE+'\n\nIMPORTANT: If you have no genuinely new information to add, respond with exactly this sentence: "No additional information is available for this passage beyond what has already been provided."\n\nNew information only:';
  // v4.50.0 (finding AB): a 120-second timeout and a runaway-repetition check. If either trips, the new text is
  // thrown away and the existing result is left exactly as it was.
  var _tab=aiActiveTab,_timer=null;
  try{
    var _scopeX=_tab.endsWith('_book')?'book':'passage';
    var ogX=await buildOrigLangGuard(ar.reference,_scopeX);
    expandPrompt+=_origLangPromptBlock(ogX);
    var _rc3=_reasoningConfigFor(base,2048);
    var _ctl=new AbortController();
    _timer=setTimeout(function(){_ctl.abort();},EXPAND_TIMEOUT_MS);
    var res=await fetch(WORKER_URL+'/groq',{method:'POST',signal:_ctl.signal,headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown','X-Tool-Name':base},body:JSON.stringify({model:'openai/gpt-oss-120b-Turbo',messages:[{role:'system',content:'Reasoning: '+_rc3.reasoning},{role:'user',content:expandPrompt}],max_tokens:_rc3.maxTokens,temperature:0.2,frequency_penalty:0.3})});
    if(!res.ok){var err=await res.json().catch(function(){return{};});throw new Error(err.error?err.error.message:'HTTP '+res.status);}
    var data=await res.json();
    clearTimeout(_timer);_timer=null;
    var more=data.choices&&data.choices[0]&&data.choices[0].message&&data.choices[0].message.content||'';
    if(more&&_looksLooping(more)){
      logError('AI Study Tool: Go Deeper loop discarded ('+base+')',new Error('runaway repetition, '+more.length+' chars'));
      toast('Go Deeper returned a garbled result and it was discarded. Your existing result is unchanged — try again.');
    }else if(more){
      more=verifyGroundedOutput(base,more,{allowedStrongs:ogX.allowedStrongs,allowedWords:ogX.allowedWords,allowedTranslits:ogX.allowedTranslits},ar.reference);
      var combined=existing+'\n\n---\n\n'+more;if(!ar.deep)ar.deep={};ar.deep[_tab]=combined;aiPanelResults[_tab]=combined;saveStudy(true);if(aiActiveTab===_tab)renderAIPanelContent(_tab);toast('Added deeper detail');
    }
  }catch(e){
    if(_timer)clearTimeout(_timer);
    if(e&&e.name==='AbortError')toast('Go Deeper timed out after 2 minutes. Your existing result is unchanged — try again.');
    else toast('Go Deeper failed: '+e.message);
  }
  btn.style.opacity='';btn.style.pointerEvents='';lbl.textContent='Go Deeper \u2014 full scholarly detail';_expandRunning=false;
}
/**
 * Sends a follow-up Groq request to complete a result that was cut off by the
 * model's max_tokens cap (finish_reason==='length'). Rebuilds the original
 * prompt for the active tab's tool+scope, includes the partial content already
 * shown, and asks the model to continue exactly where it left off. Appends the
 * continuation to the cached result and re-renders. Works for all six AI Study
 * Tools (Word Study, Language & Structure, Historical Context, Cultural Context,
 * Cross-References, Places & Geography). Guards against concurrent runs via
 * _continueRunning flag.
 */
async function continueCurrentTool(){
  if(_continueRunning){toast('Continue already running');return;}
  if(!aiActiveTab||!_truncatedTabs[aiActiveTab])return;
  var ar=activeRef();if(!ar)return;
  var ck=aiActiveTab;
  var base=ck.replace('_book','');
  if(RETIRED_AI_TOOLS.indexOf(base)>=0)return; // retired tools never get new AI text (v4.46.2)
  var scope=ck.endsWith('_book')?'book':'passage';
  var existing=aiPanelResults[ck]||(ar.deep&&ar.deep[ck])||'';
  if(!existing){toast('Run the tool first');return;}
  _continueRunning=true;
  var _timerC=null;
  var btn2=document.getElementById('btn-continue');var lbl2=document.getElementById('continue-btn-label');
  if(btn2){btn2.style.opacity='.5';btn2.style.pointerEvents='none';}
  if(lbl2)lbl2.textContent='Continuing...';
  try{
    var trans2=ar.pastedTranslation||ar.translation||'ESV';
    var builtC=await buildPrompt(base,ar.reference,trans2,scope);
    var contPrompt=builtC.prompt+'\n\n--- YOUR RESPONSE SO FAR (was cut off mid-way) ---\n'+existing+'\n--- END PARTIAL RESPONSE ---\n\nContinue EXACTLY from where the partial response above left off. Do not repeat, restate, or re-summarize anything already shown. Do not restart headers or numbering already given. Pick up mid-sentence or mid-section if needed and provide only the remaining content.';
    var _rc4=_reasoningConfigFor(base,2048);
    // v4.50.0 (finding AB): same 120-second timeout and repetition check as Go Deeper; on either, the new text is
    // discarded and the existing result is left as it was.
    var _ctl2=new AbortController();
    _timerC=setTimeout(function(){_ctl2.abort();},EXPAND_TIMEOUT_MS);
    var res2=await fetch(WORKER_URL+'/groq',{method:'POST',signal:_ctl2.signal,headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown','X-Tool-Name':base},body:JSON.stringify({model:'openai/gpt-oss-120b-Turbo',messages:[{role:'system',content:'Reasoning: '+_rc4.reasoning},{role:'user',content:contPrompt}],max_tokens:_rc4.maxTokens,temperature:0.2,frequency_penalty:0.3})});
    if(!res2.ok){var err2=await res2.json().catch(function(){return{};});throw new Error(err2.error?err2.error.message:'HTTP '+res2.status);}
    var data2=await res2.json();
    clearTimeout(_timerC);_timerC=null;
    var addition=data2.choices&&data2.choices[0]&&data2.choices[0].message&&data2.choices[0].message.content||'';
    var finishReason3=data2.choices&&data2.choices[0]&&data2.choices[0].finish_reason;
    if(addition&&_looksLooping(addition)){
      logError('AI Study Tool: Continue loop discarded ('+base+')',new Error('runaway repetition, '+addition.length+' chars'));
      toast('Continue returned a garbled result and it was discarded. Your existing result is unchanged \u2014 try again.');
    }else{
      if(builtC.ground)addition=verifyGroundedOutput(base,addition,builtC.ground,ar.reference);
      var merged=existing+addition;
      aiPanelResults[ck]=merged;
      if(!ar.deep)ar.deep={};
      ar.deep[ck]=merged;saveStudy(true);
      _truncatedTabs[ck]=(finishReason3==='length');
      if(aiActiveTab===ck)renderAIPanelContent(ck);
      updateContinueBtn();
      toast(_truncatedTabs[ck]?'Continued \u2014 still cut off, tap Continue again':'Continued');
    }
  }catch(e){
    if(_timerC)clearTimeout(_timerC);
    if(e&&e.name==='AbortError')toast('Continue timed out after 2 minutes. Your existing result is unchanged \u2014 try again.');
    else toast('Continue failed: '+e.message);
  }
  _continueRunning=false;
  if(btn2){btn2.style.opacity='';btn2.style.pointerEvents='';}
  if(lbl2)lbl2.textContent='Continue \u2014 response was cut off';
}
/**
 * Copies the active AI result to the clipboard with a header line showing tool name and reference.
 * Falls back to a prompt dialog if the Clipboard API is unavailable.
 */
function copyAIResult(){
  if(!aiActiveTab)return;
  var ar=activeRef();
  var content=aiPanelResults[aiActiveTab]||(ar&&ar.deep&&ar.deep[aiActiveTab])||'';
  if(!content){toast('No content to copy');return;}
  var base=aiActiveTab.replace('_book','');
  var header=(TOOL_LABELS[base]||base)+(aiActiveTab.endsWith('_book')?' — Whole Book':' — This Passage')+'\n'+(ar&&ar.reference?ar.reference+'\n':'')+'\n';
  if(navigator.clipboard){navigator.clipboard.writeText(header+content).then(function(){toast('Copied to clipboard');}).catch(function(){toast('Copy failed');});}
  else{toast('Copy not supported in this browser');}
}
/**
 * Shares the active AI result via the Web Share API, or falls back to clipboard copy.
 * Appends "- Arche Pilgrim" attribution to the shared text.
 */
function shareAIResult(){
  if(!aiActiveTab)return;
  var ar=activeRef();
  var content=aiPanelResults[aiActiveTab]||(ar&&ar.deep&&ar.deep[aiActiveTab])||'';
  if(!content){toast('No content to share');return;}
  var base=aiActiveTab.replace('_book','');
  var title=(TOOL_LABELS[base]||base)+' — '+(ar&&ar.reference?ar.reference:'');
  var text=title+'\n\n'+content+'\n\n- Arche Pilgrim';
  if(navigator.share){navigator.share({title:title,text:text}).catch(function(){});}
  else if(navigator.clipboard){navigator.clipboard.writeText(text).then(function(){toast('Copied to clipboard');});}
  else{window.prompt('Copy this result:',text);}
}


// ════════════════════════════════════════════════════════

// SECTION 15 — LEXICON & WORD LIST
// Word lookup (BDAG, BDB, Thayer), word save/remove, and
// word list rendering for global and study-level word lists.
// ════════════════════════════════════════════════════════
// libTab declared in module header
var _lexLastResult=null; // {query, html, reference, studyId, studyTitle}
var _lexSaveContext=null; // 'global' | 'study' | null

/**
 * Switches the Library between the Studies, Words and Memory tabs.
 * Toggles .on classes on tab buttons, shows/hides panels, and triggers renderWordList() / renderMemoryList() when switching to words / memory.
 * @param {string} tab - Tab key: 'studies' | 'words' | 'memory'.
 */
function switchLibTab(tab){
  trackEvent({screen:'library.'+tab}); // usage tracking — sub-tab visit (spec-usage-tracking-admin-v2.md)
  libTab=tab;
  document.getElementById('lib-tab-studies').classList.toggle('on',tab==='studies');
  document.getElementById('lib-tab-words').classList.toggle('on',tab==='words');
  document.getElementById('lib-studies-panel').style.display=tab==='studies'?'':'none';
  document.getElementById('lib-words-panel').style.display=tab==='words'?'':'none';
  document.getElementById('lib-tab-memory').classList.toggle('on',tab==='memory');
  document.getElementById('lib-memory-panel').style.display=tab==='memory'?'':'none';
  if(tab==='words')renderWordList();
  if(tab==='memory')renderMemoryList();
}
/**
 * Saves the passage loaded in the study Scripture panel to Scripture Memory as ONE item, exactly
 * as the reference field reads: a range saves the whole range, a single verse saves that verse,
 * a bare chapter saves the whole chapter (label kept as typed). Multi-verse text keeps [n] numbers.
 */
function saveScrVerseToMemory(){
  if(!_scrVerses.length){toast('Load a passage first, then Save to Memory');return;}
  var ref=document.getElementById('f-ref').value.trim(),trans=document.getElementById('f-trans').value;
  var last=_scrVerses.length-1;
  var bareChapter=!/:/.test(ref)&&/^.+?\s+\d+$/.test(ref);
  var label=bareChapter?ref:memRangeLabel(memBuildVerseRef(ref,_scrVerses,0),memBuildVerseRef(ref,_scrVerses,last));
  memAddWithToast({reference:label,translation:trans,text:memJoinVerses(_scrVerses),source:'study'});
}

// _wlCache declared in module header
// _swCache declared in module header
/**
 * Renders the global Word List: all words with inGlobal=true from every study,
 * plus words saved without a study. Sorts alphabetically. Shows empty state if none saved.
 */
/**
 * Builds the Word List / study word-card heading: "Gloss — original (Strong's#)".
 * englishGloss/strongsNumber were added Sep 8 2026 (Word Study delivery) — words
 * saved before that date won't have them, so this falls back gracefully to just
 * "original (Strong's#)" or the bare original word rather than showing "undefined".
 * @param {Object} w - Saved word object.
 * @returns {string} HTML-safe heading string.
 */
function _wordCardHeading(w){
  var orig=escHtml(w.query||'');
  var suffix=w.strongsNumber?' ('+escHtml(w.strongsNumber)+')':'';
  if(!w.englishGloss)return orig+suffix;
  var gloss=w.englishGloss.split(/[,;]/)[0].trim();
  if(gloss)gloss=gloss.charAt(0).toUpperCase()+gloss.slice(1);
  return (gloss?escHtml(gloss)+' — ':'')+orig+suffix;
}

/** Redraws the saved words list from every study's words flagged for the global list plus words saved without a study open. */
function renderWordList(){
  loadStudies();
  var words=[];
  studies.forEach(function(s){
    (s.words||[]).forEach(function(w){
      if(w.inGlobal)words.push(Object.assign({},w,{_studyTitle:s.title||'Untitled',_studyId:s.id}));
    });
  });
  // Also include words saved without a study open
  try{var gw=JSON.parse(localStorage.getItem(SK_WORDS)||'[]');gw.forEach(function(w){words.push(Object.assign({},w,{_studyTitle:'(no study)',_studyId:null}));});}catch(e){ /* unreadable saved words: treat as none */ }
  words.sort(function(a,b){return (a.query||'').localeCompare(b.query||'');});
  _wlCache=words;
  var el=document.getElementById('word-list');if(!el)return;
  if(!words.length){
    el.innerHTML='<div class="empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" width="40" height="40"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg><h3>No words saved yet</h3><p>Look up a word in the Lexicon and tap Save Word</p></div>';
    return;
  }
  el.innerHTML=words.map(function(w,i){
    var excerpt=htmlToText(w.html||'').replace(/\s+/g,' ').slice(0,120).trim();
    var meta=(w.reference||'')+' — '+(w._studyTitle||'');
    return '<div class="word-card">'+
      '<div class="word-card-word">'+_wordCardHeading(w)+'</div>'+
      '<div class="word-card-excerpt">'+escHtml(excerpt)+'</div>'+
      '<div class="word-card-meta">'+escHtml(meta)+'</div>'+
      '<div class="word-card-actions">'+
        '<button class="btn btn-ghost btn-sm" data-wli="'+i+'" onclick="wlView(this)" style="font-size:11px;padding:4px 10px;min-height:28px;">View</button>'+
        '<button class="btn btn-sm" data-wli="'+i+'" onclick="wlRemove(this)" style="font-size:11px;padding:4px 10px;min-height:28px;color:var(--crimsonbright);background:none;border:1px solid var(--border);">Remove</button>'+
      '</div>'+
    '</div>';
  }).join('');
}
/**
 * Opens the word detail overlay for a word in the global word list.
 * Reads the list index from the data-wli attribute on the clicked button.
 * @param {HTMLElement} btn - The View button element.
 */
function wlView(btn){var i=parseInt(btn.getAttribute('data-wli'));var w=_wlCache[i];if(w)showWordDetail(w._studyId,w.id);}
/**
 * Removes a word from the global word list.
 * Reads the list index from the data-wli attribute on the clicked button.
 * @param {HTMLElement} btn - The Remove button element.
 */
function wlRemove(btn){var i=parseInt(btn.getAttribute('data-wli'));var w=_wlCache[i];if(w)removeWordGlobal(w._studyId,w.id);}

/**
 * Renders the study-level word list in the Field Notes panel.
 * Shows only words with inStudy=true for the current study. Hides the section if empty.
 */
function renderStudyWords(){
  if(!cur||!cur.words){
    document.getElementById('study-words-section').style.display='none';_updateWordCount();return;
  }
  var words=(cur.words||[]).filter(function(w){return w.inStudy;});
  _swCache=words;
  _updateWordCount();
  var sec=document.getElementById('study-words-section');
  var list=document.getElementById('study-word-list');
  if(!words.length){sec.style.display='none';return;}
  sec.style.display='';
  list.innerHTML=words.map(function(w,i){
    var excerpt=htmlToText(w.html||'').replace(/\s+/g,' ').slice(0,100).trim();
    return '<div class="word-card">'+
      '<div class="word-card-word">'+_wordCardHeading(w)+'</div>'+
      '<div class="word-card-excerpt">'+escHtml(excerpt)+'</div>'+
      '<div class="word-card-meta">'+(w.reference?escHtml(w.reference):'')+'</div>'+
      '<div class="word-card-actions">'+
        '<button class="btn btn-ghost btn-sm" data-swi="'+i+'" onclick="swView(this)" style="font-size:11px;padding:4px 10px;min-height:28px;">View</button>'+
        '<button class="btn btn-sm" data-swi="'+i+'" onclick="swRemove(this)" style="font-size:11px;padding:4px 10px;min-height:28px;color:var(--crimsonbright);background:none;border:1px solid var(--border);">Remove</button>'+
      '</div>'+
    '</div>';
  }).join('');
}
/**
 * Opens the word detail overlay for a word in the study-level word list.
 * @param {HTMLElement} btn - The View button element (carries data-swi attribute).
 */
function swView(btn){var i=parseInt(btn.getAttribute('data-swi'));var w=_swCache[i];if(w)showWordDetailCur(w.id);}
/**
 * Removes a word from the current study's word list.
 * @param {HTMLElement} btn - The Remove button element (carries data-swi attribute).
 */
function swRemove(btn){var i=parseInt(btn.getAttribute('data-swi'));var w=_swCache[i];if(w)removeWordStudy(w.id);}

/**
 * Opens the lexicon overlay pre-populated with a saved word's full HTML result.
 * If studyId is null, searches the standalone global store; otherwise searches the study's words.
 * @param {string|null} studyId - The study ID containing the word, or null.
 * @param {string} wordId - The word's unique id.
 */
function showWordDetail(studyId,wordId){
  if(!studyId){
    try{var gw=JSON.parse(localStorage.getItem(SK_WORDS)||'[]');var w=gw.find(function(x){return x.id===wordId;});if(w)_showWordOverlay(w);}catch(e){ /* unreadable saved words: nothing to open */ }
    return;
  }
  var s=studies.find(function(x){return x.id===studyId;});
  if(!s)return;
  var w=(s.words||[]).find(function(x){return x.id===wordId;});
  if(!w)return;
  _showWordOverlay(w);
}
/**
 * Opens the lexicon overlay for a saved word in the currently open study.
 * @param {string} wordId - The word's unique id in cur.words.
 */
function showWordDetailCur(wordId){
  if(!cur)return;
  var w=(cur.words||[]).find(function(x){return x.id===wordId;});
  if(!w)return;
  _showWordOverlay(w);
}
/**
 * Populates and shows the lexicon overlay with a pre-saved word's data.
 * Hides the save bar since the word is already saved.
 * @param {Object} w - Word object containing query and html fields.
 */
function _showWordOverlay(w){
  var ov=document.getElementById('lexicon-overlay');
  var inp=document.getElementById('lexicon-input');
  var res=document.getElementById('lexicon-result');
  var bar=document.getElementById('lex-save-bar');
  if(inp)inp.value=w.query||'';
  if(res)res.innerHTML=w.html||'';
  if(bar)bar.style.display='none';
  ov.classList.add('on');
}

/**
 * Opens the word save sheet overlay for the most recent lexicon result.
 * Pre-fills the word label and current study name. Restores previous checkbox state.
 */
function openLexSaveSheet(){
  if(!_lexLastResult){toast('No word to save');return;}
  document.getElementById('lex-save-word-label').textContent=_lexLastResult.query||'';
  document.getElementById('lex-save-study-name').textContent=cur?('Current: '+(cur.title||'Untitled')):'(no study open)';
  var cbG=document.getElementById('lex-cb-global');
  var cbS=document.getElementById('lex-cb-study');
  cbG.className='lex-cb'+(_lexSaveContext==='global'?' on':'');
  cbS.className='lex-cb'+(_lexSaveContext==='study'?' on':'');
  document.getElementById('lex-save-overlay').classList.add('on');
}
/**
 * Toggles the 'on' class on a lexicon save checkbox (global or study).
 * @param {string} which - 'global' or 'study'.
 */
function toggleLexCb(which){
  var el=document.getElementById('lex-cb-'+which);
  if(el)el.classList.toggle('on');
}
/**
 * Saves the last lexicon result to the global word list, study word list, or both.
 * Merges flags if the word already exists — never clears inGlobal/inStudy on re-save.
 * Persists, re-renders word lists, and triggers a Gist sync if online.
 */
function saveLexWord(){
  if(!_lexLastResult){closeOverlay('lex-save-overlay');return;}
  var toGlobal=document.getElementById('lex-cb-global').classList.contains('on');
  var toStudy=document.getElementById('lex-cb-study').classList.contains('on');
  if(!toGlobal&&!toStudy){toast('Select at least one option');return;}
  if(toStudy&&!cur){toast('Open a study first to save to it');return;}
  // Standalone global store: used when saving a word with no study open (no cur to attach to)
  if(toGlobal&&!toStudy&&!cur){
    var gWords=[];try{gWords=JSON.parse(localStorage.getItem(SK_WORDS)||'[]');}catch(e){ /* unreadable saved words: treat as none */ }
    var ar2=activeRef();
    var gWord={id:String(Date.now()+Math.random()),query:_lexLastResult.query,englishGloss:_lexLastResult.englishGloss||'',strongsNumber:_lexLastResult.strongsNumber||'',html:_lexLastResult.html,reference:ar2?ar2.reference:'',savedAt:new Date().toISOString(),inGlobal:true,inStudy:false,_studyId:null,_studyTitle:'(no study)'};
    var gDup=gWords.some(function(w){return w.query===gWord.query;}); // v4.55.0: tell the user when the word was already saved
    gWords=gWords.filter(function(w){return w.query!==gWord.query;}); // Remove prior entry for same word before re-adding
    gWords.push(gWord);
    try{localStorage.setItem(SK_WORDS,JSON.stringify(gWords));}catch(e){toast('Storage full');return;}
    closeOverlay('lex-save-overlay');
    if(libTab==='words')renderWordList(); // v4.49.2: show the new word immediately
    toast(gDup?'That word is already saved':'Word saved to Word List');
    return;
  }
  var ar=activeRef();
  var word={
    id:String(Date.now()+Math.random()),
    query:_lexLastResult.query,
    englishGloss:_lexLastResult.englishGloss||'',
    strongsNumber:_lexLastResult.strongsNumber||'',
    html:_lexLastResult.html,
    reference:ar?ar.reference:'',
    savedAt:new Date().toISOString(),
    inGlobal:toGlobal,
    inStudy:toStudy
  };
  if(!cur.words)cur.words=[];
  // Merge by query string — if the word was already saved, update its flags rather than overwriting
  // This preserves both inGlobal and inStudy if either was already set on a prior save
  var existing=cur.words.find(function(w){return w.query===word.query;});
  var alreadySaved=!!existing&&(!toGlobal||!!existing.inGlobal)&&(!toStudy||!!existing.inStudy); // v4.55.0: nothing new to add
  if(existing){
    if(toGlobal)existing.inGlobal=true;
    if(toStudy)existing.inStudy=true;
    existing.html=word.html;
    existing.englishGloss=word.englishGloss;
    existing.strongsNumber=word.strongsNumber;
    existing.savedAt=word.savedAt;
    if(!existing.reference&&word.reference)existing.reference=word.reference;
  } else {
    cur.words.push(word);
  }
  persist();
  if(toStudy)renderStudyWords();
  if(libTab==='words')renderWordList();
  closeOverlay('lex-save-overlay');
  toast(alreadySaved?'That word is already saved':'Word saved'+(toGlobal&&toStudy?' to both lists':toGlobal?' to Word List':' to study'));
  if(online)setTimeout(function(){syncToGist(true);},800);
}
/**
 * Removes a word from the global word list by clearing its inGlobal flag.
 * Deletes the word object entirely if inStudy is also false.
 * @param {string} studyId - The study containing the word.
 * @param {string} wordId - The word's unique id.
 */
function removeWordGlobal(studyId,wordId){
  loadStudies();
  var s=studies.find(function(x){return x.id===studyId;});
  if(!s||!s.words)return;
  var w=s.words.find(function(x){return x.id===wordId;});
  if(!w)return;
  w.inGlobal=false;
  // Only delete the word object entirely if it's also not in the study list
  if(!w.inStudy)s.words=s.words.filter(function(x){return x.id!==wordId;});
  persist();renderWordList();toast('Removed from Word List');
  if(online)setTimeout(function(){syncToGist(true);},800);
}
/**
 * Removes a word from the current study's word list by clearing its inStudy flag.
 * Deletes the word object entirely if inGlobal is also false.
 * @param {string} wordId - The word's unique id in cur.words.
 */
function removeWordStudy(wordId){
  if(!cur||!cur.words)return;
  var w=cur.words.find(function(x){return x.id===wordId;});
  if(!w)return;
  w.inStudy=false;
  // Only delete the word object entirely if it's also not in the global list
  if(!w.inGlobal)cur.words=cur.words.filter(function(x){return x.id!==wordId;});
  persist();renderStudyWords();toast('Removed from study');
  if(online)setTimeout(function(){syncToGist(true);},800);
}

/**
 * Opens the lexicon lookup overlay in general mode (no pre-selected save context).
 * Resets _lexSaveContext to null and focuses the input after a short delay.
 */
function openLexiconModal(){var ov=document.getElementById('lexicon-overlay');ov.classList.add('on');document.getElementById('lex-save-bar').style.display='none';_lexSaveContext=null;setTimeout(function(){var inp=document.getElementById('lexicon-input');if(inp)inp.focus();},200);}
/**
 * Opens the lexicon overlay with a pre-selected save context ('global' or 'study').
 * Clears any previous result and focuses the input.
 * @param {string} context - Save context: 'global' | 'study'.
 */
function openLexiconModalFor(context){
  _lexSaveContext=context;
  var ov=document.getElementById('lexicon-overlay');
  var inp=document.getElementById('lexicon-input');
  var res=document.getElementById('lexicon-result');
  ov.classList.add('on');
  if(inp){inp.value='';inp.focus&&setTimeout(function(){inp.focus();},200);}
  if(res)res.innerHTML='';
  document.getElementById('lex-save-bar').style.display='none';
  _lexLastResult=null;_lexLive=null;
}
/**
 * Closes the lexicon lookup overlay.
 */
function closeLexiconModal(){document.getElementById('lexicon-overlay').classList.remove('on');if(libTab==='words'&&document.getElementById('lib-words-panel'))renderWordList();} // v4.49.2: Words list refreshes when Look Up Word closes
/**
 * Word Study — entry point wired to the Lexicon button (spec-ai-tools-grounding-v1.md
 * Plan A). A Strong's-number input (G#### / H####) is already unambiguous, so it skips
 * straight to _lexFullLookup. Anything else is looked up in real data only (no AI call, no
 * invented candidates), by what was typed (v4.70.0):
 *   Greek or Hebrew letters      -> the word as it appears in the text (any accent or ending), else a dictionary base word
 *   Latin letters                -> English word, ending or phrase first; if nothing matches, how a Greek word sounds
 *                                   ("tetelestai") through the Greek form index
 * Zero matches means an honest "not found" rather than a model guess; one match proceeds straight to full lookup;
 * several matches render a real-data sense picker. A match found through a word form carries `found` (its parsing and
 * first verses) so the result can say what was searched.
 */
async function runLexiconLookup(){
  var inp=document.getElementById('lexicon-input');
  var res=document.getElementById('lexicon-result');
  var btn=document.getElementById('lexicon-btn');
  var bar=document.getElementById('lex-save-bar');
  var query=(inp?inp.value:'').replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g,'').replace(/\s+/g,' ');if(!query)return;
  if(inp)inp.value=query;
  bar.style.display='none';
  if(/^[GH]\d+$/i.test(query)){await _lexFullLookup(query,btn,res,bar);return;}
  btn.disabled=true;btn.textContent='Checking…';
  res.innerHTML='<div style="display:flex;align-items:center;gap:10px;color:var(--txt3);padding:8px 0;"><div class="spin"></div>Checking word…</div>';
  var namePron=_lexNamePronStart(query); // v4.73.0: starts loading now, shown after the result is on screen
  try{
    var kind=scriptOf(query);
    var cls;
    if(kind==='latin'){
      cls=await _lexClassify(query);
      if(!cls.length)cls=await _lexTranslitSenses(query);
    }else{
      cls=await _lexFormSenses(query,kind);
    }
    if(!cls||!cls.length){
      res.innerHTML='<p style="color:var(--txt3);font-size:13px;">No direct match found for “'+escHtml(query)+'” in the Strong\'s dictionaries. Try an English word or short phrase, a Greek or Hebrew word, how a Greek word sounds (like <i>tetelestai</i>), or a Strong\'s number (e.g. G26 or H430).</p>';
      btn.disabled=false;btn.textContent='Look up';
      await _lexShowNamePron(res,namePron);
      return;
    }
    if(cls.length===1){await _lexFullLookup(cls[0].strongsNumber,btn,res,bar,cls[0].found,query);await _lexShowNamePron(res,namePron);return;}
    _lexRenderSensePicker(query,cls,res);
    btn.disabled=false;btn.textContent='Look up';
    await _lexShowNamePron(res,namePron);
  }catch(e){
    logError('Lexicon Classify',e);
    res.innerHTML='<p style="color:var(--crimsonbright);font-size:13px;">'+escHtml(groqErrMsg(e.message))+'</p>';
    btn.disabled=false;btn.textContent='Look up';
  }
}

/**
 * v4.73.0 "Pronounced" line. When the word typed in Look Up Word is a Bible name or place, a small card at the top of the
 * result shows how to say it (from names/names-pron.json: the Oxford "Dictionary of Scripture Proper Names", copied, never
 * written by the AI) and a speaker button. Shown beside the normal result; if the names file cannot load, or the word is
 * not a name, nothing changes. Only typed English-letter searches look here (not Strong's numbers, Greek or Hebrew).
 * @param {string} query - the cleaned text from the Look Up Word box.
 * @returns {Promise<?{name:string,pron:string}>} resolves to null for "no name" and for any failure (never rejects).
 */
function _lexNamePronStart(query){
  if(scriptOf(query)!=='latin')return Promise.resolve(null);
  return getNamesPron().then(function(t){return findNamePron(t,query);}).catch(function(){return null;});
}
/** Puts the "Pronounced" card at the top of the Look Up Word result. Safe to call more than once (it adds the card once). */
async function _lexShowNamePron(res,namePron){
  try{
    var hit=await namePron;
    if(!hit||!res||res.querySelector('.lex-name-pron'))return;
    var say=pronSpeakText(hit.pron);
    res.insertAdjacentHTML('afterbegin','<div class="lex-name-pron"><div class="lex-name-txt"><span class="lex-name-lbl">Pronounced</span> <b>'+escHtml(hit.name)+'</b>: <span class="lex-name-say">'+escHtml(hit.pron)+'</span></div>'+
      (say?'<button type="button" class="lex-name-spk" aria-label="Hear '+escHtml(hit.name)+'">&#128266;</button>':'')+'</div>');
    var b=res.querySelector('.lex-name-spk');
    if(b)b.addEventListener('click',function(){_lexSpeakName(say);});
  }catch(e){ /* name pronunciation is optional: any failure leaves Look Up Word unchanged */ }
}
/** Speaks a name's pronunciation with the phone's own voice (the voice picked for reading, if one is set). Stops Listen first. */
function _lexSpeakName(text){
  if(!text)return;
  if(!window.speechSynthesis||!window.SpeechSynthesisUtterance){toast('Text-to-speech not supported in this browser');return;}
  try{ttsStop();}catch(e){ /* stopping speech is best-effort */ }
  var u=new SpeechSynthesisUtterance(text);
  u.lang='en-US';u.rate=0.85;u.pitch=1;
  var v=ttsGetVoice();if(v)u.voice=v;
  window.speechSynthesis.speak(u);
}

/**
 * Word Study — real candidate lookup (replaces the old AI-guessed classify call).
 * Looks an English word, an ending ("finished", "loving") or a short phrase ("it is finished") up in real data only:
 * the gloss-index (each Strong's entry's own KJV renderings), words that share its stem there, and the phrase index
 * (the English glosses printed in the text itself). Returns each candidate's real lemma/transliteration/short
 * definition from the dictionaries, so even the sense-picker card text is 100% sourced data, not AI prose.
 * Order: numbers the old exact-word lookup found come first, exactly as before (v4.55.0 ranking: tier, then verse count);
 * numbers found only through an ending or phrase follow (same tiers, using word stems; text-phrase matches ahead of the rest).
 * If the phrase file cannot load, endings still work and phrases fall back to the stem match.
 * @param {string} query - The raw text from the lexicon input (an English word or phrase).
 * @returns {Promise<Array<Object>>} Candidate senses (possibly empty — no AI fallback).
 */
async function _lexClassify(query){
  var gi=await getGlossIndex();
  var pi=null;
  try{pi=await getPhraseIndex();}catch(e){ /* the phrase index is optional: lookup goes on without it */ }
  var m=engLookup(query,gi,pi);
  if(!m.nums.length)return [];
  var q=query.toLowerCase().trim();
  var out=[];
  for(var i=0;i<m.nums.length;i++){
    var sn=m.nums[i];
    var entry=(await getStrongsDict(_dictForStrongs(sn)))[sn];
    if(!entry)continue;
    var extra=m.exact[sn]?0:1,tier; // 0 = the old exact-word lookup found it, 1 = found only through an ending, stem or phrase
    if(!extra){
      // v4.55.0 ranking tier: 0 = Strong's own definition uses the searched word ("to love ..."), 1 = only a KJV rendering does ("(be-)love(-ed)"), 2 = neither
      var inDef=(entry.strongs_def||'').toLowerCase().split(/[^a-z]+/).indexOf(q)>=0;
      var inKjv=(entry.kjv_def||'').toLowerCase().split(/[^a-z]+/).indexOf(q)>=0;
      tier=inDef?0:inKjv?1:2;
    }else{
      // v4.70.0: an ending or phrase match compares word stems instead ("finished" matches "finish")
      var ds=defStems(entry.strongs_def),ks=defStems(entry.kjv_def);
      tier=m.stems.every(function(s){return ds[s];})?0:m.stems.every(function(s){return ks[s];})?1:2;
    }
    var o=_lexSenseFrom(sn,entry);
    o._ex=extra;o._tier=tier;o._hit=extra?(m.hits[sn]?0:1):0;o._idx=i;o._verses=0;
    out.push(o);
  }
  // v4.55.0 ranking: tier first, then the word used in the most verses (counted from the occurrence index), then the
  // original order. If the index cannot load, only the tier rule applies. (Tested on love, faith, peace, word, spirit, sin.)
  try{
    var oi=await fetchGroundData('strongs/occurrence-index.json');
    out.forEach(function(s){var enc=oi&&oi.o&&oi.o[s.strongsNumber];s._verses=enc?enc.split(',').length:0;});
  }catch(e){ /* ranking by verse count is optional: without the index only the tier rule applies */ }
  out.sort(function(a,b){return (a._ex-b._ex)||(a._tier-b._tier)||(a._hit-b._hit)||(b._verses-a._verses)||(a._idx-b._idx);});
  return out;
}

/**
 * v4.70.0: one candidate sense (the fields the picker cards show) from a Strong's entry.
 * @param {string} sn - Strong's number.
 * @param {Object} entry - The dictionary entry.
 * @returns {Object}
 */
function _lexSenseFrom(sn,entry){
  return {strongsNumber:sn,originalWord:entry.lemma||'',transliteration:entry.translit||'',differentiator:_lexTrimWords((entry.strongs_def||'').trim(),90)};
}

/**
 * v4.70.0: candidates for a Greek or Hebrew word the reader typed: the word as it appears in the text (any accent, vowel
 * points, ending or prefix), else a dictionary base word. Each candidate from the text carries `found`: its parsing, how
 * often it is used and its first verses. If the form file cannot load, the dictionary base-word match still works.
 * @param {string} query - Greek or Hebrew letters.
 * @param {'greek'|'hebrew'} kind
 * @returns {Promise<Array<Object>>}
 */
async function _lexFormSenses(query,kind){
  var cands=[];
  try{cands=formCandidates(findForms(await getFormIndex(kind),query));}
  catch(e){logError('Lexicon Forms',e);}
  var senses=[];
  if(cands.length){
    var dict=await getStrongsDict(kind);
    cands.forEach(function(c){var entry=dict[c.sn];if(entry){var o=_lexSenseFrom(c.sn,entry);o.found=c.found;senses.push(o);}});
    if(senses.length)return senses;
  }
  // not a word form in the text: try the dictionary's own base word (lemma)
  var q=normOriginal(query);
  if(!q)return [];
  var d2=await getStrongsDict(kind);
  Object.keys(d2).forEach(function(sn){if(d2[sn].lemma&&normOriginal(d2[sn].lemma)===q)senses.push(_lexSenseFrom(sn,d2[sn]));});
  return senses;
}

/**
 * v4.70.0: candidates for Latin letters that spell a Greek word the way it sounds ("tetelestai", "agape", "hagapē").
 * Every Greek form that spells that way is a match, so more than one number can come back (the sense picker then shows each).
 * Hebrew spelling in Latin letters is not supported. If the Greek form file cannot load this quietly finds nothing.
 * @param {string} query - Latin letters.
 * @returns {Promise<Array<Object>>}
 */
async function _lexTranslitSenses(query){
  var cands=[];
  try{cands=formCandidates(findFormsByTranslit(await getFormIndex('greek'),await getTranslitMap(),query));}
  catch(e){logError('Lexicon Translit',e);return [];}
  if(!cands.length)return [];
  var dict=await getStrongsDict('greek'),senses=[];
  cands.forEach(function(c){var entry=dict[c.sn];if(entry){var o=_lexSenseFrom(c.sn,entry);o.found=c.found;senses.push(o);}});
  return senses;
}

/**
 * v4.70.0: the "You searched ..." box shown above a result reached through a Greek or Hebrew word form: says which form
 * was searched, what it is (parsing) and where it is used, from the real tagged text. Empty when nothing was found
 * through a form (English, Strong's number, base-word matches). Verse names are left out if the verse table cannot load.
 * @param {Array<Object>|undefined} found - [{form, surface, morph, n, refs}] for the chosen Strong's number.
 * @param {string} query - What the reader typed.
 * @param {boolean} isOT - True for a Hebrew number (changes how the parsing tag is read).
 * @returns {Promise<string>} HTML, or '' for none.
 */
async function _lexFormNote(found,query,isOT){
  if(!found||!found.length)return '';
  var flat=null;
  try{flat=(await getOccurrenceFlat()).flat;}catch(e){ /* the occurrence list is optional: examples are simply left out */ }
  var shown=found.slice(0,4);
  var forms=[];shown.forEach(function(f){if(forms.indexOf(f.form)<0)forms.push(f.form);});
  // The form to show for a word: its surface spelling, else its form.
  function disp(f){return f.surface||f.form;}
  // Builds the "Used N times" text for a form, with example references when there are any.
  function usage(f){
    var refs=flat?f.refs.map(function(i){return flat[i];}).filter(Boolean):[];
    var t=f.n===1?'Used once':'Used '+f.n+' times';
    if(refs.length)t+=(f.n<=refs.length?': ':', for example in ')+joinRefs(refs);
    return t+'.';
  }
  // Returns the form's grammar chip (from its morphology code) as escaped text, or an empty string.
  function parse(f){
    var c=decodeMorph(f.morph,isOT);
    return c&&c.chip&&c.chip.charAt(0)!=='['?escHtml(c.chip)+'. ':'';
  }
  var q=escHtml(query);
  var h='<div class="lex-found" style="margin-bottom:10px;padding:10px 12px;border-left:3px solid var(--golddim);background:var(--bg2);border-radius:var(--r);color:var(--txt2);font-size:calc(13px * var(--content-scale));line-height:1.5;">';
  if(forms.length===1){
    var d=disp(shown[0]);
    h+='<div style="color:var(--txt1);">You searched '+(d.toLowerCase()===query.toLowerCase()?'<b>'+escHtml(d)+'</b>':'“'+q+'” — the form <b>'+escHtml(d)+'</b>')+'</div>';
    shown.forEach(function(f){h+='<div>'+parse(f)+usage(f)+'</div>';});
  }else{
    h+='<div style="color:var(--txt1);">You searched “'+q+'” — it matches these forms:</div>';
    shown.forEach(function(f){h+='<div><b>'+escHtml(disp(f))+'</b>: '+parse(f)+usage(f)+'</div>';});
  }
  return h+'</div>';
}
/**
 * v4.55.0: shortens text to at most `max` characters WITHOUT cutting a word in half; adds an ellipsis when shortened.
 * @param {string} str
 * @param {number} max
 * @returns {string}
 */
function _lexTrimWords(str,max){
  if(str.length<=max)return str;
  var cut=str.slice(0,max);
  var sp=cut.lastIndexOf(' ');
  if(sp>max*0.5)cut=cut.slice(0,sp);
  return cut.replace(/[\s,;:(\[-]+$/,'')+'\u2026';
}

/**
 * Word Study — renders tappable sense-candidate cards in the Lexicon result area
 * when the gloss-index lookup finds more than one real Strong's-number match.
 * Stashes the query + senses on module state (_lexPendingQuery/_lexPendingSenses) for
 * pickWordSense to read when a card is tapped.
 * @param {string} query - The original searched word.
 * @param {Array<Object>} senses - Real candidate senses from _lexClassify.
 * @param {HTMLElement} res - The #lexicon-result element to render into.
 */
function _lexRenderSensePicker(query,senses,res){
  _lexPendingQuery=query;
  _lexPendingSenses=senses;
  var cards=senses.map(function(s,i){
    return '<button type="button" class="btn btn-sec" data-sense-i="'+i+'" onclick="pickWordSense(this)" style="display:block;width:100%;text-align:left;padding:12px 14px;margin-bottom:8px;min-height:auto;">'+
      '<div style="font-size:calc(16px * var(--content-scale));">'+escHtml(s.originalWord||'')+' <span style="color:var(--txt4);font-weight:400;font-size:calc(12px * var(--content-scale));">'+escHtml(s.transliteration||'')+(s.strongsNumber?' \u00b7 '+escHtml(s.strongsNumber):'')+'</span></div>'+
      (s.differentiator?'<div style="color:var(--txt3);font-size:calc(13px * var(--content-scale));margin-top:4px;font-weight:400;">'+escHtml(s.differentiator)+'</div>':'')+
    '</button>';
  }).join('');
  res.innerHTML='<div style="color:var(--txt3);font-size:calc(13px * var(--content-scale));margin-bottom:10px;">\u201c'+escHtml(query)+'\u201d has more than one Strong\'s-number match — which do you mean?</div>'+cards;
}

/**
 * Word Study — handles a sense-card tap: fires the sense-pick tracking
 * beacon (fire-and-forget, see _trackWordSense) then runs the full lexicon
 * lookup by the chosen sense's real Strong's number.
 * @param {HTMLElement} btn - The tapped sense-card button (carries data-sense-i).
 */
async function pickWordSense(btn){
  var i=parseInt(btn.getAttribute('data-sense-i'));
  var s=_lexPendingSenses&&_lexPendingSenses[i];
  if(!s)return;
  var query=_lexPendingQuery||'';
  _trackWordSense(query,s.strongsNumber);
  var inp=document.getElementById('lexicon-input');
  var lookupQuery=s.strongsNumber||query;
  if(inp)inp.value=lookupQuery;
  var lexBtn=document.getElementById('lexicon-btn');
  var res=document.getElementById('lexicon-result');
  var bar=document.getElementById('lex-save-bar');
  await _lexFullLookup(lookupQuery,lexBtn,res,bar,s.found,query);
}

/**
 * Word Study — fires the sense-pick usage-tracking beacon. Fire-and-forget;
 * failures never surface to the tester. Logs only the searched word string
 * and the chosen Strong's number — no study content, same "no content"
 * boundary as every other usage counter (see spec-usage-tracking-admin-v2.md).
 * @param {string} query - The original searched word.
 * @param {string} strongsNumber - The Strong's number of the chosen sense.
 */
function _trackWordSense(query,strongsNumber){
  if(!strongsNumber)return;
  try{
    fetch(WORKER_URL+'/track',{method:'POST',headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown'},body:JSON.stringify({wordSense:{query:query,strongsNumber:strongsNumber}})}).catch(function(){});
  }catch(e){ /* tracking is fire-and-forget and must never affect the lookup */ }
}

/**
 * Runs the full lexicon lookup for a resolved (unambiguous) query — typed
 * directly, confirmed unambiguous by _lexClassify, or a Strong's number
 * chosen from the Word Study sense picker. Requests a JSON response with
 * Strong's number, definitions, scholarly entry, and concordance. Renders
 * the result with renderLexiconEntry() and stores it in _lexLastResult.
 * Unchanged from the pre-Word-Study lookup — only extracted into its own
 * function so both the classify-confirmed and sense-picked paths share it.
 * @param {string} query - The resolved query (word, transliteration, or Strong's number).
 * @param {HTMLElement} btn - The lookup button (for disabled/label state).
 * @param {HTMLElement} res - The #lexicon-result element to render into.
 * @param {HTMLElement} bar - The #lex-save-bar element to show/hide.
 * @param {Array<Object>} [found] - v4.70.0: when the number was reached through a Greek/Hebrew word form, that form's
 *   parsing and verses (shown in a "You searched" box above the entry; not saved with the word).
 * @param {string} [typed] - v4.70.0: what the reader typed, for the "You searched" box.
 */
async function _lexFullLookup(query,btn,res,bar,found,typed){
  btn.disabled=true;btn.textContent='Looking up\u2026';
  res.innerHTML='<div style="display:flex;align-items:center;gap:10px;color:var(--txt3);padding:8px 0;"><div class="spin"></div>Searching lexicon\u2026</div>';
  bar.style.display='none';
  var sn=(query||'').toUpperCase().trim();
  if(!/^[GH]\d+$/.test(sn)){
    res.innerHTML='<p style="color:var(--txt3);font-size:13px;">Could not resolve a Strong\'s number for \u201c'+escHtml(query)+'\u201d. Try an English word, or a Strong\'s number directly (e.g. G26 or H430).</p>';
    btn.disabled=false;btn.textContent='Look up';
    return;
  }
  try{
    var dictName=_dictForStrongs(sn);
    var dict=await getStrongsDict(dictName);
    var entry=dict[sn];
    if(!entry){
      res.innerHTML='<p style="color:var(--txt3);font-size:13px;">No dictionary entry found for '+escHtml(sn)+'.</p>';
      btn.disabled=false;btn.textContent='Look up';
      return;
    }
    // v4.49.5: every verse where the word occurs (compact index). If that file cannot load (offline, or the CDN has not
    // picked it up yet) fall back to the older list of up to 30 verses and say so in the heading.
    var refs,occTotal;
    try{refs=await getOccurrenceRefs(sn);occTotal=refs.length;}
    catch(e){var occIndex=await getOccurrenceIndex();refs=occIndex[sn]||[];occTotal=refs.length<LEX_OCC_STORED_CAP?refs.length:0;}
    // Real verse text (KJV) is fetched through the app's existing translation API, one page at a time
    // (lexOccShow), never model-generated.
    var occurrences=refs.map(function(ref){return {ref:ref,text:'',tried:false};});
    // v4.46.3: no AI call here any more. Everything below is fixed dictionary + occurrence data; the old
    // AI "Explanation" paragraph was the last AI prose in Look Up Word and has been retired.
    var lex={
      strongsNumber:sn,
      testament:dictName==='greek'?'NT':'OT',
      originalWord:entry.lemma||'',
      transliteration:entry.translit||'',
      pronunciation:entry.pron||'',
      rootWord:entry.derivation||'',
      primaryDefinition:entry.kjv_def||'',
      strongsDefinition:entry.strongs_def||'',
      scholarlyEntry:'', // retired v4.46.3; renderLexiconEntry skips an empty one, and Explanations on already-saved words still render
      occurrences:occurrences,
      occurrenceTotal:occTotal
    };
    // v4.71.0: uses per verse. Needs the full verse list; without the count file only verse numbers are shown.
    var counted=false;
    if(occTotal&&occurrences.length){
      try{(await getOccurrenceCounts(sn,occurrences.length)).forEach(function(n,i){occurrences[i].n=n;});counted=true;}
      catch(e){/* count file unavailable: the entry still shows */}
    }
    _lexLive={lex:lex,query:query,page:0,seq:0,counted:counted,book:'',view:occurrences};
    var note=await _lexFormNote(found,typed||query,dictName==='hebrew');
    res.innerHTML=note+renderLexiconEntry(lex,query,true);
    _lexCountDraw(_lexLive);
    // The saved copy of a word is a plain static list (no page buttons); it is rebuilt as pages load (_lexOccSyncSaved).
    _lexLastResult={query:lex.originalWord||lex.transliteration||query,englishGloss:lex.primaryDefinition||'',strongsNumber:lex.strongsNumber||'',html:renderLexiconEntry(lex,query,false),reference:(activeRef()&&activeRef().reference)||''};
    bar.style.display='';
    lexOccShow(0);
  }catch(e){
    logError('Lexicon Lookup',e);
    res.innerHTML='<p style="color:var(--crimsonbright);font-size:13px;">'+escHtml(groqErrMsg(e.message))+'</p>';
    bar.style.display='none';
  }finally{btn.disabled=false;btn.textContent='Look up';}
}


// ── Concordance paging (v4.49.4) ──────────────────────────────────────────
var _lexLive=null; // live Look Up Word result: {lex, query, page, seq, counted, book, view}
/** Strips the chapter and verse from a reference, leaving the book name. */
function _lexBookOf(ref){return ref.replace(/ \d+:\d+$/,'');}
/** Formats a count as "1 time" or "N times". */
function _lexTimes(n){return n+' time'+(n===1?'':'s');}
/** v4.71.0: the "Times Used" box: whole-Bible total and one button per book. Live view only; never saved with the word. */
function _lexCountDraw(live){
  var box=document.getElementById('lex-count');
  if(!box||_lexLive!==live||!live.counted)return;
  var books=[],by={},total=0,occ=live.lex.occurrences;
  occ.forEach(function(o){var b=_lexBookOf(o.ref);if(!by[b]){by[b]=0;books.push(b);}by[b]+=o.n;total+=o.n;});
  // Builds one book button for the Times Used box, styled as selected when `on`.
  var btn=function(label,i,on){return '<button class="btn btn-sm '+(on?'btn-primary':'btn-ghost')+'" aria-pressed="'+on+'" onclick="lexOccBook('+i+')">'+label+'</button>';};
  live.books=books;
  box.innerHTML='<div class="lex-sec-title">Times Used</div>'
    +'<div class="lex-primary-def">'+_lexTimes(total)+' in the Bible, in '+occ.length+' verse'+(occ.length===1?'':'s')+'</div>'
    +'<div class="lex-books">'+btn('All books',-1,!live.book)
    +books.map(function(b,i){return btn(escHtml(b)+' <b>('+by[b]+')</b>',i,live.book===b);}).join('')+'</div>';
}
/** v4.71.0: tap a book to list only its verses; -1 lists them all again. */
function lexOccBook(i){
  var live=_lexLive;if(!live||!live.counted)return;
  live.book=i<0?'':live.books[i];
  live.view=live.book?live.lex.occurrences.filter(function(o){return _lexBookOf(o.ref)===live.book;}):live.lex.occurrences;
  var t=document.getElementById('lex-conc-title');
  if(t)t.innerHTML=live.book?'Concordance &mdash; '+escHtml(live.book)+': '+live.view.length+' Verse'+(live.view.length===1?'':'s')+' (KJV)':_lexOccTitle(live.lex,false);
  _lexCountDraw(live);
  lexOccShow(0);
  var el=document.getElementById('lex-conc');
  if(el&&el.scrollIntoView)el.scrollIntoView({block:'start'});
}

// ── Word counts for Pilgrim Guide (v4.72.0) ──────────────────────────────
// Same data as the Times Used box. The number always comes from here, never from the AI.
/** The count question in a typed message, or null. */
function wordCountParse(text){return parseCountQuestion(text,_BT_BOOK_NAMES_OCC);}
/** A scope phrase ("Mark 1-3"), or null when it cannot be counted. */
function wordCountScope(text){return parseCountScope(text,_BT_BOOK_NAMES_OCC);}
/**
 * The original-language words a typed word can mean, found the same way Look Up Word finds them.
 * @param {string} word
 * @returns {Promise<{english:boolean, senses:Array<Object>}>} english = matched by English meaning, so the reader must pick.
 */
async function wordCountSenses(word){
  if(/^[GH]\d+$/i.test(word)){
    var sn=word.toUpperCase(),e=(await getStrongsDict(_dictForStrongs(sn)))[sn];
    return {english:false,senses:e?[_lexSenseFrom(sn,e)]:[]};
  }
  var kind=scriptOf(word);
  if(kind!=='latin')return {english:false,senses:await _lexFormSenses(word,kind)};
  var en=await _lexClassify(word);
  if(en.length)return {english:true,senses:en};
  return {english:false,senses:await _lexTranslitSenses(word)};
}
/**
 * Counts one Strong's number in the whole Bible, a book, or a run of chapters. Throws if a data file cannot load.
 * @param {string} sn
 * @param {{book:string,c1:number,c2:number}} scope
 * @returns {Promise<Object>} {word, translit, total, totalVerses, n, verses, top:[[book,n]], chapters (in that book)}
 */
async function wordCountFor(sn,scope){
  var entry=(await getStrongsDict(_dictForStrongs(sn)))[sn]||{};
  var refs=await getOccurrenceRefs(sn),counts=await getOccurrenceCounts(sn,refs.length);
  var r={word:entry.lemma||sn,translit:entry.translit||'',total:0,totalVerses:refs.length,n:0,verses:0,top:[],chapters:0};
  var by={};
  refs.forEach(function(ref,i){
    var book=_lexBookOf(ref),ch=parseInt(ref.slice(book.length+1),10),n=counts[i];
    r.total+=n;by[book]=(by[book]||0)+n;
    if(book===scope.book&&(!scope.c1||(ch>=scope.c1&&ch<=scope.c2))){r.n+=n;r.verses++;}
  });
  r.top=Object.keys(by).map(function(b){return [b,by[b]];}).sort(function(a,b){return b[1]-a[1];});
  if(scope.book){var o=await getOccurrenceFlat();r.chapters=o.d.t[_BT_BOOK_NAMES_OCC.indexOf(scope.book)].length;}
  return r;
}
/** Opens Look Up Word on a Strong's number, filtered to a book when one is given. */
async function openLexiconForCount(sn,book){
  openLexiconModalFor(null);
  var inp=document.getElementById('lexicon-input');
  if(inp)inp.value=sn;
  await runLexiconLookup();
  var live=_lexLive;
  if(book&&live&&live.counted&&live.lex.strongsNumber===sn&&live.books.indexOf(book)>=0)lexOccBook(live.books.indexOf(book));
}

/** Concordance heading: says plainly how many verses exist and how many are listed. */
function _lexOccTitle(lex,asSaved){
  var n=lex.occurrences.length,t=lex.occurrenceTotal;
  if(asSaved){ // the copy saved with a word lists at most LEX_OCC_STORED_CAP verses
    var shown=Math.min(n,LEX_OCC_STORED_CAP);
    if(t&&t>shown)return 'Concordance &mdash; first '+shown+' of '+t+' Verses (KJV)';
    if(!t&&n>=LEX_OCC_STORED_CAP)return 'Concordance &mdash; first '+shown+' Verses (KJV)';
    return 'Concordance &mdash; '+shown+' Verse'+(shown!==1?'s':'')+' (KJV)';
  }
  if(!t&&n>=LEX_OCC_STORED_CAP)return 'Concordance &mdash; first '+n+' Verses (KJV)';
  return 'Concordance &mdash; '+n+' Verse'+(n!==1?'s':'')+' (KJV)';
}
/** Builds the HTML for one occurrence row: its reference (with a count when shown), and its verse text, a loading note, or a could-not-load note. */
function _lexOccRowHTML(occ,showTimes){
  var h='<div class="lex-occur"><div class="lex-occur-ref">'+escHtml(occ.ref)+(showTimes&&occ.n>1?' &middot; '+occ.n+'\u00d7':'')+'</div>';
  if(occ.text)h+='<div class="lex-occur-text">'+escHtml(occ.text)+'</div>';
  else if(occ.tried)h+='<div class="lex-occur-text" style="font-style:italic;color:var(--txt4)">Verse text could not be loaded.</div>';
  else h+='<div class="lex-occur-text" style="font-style:italic;color:var(--txt4)">Loading verse\u2026</div>';
  return h+'</div>';
}
/** Redraws the current concordance page and its Prev / Next row. */
function _lexOccDraw(live){
  var body=document.getElementById('lex-conc-body'),nav=document.getElementById('lex-conc-nav');
  if(!body||_lexLive!==live)return;
  var occ=live.view,pages=Math.max(1,Math.ceil(occ.length/LEX_OCCURRENCE_PAGE));
  body.innerHTML=occ.slice(live.page*LEX_OCCURRENCE_PAGE,(live.page+1)*LEX_OCCURRENCE_PAGE).map(function(o){return _lexOccRowHTML(o,true);}).join('');
  var missing=occ.slice(live.page*LEX_OCCURRENCE_PAGE,(live.page+1)*LEX_OCCURRENCE_PAGE).filter(function(o){return o.tried&&!o.text;}).length;
  if(nav){
    if(pages<2){nav.innerHTML=missing?'<div class="lex-occ-row lex-occ-jump"><button class="btn btn-sm btn-ghost" onclick="lexOccRetry()">Retry '+missing+' missing verse'+(missing===1?'':'s')+'</button></div>':'';}
    else{
      var first=live.page===0,last=live.page>=pages-1;
      nav.innerHTML=missing?'<div class="lex-occ-row lex-occ-jump"><button class="btn btn-sm btn-ghost" onclick="lexOccRetry()">Retry '+missing+' missing verse'+(missing===1?'':'s')+'</button></div>':'';
      nav.innerHTML+='<div class="lex-occ-row">'
        +(pages>3?'<button class="btn btn-sm btn-ghost" aria-label="First page" onclick="lexOccGo(1)"'+(first?' disabled':'')+'>&#171;</button>':'')
        +'<button class="btn btn-sm btn-ghost" onclick="lexOccPage(-1)"'+(first?' disabled':'')+'>&#8249; Prev</button>'
        +'<span class="lex-occ-pg">Page '+(live.page+1)+' of '+pages+'</span>'
        +'<button class="btn btn-sm btn-ghost" onclick="lexOccPage(1)"'+(last?' disabled':'')+'>Next &#8250;</button>'
        +(pages>3?'<button class="btn btn-sm btn-ghost" aria-label="Last page" onclick="lexOccGo('+pages+')"'+(last?' disabled':'')+'>&#187;</button>':'')
        +'</div>'
        +(pages>3?'<div class="lex-occ-row lex-occ-jump"><label for="lex-occ-jump-in">Go to page</label><input id="lex-occ-jump-in" type="number" inputmode="numeric" min="1" max="'+pages+'" onkeydown="if(event.key===\'Enter\')lexOccGo(this.value)"><button class="btn btn-sm btn-ghost" onclick="lexOccGo(document.getElementById(\'lex-occ-jump-in\').value)">Go</button></div>':'');
    }
  }
}
/** Keeps the version that gets saved with the word in step with the verse text loaded so far. */
function _lexOccSyncSaved(live){
  if(_lexLastResult&&_lexLastResult.strongsNumber===live.lex.strongsNumber)_lexLastResult.html=renderLexiconEntry(live.lex,live.query,false);
}
/**
 * KJV text for one reference. v4.49.6: first from Bolls, one cached fetch per CHAPTER (so a page of ten verses is
 * usually one to five requests, spaced and retried by _btBollsGet); only if that fails, from bible-api.com through the
 * shared rate-limit gate (it allows about 15 calls per 30 seconds, which ten parallel verse fetches used to exceed).
 */
async function _lexKjvText(ref){
  var pc=_btParseCitation(ref);
  if(pc){
    try{
      var vs=await _btBollsChapter('KJV',pc.book,pc.c1);
      var hit=vs.filter(function(v){return v.verse===pc.v1;})[0];
      if(hit&&hit.text)return hit.text;
    }catch(e){/* fall through to bible-api.com */}
  }
  await _btApiSlot();
  return String(await getBibleAPI(ref,'kjv')).replace(/^\[\d+\]\s*/,'');
}
/** Shows concordance page p (0-based) and fetches KJV text only for that page's verses. */
function lexOccShow(p){
  var live=_lexLive;if(!live)return;
  var occ=live.view,pages=Math.max(1,Math.ceil(occ.length/LEX_OCCURRENCE_PAGE));
  live.page=Math.max(0,Math.min(pages-1,p));
  _lexOccDraw(live);
  // Verses with no text yet, including ones that failed on an earlier visit, are (re)fetched.
  var need=occ.slice(live.page*LEX_OCCURRENCE_PAGE,(live.page+1)*LEX_OCCURRENCE_PAGE).filter(function(o){return !o.text&&!o.busy;});
  if(!need.length)return;
  need.forEach(function(o){o.busy=true;o.tried=false;});
  _lexOccDraw(live);
  Promise.all(need.map(function(o){
    return _lexKjvText(o.ref).then(function(t){o.text=String(t||'').trim();}).catch(function(){o.text='';}).then(function(){o.tried=true;o.busy=false;});
  })).then(function(){
    if(_lexLive!==live)return;
    _lexOccSyncSaved(live);
    _lexOccDraw(live); // redraw whichever page is showing now
  });
}
/** "Retry" button: tries the verses on this page that failed to load. */
function lexOccRetry(){if(_lexLive)lexOccShow(_lexLive.page);}
/** Jump to a 1-based page number typed or tapped (First / Last / Go to page). */
function lexOccGo(n){
  n=parseInt(n,10);if(!_lexLive||isNaN(n))return;
  lexOccShow(n-1);
  var el=document.getElementById('lex-conc');
  if(el&&el.scrollIntoView)el.scrollIntoView({block:'start'});
}
/** Prev / Next buttons under the concordance. */
function lexOccPage(delta){
  if(!_lexLive)return;
  lexOccShow(_lexLive.page+delta);
  var el=document.getElementById('lex-conc');
  if(el&&el.scrollIntoView)el.scrollIntoView({block:'start'});
}

/**
 * Renders a parsed lexicon data object into an HTML string for display in the overlay.
 * Sections: header, usage outline, KJV count, Strong's definition, Thayer/BDB entry, concordance.
 * @param {Object} lex - Parsed lexicon JSON from the AI response.
 * @param {string} query - The original user query string (fallback display label).
 * @param {boolean} [paged] - true for the live view (concordance filled in by lexOccShow, 10 per page); false/omitted renders the full static list used for saved words.
 * @returns {string} Fully-rendered HTML string.
 */
function renderLexiconEntry(lex,query,paged){
  var h='';
  // ── Header ──
  h+='<div class="lex-header">';
  h+='<div><span class="lex-strongs-badge">'+(lex.strongsNumber||'')+'</span></div>';
  h+='<div class="lex-word">'+(lex.originalWord||query||'')+'</div>';
  if(lex.transliteration)h+='<div class="lex-translit">'+lex.transliteration+'</div>';
  if(lex.pronunciation)h+='<div class="lex-pronun">'+lex.pronunciation+'</div>';
  var metaParts=[];
  if(lex.partOfSpeech)metaParts.push(lex.partOfSpeech);
  if(lex.rootWord)metaParts.push(lex.rootWord);
  if(lex.tdntReference)metaParts.push('TDNT '+lex.tdntReference);
  if(metaParts.length)h+='<div class="lex-meta">'+metaParts.join(' &nbsp;·&nbsp; ')+'</div>';
  h+='</div>';
  // ── Definition ──
  h+='<div class="lex-section">';
  h+='<div class="lex-sec-title">KJV Renderings</div>';
  if(lex.primaryDefinition)h+='<div class="lex-primary-def">'+lex.primaryDefinition+'</div>';
  if(lex.usageOutline&&lex.usageOutline.length){
    lex.usageOutline.forEach(function(line){
      var indent=line.match(/^\s+/);var spaces=indent?indent[0].length:0;
      var cls=spaces>=4?'sub2':spaces>=2?'sub':'';
      h+='<div class="lex-outline-row'+( cls?' '+cls:'')+'">'+line.trim()+'</div>';
    });
  }
  h+='</div>';
  // ── KJV Count ──
  if(lex.kjvCount){
    h+='<div class="lex-section">';
    h+='<div class="lex-sec-title">KJV Translation Count: '+lex.kjvCount+'\u00d7</div>';
    if(lex.kjvTranslations&&lex.kjvTranslations.length){
      h+='<div style="margin-top:4px">';
      lex.kjvTranslations.forEach(function(t){h+='<span class="lex-kjv-pill"><b>'+t.word+'</b> ('+t.count+'\u00d7)</span>';});
      h+='</div>';
    }
    h+='</div>';
  }
  // ── Strong's Definition ──
  if(lex.strongsDefinition){
    h+='<div class="lex-section">';
    h+='<div class="lex-sec-title">Strong\'s Definition</div>';
    h+='<div class="lex-def-text">'+lex.strongsDefinition+'</div>';
    h+='</div>';
  }
  // ── Explanation (grounded — see verifyGroundedOutput) ──
  if(lex.scholarlyEntry){
    h+='<div class="lex-section">';
    h+='<div class="lex-sec-title">Explanation</div>';
    h+='<div class="lex-scholarly-text">'+lex.scholarlyEntry+'</div>';
    h+='</div>';
  }
  // v4.71.0: filled by _lexCountDraw on the live view
  if(paged)h+='<div class="lex-section" id="lex-count"></div>';
  // ── Concordance (real refs from occurrences.json; verse text fetched via the app's
  //    existing translation API, one page of LEX_OCCURRENCE_PAGE verses at a time) ──
  if(lex.occurrences&&lex.occurrences.length){
    h+='<div class="lex-section"'+(paged?' id="lex-conc"':'')+'>';
    h+='<div class="lex-sec-title"'+(paged?' id="lex-conc-title"':'')+'>'+_lexOccTitle(lex,!paged)+'</div>';
    if(paged){
      h+='<div id="lex-conc-body"></div><div class="lex-occ-nav" id="lex-conc-nav"></div>';
    }else{
      lex.occurrences.slice(0,LEX_OCC_STORED_CAP).forEach(function(occ){h+=_lexOccRowHTML(occ);});
    }
    h+='</div>';
  }
  h+='<div class="lex-footer">Strong\'s number, definition, and occurrences are sourced data.'+(lex.scholarlyEntry?' The explanation paragraph above is AI-written from that data \u2014 verify against primary sources.':'')+' All theological conclusions are yours.</div>';
  return h;
}


// ════════════════════════════════════════════════════════

// SECTION 16 — RESOURCES & OCR
// Photo capture, document upload, image compression, and OCR via Groq.
// Resources are attached to the active study and rendered in the panel.
// ════════════════════════════════════════════════════════
/**
 * Triggers the camera or gallery file input for capturing a resource image.
 * @param {string} mode - 'camera' to trigger camera capture, anything else for gallery.
 */
function resCapture(mode){if(!cur){toast('Open a study first');return;}var el=document.getElementById(mode==='camera'?'res-input-camera':'res-input-gallery');el.value='';el.click();}
/**
 * Triggers the document file input for attaching a DOCX, DOC, TXT, or MD resource.
 */
function resAddDocPrompt(){if(!cur){toast('Open a study first');return;}var el=document.getElementById('res-input-doc');el.value='';el.click();}
/**
 * Opens the Add Photo or Document picker modal (Camera / Gallery / Document).
 * Replaces the old three-button row on the Notes screen with a single entry point.
 */
function openAddResModal(){if(!cur){toast('Open a study first');return;}document.getElementById('addres-overlay').classList.add('on');}
/**
 * Handles a document file selected via the doc file input.
 * Uses mammoth.js for DOCX/DOC; FileReader text mode for TXT/MD.
 * Truncates at 30,000 characters to prevent oversized storage entries.
 * @param {HTMLInputElement} input - The file input element.
 */
function resHandleDoc(input){
  var file=input.files[0];if(!file)return;
  closeOverlay('addres-overlay'); // v4.51.0 (finding AE)
  var name=file.name;
  var ext=name.split('.').pop().toLowerCase();
  toast('Reading '+name+'...');
  if(ext==='docx'||ext==='doc'){
    // Use mammoth.js for DOCX
    if(typeof mammoth==='undefined'){toast('Document reader not loaded — try refreshing');return;}
    var reader=new FileReader();
    reader.onload=function(e){
      mammoth.extractRawText({arrayBuffer:e.target.result}).then(function(result){
        resAddDocResource(name,result.value||'No text could be extracted.');
      }).catch(function(err){toast('Could not read document: '+err.message);});
    };
    reader.readAsArrayBuffer(file);
  } else {
    // TXT, MD — read as plain text
    var reader=new FileReader();
    reader.onload=function(e){resAddDocResource(name,e.target.result||'');};
    reader.readAsText(file);
  }
}
/**
 * Creates a document resource object and attaches it to the current study.
 * Truncates text at 30,000 characters with a truncation notice.
 * @param {string} filename - The original document filename (used as resource title).
 * @param {string} text - Extracted plain text content from the document.
 */
function resAddDocResource(filename,text){
  if(!cur.resources)cur.resources=[];
  var maxChars=30000;
  var trimmed=text.trim();
  var truncated=trimmed.length>maxChars;
  if(truncated)trimmed=trimmed.slice(0,maxChars)+'\n\n[Document truncated — only first portion stored to save space]';
  var res={
    id:'r'+Date.now(),
    type:'doc',
    dataUrl:'',
    ocrText:trimmed,
    ocrStatus:'done',
    title:filename,
    date:new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})
  };
  cur.resources.push(res);
  saveStudy();
  renderResources();
  trackEvent({fileType:'doc',fileBytes:trimmed.length}); // stored-text length as a byte-count estimate — no content sent
  toast(truncated?'Document added (large file — first portion stored)':'Document added — tap to view or insert into notes');
}
/**
 * Handles image file(s) selected via the camera/gallery file input.
 * Compresses each image before attaching it as a resource.
 * @param {HTMLInputElement} input - The file input element.
 */
function resHandleFile(input){if(!input.files||!input.files.length)return;closeOverlay('addres-overlay');Array.prototype.forEach.call(input.files,function(file){var reader=new FileReader();reader.onload=function(e){resCompressImage(e.target.result,function(c){resAddResource(c);});};reader.readAsDataURL(file);});}
/**
 * Compresses an image data URL to a max of 900px on either dimension at 72% JPEG quality.
 * @param {string} dataUrl - Base64 image data URL to compress.
 * @param {Function} callback - Called with the compressed data URL.
 */
function resCompressImage(dataUrl,callback){var img=new Image();img.onload=function(){var canvas=document.createElement('canvas'),MAX=900,w=img.width,h=img.height;
    // Scale down proportionally — clamp the longest dimension to MAX, preserve aspect ratio
    if(w>MAX){h=Math.round(h*MAX/w);w=MAX;}
    if(h>MAX){w=Math.round(w*MAX/h);h=MAX;}canvas.width=w;canvas.height=h;canvas.getContext('2d').drawImage(img,0,0,w,h);callback(canvas.toDataURL('image/jpeg',0.72));};img.src=dataUrl;}
/**
 * Creates an image resource object, attaches it to the study, saves, and triggers OCR.
 * @param {string} dataUrl - Compressed base64 JPEG data URL.
 */
function resAddResource(dataUrl){if(!cur.resources)cur.resources=[];var res={id:'r'+Date.now(),dataUrl:dataUrl,ocrText:'',ocrStatus:'pending',title:'Resource '+(cur.resources.length+1),date:new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})};cur.resources.push(res);saveStudy();renderResources();var _b64=dataUrl.indexOf(',')>=0?dataUrl.slice(dataUrl.indexOf(',')+1):dataUrl;trackEvent({fileType:'image',fileBytes:Math.round(_b64.length*0.75)});resRunOCR(res.id);}
/**
 * Runs OCR on a resource image via the arche-proxy /gemini-ocr endpoint (Gemini 3.5 Flash).
 * Updates the resource's ocrText and ocrStatus, saves, and re-renders resources.
 * @param {string} id - Resource id within cur.resources.
 */
async function resRunOCR(id){
  if(!cur||!cur.resources)return;
  var res=cur.resources.find(function(r){return r.id===id;});if(!res)return;

  if(!online){res.ocrStatus='error';res.ocrText='Offline - reconnect to extract text.';renderResources();return;}
  res.ocrStatus='running';renderResources();
  try{
    // Data URL format: 'data:image/jpeg;base64,<b64>' — split to extract mime type and raw b64
    var b64=res.dataUrl.split(',')[1],mimeType=res.dataUrl.split(';')[0].split(':')[1];
    var body={image:b64,mimeType:mimeType};
    var resp=await fetch(WORKER_URL+'/gemini-ocr',{method:'POST',headers:{'Content-Type':'application/json','X-Tester-Id':ACTIVE_USER||'unknown'},body:JSON.stringify(body)});
    if(!resp.ok){var err=await resp.json().catch(function(){return{};});var msg=(err.error&&err.error.message)||err.message||('HTTP '+resp.status);throw new Error(msg);}
    var data=await resp.json();
    var text=data.text;
    if(text&&String(text).trim()){
      res.ocrText=text;res.ocrStatus='done';
      saveStudy();renderResources();toast('Text extracted');
    }else{
      // v4.51.0 (finding AC): the service answered with no text. Say so instead of a false success (uses the existing error status; Re-extract stays available).
      res.ocrText='No text was found in this image. Try Re-extract.';res.ocrStatus='error';
      saveStudy();renderResources();toast('No text found');
    }
    resRefreshOpenView(id);
  }catch(e){logError('OCR Text Extraction',e);res.ocrStatus='error';res.ocrText='Text extraction error: '+e.message;saveStudy();renderResources();resRefreshOpenView(id);}
}
/**
 * Permanently removes a resource from the current study by id.
 * @param {string} id - Resource id to remove.
 */
function resDeleteResource(id){
  if(!cur||!cur.resources)return;
  var res=cur.resources.find(function(r){return r.id===id;});if(!res)return;
  // v4.51.0 (finding AF): ask first; deleting also removes the extracted text and cannot be undone
  openConfirm('Delete this resource?','This removes \u201c'+(res.title||'this resource')+'\u201d and its extracted text from this study. It cannot be undone.','Delete','btn btn-danger',function(){
    if(!cur||!cur.resources)return;
    cur.resources=cur.resources.filter(function(r){return r.id!==id;});saveStudy();renderResources();toast('Resource removed');
    var ov=document.getElementById('res-view-overlay');if(ov&&ov.dataset.resId===id)ov.classList.remove('on');
  });
}
/**
 * Resets a resource's OCR status to pending and re-runs OCR.
 * @param {string} id - Resource id to retry.
 */
function resRetryOCR(id){if(!cur||!cur.resources)return;var res=cur.resources.find(function(r){return r.id===id;});if(res){res.ocrStatus='pending';res.ocrText='';}renderResources();resRunOCR(id);}
/**
 * Toggles the expanded/collapsed state of an OCR text block.
 * Updates the toggle button label between "Show more" and "Show less".
 * @param {string} id - Resource id.
 */
function resToggleText(id){var el=document.getElementById('res-ocr-'+id);if(!el)return;el.classList.toggle('collapsed');var btn=document.getElementById('res-toggle-'+id);if(btn)btn.textContent=el.classList.contains('collapsed')?'Show more':'Show less';}
/**
 * Refreshes the resource detail overlay in place if it's currently open and showing
 * the given resource id. Used after async OCR completion so the modal doesn't need
 * to be closed and reopened to see the result.
 * @param {string} id - Resource id whose OCR just completed.
 */
function resRefreshOpenView(id){
  var ov=document.getElementById('res-view-overlay');
  if(ov&&ov.classList.contains('on')&&ov.dataset.resId===id)resViewFull(id);
}
/**
 * Opens the resource detail overlay showing the full image or document text for a resource.
 * @param {string} id - Resource id to display.
 */
function resViewFull(id){
  if(!cur||!cur.resources)return;
  var res=cur.resources.find(function(r){return r.id===id;});if(!res)return;
  var isDoc=res.type==='doc';
  var ob='';
  if(res.ocrStatus==='running')ob='<div style="display:flex;align-items:center;gap:9px;padding:8px 0;color:var(--txt3);font-size:13px;font-style:italic"><div class="spin"></div>Extracting...</div>';
  else if(res.ocrStatus==='done'&&res.ocrText)ob='<div style="font-size:14px;color:var(--txt2);line-height:1.7;white-space:pre-wrap;margin-bottom:12px">'+escHtml(res.ocrText)+'</div><button class="res-insert-btn" onclick="resInsertText(\''+id+'\');closeOverlay(\'res-view-overlay\')">&#43; Insert into Notes</button>';
  else if(res.ocrStatus==='error')ob='<div style="color:var(--crimsonbright);font-size:13px;margin-bottom:10px">'+escHtml(res.ocrText)+'</div>';
  else ob='<div style="color:var(--txt4);font-size:12px;font-style:italic">Extracting text...</div>';
  var ov=document.getElementById('res-view-overlay');
  if(!ov){ov=document.createElement('div');ov.id='res-view-overlay';ov.className='overlay';ov.innerHTML='<div class="modal" style="max-width:520px"></div>';ov.addEventListener('click',function(e){if(e.target===ov)ov.classList.remove('on');});document.body.appendChild(ov);}
  ov.dataset.resId=id;
  var imgHtml=isDoc
    ?'<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--bg3);border-radius:var(--r);margin-bottom:14px"><svg viewBox="0 0 24 24" fill="none" stroke="var(--gold)" stroke-width="2" width="20" height="20"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg><span style="font-size:13px;color:var(--txt3)">Document</span></div>'
    :'<img src="'+res.dataUrl+'" style="width:100%;max-height:240px;object-fit:contain;border-radius:var(--r);margin-bottom:14px;background:var(--bg3);display:block">';
  var reExtractBtn=isDoc?'':'<button class="btn btn-ghost btn-sm" onclick="resRetryOCR(\''+id+'\')" style="font-size:12px">Re-extract</button>';
  var topBar='<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)"><button class="btn btn-ghost btn-sm" onclick="resEditTitle(\''+id+'\')" style="font-size:12px">Rename</button>'+reExtractBtn+'<button class="btn btn-danger btn-sm" onclick="resDeleteResource(\''+id+'\');closeOverlay(\'res-view-overlay\')" style="font-size:12px">&#128465; Delete</button><button class="btn btn-sec btn-sm" onclick="closeOverlay(\'res-view-overlay\')" style="font-size:12px;margin-left:auto">Close</button></div>';
  ov.querySelector('.modal').innerHTML=imgHtml+'<div style="font-family:\'EB Garamond\',serif;font-size:18px;color:var(--txt1);margin-bottom:4px">'+escHtml(res.title)+'</div><div style="font-size:11px;color:var(--txt4);margin-bottom:12px">'+res.date+'</div>'+topBar+'<div class="seclabel">'+(isDoc?'Document Content':'Extracted Text')+'</div>'+ob;
  ov.classList.add('on');
}
/**
 * Opens the rename overlay pre-filled with the current resource title.
 * @param {string} id - Resource id to rename.
 */
function resEditTitle(id){if(!cur||!cur.resources)return;var res=cur.resources.find(function(r){return r.id===id;});if(!res)return;_renameResId=id;document.getElementById('rename-res-input').value=res.title;document.getElementById('rename-res-overlay').classList.add('on');setTimeout(function(){var inp=document.getElementById('rename-res-input');if(inp){inp.focus();inp.select();}},200);}
/**
 * Confirms renaming the pending resource (stored in _renameResId) with the input value.
 * Saves the study and re-renders resources after the rename.
 */
function confirmRenameRes(){if(!_renameResId||!cur||!cur.resources)return;var res=cur.resources.find(function(r){return r.id===_renameResId;});if(res){var t=document.getElementById('rename-res-input').value.trim();if(t){res.title=t;saveStudy();renderResources();resRefreshOpenView(res.id);}}  _renameResId=null;closeOverlay('rename-res-overlay');}
/**
 * Renders the full resources panel: all image and document resources attached to the current study.
 * Shows an empty state with action buttons if no resources exist.
 */
function renderResources(){
  var list=document.getElementById('res-list'),status=document.getElementById('res-status');
  if(!list)return;
  if(!cur||!cur.resources||!cur.resources.length){list.innerHTML='<p style="font-size:12px;color:var(--txt4);font-style:italic">No resources yet. Add photos or documents in the Study Notes tab.</p>';if(status)status.textContent='';renderFieldTiles();return;}
  if(status)status.textContent=cur.resources.length+' resource'+(cur.resources.length!==1?'s':'');
  list.innerHTML='<div class="res-tile-grid">'+cur.resources.map(function(r){
    var badge=r.ocrStatus==='done'&&r.ocrText?'<div class="res-tile-badge" title="Text ready"></div>':'';
    if(r.type==='doc'){
      return '<div class="res-tile" onclick="resViewFull(\''+r.id+'\')" style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:8px 4px;min-height:80px;">'+
        '<svg viewBox="0 0 24 24" fill="none" stroke="var(--gold)" stroke-width="1.5" width="24" height="24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>'+
        badge+
        '<div class="res-tile-label" style="text-align:center;margin-top:4px">'+escHtml(r.title)+'</div>'+
      '</div>';
    }
    return '<div class="res-tile" onclick="resViewFull(\''+r.id+'\')">'+
      '<img src="'+r.dataUrl+'" alt="'+escHtml(r.title)+'">'+
      badge+
      '<div class="res-tile-label">'+escHtml(r.title)+'</div>'+
    '</div>';
  }).join('')+'</div>';
  renderFieldTiles();
}
/**
 * Renders the action tile grid in the Field Notes panel (Lexicon, Resources, Snapshot, etc.).
 */
function renderFieldTiles(){
  var el=document.getElementById('field-res-tiles');if(!el)return;
  if(!cur||!cur.resources||!cur.resources.length){el.innerHTML='<p style="font-size:12px;color:var(--txt4);font-style:italic">No resources yet.</p>';return;}
  el.innerHTML='<div class="res-tile-grid">'+cur.resources.map(function(r){
    var badge=r.ocrStatus==='done'&&r.ocrText?'<div class="res-tile-badge" title="Text ready"></div>':'';
    if(r.type==='doc'){
      return '<div class="res-tile" onclick="resViewFull(\''+r.id+'\')" style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:8px 4px;min-height:80px;">'+
        '<svg viewBox="0 0 24 24" fill="none" stroke="var(--gold)" stroke-width="1.5" width="24" height="24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>'+
        badge+
        '<div class="res-tile-label" style="text-align:center;margin-top:4px">'+escHtml(r.title)+'</div>'+
      '</div>';
    }
    return '<div class="res-tile" onclick="resViewFull(\''+r.id+'\')">'+
      '<img src="'+r.dataUrl+'" alt="'+escHtml(r.title)+'">'+
      badge+
      '<div class="res-tile-label">'+escHtml(r.title)+'</div>'+
    '</div>';
  }).join('')+'</div>';
}
/**
 * Inserts a resource's OCR text into the Field Notes Quill editor at the cursor position.
 * @param {string} id - Resource id whose ocrText to insert.
 */
function resInsertText(id){
  var res=cur&&cur.resources&&cur.resources.find(function(r){return r.id===id;});
  if(!res||!res.ocrText){toast('No extracted text to insert');return;}
  var fn=window._qFN;
  if(!fn){toast('Switch to the Study Notes tab to insert text');return;}
  var idx=fn.getLength();
  fn.insertText(idx>1?idx-1:0,'\n['+res.title+']\n'+res.ocrText);
  if(cur)cur.fieldNotes=fn.root.innerHTML;
  _updateWordCount();
  toast('Text inserted into notes');
}


// ════════════════════════════════════════════════════════

// ════════════════════════════════════════════════════════
// SECTION 12b — BIBLE TOOLS (v4.40.0 — spec-bible-tools-v1.md, Release 1; v4.42.0 Release 2; v4.43.0 Release 3)
// Cross-References list + Translation Comparison (one verse, one row per loaded translation) + Interlinear (one verse, one row per original-language word). Read-only lookups from data/crossrefs/<book#>.json
// (OpenBible.info, via jsDelivr) and data/macula + data/strongs (Interlinear). NO AI call anywhere in this feature.
// Nothing is stored except ONE optional field, sett.cmpOrder (v4.42.0: the user's Translation
// Comparison row order, inside the existing settings object). No new localStorage key, no
// ar.deep, no sync/backup change. Everything else here is in-memory only.
// ════════════════════════════════════════════════════════
var _btCtx=null;    // open-sheet state: {ref,trans,sec,verses,tool('xref'|'cmp'|'ilx'|null),open,focus,state,cmpSel,cmpEdit,ilRows}
var _btText={};     // 'trans|citation' -> Promise<html> (verse text cache)
var _btChap={};     // 'code|book|chapter' -> Promise<[{verse,text}]> (Bolls chapter cache)
var _btApiStamps=[]; // bible-api.com request timestamps (sliding window; it allows ~15 calls / 30s)
var _BT_TRANS=['esv','kjv','asv','web','ylt','darby','nkjv','net','amp','csb','nlt','msg','nasb','niv']; // default comparison order (matches the #f-trans list)
var _BT_LABEL={darby:'Darby'};

/** Resolves a book name (any spacing/case) to its 1-66 number, or 0. */
function _btBookNum(name){return BOLLS_BOOKS[String(name).replace(/\s+/g,'').toLowerCase()]||0;}

/**
 * Parses a crossref citation: "Book C:V", "Book C:V-V2" or "Book C:V-C2:V2".
 * @returns {{book:number,c1:number,v1:number,c2:number,v2:number}|null}
 */
function _btParseCitation(cit){
  var m=String(cit).trim().match(/^(.+?)\s+(\d+):(\d+)(?:\s*-\s*(?:(\d+):)?(\d+))?$/);
  if(!m)return null;
  var b=_btBookNum(m[1]);if(!b)return null;
  var c1=+m[2],v1=+m[3];
  return {book:b,c1:c1,v1:v1,c2:m[4]?+m[4]:c1,v2:m[5]?+m[5]:v1};
}

/**
 * Parses the section being viewed ("John 3", "Romans 8:1-4", "John 3:16-4:2", "Romans 8-9")
 * into a book number plus [chapter,verse] start/end bounds. Returns null for anything
 * outside a single book (e.g. cross-book Read ranges).
 * @returns {{book:number,s:number[],e:number[]}|null}
 */
function _btParseSection(ref){
  var p=parseRef(ref||'');if(!p)return null;
  var rest=String(ref).trim().replace(/^\d?\s*[a-zA-Z]+(?:\s+[a-zA-Z]+)*\s+/,'');
  var m=rest.match(/^(\d+)(?::(\d+))?(?:\s*[-–]\s*(?:(\d+):)?(\d+))?$/);
  if(!m)return null;
  var c1=+m[1],v1=m[2]?+m[2]:null,c2=m[3]?+m[3]:null,n2=m[4]?+m[4]:null,s,e;
  if(v1===null){s=[c1,1];e=(n2!==null)?[n2,9999]:[c1,9999];}
  else{s=[c1,v1];e=(n2===null)?[c1,v1]:(c2!==null?[c2,n2]:[c1,n2]);}
  return {book:p.book,s:s,e:e};
}
/** True when chapter `c`, verse `v` falls inside the section `sec` (start and end inclusive). */
function _btInSec(sec,c,v){
  return (c>sec.s[0]||(c===sec.s[0]&&v>=sec.s[1]))&&(c<sec.e[0]||(c===sec.e[0]&&v<=sec.e[1]));
}

/**
 * Opens the Bible Tools sheet for a section.
 * @param {string} ref - Section reference, e.g. "John 3" or "Romans 8:1-4".
 * @param {string} trans - Translation code for verse text (the caller's current one).
 * @param {string|null} focusKey - "chapter:verse" to preselect in Translation Comparison and Interlinear, or null. (v4.49.3: the sheet opens with every tool collapsed; it no longer auto-opens Cross-References.)
 * @param {{c:number,nums:number[]}|null} verseNums - Verse numbers actually displayed for a
 *   single chapter, so verses with no cross-references still get a (count 0) row.
 */
async function openBibleTools(ref,trans,focusKey,verseNums){
  var sec=_btParseSection(ref);
  if(!sec){toast('Bible Tools works within one book — pick a chapter or verse range');return;}
  // v4.67.1: the downloaded cross-reference pack lets Bible Tools open offline (versions you have not downloaded still need a connection)
  if(!online&&!(await offlineHasPack('crossrefs'))){toast('Bible Tools needs a connection');return;}
  _btCtx={ref:ref,trans:trans||'esv',sec:sec,verses:null,tool:null,open:{},focus:null,state:'loading',nums:verseNums||null,cmpSel:focusKey||null,cmpEdit:false};
  document.getElementById('bt-overlay').classList.add('on');
  _btRender();
  await _btLoad();
}
/** Loads the cross-references for the open Bible Tools passage: keeps the verses inside the section, sorts each verse's references strongest first, and sets the state to ready (or error). Ignores the result if the sheet was closed meanwhile. */
async function _btLoad(){
  var x=_btCtx;if(!x)return;
  x.state='loading';_btRender();
  try{
    var data=await getCrossrefsBook(x.sec.book);
    if(_btCtx!==x)return; // sheet was closed/reopened meanwhile
    var map={};
    Object.keys(data).forEach(function(k){
      var pr=k.split(':'),c=+pr[0],v=+pr[1];
      if(!_btInSec(x.sec,c,v))return;
      map[k]={c:c,v:v,refs:data[k].slice().sort(function(a,b){return b[1]-a[1];})};
    });
    if(x.nums){
      x.nums.nums.forEach(function(n){
        var k=x.nums.c+':'+n;
        if(!map[k]&&_btInSec(x.sec,x.nums.c,n))map[k]={c:x.nums.c,v:n,refs:[]};
      });
    }
    x.verses=Object.keys(map).map(function(k){return map[k];}).sort(function(a,b){return a.c-b.c||a.v-b.v;});
    x.state='ready';
  }catch(e){
    logError('Bible Tools Cross-References',e);
    if(_btCtx!==x)return;
    x.state='error';
  }
  _btRender();
  if(x.state==='ready'&&x.focus){
    var k=x.focus;x.focus=null;
    var vd=x.verses.filter(function(d){return d.c+':'+d.v===k;})[0];
    if(vd&&vd.refs.length){
      btToggleVerse(k);
      var el=document.getElementById('bt-v-'+vd.c+'-'+vd.v);
      if(el)el.scrollIntoView({block:'start'});
    }
  }
}

/** Renders the whole sheet body (open, tool toggle, retry). Verse toggles re-render one verse only. */
function _btRender(){
  var el=document.getElementById('bt-body');var x=_btCtx;if(!el||!x)return;
  var h='<div class="bt-sub">'+escHtml(x.ref)+' · '+escHtml(String(x.trans).toUpperCase())+'</div>';
  var withRefs=x.verses?x.verses.filter(function(d){return d.refs.length;}).length:0;
  h+='<button class="bt-tool" onclick="btToggleTool(\'xref\')"><span>Cross-References</span><span class="bt-meta">'+(x.state==='ready'?withRefs+' verse'+(withRefs===1?'':'s'):'')+'</span><span class="bt-chev">'+(x.tool==='xref'?'▾':'▸')+'</span></button>';
  if(x.tool==='xref'){
    h+='<div class="bt-list">';
    if(x.state==='loading')h+='<div class="bt-note"><div class="spin"></div>Loading cross-references…</div>';
    else if(x.state==='error')h+='<div class="bt-note">Could not load cross-references. Check your connection.<button class="btn btn-sm btn-ghost" style="margin-left:8px" onclick="btRetry()">Try again</button></div>';
    else if(!x.verses.length)h+='<div class="bt-note">No cross-references found for this passage.</div>';
    else h+=x.verses.map(function(d){return '<div class="bt-verse" id="bt-v-'+d.c+'-'+d.v+'">'+_btVerseHTML(d)+'</div>';}).join('');
    h+='</div>';
  }
  h+='<button class="bt-tool" style="margin-top:8px" onclick="btToggleTool(\'cmp\')"><span>Translation Comparison</span><span class="bt-meta">'+_BT_TRANS.length+' translations</span><span class="bt-chev">'+(x.tool==='cmp'?'▾':'▸')+'</span></button>';
  if(x.tool==='cmp')h+=_btCmpHTML();
  h+='<button class="bt-tool" style="margin-top:8px" onclick="btToggleTool(\'ilx\')"><span>Interlinear</span><span class="bt-meta">'+(x.sec.book<=39?'Hebrew':'Greek')+' word by word</span><span class="bt-chev">'+(x.tool==='ilx'?'▾':'▸')+'</span></button>';
  if(x.tool==='ilx')h+=_btIlxHTML();
  el.innerHTML=h;
  if(x.tool==='xref'&&x.state==='ready')x.verses.forEach(function(d){if(x.open[d.c+':'+d.v])_btHydrate(d);});
  if(x.tool==='cmp')_btCmpHydrate();
  if(x.tool==='ilx')_btIlxHydrate();
}
/** Builds the HTML for one verse in the cross-reference list: a header button, and its references when it is open. */
function _btVerseHTML(d){
  var x=_btCtx,k=d.c+':'+d.v,multi=x.sec.s[0]!==x.sec.e[0];
  var isOpen=!!x.open[k]&&d.refs.length>0;
  var h='<button class="bt-vhead" '+(d.refs.length?'':'disabled ')+'onclick="btToggleVerse(\''+k+'\')"><span>'+(multi?d.c+':':'')+'Verse '+d.v+'</span><span class="bt-count">'+d.refs.length+' ref'+(d.refs.length===1?'':'s')+'</span><span class="bt-chev">'+(d.refs.length?(isOpen?'▾':'▸'):'')+'</span></button>';
  if(!isOpen)return h;
  h+='<div class="bt-refs">'+d.refs.map(function(r,i){
    var pc=_btParseCitation(r[0]);
    var tag=pc?(pc.book<=39?'OT':'NT'):'';
    return '<div class="bt-ref"><div><span class="bt-cit">'+escHtml(r[0])+'</span>'+(tag?'<span class="bt-tag">'+tag+'</span>':'')+'</div><div class="bt-text" id="bt-t-'+d.c+'-'+d.v+'-'+i+'">Loading…</div></div>';
  }).join('');
  return h+'</div>';
}
/** Loads verse text for every visible reference of one verse (in parallel; cached per translation). */
function _btHydrate(d){
  var x=_btCtx;if(!x)return;
  d.refs.forEach(function(r,i){
    _btLoadText(r[0]).then(function(html){
      var el=document.getElementById('bt-t-'+d.c+'-'+d.v+'-'+i);if(el&&_btCtx===x)el.innerHTML=html;
    }).catch(function(e){
      logError('Bible Tools verse text',e);
      var el=document.getElementById('bt-t-'+d.c+'-'+d.v+'-'+i);
      if(el&&_btCtx===x)el.innerHTML='<span style="color:var(--txt4);font-style:italic">Text unavailable — collapse and reopen this verse to retry.</span>';
    });
  });
}
/** Loads the cached, formatted verse text for a citation in the translation currently selected. */
function _btLoadText(cit){return _btLoadTextFor(cit,_btCtx.trans);}
/** Cached, formatted verse text for one citation in one translation. `alive` (optional) lets a queued request bail out once the row it was for is gone. */
function _btLoadTextFor(cit,t,alive){
  var key=t+'|'+cit;
  if(!_btText[key]){
    _btText[key]=_btFetchText(cit,t,alive).then(_btFormat).catch(function(e){delete _btText[key];throw e;});
  }
  return _btText[key];
}
/** Waits for a free bible-api.com slot (max 12 calls per rolling 31s — the service allows ~15 per 30s). */
async function _btApiSlot(){
  for(;;){
    var now=Date.now();
    _btApiStamps=_btApiStamps.filter(function(s){return now-s<31000;});
    if(_btApiStamps.length<12){_btApiStamps.push(now);return;}
    await new Promise(function(r){setTimeout(r,_btApiStamps[0]+31000-now+50);});
  }
}
/** Returns verse chunks [{label,text}] for one citation in the given translation. */
async function _btFetchText(cit,trans,alive){
  var code=BOLLS_TRANS[trans],pc=_btParseCitation(cit);
  if(trans!=='esv'&&code&&pc){
    // Bolls: one cached chapter fetch per chapter, sliced locally. Also covers cross-chapter
    // ranges (parseRef can't parse "1:5-2:3") without touching the shared fetch path.
    var out=[];
    for(var c=pc.c1;c<=pc.c2;c++){
      var vs=await _btBollsChapter(code,pc.book,c);
      var lo=(c===pc.c1)?pc.v1:1,hi=(c===pc.c2)?pc.v2:9999;
      vs.forEach(function(v){if(v.verse>=lo&&v.verse<=hi)out.push({label:(pc.c1!==pc.c2?c+':':'')+v.verse,text:v.text});});
    }
    if(!out.length)throw new Error('No text for '+cit);
    return out;
  }
  if(trans!=='esv'){
    await _btApiSlot();
    if(alive&&!alive())throw new Error('stale');
  }
  var raw=trans==='esv'?await getESV(cit):await getBibleAPI(cit,trans);
  if(!raw)throw new Error('Empty response for '+cit);
  var chunks=parseVerseChunks(raw);
  if(!chunks.length)return [{label:'',text:String(raw).trim()}];
  return chunks.map(function(ch){return {label:ch.num,text:ch.text};});
}
/** Spaces Bolls requests ~300ms apart and retries HTTP 429 (it throttles bursts of 8 chapters at once). */
var _btBollsNext=0;
/** Returns a promise that resolves after `ms` milliseconds. */
function _btWait(ms){return new Promise(function(r){setTimeout(r,ms);});}
/** Fetches a Bolls URL as JSON, spacing requests about 0.3 seconds apart and retrying when asked to slow down. */
async function _btBollsGet(url){
  for(var i=0;;i++){
    var now=Date.now(),at=Math.max(now,_btBollsNext);_btBollsNext=at+300;
    if(at>now)await _btWait(at-now);
    var r=await fetch(url);
    if(r.status===429&&i<3){await _btWait(1200*(i+1));continue;}
    if(!r.ok)throw new Error('Bolls '+r.status);
    return r.json();
  }
}
/** Fetches (once, then caches) one chapter from Bolls for a translation code and book, with verse markup removed. */
function _btBollsChapter(code,book,c){
  var k=code+'|'+book+'|'+c;
  if(!_btChap[k]){
    _btChap[k]=_btBollsGet('https://bolls.life/get-text/'+code+'/'+book+'/'+c+'/')
      .then(function(vs){return vs.map(function(v){return {verse:v.verse,text:String(v.text).replace(/<S>[^<]*<\/S>/gi,'').replace(/<sup[^>]*>.*?<\/sup>/gi,'').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim()};});})
      .catch(function(e){delete _btChap[k];throw e;});
  }
  return _btChap[k];
}
/** Formats verse text chunks as escaped HTML; a single chunk is plain text, several get small superscript labels. */
function _btFormat(chunks){
  if(chunks.length===1)return escHtml(chunks[0].text.replace(/\s+/g,' ').trim());
  return chunks.map(function(ch){return (ch.label?'<sup>'+escHtml(ch.label)+'</sup>':'')+escHtml(ch.text);}).join(' ');
}

/** Opens the chosen Bible Tools tool, or closes it if it is already open, then redraws. */
function btToggleTool(t){if(!_btCtx)return;_btCtx.tool=(_btCtx.tool===t)?null:t;_btRender();}
/** Retries loading the cross-references after a failure. */
function btRetry(){_btLoad();}
/** Opens or closes one verse's cross-references in the list (no-ops when the verse has none). */
function btToggleVerse(k){
  var x=_btCtx;if(!x||!x.verses)return;
  var d=x.verses.filter(function(v){return v.c+':'+v.v===k;})[0];if(!d||!d.refs.length)return;
  x.open[k]=!x.open[k];
  var el=document.getElementById('bt-v-'+d.c+'-'+d.v);if(!el)return;
  el.innerHTML=_btVerseHTML(d);
  if(x.open[k])_btHydrate(d);
}
// ── Translation Comparison (v4.42.0) ──────────────────────────────────────
/** Book name from a section reference ("1 John 3:1-5" -> "1 John"). */
function _btBookName(ref){return String(ref).trim().replace(/\s+\d+(?::.*)?(?:[-–].*)?$/,'');}
/** Verses the picker offers: the passage's verses plus any verse cross-refs know about, plus the current pick. */
function _btCmpVerses(){
  var x=_btCtx,m={};
  // Adds a chapter:verse pair to the set of verses to list (ignores zero or negative numbers).
  function add(c,v){if(c>0&&v>0)m[c+':'+v]={c:c,v:v};}
  if(x.nums)x.nums.nums.forEach(function(n){if(_btInSec(x.sec,x.nums.c,n))add(x.nums.c,n);});
  if(x.verses)x.verses.forEach(function(d){add(d.c,d.v);});
  if(x.sec.s[0]===x.sec.e[0]&&x.sec.e[1]!==9999&&x.sec.e[1]-x.sec.s[1]<200)for(var v=x.sec.s[1];v<=x.sec.e[1];v++)add(x.sec.s[0],v);
  if(x.cmpSel){var pr=x.cmpSel.split(':');add(+pr[0],+pr[1]);}
  var out=Object.keys(m).map(function(k){return m[k];}).sort(function(a,b){return a.c-b.c||a.v-b.v;});
  if(!x.cmpSel&&out.length)x.cmpSel=out[0].c+':'+out[0].v;
  return out;
}
/** Saved order (sett.cmpOrder) validated against the known list; anything missing is appended so no translation can vanish. */
function _btCmpOrder(){
  var saved=Array.isArray(sett.cmpOrder)?sett.cmpOrder:[],seen={},out=[];
  saved.concat(_BT_TRANS).forEach(function(t){if(_BT_TRANS.indexOf(t)>=0&&!seen[t]){seen[t]=1;out.push(t);}});
  return out;
}
/** Returns a translation's short display label, or its upper-cased code. */
function _btTLabel(t){return _BT_LABEL[t]||t.toUpperCase();}
/** Builds the translation-comparison view: a verse picker and one row per translation. */
function _btCmpHTML(){
  var x=_btCtx,vs=_btCmpVerses(),multi=x.sec.s[0]!==x.sec.e[0];
  var h='<div class="bt-list">';
  if(!vs.length)return h+'<div class="bt-note">No verses found for this passage.</div></div>';
  h+='<div class="bt-pickbar"><select class="bt-pick" onchange="btCmpPick(this.value)" aria-label="Verse to compare">'+vs.map(function(d){
    var k=d.c+':'+d.v;return '<option value="'+k+'"'+(k===x.cmpSel?' selected':'')+'>'+(multi?d.c+':':'')+'Verse '+d.v+'</option>';
  }).join('')+'</select><button class="btn btn-sm btn-ghost" onclick="btCmpEditToggle()">'+(x.cmpEdit?'Done':'Reorder')+'</button></div>';
  var order=_btCmpOrder();
  h+=order.map(function(t,i){
    var mv=x.cmpEdit?'<span class="bt-mv"><button class="bt-mvb" '+(i===0?'disabled ':'')+'onclick="btCmpMove(\''+t+'\',-1)" aria-label="Move up">▲</button><button class="bt-mvb" '+(i===order.length-1?'disabled ':'')+'onclick="btCmpMove(\''+t+'\',1)" aria-label="Move down">▼</button></span>':'';
    return '<div class="bt-cmp"><div class="bt-cmph"><span class="bt-cit">'+escHtml(_btTLabel(t))+'</span>'+(t===x.trans?'<span class="bt-tag">CURRENT</span>':'')+mv+'</div><div class="bt-text" id="bt-c-'+t+'">Loading…</div></div>';
  }).join('');
  return h+'</div>';
}
/** Returns the selected verse as a citation such as Genesis 1:1, or an empty string. */
function _btCmpCit(){
  var x=_btCtx;if(!x||!x.cmpSel)return '';
  var pr=x.cmpSel.split(':');return _btBookName(x.ref)+' '+pr[0]+':'+pr[1];
}
/** Starts loading the verse text for every translation row in the comparison. */
function _btCmpHydrate(){
  var x=_btCtx;if(!x||!x.cmpSel)return;
  var cit=_btCmpCit(),sel=x.cmpSel;
  _btCmpOrder().forEach(function(t){_btCmpLoadRow(t,cit,sel);});
}
/** Loads one translation's text for the selected verse into its row, with a Retry on failure. For the Old Testament, YLT is read from a downloaded pack because the online source has only the New Testament. */
function _btCmpLoadRow(t,cit,sel,yltOk){
  var x=_btCtx,el=document.getElementById('bt-c-'+t);if(!x||!el)return;
  if(t==='ylt'&&x.sec.book<=39&&!yltOk){
    // v4.66.0: the online source only has the YLT New Testament; a downloaded YLT pack has the whole Bible
    el.textContent='Loading…';
    offlineHasPack('bible-ylt').then(function(has){
      if(_btCtx!==x||x.cmpSel!==sel||x.tool!=='cmp')return;
      if(has){_btCmpLoadRow(t,cit,sel,true);return;}
      var e=document.getElementById('bt-c-'+t);
      if(e)e.innerHTML='<span class="bt-na">Not available for the Old Testament in this source (YLT covers the New Testament only). Download the YLT in Settings &gt; Offline Downloads to read all of it.</span>';
    });
    return;
  }
  // v4.51.0 (finding U): the free source returns unrelated licensing text for the NIV, so show Not available instead.
  if(t==='niv'){el.innerHTML='<span class="bt-na">Not available in this source (the NIV text is licensed and cannot be shown here).</span>';return;}
  el.textContent='Loading…';
  // True while this comparison row is still the one the user is looking at (same sheet, verse and tool).
  var alive=function(){return _btCtx===x&&x.cmpSel===sel&&x.tool==='cmp';};
  _btLoadTextFor(cit,t,alive).then(function(html){
    var e=document.getElementById('bt-c-'+t);if(e&&alive())e.innerHTML=html;
  }).catch(function(err){
    if(err&&err.message==='stale'){if(alive())_btCmpLoadRow(t,cit,sel);return;}
    logError('Bible Tools Translation Comparison',err);
    var e=document.getElementById('bt-c-'+t);
    if(e&&alive())e.innerHTML='<span class="bt-na">Couldn\'t load this translation.</span> <button class="btn btn-sm btn-ghost" onclick="btCmpRetry(\''+t+'\')">Retry</button>';
  });
}
/** Retries one translation row in the comparison. */
function btCmpRetry(t){if(_btCtx&&_btCtx.cmpSel)_btCmpLoadRow(t,_btCmpCit(),_btCtx.cmpSel);}
/** Selects the verse to compare and redraws. */
function btCmpPick(k){if(!_btCtx)return;_btCtx.cmpSel=k;_btRender();}
/** Turns the comparison's reorder mode on or off and redraws. */
function btCmpEditToggle(){if(!_btCtx)return;_btCtx.cmpEdit=!_btCtx.cmpEdit;_btRender();}
/** Moves one translation up (-1) or down (+1) and saves the order in sett.cmpOrder (the only value Bible Tools stores). */
function btCmpMove(t,dir){
  if(!_btCtx)return;
  var o=_btCmpOrder(),i=o.indexOf(t),j=i+dir;
  if(i<0||j<0||j>=o.length)return;
  o[i]=o[j];o[j]=t;
  sett.cmpOrder=o;
  try{localStorage.setItem(SK_SETT,JSON.stringify(sett));}catch(e){logError('Bible Tools order save',e);}
  _btRender();
}
/**
 * Interlinear (v4.43.0, spec-bible-tools-v1.md Release 3): one verse, one row per original-language
 * word. NO AI call: words, lemma and parsing come from data/macula/<book#>.json, the dictionary
 * text from data/strongs/. It shares the verse picker (x.cmpSel) with Translation Comparison, so
 * picking a verse in either tool moves the other. Nothing is stored (no setting, no localStorage).
 * Each row: original word + gloss on line 1; dictionary form, transliteration, Strong's number and a
 * plain-English parsing chip on line 2. Tapping a row with a Strong's entry opens the same
 * dictionary card the Word Study facts panel uses (_dictCardBodyHtml). Words with no Strong's
 * number (mostly Hebrew prefix + pronoun forms) show but do not open.
 * Notes on the data: the transliteration is the dictionary form's (from Strong's), not the inflected
 * word's. The English column is the in-context gloss stored in the data files: MACULA Greek (NT) and MACULA Hebrew
 * (OT, added to data/macula/01-39.json in v4.52.0 by data/build-hebrew-gloss.py). A word with no gloss shows a dash;
 * there is no dictionary fallback. The raw parsing code is shown small beside the plain-English chip. OT word data follows the Hebrew verse numbering; v4.44.0 maps the
 * English verse the user picked to its Hebrew verse(s) with versemap.js (headings appear only where the numbering differs).
 */
function _btIlxHTML(){
  var x=_btCtx,vs=_btCmpVerses(),multi=x.sec.s[0]!==x.sec.e[0];
  var h='<div class="bt-list">';
  if(!vs.length)return h+'<div class="bt-note">No verses found for this passage.</div></div>';
  h+='<div class="bt-pickbar"><select class="bt-pick" onchange="btCmpPick(this.value)" aria-label="Verse for Interlinear">'+vs.map(function(d){
    var k=d.c+':'+d.v;return '<option value="'+k+'"'+(k===x.cmpSel?' selected':'')+'>'+(multi?d.c+':':'')+'Verse '+d.v+'</option>';
  }).join('')+'</select></div>';
  h+='<div id="bt-il-rows"><div class="bt-note"><div class="spin"></div>Loading words…</div></div></div>';
  return h;
}
/** Loads the interlinear (original-language word by word) rows for the selected verse into the box, stopping if the user has moved on. */
async function _btIlxHydrate(){
  var x=_btCtx;if(!x||!x.cmpSel)return;
  var sel=x.cmpSel,book=x.sec.book,isOT=book<=39;
  // True while this interlinear load is still the one the user is looking at (same sheet, verse and tool).
  var alive=function(){return _btCtx===x&&x.cmpSel===sel&&x.tool==='ilx';};
  var box=document.getElementById('bt-il-rows');if(!box)return;
  try{
    var data=await getMaculaBook(book);
    var dict=await getStrongsDict(isOT?'hebrew':'greek');
    if(!alive())return;
    // OT: the picker holds English verse numbers, but data/macula follows the Hebrew text, so translate through the
    // verse map (Psalm titles, Joel 2-3, Malachi 3-4, ...). Verses that need it get a heading per Hebrew verse.
    var sp=sel.split(':'),groups;
    if(isOT){
      var hv=hebrewVerses(book,+sp[0],+sp[1]);
      groups=hv.verses.map(function(m){
        var head=null;
        if(hv.differs)head='Hebrew '+m.c+':'+m.v+(m.title?' · Psalm title':'')+(m.partial?' · shared with a neighbouring English verse':'');
        return {words:data[m.c+':'+m.v]||[],head:head};
      });
    }else groups=[{words:data[sel]||[],head:null}];
    var rows=[];
    groups.forEach(function(g){
      g.words.forEach(function(w,wi){
        var def=w.strongs?dict[w.strongs]:null;
        rows.push({
          head:wi===0?g.head:null,
          word:w.word,
          lemma:isOT?(def&&def.lemma)||'':(w.lemma||''),
          translit:(def&&def.translit)||'',
          strongs:w.strongs||'',
          chip:decodeMorph(w.morph,isOT).chip,
          raw:w.morph||'',
          // v4.52.0 (fix-plan 3c): the in-context English from the data files only (MACULA Greek / MACULA Hebrew).
          // No gloss, or MACULA's "-" for an untranslated word, stays empty and shows a dash. Never a dictionary guess.
          gloss:(function(g){g=String(g||'').trim();return g==='-'?'':g;})(w.gloss),
          rtl:isOT,
          card:def?{translit:def.translit||'',strongsDef:def.strongs_def||'',kjvDef:def.kjv_def||''}:null
        });
      });
    });
    if(!rows.length){box.innerHTML='<div class="bt-note">No original-language words found for this verse.</div>';return;}
    x.ilRows=rows;
    var note=(isOT&&groups.some(function(g){return g.head;}))?'<div class="bt-na" style="margin:2px 2px 8px">Hebrew and English Bibles number some verses differently. The headings show the Hebrew verse numbers for the words below.</div>':'';
    box.innerHTML=note+rows.map(_btIlxRowHTML).join('');
  }catch(e){
    logError('Bible Tools Interlinear',e);
    if(alive())box.innerHTML='<div class="bt-note">Could not load the words for this verse. Check your connection.<button class="btn btn-sm btn-ghost" style="margin-left:8px" onclick="btIlxRetry()">Try again</button></div>';
  }
}
/** Builds the HTML for one interlinear word row: lemma, transliteration and the other details, marked right-to-left for Hebrew. */
function _btIlxRowHTML(r,i){
  var dir=r.rtl?'rtl':'ltr',lang=r.rtl?'he':'grc';
  var meta=[];
  if(r.lemma)meta.push('<span dir="'+dir+'" lang="'+lang+'">'+escHtml(r.lemma)+'</span>');
  if(r.translit)meta.push(escHtml(r.translit));
  if(r.strongs)meta.push(escHtml(r.strongs));
  return (r.head?'<div class="bt-ilhd">'+escHtml(r.head)+'</div>':'')+'<div class="bt-ilr bt-c'+(i%6)+'"><button class="bt-ilb" '+(r.card?'':'disabled ')+'aria-expanded="false" onclick="btIlxToggle('+i+')">'
    +'<span class="bt-il1"><span class="bt-ilg">'+(r.gloss?escHtml(r.gloss):'<span class="bt-nog" title="The source gives no English for this word">\u2014</span>')+'</span><span class="bt-ilw'+(r.rtl?' bt-ilh':'')+'" dir="'+dir+'" lang="'+lang+'">'+escHtml(r.word)+'</span><span class="bt-chev">'+(r.card?'▸':'')+'</span></span>'
    +'<span class="bt-il2">'+(meta.length?'<span class="bt-ilm">'+meta.join(' · ')+'</span>':'')+'<span class="bt-chip" title="'+escHtml(r.raw)+'">'+escHtml(r.chip)+'</span>'+(r.raw?'<span class="bt-raw" title="Source parsing code">'+escHtml(r.raw)+'</span>':'')+'</span>'
    +'</button><div class="bt-ilcard" id="bt-ilc-'+i+'" hidden></div></div>';
}
/** Opens or closes the dictionary card under one Interlinear row (built the first time it opens). */
function btIlxToggle(i){
  var x=_btCtx;if(!x||!x.ilRows||!x.ilRows[i]||!x.ilRows[i].card)return;
  var c=document.getElementById('bt-ilc-'+i);if(!c)return;
  var b=c.previousElementSibling;
  if(c.hidden){
    if(!c.firstChild)c.innerHTML=_dictCardBodyHtml(x.ilRows[i].card);
    c.hidden=false;
  }else{c.hidden=true;}
  if(b){
    b.setAttribute('aria-expanded',String(!c.hidden));
    var ch=b.querySelector('.bt-chev');if(ch)ch.textContent=c.hidden?'▸':'▾';
  }
}
/** Retries loading the interlinear rows. */
function btIlxRetry(){if(_btCtx)_btIlxHydrate();}
/** Study-screen entry point: the active reference's passage, in the translation currently selected there. */
function openBibleToolsFromStudy(){
  var ar=activeRef();
  if(!ar||!ar.reference){toast('Load a passage first');return;}
  var sec=_btParseSection(ar.reference),nums=null;
  if(sec&&sec.s[0]===sec.e[0]&&ar.scriptureText){
    nums={c:sec.s[0],nums:parseVerseChunks(ar.scriptureText).map(function(ch){return +ch.num;})};
  }
  var te=document.getElementById('f-trans');
  openBibleTools(ar.reference,(te&&te.value)||ar.translation||sett.defaultTrans||'esv',null,nums);
}

// ── Named exports ─────────────────────────────────────────────────────────
// State setters and all public functions
export {
  wordCountParse, wordCountScope, wordCountSenses, wordCountFor, openLexiconForCount,
  // S11 — Bible API
  fetchScr, getESV, getApiBible, getBollsBible, getBibleAPI, renderScrText, fetchGroundData,
  getScrVerseChunks, getScrStartIdx, scrSelectVerse, scrVerseTap, scrDeselectVerse, highlightScrVerse, clearScrFocus, scrSkipVerse,
  copyScrip, openPasteModal, confirmPaste, openScrErrorModal, renderTransSpectrum, openTransDetail,
  // S12b — Bible Tools (v4.40.0; Translation Comparison v4.42.0; Interlinear v4.43.0)
  openBibleTools, openBibleToolsFromStudy, btToggleTool, btToggleVerse, btRetry,
  btCmpPick, btCmpEditToggle, btCmpMove, btCmpRetry, btIlxToggle, btIlxRetry,
  // S12 — Study Tools Panel
  populateDeep, toggleFnotes, toggleDeepScripture, toggleOutline,
  openResourcesModal, closeResPopout, showResScripture, showResMethod,
  toggleResSection, setScope, getBookFromRef, updateToolDots,
  buildPrompt, geminiErrMsg, groqErrMsg, runTool,
  // S13 — Study Snapshot + AI Panel
  snapshotIntent, runSnapshot, cancelSnapshot, showAIPanel, renderAITabs,
  switchAITab, renderAIPanelContent, closeAIPanel,
  // S14-partial — Expand / Copy / Share
  updateExpandBtn, expandCurrentTool, updateContinueBtn, continueCurrentTool, copyAIResult, shareAIResult,
  // S15 — Lexicon & Word List
  libTab, switchLibTab, saveScrVerseToMemory, renderWordList, wlView, wlRemove,
  renderStudyWords, swView, swRemove,
  showWordDetail, showWordDetailCur, _showWordOverlay,
  openLexSaveSheet, toggleLexCb, saveLexWord,
  removeWordGlobal, removeWordStudy,
  openLexiconModal, openLexiconModalFor, closeLexiconModal,
  runLexiconLookup, renderLexiconEntry, pickWordSense, lexOccPage, lexOccGo, lexOccRetry, lexOccBook,
  // S16 — Resources & OCR
  resCapture, resAddDocPrompt, openAddResModal, resHandleDoc, resAddDocResource,
  resHandleFile, resCompressImage, resAddResource, resRunOCR,
  resDeleteResource, resRetryOCR, resToggleText, resViewFull,
  resEditTitle, confirmRenameRes, renderResources, renderFieldTiles, resInsertText,
  buildWordStudyExportRows
};