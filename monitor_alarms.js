/* monitor_alarms.js — patient-monitor alarm logic, shared by sim_patient.html
 * (which evaluates and sounds the alarms) and sim_control.html (whose debrief
 * reads the log they leave behind). window.MonitorAlarms.
 *
 * Pure logic only: no DOM, no audio, no network, and no dependency on any
 * other file, same posture as patient_voice.js. The page owns the sounds,
 * the flashing and the limits panel.
 *
 * Model, deliberately close to a real monitor:
 * - An alarm only exists for something actually connected. No ECG leads, no
 *   HR or rhythm alarm; no probe, no SpO2 alarm. The caller passes what is
 *   applied.
 * - Two priorities. HIGH (red, "***") is life-threatening and cannot be
 *   switched off: asystole, VF/VT, VT, extreme brady/tachy, desaturation.
 *   MEDIUM (yellow, "**") is a limit breach, and each parameter's medium
 *   alarms can be switched off by the student, as on a real device.
 * - A lethal rhythm alarm replaces the HR limit alarms rather than sitting
 *   beside them, the way real arrhythmia analysis does.
 * - Onset and clear both need the condition to hold for a few seconds, so a
 *   value sitting on a limit doesn't make the alarm flicker. NIBP is the
 *   exception: it is a one-off reading, so it alarms the moment a reading
 *   lands outside the limits and stays until a later reading is inside them.
 */
