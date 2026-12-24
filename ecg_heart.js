/**
 * ecg_heart.js — the ECG Lab's simulated heart as the site's ECG source.
 *
 * The Lab builds a 3D heart, runs the electrical activity through it and reads
 * the twelve leads off the body surface. This file turns that into something
 * the rest of the site can use: it records a short loop of a patient's own
 * trace, which a page can then draw over and over, and it can pack that loop
 * into a short string so one device can hand it to another.
 *
 * Nothing here shapes the trace. It only records what the heart produced,
 * stores it and hands it on.
 *
 *   ECGHeart.mapRhythm('Atrial Fibrillation', 126)
 *     -> { rhythm:'af', condition:'none', infarct:'none', stage:'acute', rate:126 }
 *   ECGHeart.request(spec, loop => ...)   // off the main thread where it can
 *   ECGHeart.pack(loop) / ECGHeart.unpack(str)
 *   ECGHeart.at(loop, sampleIndex, out)   // all twelve leads in mV
 */
(function (root) {
  'use strict';

  // The eight leads that have to be recorded. III, aVR, aVL and aVF are
  // arithmetic on I and II, and V1 to V6 already have Wilson's terminal
  // taken off, so recording more would only repeat what these say.
  var LEADS8 = ['I', 'II', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
  var LEADS12 = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

  // 250 samples a second is what a monitor shows; the printed 12-lead asks
  // for 500, which is the diagnostic standard.
  var HZ_SCREEN = 250, HZ_PRINT = 500;

  // the Lab's own controls for how a rhythm runs, passed through as given
  var CTRL_KEYS = ['rate', 'vtRate', 'svtRate', 'afRate', 'escape', 'ratio',
    'flutRatio', 'every', 'swing', 'pauseOdds', 'fault', 'vfCoarse', 'vfAtria'];

  // Rhythms with no cycle to cut on, so the loop has to be long enough that
  // the repeat is not obvious.
  var CHAOTIC = { af: 1, vf: 1, tdp: 1, pvt: 1, agonal: 1 };

  // ── what the site's words mean to the heart ────────────────────────────
  // Scenario text comes in as free prose, the same strings the old engine
  // matched. Each row is [pattern, rhythm, condition, infarct|stage, rate].
  // Order matters: the first row that matches wins, so anything that only
  // says what the underlying rhythm is sits at the bottom. "Sinus rhythm
  // with PVCs" has to reach the ectopic row, not stop at the plain sinus
  // one, and "supraventricular tachycardia" has to be read before
  // "ventricular tachycardia", which is written inside it.
  var MAP = [
    // what stops a heart, first
    ['ventricular fibrillation', 'vf',      'none',    '',                   0],
    ['\\bvf\\b',                 'vf',      'none',    '',                   0],
    ['asystole',                 'asys',    'none',    '',                   0],
    ['agonal',                   'agonal',  'none',    '',                  18],
    ['pulseless electrical',     'sbrady',  'none',    '',                  50],
    ['\\bpea\\b',                'sbrady',  'none',    '',                  50],
    // the fast ones above the ventricles, before the ventricular ones:
    // "supraventricular tachycardia" has "ventricular tachycardia" in it
    ['supraventricular',         'svt',     'none',    '',                 190],
    ['avnrt',                    'svt',     'none',    '',                 190],
    ['\\bsvt\\b',                'svt',     'none',    '',                 190],
    ['torsades',                 'tdp',     'longqt',  '',                 220],
    ['polymorphic',              'pvt',     'none',    '',                 220],
    ['ventricular tachycardia',  'vt',      'none',    '',                 175],
    ['\\bvt\\b',                 'vt',      'none',    '',                 175],
    // blocks, the narrower reading before the wider one
    ['complete heart block',     'chb',     'none',    '',                  38],
    ['3rd degree',               'chb',     'none',    '',                  38],
    ['third degree',             'chb',     'none',    '',                  38],
    ['\\bchb\\b',                'chb',     'none',    '',                  38],
    ['mobitz ii',                'mobitz2', 'none',    '',                  50],
    ['2:1',                      'avb2',    'none',    '',                  45],
    ['mobitz i\\b',                'wenck',   'none',    '',                  60],
    ['wenckebach',               'wenck',   'none',    '',                  60],
    ['2nd degree',               'wenck',   'none',    '',                  60],
    ['second degree',            'wenck',   'none',    '',                  60],
    ['first degree',             'avb1',    'none',    '',                  70],
    ['1st degree',               'avb1',    'none',    '',                  70],
    // extra beats, which a label usually hangs off a sinus rhythm
    ['bigeminy',                 'bigem',   'none',    '',                  70],
    ['trigeminy',                'trigem',  'none',    '',                  70],
    ['couplet',                  'couplet', 'none',    '',                  70],
    ['r on t',                   'ront',    'none',    '',                  70],
    ['\\bpvc',                     'pvc',     'none',    '',                  70],
    ['premature ventricular',    'pvc',     'none',    '',                  70],
    ['ectopic',                  'pvc',     'none',    '',                  70],
    // pacing
    ['\\bvvi',                     'vvi',     'none',    '',                  72],
    ['\\baai',                     'aai',     'none',    '',                  72],
    ['\\bddd',                     'ddd',     'none',    '',                  72],
    ['paced',                    'vvi',     'none',    '',                  72],
    // the rest of the rhythms
    ['atrial fibrillation',      'af',      'none',    '',                 110],
    ['atrial flutter',           'aflut',   'none',    '',                  75],
    ['junctional',               'junct',   'none',    '',                  50],
    ['idioventricular',          'aivr',    'none',    '',                  70],
    // what is wrong with the heart rather than how it is beating
    ['\\bwpw\\b',                'nsr',     'wpw',     '',                  72],
    ['wolff',                    'nsr',     'wpw',     '',                  72],
    ['hyperkalaemia',            'nsr',     'hyperk',  '',                  65],
    ['hyperkalemia',             'nsr',     'hyperk',  '',                  65],
    ['hypokalaemia',             'nsr',     'hypok',   '',                  72],
    ['hypokalemia',              'nsr',     'hypok',   '',                  72],
    ['prolonged qt',             'nsr',     'longqt',  '',                  65],
    ['long qt',                  'nsr',     'longqt',  '',                  65],
    ['pericarditis',             'nsr',     'peri',    '',                  90],
    ['\\bnstemi\\b',             'nsr',     'nstemi',  '',                  85],
    ['pulmonary embolism',       'stach',   'pe',      '',                 110],
    ['\\bpe\\b',                 'stach',   'pe',      '',                 110],
    ['brugada',                  'nsr',     'brugada', '',                  72],
    ['wellens',                  'nsr',     'wellens', '',                  72],
    ['tricyclic',                'stach',   'tca',     '',                 115],
    ['digoxin',                  'nsr',     'dig',     '',                  62],
    ['hypothermia',              'sbrady',  'hypoth',  '',                  40],
    ['inferior stemi',           'nsr',     'none',    'inferior|acute',    72],
    ['anterior stemi',           'nsr',     'none',    'anterior|acute',    72],
    ['lateral stemi',            'nsr',     'none',    'lateral|acute',     72],
    ['posterior stemi',          'nsr',     'none',    'posterior|acute',   72],
    ['old inferior',             'nsr',     'none',    'inferior|old',      72],
    ['old anterior',             'nsr',     'none',    'anterior|old',      72],
    ['\\bstemi\\b',              'nsr',     'none',    'anterior|acute',    72],
    ['st elevation',             'nsr',     'none',    'anterior|acute',    72],
    // last, the labels that only say the heart is in sinus
    ['sinus pause',              'spause',  'none',    '',                  62],
    ['sinus arrhythmia',         'sarrh',   'none',    '',                  72],
    ['sinus tachycardia',        'stach',   'none',    '',                 130],
    ['sinus bradycardia',        'sbrady',  'none',    '',                  48],
    ['normal sinus',             'nsr',     'none',    '',                  72],
    ['sinus rhythm',             'nsr',     'none',    '',                  72],
  ];

  // Bundle branch block rides on top of whatever rhythm the text names, so it
  // is looked for separately. The Lab's own names are kept.
  var BBB = [
    ['incomplete left bundle',  'lbbb_inc'],
    ['incomplete right bundle', 'rbbb_inc'],
    ['left bundle',             'lbbb'],
    ['\\blbbb\\b',              'lbbb'],
    ['right bundle',            'rbbb'],
    ['\\brbbb\\b',              'rbbb'],
  ];

  // Each rhythm's rate belongs to its own control. A ventricular
  // tachycardia's rate is its focus's, an SVT's is the circuit's, atrial
  // fibrillation's is what gets through the AV node, and complete heart
  // block's is the escape. Put the pulse on the plain sinus rate instead and
  // the sinus node runs at it as well, so the two fight over the ventricles:
  // at a fast rate the sinus beats win most of them and a ventricular
  // tachycardia comes out looking like a sinus tachycardia.
  // The limits are the ones the Lab itself allows for each control.
  var RATE_CTRL = {
    vt:     { key: 'vtRate',  min: 120, max: 200 },
    svt:    { key: 'svtRate', min: 150, max: 230 },
    af:     { key: 'afRate',  min: 70,  max: 180 },
    chb:    { key: 'escape',  min: 20,  max: 60  },
    // Only every second beat reaches the ventricles, so the atria run at twice
    // the pulse. The ratio has to be said: left out, the heart falls back to
    // its own default of four, which is a 4:1 block and a quarter of the rate.
    avb2:   { key: 'rate',    min: 30,  max: 180, times: 2, set: { ratio: 2 } },
    // Mobitz II drops a beat now and then, so the ventricles run slower than
    // the sinus node. Measured on this heart, about four in five get through
    // at the ratio the Lab uses, so the sinus node is set a little above the
    // pulse that was asked for.
    mobitz2: { key: 'rate',   min: 30,  max: 180, times: 1.25, set: { ratio: 4 } },
    // Every sinus beat in bigeminy is followed by an extra one, and every
    // second in trigeminy, so the heart makes two complexes for each sinus
    // beat, or three for every two. The rate the monitor counts is all of
    // them, so the sinus node runs at the share of it that is its own.
    bigem:  { key: 'rate',    min: 30,  max: 180, times: 0.5 },
    trigem: { key: 'rate',    min: 30,  max: 180, times: 2 / 3 },
    agonal: { key: 'rate',    min: 6,   max: 40  },
    // An escape focus only takes over while it is faster than the sinus
    // node, and the sinus node will not go below about 50 here, so asking
    // for a slower idioventricular rhythm gets it overdriven and the trace
    // comes out as narrow sinus beats. Kept at or above the rate where the
    // focus still wins.
    aivr:   { key: 'rate',    min: 55,  max: 180 },
    // These set their own pace out of what the heart is doing, so nothing is
    // asked of them. Fibrillation has no rate, a flutter's pulse follows how
    // many waves get through, and torsades and polymorphic VT run at
    // whatever their own breakout does.
    vf: null, asys: null, pvt: null, tdp: null, aflut: 'flutter', quiet: null,
  };

  // A flutter's circuit runs at about 300 a minute whatever the pulse is; what
  // sets the pulse is how many of those waves the AV node blocks. So a rate is
  // asked for by choosing the block: 2:1 is about 150, 3:1 about 100 and 4:1
  // about 75, which is as slow as the Lab's blocks go.
  var FLUT_CIRCUIT = 300;
  function flutterRatio(hr) {
    return String(Math.max(2, Math.min(4, Math.round(FLUT_CIRCUIT / hr))));
  }
  var RATE_DEF = { key: 'rate', min: 30, max: 180 };
  var hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  function mapRhythm(rhythmStr, hrOverride) {
    var out = { rhythm: 'nsr', condition: 'none', infarct: 'none', stage: 'acute',
                conduction: 'normal' };
    var want = hrOverride || 72;
    var r = rhythmStr ? String(rhythmStr).toLowerCase() : '';
    if (r) {
      for (var i = 0; i < MAP.length; i++) {
        if (new RegExp(MAP[i][0]).test(r)) {
          out.rhythm = MAP[i][1];
          out.condition = MAP[i][2];
          if (MAP[i][3]) { var p = MAP[i][3].split('|'); out.infarct = p[0]; out.stage = p[1]; }
          want = hrOverride || MAP[i][4];
          break;
        }
      }
      for (var j = 0; j < BBB.length; j++) {
        if (new RegExp(BBB[j][0]).test(r)) { out.conduction = BBB[j][1]; break; }
      }
    }
    var ctrl = hasOwn(RATE_CTRL, out.rhythm) ? RATE_CTRL[out.rhythm] : RATE_DEF;
    if (ctrl === 'flutter') {
      if (want) out.flutRatio = flutterRatio(want);
    } else if (ctrl && want) {
      var v = Math.round(want * (ctrl.times || 1));
      out[ctrl.key] = Math.max(ctrl.min, Math.min(ctrl.max, v));
      if (ctrl.set) for (var k in ctrl.set) if (hasOwn(ctrl.set, k)) out[k] = ctrl.set[k];
    }
    return out;
  }

  // ── recording a loop ───────────────────────────────────────────────────
  var G = (typeof globalThis !== 'undefined') ? globalThis : root;
  var HEART = null;
  function heart() {
    var M = G.ECGLabModel;
    if (!M) throw new Error('ecg_lab_model.js is not loaded');
    return HEART || (HEART = M.create());
  }

  // Where each beat starts, read off the recorded leads the way a monitor
  // reads them: the leads move fastest through the QRS, so a short run of
  // movement above a share of the strongest run marks a beat, and the mark is
  // walked back to where that movement began.
  function beatMarks(all, hz) {
    var ref = ['II', 'V2', 'V5'], n = all.II.length;
    if (n < 4) return [];
    var d = new Float32Array(n);
    for (var r = 0; r < ref.length; r++) {
      var a = all[ref[r]];
      for (var s = 1; s < n; s++) d[s] += Math.abs(a[s] - a[s - 1]);
    }
    // movement over about 40 ms, so one jumpy sample is not a beat
    var w = Math.max(2, Math.round(0.04 * hz)), run = new Float32Array(n), acc = 0;
    for (var s2 = 0; s2 < n; s2++) {
      acc += d[s2]; if (s2 >= w) acc -= d[s2 - w];
      run[s2] = acc;
    }
    var peak = 0;
    for (var s3 = 0; s3 < n; s3++) if (run[s3] > peak) peak = run[s3];
    if (peak <= 0) return [];
    var thr = 0.3 * peak, quiet = 0.08 * peak, refr = Math.round(0.2 * hz);
    var out = [], last = -refr;
    for (var s4 = w; s4 < n; s4++) {
      if (run[s4] < thr || s4 - last < refr) continue;
      var onset = s4;
      while (onset > 1 && run[onset] > quiet) onset--;
      if (!out.length || onset - out[out.length - 1] > refr) out.push(onset);
      last = s4;
    }
    return out;
  }

  // Record one patient's trace and keep the part that loops cleanly.
  // spec: { rhythm, condition, infarct, stage, conduction, rate, patient,
  //         seconds, hz }
  function makeLoop(spec) {
    var sp = spec || {};
    var hz = sp.hz || HZ_SCREEN;
    var sec = sp.seconds || (CHAOTIC[sp.rhythm] ? 20 : 10);
    var H = heart();
    var P = H.forPatient(sp.patient || { seed: 1 });
    var scene = {
      rhythm: sp.rhythm || 'nsr',
      conduction: sp.conduction || 'normal',
      condition: sp.condition || 'none',
      infarct: sp.infarct || 'none',
      stage: sp.stage || 'acute',
    };
    // whichever control sets this rhythm's rate, and any other the caller set
    for (var ck = 0; ck < CTRL_KEYS.length; ck++) {
      var cKey = CTRL_KEYS[ck];
      if (sp[cKey] !== undefined && sp[cKey] !== null) scene[cKey] = sp[cKey];
    }
    var durMs = Math.round(sec * 1000);
    var warm = 2000;
    var rec = P.record(scene, warm, durMs);
    var E = rec.E, L = rec.leads;

    // Every sample in the stretch, before the loop is cut out of it.
    var step = Math.round(1000 / hz), full = Math.floor(durMs / step);
    var all = {};
    for (var li = 0; li < LEADS8.length; li++) {
      var nm = LEADS8[li], src = L[nm], dst = new Float32Array(full);
      for (var s = 0; s < full; s++) dst[s] = src[s * step];
      all[nm] = dst;
    }
    var paceAll = [];
    var pl = E.paceLog || [];
    for (var pi = 0; pi < pl.length; pi++) {
      var ps = Math.round((pl[pi] - warm) / step);
      if (ps >= 0 && ps < full) paceAll.push(ps);
    }
    paceAll.sort(function (a, b) { return a - b; });

    // Where to cut. A rhythm with a cycle is cut from one beat to just before
    // the beat that repeats it, so the join falls where the trace is quiet. A
    // paced rhythm is cut before the spike, which comes first. A chaotic
    // rhythm has no such point, so the join is put wherever the trace happens
    // to come back closest to where the loop starts. Nothing is reshaped: the
    // cut only chooses which samples to keep.
    var marks = paceAll.length ? paceAll : beatMarks(all, hz);
    // Both ends of the loop are put at the same point in the cycle: just
    // before a beat, where the trace is quiet. Then the end runs into the
    // start the way one beat runs into the next.
    var guard = Math.round(0.04 * hz);
    var st = 0, cut = full;
    if (!CHAOTIC[scene.rhythm] && marks.length > 1) {
      st = Math.max(0, marks[0] - guard);
      for (var b = marks.length - 1; b >= 1; b--) {
        if (marks[b] - st > full * 0.5) { cut = marks[b] - guard; break; }
      }
      if (cut - st < 1.5 * hz) { st = 0; cut = full; }
    }

    // Settle the join: within a short search, keep the sample where every
    // lead sits closest to where it sits at the start of the loop.
    var lo, hi;
    if (CHAOTIC[scene.rhythm]) { lo = Math.floor(full * 0.75); hi = full; }
    else { lo = Math.max(st + 1, cut - Math.round(0.12 * hz)); hi = Math.min(full, cut + Math.round(0.12 * hz)); }
    var best = cut, bestErr = Infinity;
    for (var c = lo; c < hi; c++) {
      // the worst step in any single lead, since one bad lead is what shows
      var err = 0;
      for (var m = 0; m < LEADS8.length; m++) {
        var a2 = all[LEADS8[m]];
        var d = Math.abs(a2[c - 1] - a2[st])
              + 0.3 * Math.abs((a2[c - 1] - a2[c > 1 ? c - 2 : 0]) - (a2[st + 1] - a2[st]));
        if (d > err) err = d;
      }
      if (err < bestErr) { bestErr = err; best = c; }
    }
    if (best - st > 1.5 * hz) cut = best;

    var n = cut - st;
    var leads = {};
    for (var lj = 0; lj < LEADS8.length; lj++) {
      leads[LEADS8[lj]] = all[LEADS8[lj]].subarray(st, cut);
    }
    var pace = [];
    for (var pj = 0; pj < paceAll.length; pj++) {
      if (paceAll[pj] >= st && paceAll[pj] < cut) pace.push(paceAll[pj] - st);
    }

    return { hz: hz, n: n, ms: n * step, leads: leads, pace: pace, seam: bestErr,
             rate: P.rate, rhythm: scene.rhythm, gain: H.gain };
  }

  // ── packing a loop so one device can hand it to another ────────────────
  // Samples go as whole hundredths of a millivolt, which is finer than any
  // screen can draw, then as base64 text so it fits in a JSON field.
  function pack(loop) {
    var n = loop.n, buf = new Int16Array(LEADS8.length * n);
    for (var li = 0; li < LEADS8.length; li++) {
      var a = loop.leads[LEADS8[li]], o = li * n;
      for (var s = 0; s < n; s++) {
        var v = Math.round(a[s] * 1000);
        buf[o + s] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
      }
    }
    var bytes = new Uint8Array(buf.buffer), str = '';
    for (var i = 0; i < bytes.length; i += 8192) {
      str += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return { v: 1, hz: loop.hz, n: n, rate: loop.rate, rhythm: loop.rhythm,
             pace: loop.pace, d: (G.btoa ? G.btoa(str) : Buffer.from(bytes).toString('base64')) };
  }

  function unpack(p) {
    if (!p || p.v !== 1) return null;
    var bin = G.atob ? G.atob(p.d) : Buffer.from(p.d, 'base64').toString('binary');
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var buf = new Int16Array(bytes.buffer, 0, bytes.length / 2);
    var n = p.n, leads = {};
    for (var li = 0; li < LEADS8.length; li++) {
      var a = new Float32Array(n), o = li * n;
      for (var s = 0; s < n; s++) a[s] = buf[o + s] / 1000;
      leads[LEADS8[li]] = a;
    }
    return { hz: p.hz, n: n, ms: Math.round(n * 1000 / p.hz), leads: leads,
             pace: p.pace || [], rate: p.rate, rhythm: p.rhythm };
  }

  // ── reading a loop ─────────────────────────────────────────────────────
  // All twelve leads at one sample. The six that were not recorded are worked
  // out here, the same way a real machine works them out from the electrodes.
  // A sample number may fall between two recorded samples, so the two either
  // side are read across. The loop joins end to start, so the sample before
  // the first is the last.
  function at(loop, s, out) {
    out = out || {};
    var n = loop.n, L = loop.leads;
    var f = s % n; if (f < 0) f += n;
    var i = Math.floor(f), j = (i + 1) % n, w = f - i;
    var I = L.I[i] + (L.I[j] - L.I[i]) * w;
    var II = L.II[i] + (L.II[j] - L.II[i]) * w;
    out.I = I; out.II = II; out.III = II - I;
    out.aVR = -(I + II) / 2; out.aVL = I - II / 2; out.aVF = II - I / 2;
    for (var k = 1; k <= 6; k++) {
      var a = L['V' + k];
      out['V' + k] = a[i] + (a[j] - a[i]) * w;
    }
    return out;
  }

  // Whether a pacing spike falls in the stretch from one sample to the next.
  function paceBetween(loop, from, to) {
    var n = loop.n, P = loop.pace;
    if (!P || !P.length) return false;
    var a = from % n; if (a < 0) a += n;
    var b = a + (to - from);
    for (var i = 0; i < P.length; i++) {
      var q = P[i];
      if ((q >= a && q < b) || (q + n >= a && q + n < b)) return true;
    }
    return false;
  }

  // ── making a loop without holding up the page ──────────────────────────
  // Building the heart and running the electrical activity through it takes a
  // second or two, and several seconds for the chaotic rhythms, so it is done
  // on a worker thread. The page carries on drawing meanwhile. The answer
  // comes back packed, which is also the form one device hands to another.
  var BASE = '', VER = '';
  if (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) {
    var SRC = document.currentScript.src;
    BASE = SRC.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
    // The worker loads these two files itself, so it has to ask for the same
    // version the page did. Without that it can be handed an older copy out
    // of the browser's own store and run code the page has moved past.
    var q = SRC.indexOf('?');
    if (q >= 0) VER = SRC.slice(q).replace(/#.*$/, '');
  }
  var worker = null, seq = 0, waiting = {};

  function startWorker() {
    if (worker) return worker;
    var src = "importScripts('" + BASE + "ecg_torso.js" + VER + "','" + BASE + "ecg_lab_model.js" + VER + "','" + BASE + "ecg_heart.js" + VER + "');\n"
      + "self.onmessage=function(e){try{"
      + "var l=ECGHeart.makeLoop(e.data.spec);"
      + "postMessage({id:e.data.id,packed:ECGHeart.pack(l)});"
      + "}catch(err){postMessage({id:e.data.id,error:String((err&&err.message)||err)});}};";
    worker = new Worker(G.URL.createObjectURL(new Blob([src], { type: 'application/javascript' })));
    worker.onmessage = function (e) {
      var d = e.data || {}, cb = waiting[d.id];
      delete waiting[d.id];
      if (!cb) return;
      if (d.error) cb(null, d.error);
      else cb(d.packed, null);
    };
    worker.onerror = function (e) {
      var ids = Object.keys(waiting);
      for (var i = 0; i < ids.length; i++) {
        var cb2 = waiting[ids[i]]; delete waiting[ids[i]];
        if (cb2) cb2(null, (e && e.message) || 'worker failed');
      }
      try { worker.terminate(); } catch (x) {}
      worker = null;
    };
    return worker;
  }

  // request(spec, done) -> done(packedLoop, error). The page keeps drawing
  // whatever it has until the loop arrives, so a failure here is never fatal:
  // the trace the page already has stays on screen.
  function request(spec, done) {
    if (typeof Worker === 'undefined' || !BASE || !G.URL || !G.Blob) {
      done(null, 'no worker here'); return 0;
    }
    var w;
    try { w = startWorker(); } catch (e) { done(null, String(e.message || e)); return 0; }
    var id = ++seq;
    waiting[id] = done;
    w.postMessage({ id: id, spec: spec });
    return id;
  }

  // Forget a request still being worked on, when its answer is no longer
  // wanted. The worker finishes it; the answer is dropped.
  function drop(id) { delete waiting[id]; }

  // ── the heart running on, rather than a recording of it ───────────────
  // A monitor shows a heart that is still beating, so the trace can come off
  // the heart as it goes instead of off a stretch recorded earlier. The heart
  // runs on a worker thread a little ahead of the screen and sends what it
  // has made; the page keeps those samples in a ring and draws its way along
  // them. Changing the rhythm costs only the moment it takes to build the new
  // heart and let it settle, which is why the Lab answers at once.

  // How far ahead the heart works, how much the ring holds, and how far back
  // the trace repeats if a device cannot keep up.
  var RUN_AHEAD_MS = 2500, RUN_SPARE_MS = 6000, RUN_CHUNK_MS = 250,
      RING_SEC = 30, HOLD_MS = 2000;

  // The ring the page draws from. Samples are written at the head and read
  // behind it. It is read with the same at() as a recorded loop, so nothing
  // downstream has to know which of the two it has.
  function feed(hz) {
    var n = Math.round(hz * RING_SEC), leads = {};
    for (var i = 0; i < LEADS8.length; i++) leads[LEADS8[i]] = new Float32Array(n);
    return {
      isFeed: true, hz: hz, n: n, leads: leads, pace: [],
      head: 0,      // samples written since this heart started
      read: 0,      // where the trace has got to
      peaks: null, rate: 0, rhythm: '',
      // Keep only the pacing marks still inside the ring.
      trim: function () {
        var low = this.head - this.n;
        while (this.pace.length && this.pace[0] < low) this.pace.shift();
      },
      push: function (block, len, marks) {
        var w = this.head % this.n;
        for (var li = 0; li < LEADS8.length; li++) {
          var a = this.leads[LEADS8[li]], o = li * len;
          for (var s = 0; s < len; s++) a[(w + s) % this.n] = block[o + s];
        }
        if (marks) for (var m = 0; m < marks.length; m++) this.pace.push(this.head + marks[m]);
        this.head += len;
        this.trim();
      },
      // What is there to draw. A device that cannot keep up runs out of
      // samples; rather than slow the trace down, which would show the wrong
      // rate, it goes back a couple of seconds and draws those again.
      clamp: function (pos) {
        var oldest = Math.max(0, this.head - this.n);
        if (pos > this.head - 1) return this.head - 1 - Math.round(HOLD_MS * this.hz / 1000);
        if (pos < oldest) return oldest;
        return pos;
      },
    };
  }

  // One sample out of a running feed, all twelve leads, as at() does for a
  // loop. The ring wraps, so a sample is found at its place inside it.
  function feedAt(f, s, out) {
    out = out || {};
    var n = f.n, L = f.leads;
    var i = Math.floor(s), w = s - i;
    var a = ((i % n) + n) % n, b = (a + 1) % n;
    var I = L.I[a] + (L.I[b] - L.I[a]) * w;
    var II = L.II[a] + (L.II[b] - L.II[a]) * w;
    out.I = I; out.II = II; out.III = II - I;
    out.aVR = -(I + II) / 2; out.aVL = I - II / 2; out.aVF = II - I / 2;
    for (var k = 1; k <= 6; k++) {
      var v = L['V' + k];
      out['V' + k] = v[a] + (v[b] - v[a]) * w;
    }
    return out;
  }

  function feedPaceBetween(f, from, to) {
    for (var i = 0; i < f.pace.length; i++) if (f.pace[i] >= from && f.pace[i] < to) return true;
    return false;
  }

  // ── the heart itself, kept running ─────────────────────────────────────
  // Used inside the worker. It builds the heart once, then a scene for the
  // rhythm asked for, lets it settle and hands out the leads as they come.
  function runner(hz) {
    var H = heart(), P = null, E = null, made = 0, warm = 0, lastPace = 0;
    var step = 1000 / hz;
    return {
      gain: H.gain,
      // Build the heart for this rhythm and let it settle before it is shown.
      scene: function (sp) {
        var sc = {
          rhythm: sp.rhythm || 'nsr', conduction: sp.conduction || 'normal',
          condition: sp.condition || 'none', infarct: sp.infarct || 'none',
          stage: sp.stage || 'acute',
        };
        for (var ck = 0; ck < CTRL_KEYS.length; ck++) {
          var k = CTRL_KEYS[ck];
          if (sp[k] !== undefined && sp[k] !== null) sc[k] = sp[k];
        }
        P = H.forPatient(sp.patient || { seed: 1 });
        E = P.engine(sc);
        warm = 1500; made = warm; lastPace = 0;
        E.advance(warm + E.LAG + 2);
        // How tall this rhythm's leads run, so the screen can set its gain
        // before the first sample is drawn.
        var probe = {}, peaks = {};
        for (var li = 0; li < LEADS12.length; li++) peaks[LEADS12[li]] = 0;
        for (var t = 200; t < warm; t += 2) {
          E.leadsAt(t, probe);
          for (var lj = 0; lj < LEADS12.length; lj++) {
            var nm = LEADS12[lj], v = Math.abs(probe[nm]);
            if (v > peaks[nm]) peaks[nm] = v;
          }
        }
        return { peaks: peaks, rate: P.rate, rhythm: sc.rhythm };
      },
      // The next stretch of heart, ready to send.
      chunk: function (ms) {
        var len = Math.round(ms / step);
        if (!E || len < 1) return null;
        var to = made + len * step;
        E.advance(to + E.LAG + 2);
        var block = new Float32Array(LEADS8.length * len), tmp = {};
        for (var s = 0; s < len; s++) {
          E.leadsAt(made + s * step, tmp);
          for (var li = 0; li < LEADS8.length; li++) block[li * len + s] = tmp[LEADS8[li]];
        }
        var marks = [], pl = E.paceLog || [];
        for (var pi = lastPace; pi < pl.length; pi++) {
          var ps = Math.round((pl[pi] - made) / step);
          if (ps >= 0 && ps < len) marks.push(ps);
        }
        lastPace = pl.length;
        made = to;
        return { block: block, len: len, marks: marks };
      },
    };
  }

  // ── running the heart from a page ──────────────────────────────────────
  // start(spec, onReady) gives back a handle: f.feed is the ring the page
  // draws from, f.scene(spec) changes the rhythm, f.stop() ends it.
  var RUN_SRC = "importScripts('{B}ecg_torso.js{V}','{B}ecg_lab_model.js{V}','{B}ecg_heart.js{V}');\n" +
    "var R=null,F=null,hz=250,timer=0,t0=0,made=0,read=0;\n" +
    "function send(c,extra){var m={len:c.len,marks:c.marks};if(extra)for(var k in extra)m[k]=extra[k];" +
    "m.block=c.block;postMessage(m,[c.block.buffer]);}\n" +
    "function tick(){" +
    "var want=(Date.now()-t0)+{AHEAD};if(want>made+2000)want=made+2000;" +
    // never work further ahead than the screen can use: if the page has
    // fallen behind, or its tab is in the background and not drawing, the
    // heart waits rather than filling a buffer nobody is reading
    "if(want>read+{SPARE})want=read+{SPARE};" +
    "while(made<want){var c=R.chunk({CHUNK});if(!c)break;made+=c.len*1000/hz;send(c);}" +
    "timer=setTimeout(tick,{CHUNK});}\n" +
    "self.onmessage=function(e){var d=e.data||{};try{\n" +
    " if(d.stop){clearTimeout(timer);timer=0;R=null;return;}\n" +
    " if(d.read!==undefined){read=d.read;return;}\n" +
    " if(d.hz)hz=d.hz;\n" +
    " if(!R)R=ECGHeart.runner(hz);\n" +
    " clearTimeout(timer);\n" +
    " var info=R.scene(d.spec);\n" +
    " t0=Date.now();made=0;read=0;\n" +
    " var first=R.chunk({AHEAD});\n" +
    " send(first,{reset:1,peaks:info.peaks,rate:info.rate,rhythm:info.rhythm,gain:R.gain});\n" +
    " made=first.len*1000/hz;\n" +
    " timer=setTimeout(tick,{CHUNK});\n" +
    "}catch(err){postMessage({error:String((err&&err.message)||err)});}};";

  function start(spec, onEvent) {
    if (typeof Worker === 'undefined' || !BASE || !G.URL || !G.Blob) {
      if (onEvent) onEvent(null, 'no worker here');
      return null;
    }
    var hz = spec.hz || HZ_SCREEN;
    var src = RUN_SRC.replace(/\{B\}/g, BASE).replace(/\{V\}/g, VER)
                     .replace(/\{AHEAD\}/g, String(RUN_AHEAD_MS))
                     .replace(/\{SPARE\}/g, String(RUN_SPARE_MS))
                     .replace(/\{CHUNK\}/g, String(RUN_CHUNK_MS));
    var w;
    try { w = new Worker(G.URL.createObjectURL(new Blob([src], { type: 'application/javascript' }))); }
    catch (e) { if (onEvent) onEvent(null, String(e.message || e)); return null; }
    var f = feed(hz), live = true;
    w.onmessage = function (e) {
      var d = e.data || {};
      if (d.error) { if (onEvent) onEvent(null, d.error); return; }
      if (d.reset) {
        f = feed(hz);
        f.peaks = d.peaks; f.rate = d.rate; f.rhythm = d.rhythm;
        handle.feed = f;
      }
      f.push(d.block, d.len, d.marks);
      if (d.reset && onEvent) onEvent(f, null);
    };
    w.onerror = function (e) { if (onEvent) onEvent(null, (e && e.message) || 'worker failed'); };
    // Tell the heart how far the screen has got, so it works no further
    // ahead than the screen can use.
    var tell = setInterval(function () {
      if (live) try { w.postMessage({ read: Math.round((f.read || 0) * 1000 / hz) }); } catch (x) {}
    }, 1000);
    var handle = {
      feed: f,
      running: function () { return live; },
      scene: function (sp) { if (live) w.postMessage({ spec: sp, hz: hz }); },
      stop: function () {
        live = false; clearInterval(tell);
        try { w.postMessage({ stop: 1 }); w.terminate(); } catch (x) {}
      },
    };
    handle.scene(spec);
    return handle;
  }

  var api = { LEADS8: LEADS8, LEADS12: LEADS12, HZ_SCREEN: HZ_SCREEN, HZ_PRINT: HZ_PRINT,
              mapRhythm: mapRhythm, makeLoop: makeLoop, pack: pack, unpack: unpack, at: at,
              paceBetween: paceBetween, request: request, drop: drop,
              feed: feed, feedAt: feedAt, feedPaceBetween: feedPaceBetween,
              runner: runner, start: start };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ECGHeart = api;
})(typeof self !== 'undefined' ? self : this);
