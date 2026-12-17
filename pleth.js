/* pleth.js — the SpO2 pleth waveform on the Live Simulation monitor
 * (sim_patient.html, so also sim_selftest.html and sim_combo.html, which
 * embed it).
 *
 * Tim's spec (17 Dec 2026): blue, shown while SpO2 is on the monitor, hidden
 * once the 12 lead is on screen, with fixed variations like the ECG has.
 * Shape per beat (phase p from 0 to 1, the shape Tim approved from a sample):
 * a fast upstroke to the peak over about the first 12% (quarter sine), a
 * rounded fall to about 45% by p = 0.38, a small dicrotic notch bump, then a
 * slow fall to baseline, roughly 0.45 * (1 - s)^1.6.
 *
 * Timing: when the ECG is applied, ecg_engine.js calls back once per rhythm
 * strip column (ECGEngine#setStripHook). The pleth writes its column at the
 * same x, so both sweeps line up, and it finds each QRS from the lead II value
 * (steepest slope) and starts a pulse a short delay after it. So the pulse
 * follows whatever the ECG is doing (AF, ectopics, pauses) and a shorter
 * beat-to-beat interval gives a smaller pulse. With no ECG applied (or if the
 * engine goes quiet) it runs its own sweep and beats from the heart rate.
 *
 * Height falls with low systolic BP, varies a little with breathing and from
 * beat to beat, and there's no pulse at all in arrest (flat line), except small
 * compression waves while CPR is going.
 *
 * Fixed variations: one of PRESETS is picked per scenario from a seed (the
 * same seed the avatar uses), so a patient keeps the same pleth across
 * reconnects and on a second device.
 */
