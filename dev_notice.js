// ============================================================
// dev_notice.js — TEMPORARY "in development" notice for every page.
//
// Shows two things on every dash page that includes this file:
//   1. A small fixed badge (bottom-left) that is always visible.
//      It has pointer-events:none, so it never blocks a tap on
//      whatever sits underneath it.
//   2. A notice that must be acknowledged ("I understand") the first
//      time dash is opened in a browser. The acknowledgement is kept
//      in localStorage under ACK_KEY; bump NOTICE_VERSION to make
//      every browser see it again (e.g. after rewording).
// Printed output (verbal scenario summary, sim debrief, any page)
// gets the notice as a line at the top, via CSS only, so it survives
// those sheets being rebuilt with innerHTML.
//
// Pages embedded inside another dash page (sim_combo.html's two
// iframes) skip it, because the outer page already shows it.
//
// TO REMOVE when dash is ready: delete this file and the one
// <script src="dev_notice.js"></script> line in each page's <head>
// (grep for dev_notice.js). Or set ENABLED = false below to switch
// it off everywhere at once without touching the pages.
// ============================================================
(function () {
  'use strict';

  var ENABLED = true;
  var NOTICE_VERSION = '1';
  var ACK_KEY = 'dash_dev_notice_ack';

  var BADGE_TEXT = 'In development · Testing only · Not for public, education or clinical use';
  var PRINT_TEXT = 'DASH is a tool in development, for testing only. Not for public use, not for education or training purposes, and not clinical guidance.';
  var TITLE = 'DASH is in development';
  var PARAGRAPHS = [
    'DASH is an unfinished tool that is still being built and tested by its developer. It is not released and is <strong>not for public use</strong>.',
    'It is <strong>not for education, training or assessment purposes</strong>. Do not use it to teach, learn or assess clinical practice.',
    'Nothing in DASH is clinical guidance. Scenarios, findings, observations, treatments and AI-generated content may be incomplete or wrong. Never rely on it for patient care.'
  ];
  var BUTTON_TEXT = 'I understand';

  if (!ENABLED) return;

  // Skip inside a same-origin frame: the outer dash page shows the notice.
  try {
    if (window.top !== window.self && window.top.document) return;
  } catch (e) { /* cross-origin parent: show it here */ }

  function cssString(s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }

  var PRINT_RULE = 'content:' + cssString(PRINT_TEXT) + ';display:block;width:100%;flex-basis:100%;box-sizing:border-box;' +
    'margin:0 0 8px;padding:4px 8px;border:1px solid #000;font:700 10px/1.4 sans-serif;color:#000;background:#fff;';

  var css = [
    '#dash-dev-badge{position:fixed;left:8px;bottom:calc(8px + env(safe-area-inset-bottom,0px));z-index:2147483000;',
    'pointer-events:none;max-width:calc(100vw - 16px);box-sizing:border-box;padding:4px 9px;border-radius:999px;',
    'background:rgba(245,158,11,0.92);color:#1f1300;font:700 10.5px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;',
    'letter-spacing:.2px;box-shadow:0 2px 8px rgba(0,0,0,.25);white-space:normal;}',
    '#dash-dev-modal{position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;',
    'padding:16px;background:rgba(10,16,28,.72);font-family:system-ui,-apple-system,"Segoe UI",sans-serif;}',
    '#dash-dev-modal .ddn-card{background:#fff;color:#1e2a36;max-width:460px;width:100%;max-height:calc(100dvh - 32px);',
    'overflow-y:auto;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.4);}',
    '#dash-dev-modal .ddn-head{background:#f59e0b;color:#1f1300;padding:16px 20px;font-size:17px;font-weight:800;line-height:1.25;}',
    '#dash-dev-modal .ddn-body{padding:18px 20px 20px;}',
    '#dash-dev-modal p{margin:0 0 12px;font-size:14px;line-height:1.6;}',
    '#dash-dev-modal button{display:block;width:100%;margin-top:6px;min-height:48px;border:none;border-radius:10px;',
    'background:#1c3a6e;color:#fff;font-size:15px;font-weight:700;cursor:pointer;}',
    '@media print{',
    '#dash-dev-badge,#dash-dev-modal{display:none!important;}',
    // Two rules, not one selector list: a browser without :has() drops a
    // whole rule if any selector in it is invalid, and the sheet notices
    // must still print there.
    '#summary-inner::before,#debrief-inner::before{' + PRINT_RULE + '}',
    'body:not(:has(#summary-overlay.open)):not(:has(#debrief-overlay.open))::before{' + PRINT_RULE + '}',
    '}'
  ].join('');

  function acknowledged() {
    try { return localStorage.getItem(ACK_KEY) === NOTICE_VERSION; } catch (e) { return false; }
  }

  function mount() {
    if (document.getElementById('dash-dev-badge')) return;

    var style = document.createElement('style');
    style.id = 'dash-dev-notice-style';
    style.textContent = css;
    document.head.appendChild(style);

    var badge = document.createElement('div');
    badge.id = 'dash-dev-badge';
    badge.setAttribute('role', 'note');
    badge.textContent = BADGE_TEXT;
    document.body.appendChild(badge);

    if (acknowledged()) return;

    var modal = document.createElement('div');
    modal.id = 'dash-dev-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'dash-dev-modal-title');
    modal.innerHTML =
      '<div class="ddn-card">' +
        '<div class="ddn-head" id="dash-dev-modal-title">⚠️ ' + TITLE + '</div>' +
        '<div class="ddn-body">' +
          PARAGRAPHS.map(function (p) { return '<p>' + p + '</p>'; }).join('') +
          '<button type="button">' + BUTTON_TEXT + '</button>' +
        '</div>' +
      '</div>';
    modal.querySelector('button').addEventListener('click', function () {
      try { localStorage.setItem(ACK_KEY, NOTICE_VERSION); } catch (e) { /* private mode: shows again next load */ }
      modal.parentNode && modal.parentNode.removeChild(modal);
    });
    document.body.appendChild(modal);
    try { modal.querySelector('button').focus({ preventScroll: true }); } catch (e) {}
  }

  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