(function () {
  'use strict';

  // Per-category default limits. Admin-editable through sim_config_schema.js
  // (`alarms` section) — and as everywhere else, the schema copy is the one
  // that runs; these are only the fallback if the config never loads.
  const DEFAULT_LIMITS = {
    adult:  { HR_low: 50,  HR_high: 120, SpO2_low: 90, SpO2_desat: 80, EtCO2_low: 25, EtCO2_high: 50, NIBP_low: 90, NIBP_high: 160 },
    paed:   { HR_low: 70,  HR_high: 160, SpO2_low: 90, SpO2_desat: 80, EtCO2_low: 25, EtCO2_high: 50, NIBP_low: 75, NIBP_high: 140 },
    infant: { HR_low: 100, HR_high: 180, SpO2_low: 90, SpO2_desat: 80, EtCO2_low: 25, EtCO2_high: 50, NIBP_low: 60, NIBP_high: 110 }
  };
  const PAED_AGE_BELOW = 12;   // years; matches the defib dosing's paediatric cut-off
  const INFANT_AGE_BELOW = 1;

  const settings = {
    EXTREME_HR_DELTA: 20,    // extreme brady/tachy sit this far beyond the HR limits (Philips' default)
    ONSET_DELAY_MS: 5000,
    CLEAR_DELAY_MS: 3000,
    PAUSE_MS: 120000
  };

  // The rows of the limits panel: what can be set, in what steps, within
  // what bounds. `offable` is the parameter's MEDIUM alarms only.
  const LIMIT_ROWS = [
    { param: 'HR',    label: 'HR',        unit: 'bpm',  keys: [['HR_low', 'Low'], ['HR_high', 'High']],       step: 5, min: 20, max: 250, offable: true },
    { param: 'SpO2',  label: 'SpO₂',  unit: '%',    keys: [['SpO2_low', 'Low']],                         step: 1, min: 50, max: 100, offable: true },
    { param: 'SpO2',  label: 'Desat',     unit: '%',    keys: [['SpO2_desat', 'Low']],                       step: 1, min: 50, max: 99,  offable: false },
    { param: 'EtCO2', label: 'EtCO₂', unit: 'mmHg', keys: [['EtCO2_low', 'Low'], ['EtCO2_high', 'High']], step: 1, min: 5,  max: 99,  offable: true },
    { param: 'NIBP',  label: 'NBP sys',   unit: 'mmHg', keys: [['NIBP_low', 'Low'], ['NIBP_high', 'High']],   step: 5, min: 40, max: 260, offable: true }
  ];
  const PARAM_LABELS = { HR: 'HR', SpO2: 'SpO₂', EtCO2: 'EtCO₂', NIBP: 'NBP' };
  const LIMIT_LABELS = {
    HR_low: 'HR low', HR_high: 'HR high', SpO2_low: 'SpO₂ low', SpO2_desat: 'Desat',
    EtCO2_low: 'EtCO₂ low', EtCO2_high: 'EtCO₂ high', NIBP_low: 'NBP sys low', NIBP_high: 'NBP sys high'
  };

  // ECG engine keys (ecg_engine.js mapRhythm) that raise a rhythm alarm.
  const RHYTHM_ALARMS = {
    asys: { id: 'asystole', label: 'ASYSTOLE' },
    vf:   { id: 'vf',       label: 'VFIB/VTACH' },
    vt:   { id: 'vt',       label: 'VTACH' }
  };

  function categoryForAge(years) {
    if (years == null || isNaN(years)) return 'adult';
    if (years < INFANT_AGE_BELOW) return 'infant';
    if (years < PAED_AGE_BELOW) return 'paed';
    return 'adult';
  }

  // A fresh limits object for a patient category. `off` is per parameter.
  function defaultLimits(category) {
    const base = DEFAULT_LIMITS[category] || DEFAULT_LIMITS.adult;
    return Object.assign({}, base, { category: DEFAULT_LIMITS[category] ? category : 'adult', off: { HR: false, SpO2: false, EtCO2: false, NIBP: false } });
  }

  // Missing keys (an older saved object, or a key added since) take the
  // category default rather than turning into NaN comparisons.
  function normaliseLimits(saved) {
    const cat = saved && DEFAULT_LIMITS[saved.category] ? saved.category : 'adult';
    const out = defaultLimits(cat);
    if (!saved) return out;
    Object.keys(DEFAULT_LIMITS.adult).forEach(k => { if (typeof saved[k] === 'number' && isFinite(saved[k])) out[k] = saved[k]; });
    if (saved.off) Object.keys(out.off).forEach(p => { out.off[p] = !!saved.off[p]; });
    return out;
  }

  // Applies an admin config. `limitsByCategory` is { adult: {...}, paed, infant };
  // `cfgSettings` any subset of `settings`. Mutates in place (see
  // PatientVoice.applyConfigOverrides for why that matters for anything
  // holding a reference).
  function applyConfigOverrides(limitsByCategory, cfgSettings) {
    if (limitsByCategory) Object.keys(DEFAULT_LIMITS).forEach(cat => {
      const src = limitsByCategory[cat];
      if (!src) return;
      Object.keys(DEFAULT_LIMITS[cat]).forEach(k => { if (typeof src[k] === 'number') DEFAULT_LIMITS[cat][k] = src[k]; });
    });
    if (cfgSettings) Object.keys(settings).forEach(k => { if (typeof cfgSettings[k] === 'number') settings[k] = cfgSettings[k]; });
  }

  // Every alarm condition true right now. inputs:
  //   applied: { ecg, spo2, etco2, bp } — booleans, what is connected
  //   hr, spo2, etco2 — numbers as displayed
  //   rhythmKey — the ECG engine key currently drawn
  //   nibpSys — the last completed NIBP systolic, or null
  function evaluate(inputs, limits) {
    const L = limits;
    const out = [];
    const ap = inputs.applied || {};
    if (ap.ecg) {
      const rh = RHYTHM_ALARMS[inputs.rhythmKey];
      if (rh) {
        out.push({ id: rh.id, priority: 'high', label: rh.label, param: 'HR' });
      } else if (typeof inputs.hr === 'number') {
        const hr = inputs.hr;
        if (hr < L.HR_low - settings.EXTREME_HR_DELTA) out.push({ id: 'hr_extreme_low', priority: 'high', label: 'EXTREME BRADY ' + hr, param: 'HR' });
        else if (hr > L.HR_high + settings.EXTREME_HR_DELTA) out.push({ id: 'hr_extreme_high', priority: 'high', label: 'EXTREME TACHY ' + hr, param: 'HR' });
        else if (!L.off.HR && hr < L.HR_low) out.push({ id: 'hr_low', priority: 'medium', label: 'HR LOW ' + hr, param: 'HR' });
        else if (!L.off.HR && hr > L.HR_high) out.push({ id: 'hr_high', priority: 'medium', label: 'HR HIGH ' + hr, param: 'HR' });
      }
    }
    if (ap.spo2 && typeof inputs.spo2 === 'number') {
      const s = inputs.spo2;
      if (s < L.SpO2_desat) out.push({ id: 'desat', priority: 'high', label: 'DESAT ' + s, param: 'SpO2' });
      else if (!L.off.SpO2 && s < L.SpO2_low) out.push({ id: 'spo2_low', priority: 'medium', label: 'SpO₂ LOW ' + s, param: 'SpO2' });
    }
    if (ap.etco2 && !L.off.EtCO2 && typeof inputs.etco2 === 'number') {
      const e = inputs.etco2;
      if (e < L.EtCO2_low) out.push({ id: 'etco2_low', priority: 'medium', label: 'EtCO₂ LOW ' + e, param: 'EtCO2' });
      else if (e > L.EtCO2_high) out.push({ id: 'etco2_high', priority: 'medium', label: 'EtCO₂ HIGH ' + e, param: 'EtCO2' });
    }
    if (ap.bp && !L.off.NIBP && typeof inputs.nibpSys === 'number') {
      const b = inputs.nibpSys;
      if (b < L.NIBP_low) out.push({ id: 'nibp_low', priority: 'medium', label: 'NBP SYS LOW ' + b, param: 'NIBP', immediate: true });
      else if (b > L.NIBP_high) out.push({ id: 'nibp_high', priority: 'medium', label: 'NBP SYS HIGH ' + b, param: 'NIBP', immediate: true });
    }
    return out;
  }

  // Applies onset/clear delays. Feed it evaluate()'s output every tick;
  // it returns the alarms that are actually ACTIVE (highest priority first)
  // plus the on/off transitions that happened this call, for the log.
  function createTracker() {
    const pending = {};  // id -> first ms the condition was seen
    const clearing = {}; // id -> first ms the active alarm's condition was absent
    const active = {};   // id -> condition (label refreshed every update)
    return {
      update(conditions, nowMs) {
        const events = [];
        const seen = {};
        conditions.forEach(c => {
          seen[c.id] = c;
          delete clearing[c.id];
          if (active[c.id]) { active[c.id] = c; return; }
          if (pending[c.id] == null) pending[c.id] = nowMs;
          if (c.immediate || nowMs - pending[c.id] >= settings.ONSET_DELAY_MS) {
            active[c.id] = c;
            delete pending[c.id];
            events.push({ type: 'on', id: c.id, label: c.label, priority: c.priority });
          }
        });
        Object.keys(pending).forEach(id => { if (!seen[id]) delete pending[id]; });
        Object.keys(active).forEach(id => {
          if (seen[id]) return;
          const c = active[id];
          if (clearing[id] == null) clearing[id] = nowMs;
          if (c.immediate || nowMs - clearing[id] >= settings.CLEAR_DELAY_MS) {
            delete active[id];
            delete clearing[id];
            events.push({ type: 'off', id, label: c.label, priority: c.priority });
          }
        });
        return { active: sortByPriority(Object.values(active)), events };
      },
      // Silently forget everything (no 'off' events) — for a scenario that
      // ended or a monitor that is no longer shown.
      reset() { [pending, clearing, active].forEach(o => Object.keys(o).forEach(k => delete o[k])); }
    };
  }

  function sortByPriority(list) {
    return list.slice().sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1));
  }

  // --- Log ------------------------------------------------------------------
  // The patient device appends entries to sim_sessions.monitor_alarms.log;
  // every entry carries atMin (scenario minutes, same clock as treatments'
  // givenAtMin). Kinds:
  //   alarm   {id, label, priority}         alarm became active
  //   clear   {id, label, priority}         alarm stopped
  //   pause   {}                             alarm audio paused
  //   resume  {reason: 'manual'|'timeout'}   alarm audio back on
  //   limit   {key, from, to}                a limit was changed
  //   off     {param, on: false|true}        a parameter's alarms switched off/on
  //   reset   {}                             limits restored to defaults
  //   sound   {on}                           monitor sound switched off/on (device setting)

  function fmtDur(min) {
    if (min < 1) return Math.max(1, Math.round(min * 60)) + 's';
    return min.toFixed(1) + ' min';
  }

  // Turns the raw log into debrief lines: each alarm as one line with its
  // duration (or "still active"), and every switch-off / pause as its own
  // line. Returns [{text, atMin, priority?}], chronological. Factual only,
  // like the rest of the debrief: no "should have".
  function debriefItems(log, endMin) {
    const items = [];
    const open = {};
    (log || []).slice().sort((a, b) => a.atMin - b.atMin).forEach(e => {
      if (e.kind === 'alarm') {
        const it = { text: '', atMin: e.atMin, priority: e.priority, label: e.label };
        open[e.id] = it;
        items.push(it);
      } else if (e.kind === 'clear') {
        const it = open[e.id];
        if (it) { it.until = e.atMin; delete open[e.id]; }
      } else if (e.kind === 'pause') {
        items.push({ text: 'Alarm audio paused', atMin: e.atMin, kind: 'pause' });
      } else if (e.kind === 'resume') {
        items.push({ text: e.reason === 'timeout' ? 'Alarm audio pause ran out' : 'Alarm audio un-paused', atMin: e.atMin, kind: 'pause' });
      } else if (e.kind === 'limit') {
        items.push({ text: `${LIMIT_LABELS[e.key] || e.key} limit changed ${e.from} → ${e.to}`, atMin: e.atMin, kind: 'limit' });
      } else if (e.kind === 'off') {
        items.push({ text: `${PARAM_LABELS[e.param] || e.param} alarms switched ${e.on ? 'back on' : 'OFF'}`, atMin: e.atMin, kind: 'off' });
      } else if (e.kind === 'reset') {
        items.push({ text: 'Alarm limits restored to defaults', atMin: e.atMin, kind: 'limit' });
      } else if (e.kind === 'sound') {
        items.push({ text: e.on ? 'Monitor sound switched back on' : 'Monitor sound switched OFF', atMin: e.atMin, kind: 'off' });
      }
    });
    items.forEach(it => {
      if (it.label == null) return;
      const tag = it.priority === 'high' ? '***' : '**';
      const dur = it.until != null ? 'for ' + fmtDur(it.until - it.atMin)
        : (endMin != null ? 'still active at end (' + fmtDur(Math.max(0, endMin - it.atMin)) + ')' : 'still active');
      it.text = `${tag} ${it.label} — ${dur}`;
    });
    return items;
  }

  window.MonitorAlarms = {
    DEFAULT_LIMITS, LIMIT_ROWS, LIMIT_LABELS, PARAM_LABELS, RHYTHM_ALARMS, settings,
    categoryForAge, defaultLimits, normaliseLimits, applyConfigOverrides,
    evaluate, createTracker, debriefItems
  };
})();
