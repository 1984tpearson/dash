// ============================================================
// fullscreen.js — "Full screen" for every DASH page (Dec 2026)
//
// Tim: "make it so all of dash but especially the sim monitor is full screen
// or as close to possible as it can be. Or an option to make it full screen
// if the browser doesn't let it do that automatically."
//
// Browsers only let a page go full screen from a tap, so this gives:
//   * a full screen button: put <span data-dash-fs-slot></span> in a topbar
//     and the button is drawn there; or load this script with data-float on
//     its <script> tag for a small bottom-right corner button on pages with no topbar.
//     nav.js loads this file itself and adds a "Full screen" sidebar item.
//   * auto-resume: once someone turns full screen on, it stays their choice.
//     Moving to another page drops full screen (browser rule), so the next
//     tap anywhere on the new page puts it straight back. Leaving full screen
//     on purpose (the button, Esc, the Android back gesture) turns it off.
//   * iframes (sim_selftest / sim_combo panes) never draw a button; a tap
//     inside them still resumes full screen on the top page (same origin,
//     and a tap in a frame counts as a tap for its parent too).
//   * installed app: manifest.webmanifest asks for display "fullscreen", so
//     "Add to Home screen" / Install on Android opens DASH with no browser
//     bars at all. In that mode the buttons hide themselves.
//   * iPhone Safari has no full screen for web pages (iPad Safari does). The
//     button there explains Share > Add to Home Screen instead.
// ============================================================
(function () {
  'use strict';
  if (window.DashFullscreen) return;

  var KEY = 'dash_fullscreen';
  var inFrame = false;
  try { inFrame = window.self !== window.top; } catch (e) { inFrame = true; }

  function topFs() {
    try { return window.top.DashFullscreen || null; } catch (e) { return null; }
  }

  // In a frame: only pass taps up to the top page, nothing else.
  if (inFrame) {
    window.DashFullscreen = { frame: true };
    document.addEventListener('click', function () {
      var t = topFs();
      if (t && t.resumeIfWanted) t.resumeIfWanted();
    }, true);
    return;
  }

  var root = document.documentElement;
  var leaving = false;
  var armed = false;

  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function supported() {
    return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled ||
      root.requestFullscreen || root.webkitRequestFullscreen);
  }
  function asApp() {
    try { return window.matchMedia('(display-mode: fullscreen)').matches; } catch (e) { return false; }
  }
  function isOn() { return !!fsElement() || asApp(); }

  function getPref() { try { return localStorage.getItem(KEY) === 'on'; } catch (e) { return false; } }
  function setPref(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) {} }

  function enter() {
    var p = null;
    try {
      if (root.requestFullscreen) p = root.requestFullscreen({ navigationUI: 'hide' });
      else if (root.webkitRequestFullscreen) p = root.webkitRequestFullscreen();
    } catch (e) {}
    if (p && p.catch) p.catch(function () {});
  }
  function exit() {
    try {
      if (document.exitFullscreen) { var p = document.exitFullscreen(); if (p && p.catch) p.catch(function () {}); }
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (e) {}
  }

  function toast(msg) {
    var old = document.getElementById('dash-fs-toast');
    if (old) old.remove();
    var t = document.createElement('div');
    t.id = 'dash-fs-toast';
    t.textContent = msg;
    t.onclick = function () { t.remove(); };
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.remove(); }, 9000);
  }

  function toggle() {
    if (asApp()) return;
    if (!supported()) {
      toast('This browser won\u2019t let a web page go full screen. On iPhone, tap Share, then Add to Home Screen, and open DASH from that icon to hide the browser bars.');
      return;
    }
    if (fsElement()) { setPref(false); exit(); }
    else { setPref(true); enter(); }
  }

  // Called on the first tap after a page load while full screen is wanted.
  function resumeIfWanted() {
    if (!armed) return;
    armed = false;
    if (!fsElement() && getPref() && supported() && !asApp()) enter();
  }
  function arm() { armed = getPref() && supported() && !asApp() && !fsElement(); }

  var ICON_ON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  var ICON_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';

  function refresh() {
    var on = isOn();
    root.classList.toggle('dash-fs-on', on);
    root.classList.toggle('dash-fs-app', asApp());
    var btns = document.querySelectorAll('.dash-fs-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].innerHTML = on ? ICON_OFF : ICON_ON;
      btns[i].title = on ? 'Exit full screen' : 'Full screen';
      btns[i].setAttribute('aria-label', btns[i].title);
    }
    var labels = document.querySelectorAll('[data-dash-fs-text]');
    for (var j = 0; j < labels.length; j++) labels[j].textContent = on ? 'Exit full screen' : 'Full screen';
  }

  function makeBtn(extraClass) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'dash-fs-btn' + (extraClass ? ' ' + extraClass : '');
    b.addEventListener('click', function (e) { e.stopPropagation(); toggle(); });
    return b;
  }

  function addStyles() {
    if (document.getElementById('dash-fs-style')) return;
    var s = document.createElement('style');
    s.id = 'dash-fs-style';
    s.textContent =
      '.dash-fs-btn{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;flex-shrink:0;' +
        'border-radius:6px;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.14);color:#fff;cursor:pointer;line-height:0;}' +
      '.dash-fs-btn:hover{background:rgba(255,255,255,.26);}' +
      '.dash-fs-btn.dash-fs-float{position:fixed;right:calc(10px + env(safe-area-inset-right,0px));bottom:calc(10px + env(safe-area-inset-bottom,0px));' +
        'z-index:9990;width:38px;height:38px;border-radius:50%;background:rgba(0,0,0,.45);border-color:rgba(255,255,255,.25);opacity:.7;}' +
      '.dash-fs-btn.dash-fs-float:hover{opacity:1;}' +
      'html.dash-fs-app .dash-fs-btn,html.dash-fs-app [data-dash-fs-hide-in-app]{display:none !important;}' +
      '#dash-fs-toast{position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:10000;' +
        'max-width:min(420px,calc(100vw - 32px));background:#1E3555;color:#fff;font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;' +
        'padding:12px 16px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.35);cursor:pointer;}';
    (document.head || root).appendChild(s);
  }

  function drawButtons() {
    addStyles();
    var slots = document.querySelectorAll('[data-dash-fs-slot]');
    for (var i = 0; i < slots.length; i++) {
      if (!slots[i].querySelector('.dash-fs-btn')) slots[i].appendChild(makeBtn());
    }
    var me = document.querySelector('script[src*="fullscreen.js"][data-float]');
    if (me && !slots.length && !document.querySelector('.dash-fs-float')) {
      document.body.appendChild(makeBtn('dash-fs-float'));
    }
    refresh();
  }

  function onChange() {
    if (leaving) return;
    // Any exit that isn't a page change is the person choosing to leave
    // full screen (button, Esc, back gesture), so stop resuming it.
    setPref(!!fsElement());
    refresh();
  }

  document.addEventListener('fullscreenchange', onChange);
  document.addEventListener('webkitfullscreenchange', onChange);
  window.addEventListener('pagehide', function () { leaving = true; });
  window.addEventListener('pageshow', function () { leaving = false; arm(); refresh(); });
  // Capture phase so it runs even when a page handler stops the click.
  document.addEventListener('click', resumeIfWanted, true);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') resumeIfWanted();
  }, true);
  try {
    window.matchMedia('(display-mode: fullscreen)').addEventListener('change', refresh);
  } catch (e) {}

  window.DashFullscreen = {
    toggle: toggle,
    isOn: isOn,
    supported: supported,
    resumeIfWanted: resumeIfWanted,
    refresh: drawButtons
  };

  arm();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', drawButtons);
  else drawButtons();
})();