(function (global) {
  'use strict';

  const COLOUR = '#4fc3f7';               // the monitor's SpO2 blue (sim_patient.html .v-spo2)
  const GLOW = 'rgba(79,195,247,0.18)';
  const SWEEP_MS = 6000;                  // same 6 s screen as ecg_engine.js's strip
  const ERASE_PX = 2;
  const MIN_QRS_SLOPE = 0.25;             // lead II units per ms; below this it's noise, not a QRS
  const CPR_RATE = 110;

  // up: upstroke share of the beat; fall: share for the rounded fall from the
  // peak to `mid`; notch: dicrotic bump height; tail: power of the slow fall;
  // delay: ms from QRS to pulse at the finger; amp: overall height.
  const PRESETS = [
    { name: 'classic', up: 0.12, fall: 0.26, mid: 0.45, notch: 0.08, tail: 1.6, delay: 220, amp: 1.00 },
    { name: 'elastic', up: 0.10, fall: 0.22, mid: 0.42, notch: 0.12, tail: 1.7, delay: 200, amp: 1.06 },
    { name: 'stiff',   up: 0.16, fall: 0.30, mid: 0.52, notch: 0.03, tail: 1.4, delay: 180, amp: 0.94 },
    { name: 'cool',    up: 0.11, fall: 0.24, mid: 0.40, notch: 0.05, tail: 1.9, delay: 250, amp: 0.84 },
  ];

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function seededRandom(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // One beat, peak = 1, back to 0 at p = 1.
  function shape(p, b, notch) {
    if (p <= 0 || p >= 1) return 0;
    if (p < b.up) return Math.sin((p / b.up) * Math.PI / 2);
    const n0 = b.up + b.fall;
    if (p < n0) {
      const q = (p - b.up) / b.fall;
      return b.mid + (1 - b.mid) * (0.5 + 0.5 * Math.cos(q * Math.PI));
    }
    const s = (p - n0) / (1 - n0);
    let y = b.mid * Math.pow(1 - s, b.tail);
    const nw = 0.08;
    if (p < n0 + nw) y += notch * Math.sin(((p - n0) / nw) * Math.PI);
    return y;
  }

  function PlethWave(wrap) {
    this.wrap = wrap;
    const c = document.createElement('canvas');
    c.className = 'pleth-canvas';
    c.style.cssText = 'position:absolute;left:0;top:0;z-index:4;pointer-events:none;display:none;background:transparent;';
    const l = document.createElement('span');
    l.className = 'pleth-label';
    l.textContent = 'PLETH';
    l.style.cssText = 'position:absolute;left:5px;top:0;z-index:4;pointer-events:none;display:none;' +
      'font-size:9px;letter-spacing:1px;font-weight:bold;font-family:sans-serif;color:' + COLOUR + ';';
    wrap.appendChild(c);
    wrap.appendChild(l);
    this.canvas = c;
    this.label = l;

    this.visible = false;
    this.W = 0; this.H = 0; this.top = 0;
    this.data = null;          // normalised height per column, NaN = not drawn yet
    this.head = 0;
    this.t = 0;                // ms, advanced one column at a time
    this.beats = [];
    this.lastBeatT = -1e9;
    this.ownRR = 800;
    this.lastQrsT = -1e9;
    this.prevEcg = null;
    this.slopePeak = 0;
    this.noiseY = 0; this.noiseV = 0;
    this.params = { hr: 80, sys: 120, rr: 16, pulse: 'perfusing', irregular: false, cpr: false, cprRate: 0 };
    this.preset = PRESETS[0];
    this.rand = Math.random;
    this.engine = null;
    this.lastHookAt = 0;
    this.acc = 0;
    this.lastFrame = 0;

    this._hook = this._onEngineColumn.bind(this);
    this._frame = this._frame.bind(this);
    requestAnimationFrame(this._frame);
  }

  PlethWave.PRESETS = PRESETS;
  PlethWave.shape = shape;

  PlethWave.prototype.setSeed = function (seed) {
    const h = hashStr(String(seed || 'default'));
    this.preset = PRESETS[h % PRESETS.length];
    this.rand = seededRandom(h);
  };

  PlethWave.prototype.setParams = function (p) {
    Object.assign(this.params, p || {});
  };

  PlethWave.prototype.setVisible = function (v) {
    v = !!v;
    if (v === this.visible) return;
    this.visible = v;
    this.canvas.style.display = v ? 'block' : 'none';
    this.label.style.display = v ? 'block' : 'none';
    if (v) { this.layout(); if (this.data) this.data.fill(NaN); }
  };

  PlethWave.prototype.attachEngine = function (inst) {
    if (inst === this.engine) return;
    if (this.engine && this.engine.setStripHook) this.engine.setStripHook(null);
    this.engine = (inst && inst.setStripHook) ? inst : null; // an older cached ecg_engine.js has no hook: run on our own clock
    if (this.engine) this.engine.setStripHook(this._hook);
    this.prevEcg = null;
    this.lastHookAt = 0;
    if (this.data) this.data.fill(NaN);
  };

  // Where the band sits: at the bottom of the monitor box, below the lead II strip, about as tall as it.
  PlethWave.prototype.layout = function () {
    const wrapW = this.wrap.clientWidth, wrapH = this.wrap.clientHeight;
    if (!wrapW || !wrapH) return;
    let stripTop = 0, stripH, W;
    const sw = this.engine && this.engine.container && this.engine.container.querySelector('#_ecg_stripWrapper');
    if (sw && sw.offsetHeight) {
      stripTop = sw.offsetTop; stripH = sw.offsetHeight; W = sw.offsetWidth || wrapW;
    } else {
      // Same split ecg_engine.js makes when it's built into this box.
      const totalH = wrapH > 200 ? wrapH : 470;
      stripH = totalH - Math.floor(totalH * 0.70 / 3) * 3;
      W = wrapW;
    }
    // Tim (17 Dec 2026): sit toward the bottom of the screen, not straight
    // under the strip. Anchored to the bottom of the box, never above the strip.
    const below = stripTop + stripH + 2;
    const H = Math.max(40, Math.min(Math.round(stripH * 0.9), wrapH - below - 6));
    const top = Math.max(below, wrapH - H - 10);
    if (W !== this.W) {
      this.W = W;
      this.data = new Float32Array(W).fill(NaN);
      this.head = 0;
      this.canvas.width = W;
      this.canvas.style.width = W + 'px';
    }
    if (H !== this.H) {
      this.H = H;
      this.canvas.height = H;
      this.canvas.style.height = H + 'px';
    }
    if (top !== this.top) {
      this.top = top;
      this.canvas.style.top = top + 'px';
      this.label.style.top = (top + 2) + 'px';
    }
  };

  PlethWave.prototype.bandTop = function () { return this.top; };

  PlethWave.prototype._onEngineColumn = function (x, ecg, msPerPx, W) {
    this.lastHookAt = performance.now();
    if (!this.visible || !this.data) return;
    if (W !== this.W) { this.layout(); if (W !== this.W) return; }
    this._column(x, ecg, msPerPx);
    this.head = (x + 1) % this.W;
  };

  PlethWave.prototype._expRR = function () {
    const P = this.params;
    if (this._cprOnly()) return 60000 / (P.cprRate > 0 ? P.cprRate : CPR_RATE);
    return P.hr > 0 ? 60000 / P.hr : 0;
  };
  PlethWave.prototype._perfusing = function () {
    const P = this.params;
    return P.hr > 0 && (P.pulse === 'perfusing' || P.pulse === 'partial-perfusion');
  };
  PlethWave.prototype._cprOnly = function () {
    return !this._perfusing() && !!this.params.cpr;
  };

  PlethWave.prototype._addBeat = function (t, fromEcg) {
    const expRR = this._expRR();
    if (!expRR) return;
    if (t - this.lastBeatT < 0.4 * expRR) return;           // already have this one
    const prevRR = this.lastBeatT > -1e8 ? t - this.lastBeatT : expRR;
    const r = this.rand;
    const cpr = this._cprOnly();
    // Shorter fill time, smaller pulse (an early ectopic or a short AF interval).
    const starling = cpr ? 1 : clamp(Math.pow(prevRR / expRR, 0.8), 0.3, 1.3);
    const amp = starling * (1 + (r() - 0.5) * (cpr ? 0.3 : 0.08)) * (cpr ? 0.28 : 1);
    this.beats.push({
      t: t + (cpr ? 60 : this.preset.delay),
      amp: amp,
      notch: cpr ? 0 : this.preset.notch * (1 + (r() - 0.5) * 0.3),
      dur: clamp(expRR, 330, 1000) * (1 + (r() - 0.5) * 0.06),
    });
    if (this.beats.length > 4) this.beats.shift();
    this.lastBeatT = t;
    const irregular = this.params.irregular && !cpr;
    this.ownRR = expRR * (1 + (r() - 0.5) * (irregular ? 0.6 : 0.03));
  };

  PlethWave.prototype._column = function (x, ecg, msPerPx) {
    this.t += msPerPx;
    const t = this.t;
    const expRR = this._expRR();
    const perfusing = this._perfusing();
    const beating = perfusing || this._cprOnly();

    // QRS from lead II: the steepest slope, against a slowly fading peak.
    let ecgDriven = false;
    if (ecg != null && isFinite(ecg)) {
      if (this.prevEcg != null) {
        const slope = Math.abs(ecg - this.prevEcg) / msPerPx;
        this.slopePeak = Math.max(slope, this.slopePeak * Math.exp(-msPerPx / 4000));
        const refractory = Math.max(200, 0.6 * (expRR || 600));
        if (this.slopePeak > MIN_QRS_SLOPE && slope > 0.25 * this.slopePeak && t - this.lastQrsT > refractory) {
          this.lastQrsT = t;
          if (perfusing) this._addBeat(t, true);
        }
      }
      this.prevEcg = ecg;
      ecgDriven = perfusing && (t - this.lastQrsT) < Math.max(2500, 2.5 * expRR);
    }
    if (beating && !ecgDriven && t - this.lastBeatT >= this.ownRR) this._addBeat(t, false);

    let v = 0;
    if (beating) {
      let cur = null, prev = null;
      for (const b of this.beats) if (b.t <= t) { prev = cur; cur = b; }
      if (cur) {
        const b = this.preset;
        const p = (t - cur.t) / cur.dur;
        v = cur.amp * shape(p, b, cur.notch);
        if (prev && p < b.up) {
          // The new upstroke rises from wherever the last beat had fallen to.
          const s = Math.sin((p / b.up) * Math.PI / 2);
          const pv = prev.amp * shape((t - prev.t) / prev.dur, b, prev.notch);
          v = pv * (1 - s) + cur.amp * s;
        }
      }
      // Height: low systolic BP shrinks it; breathing moves it a little
      // (more when the pressure's low). CPR waves are scaled in _addBeat.
      const P = this.params;
      let gain = this.preset.amp;
      if (perfusing) {
        const sys = P.sys > 0 ? P.sys : 120;
        gain *= sys >= 100 ? 1 : sys >= 60 ? 0.35 + 0.65 * (sys - 60) / 40 : Math.max(0.08, 0.35 * sys / 60);
        const rr = P.rr > 0 ? P.rr : 16;
        const resp = Math.sin(2 * Math.PI * t / (60000 / rr));
        gain *= 1 + resp * (sys < 90 ? 0.12 : 0.04);
        v += resp * 0.02;
      }
      v *= gain;
    }
    this.noiseV += (Math.random() - 0.5) * 0.004; this.noiseV *= 0.9;
    this.noiseY += this.noiseV; this.noiseY *= 0.95;
    this.data[x] = v + this.noiseY;
  };

  PlethWave.prototype._frame = function (ts) {
    requestAnimationFrame(this._frame);
    const dt = this.lastFrame ? Math.min(ts - this.lastFrame, 100) : 0;
    this.lastFrame = ts;
    if (!this.visible) return;
    this.layout();
    if (!this.data || !this.W) return;
    const engineLive = this.engine && (performance.now() - this.lastHookAt) < 400;
    if (!engineLive) {
      // Own sweep, same speed as the ECG's: no ECG applied, or it's paused.
      const pxPerMs = this.W / SWEEP_MS;
      this.acc += dt * pxPerMs;
      const steps = Math.floor(this.acc);
      this.acc -= steps;
      for (let i = 0; i < steps; i++) {
        this._column(this.head, null, 1 / pxPerMs);
        this.head = (this.head + 1) % this.W;
      }
    }
    this._draw();
  };

  PlethWave.prototype._draw = function () {
    const ctx = this.canvas.getContext('2d');
    const W = this.W, H = this.H, d = this.data;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = GLOW;
    ctx.fillRect(this.head, 0, 2, H);
    const base = H * 0.88, scale = H * 0.72;
    const yOf = v => clamp(base - v * scale, 1, H - 1);
    const pass = (style, width) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let pen = false;
      const start = (this.head + ERASE_PX) % W;
      for (let i = 0; i < W - ERASE_PX; i++) {
        const x = (start + i) % W;
        const v = d[x];
        if (x === 0 || !isFinite(v)) { pen = false; if (!isFinite(v)) continue; }
        if (pen) ctx.lineTo(x, yOf(v)); else { ctx.moveTo(x, yOf(v)); pen = true; }
      }
      ctx.stroke();
    };
    pass(GLOW, 3);
    pass(COLOUR, 1.5);
  };

  global.PlethWave = PlethWave;
})(typeof window !== 'undefined' ? window : globalThis);
