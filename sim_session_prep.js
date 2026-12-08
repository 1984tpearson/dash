// Preparing and creating a live sim session for a scenario: the starting
// vitals, the AI-projected untreated course (cached per scenario), the V4
// orientation profile, and the new session row. Shared by sim_control.html
// (one patient) and mci.html (every patient of a mass casualty incident at
// once), so there is one copy of the timeline prompt's user message, the
// offsets-to-overrides conversion and the session row shape.
//
// Everything page-specific arrives in `env`:
//   getAnthropicKey()            -> key string
//   sbFetch(path, opts)          -> PostgREST helper ({method, body, prefer})
//   tables                       -> { sessions, timelines } (SIM_TABLES)
//   models                       -> { sonnet, haiku }
//   thinkingFor(model), declineReason(data)
//   onUsage(model, usage, label) -> cost/usage logging
//   prompts                      -> { untreated, orientation } (admin-resolved)
//   onBuildStart/onBuildEnd      -> optional, around a cache-miss AI build
// Depends on sim_engine.js (SimEngine.cleanSpontaneousLines) and nothing else.
// The three trajectory calls stay Sonnet-only; see CLAUDE.md.
(function (global) {
// Real-world date/time, distinct from the scenario's own simulated clock
// (elapsed minutes since arrival) — every AI call below reasons about
// simulated time already, but none of them otherwise know what the actual
// current date is, which matters for anything genuinely time-sensitive
// (seasonal presentations, a "recent guideline update" the model might
// otherwise reason about using its training-cutoff assumptions, etc).
function currentDateTimeContext() {
  // NOTE: timeZoneName throws when combined with dateStyle/timeStyle on at
  // least some Chromium builds ("Invalid option : option") — verified this
  // the hard way, so deliberately left out rather than reintroduced.
  return new Date().toLocaleString('en-AU', { dateStyle: 'full', timeStyle: 'short' });
}

// Pulls the JSON object out of an AI response even if it's wrapped in code
// fences or has stray prose before/after — more forgiving than a bare
// JSON.parse(text), which fails outright on anything but a pure JSON string.
function extractJsonObject(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) throw new Error('no JSON object found in response');
  return JSON.parse(text.slice(start, end + 1));
}

function genCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// --- Parse the verbal-scenario vitals shape into sim_engine's numeric keys --
// Scenario vitals are free-text-ish strings (e.g. BP:"148/90", EtCO2:"38 mmHg")
// meant for display in the assessment tool — this pulls the numbers out
// deterministically (no AI involved) so arrival vitals are exactly what the
// scenario says, never re-interpreted.
function parseScenarioVitals(scenario) {
  const v = scenario.vitals || {};
  const num = (s) => { const m = String(s == null ? '' : s).match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; };
  const bpMatch = String(v.BP || '').match(/(\d+)\s*\/\s*(\d+)/);
  const gcs = v.GCS || {};
  const hrParsed = num(v.HR);
  // A patient already pulseless at arrival (a literal "0" in the scenario's
  // own authored HR) can't have a real BP or SpO2 reading — zero perfusion
  // means unrecordable, not a healthy adult's numbers. Scenarios documenting
  // that as text ("Unrecordable", "Nil") have no digits for bpMatch/num() to
  // find, so without this they'd silently fall back to the healthy-adult
  // defaults below instead of 0 — handing generateSimTimeline() a starting
  // snapshot that's already physiologically contradictory (HR 0 but BP
  // 120/80), which it can then only "fix" by inventing a slow decline over
  // the first several minutes instead of starting flat like HR/RR do.
  const arrestedAtArrival = hrParsed === 0;
  return {
    HR: hrParsed ?? 90,
    RR: num(v.RR) ?? 18,
    SpO2: num(v.SpO2) ?? (arrestedAtArrival ? 0 : 97),
    EtCO2: num(v.EtCO2) ?? (arrestedAtArrival ? 0 : 38),
    BPsys: bpMatch ? parseInt(bpMatch[1], 10) : (arrestedAtArrival ? 0 : 120),
    BPdia: bpMatch ? parseInt(bpMatch[2], 10) : (arrestedAtArrival ? 0 : 80),
    temp: num(v.Temp) ?? 36.8,
    bgl: num(v.BGL) ?? 5.5,
    ketones: num(v.Ketones) ?? 0.1,
    // Newer scenarios carry a real PainScore (0-10, from generator.html) —
    // older ones predate that field, so leave it null and let the AI
    // estimate a starting value from the presentation instead (see below).
    pain: typeof v.PainScore === 'number' ? v.PainScore : null,
    // Same pattern for NauseaScore — a newer field, so most existing
    // scenarios predate it and fall to the AI estimate below.
    nausea: typeof v.NauseaScore === 'number' ? v.NauseaScore : null,
    gcsE: typeof gcs.E === 'number' ? gcs.E : 4,
    gcsV: typeof gcs.V === 'number' ? gcs.V : 5,
    gcsM: typeof gcs.M === 'number' ? gcs.M : 6,
    // Agitation is the one baseline that may legitimately be ABSENT rather
    // than defaulted — null means "not a thing in this scenario" and keeps
    // the whole feature invisible (no tile, no trace, no prompt text). Only a
    // scenario that authored a real SAT gets a number. See SimEngine.getSatAt.
    sat: typeof v.SAT === 'number' ? Math.min(3, Math.max(0, v.SAT)) : null
  };
}

// The scenario's authored presenting rhythm (generator.html's "Rhythm"
// field, e.g. "SVT", "Sinus tachycardia") — plenty of scenarios start with
// an abnormal rhythm already showing, not just one reached later via a
// treatment/scripted event. '—' is the generator's own placeholder for
// "not set", not a real value.
function parseScenarioStartingRhythm(scenario) {
  const r = String((scenario.vitals && scenario.vitals.Rhythm) || '').trim();
  return (r && r !== '—') ? r : null;
}

// Default system prompts. Admin overrides (sim_config_admin.html, schema copy
// in sim_config_schema.js) are resolved by each page and passed in env.prompts.
var UNTREATED_PROJECTION_PROMPT = "You are projecting how a paramedic training patient's vital signs would change over time, assuming the treating crew gives NO treatment at all. This feeds a training simulator's trajectory graph.\n\nGround everything in the scenario's actual provisional diagnosis and clinical picture — do not invent a different condition. Only vitals that would plausibly change from this condition's natural progression should have entries; omit any vital that would reasonably stay flat.\n\nProject all the way to the condition's genuine untreated endpoint if that would realistically occur — including cardiac/respiratory arrest (vitals reaching true arrest values: BP 0/0, RR 0, EtCO2 near 0, GCS 3, and HR 0 for a genuinely rhythm-less arrest — asystole or VF; if the arrest rhythm is PEA or pulseless ventricular tachycardia, HR must instead reflect that rhythm's own real, organized rate, not 0, since both have electrical activity despite no pulse) where the diagnosis and timeframe make that the honest outcome. Do not stop short at a \"critical but stable\" plateau if arrest would actually follow. Cap the total timeline at 60 minutes — if the natural course would take longer than that to reach arrest, project only as far as 60 minutes and leave the patient critically deteriorated rather than extending further.\n\nReturn ONLY valid JSON, no prose, in exactly this shape:\n{\"startingPain\": 0, \"startingNausea\": 0, \"overrides\": {\"HR\": [{\"targetValue\":0,\"startMin\":0,\"endMin\":0}], \"RR\": [], \"SpO2\": [], \"EtCO2\": [], \"BPsys\": [], \"BPdia\": [], \"temp\": [], \"bgl\": [], \"ketones\": [], \"pain\": [], \"nausea\": [], \"gcsE\": [], \"gcsV\": [], \"gcsM\": []}, \"rhythm\": [{\"label\":\"ventricular fibrillation\",\"startMin\":22}], \"spontaneousLines\": [{\"text\":\"...\", \"distressMin\":0, \"distressMax\":1}]}\n\nRules:\n- Times are minutes elapsed since the crew arrived on scene (arrival = minute 0). Use as much of the 0-60 minute window as the condition genuinely needs — a rapidly fatal presentation may reach arrest in under 10 minutes; a slower one may need the full 60.\n- Each array entry is a transition: the vital moves toward targetValue between startMin and endMin, then holds/continues drifting from there — a deteriorating condition typically needs 2-4 sequential entries per affected vital, each startMin >= the previous entry's endMin.\n- gcsE range 1-4, gcsV range 1-5, gcsM range 1-6 — never exceed these.\n- Omit a vital's key entirely if it should stay flat.\n- Base direction/rate of change on the specific provisional diagnosis, key history, and flags given.\n- startingPain: a 0-10 estimate of the patient's pain at arrival, consistent with the presentation (0 if not a pain-related complaint).\n- startingNausea: a 0-10 estimate of the patient's nausea at arrival, independent of pain (0 if not a relevant feature — a fracture can hurt without nausea, gastro can nauseate without much pain).\n- 'rhythm' is optional and is about what happens AFTER arrival — the patient's presenting rhythm at minute 0 is supplied to you separately and already handled, don't repeat it here. Only include a 'rhythm' entry if the untreated natural course would genuinely change it later (e.g. an unstable rhythm deteriorating into arrest, or a documented arrhythmia spontaneously resolving) — cardiac/respiratory arrest in your vitals ALWAYS needs a matching rhythm entry at the same minute (never leave it ambiguous between asystole/VF/PEA/pulseless VT) — and if that rhythm is ventricular tachycardia, the entry MUST say \"pulseless ventricular tachycardia\" explicitly, never a bare \"ventricular tachycardia\" (which the simulator reads as a genuinely perfusing, non-arrest rhythm). Same shape and terminology as the vitals overrides: {\"label\": \"<standard clinical rhythm name>\", \"startMin\": <minutes from arrival>}, holding until the next entry (yours or a later one from a treatment/event).\n- Whenever the natural course you're projecting reaches arrest (a 'rhythm' entry for VF/pulseless VT/asystole/PEA), the TRANSITION into that rhythm is near-instant regardless of what shape the deterioration took beforehand — a steady climb, a climb that then declines, a slow plateau that suddenly crashes, whatever the clinical picture actually calls for. Once the rhythm genuinely turns, there is no cardiac output from that moment on, so HR (0 for asystole/VF; a real organized rate instead of 0 for PEA/pulseless VT — see the rhythm rule above), BPsys/BPdia, SpO2, EtCO2, RR and GCS must all collapse to their arrest values within a handful of seconds of each other, at the SAME minute as the 'rhythm' entry — never a continued slow ramp alongside a rhythm entry that started earlier. E.g. a correctly chained HR set reaching arrest at minute 22 (whatever value HR happened to be at immediately beforehand, here 170): [{\"targetValue\":170,\"startMin\":18,\"endMin\":22},{\"targetValue\":0,\"startMin\":22,\"endMin\":22.05},{\"targetValue\":0,\"startMin\":22.05,\"endMin\":60}] — the last pre-arrest entry ending at minute 22, then the near-instant collapse, then a flat hold to the edge of the projection. The same two-step collapse-then-hold pattern applies to every other vital arrest implies, all landing at that same minute-22 transition — submitting only the HR chain while leaving BP/RR/SpO2/EtCO2/GCS still gradually declining past that point is wrong even though HR alone looks done. An active pain/nausea score must ALSO cut to 0 at that same transition, in lockstep with GCS — an unconscious, pulseless patient cannot report either.\n- spontaneousLines: 4-8 short (one sentence each), first-person, in-character things this patient might say or moan UNPROMPTED — not answering a question, not reporting a finding, just what would spontaneously come out of them given how they feel (a groan of pain, asking when help is coming, worry about a pet/family member, a passing comment about their surroundings). Never reveal the provisional diagnosis, vitals, or clinical reasoning — only what the patient themselves would plausibly say or perceive. Cover the range of how this patient will plausibly feel across the whole untreated course you just projected (an early line might be mildly worried, a late one barely coherent with distress), not only their state at minute 0. Each line needs distressMin/distressMax (0-3: 0=comfortable/no complaints, 1=mild discomfort/anxiety, 2=moderate pain/distress, 3=severe/critical distress) marking which part of that range it fits. Always assume the patient CAN speak coherently when writing these — the simulator itself substitutes generic moans/fragments whenever the patient's actual consciousness level wouldn't support clear speech, so don't hedge for that here.\n- This is a training placeholder pending clinical review, not a validated clinical model — use sound general physiological reasoning for the given diagnosis.";

var ORIENTATION_PROFILE_PROMPT = "You are setting up a paramedic training patient whose GCS Verbal score is 4 (confused conversation) — they hold a real conversation but are disoriented. Decide, ONCE, exactly what this specific patient is and isn't confused about, so the simulator can answer consistently every time the crew asks.\n\nGround it in this patient: their age, condition, medications, and where they were found. A hypoglycaemic 30-year-old, a post-ictal teenager and an 85-year-old with a UTI are confused in different ways.\n\nReturn ONLY valid JSON, no prose, in exactly this shape:\n{\"time\": {\"believes\": \"...\", \"correct\": false}, \"date\": {\"believes\": \"...\", \"correct\": false}, \"place\": {\"believes\": \"...\", \"correct\": true}, \"person\": {\"believes\": \"...\", \"correct\": false}, \"event\": {\"believes\": \"...\", \"correct\": false}}\n\nRules:\n- 'believes' is written from the outside, describing what they think, e.g. \"that it is late evening, around 9pm\" or \"that the paramedic is her son Peter\". Short phrases, not sentences the patient would say.\n- 'correct' true means they have that domain RIGHT — include it anyway, so the simulator knows to answer it accurately.\n- Real disorientation is patchy, not total. Get 1-3 domains WRONG and leave the rest correct. Time and date are the most commonly affected; person is the most severe and should only be wrong on a genuinely obtunded or elderly/demented picture. Never mark all five wrong.\n- Wrong beliefs must be plausible for THIS person's own life — a familiar place, a real relative, a time of day they would ordinarily be somewhere. Never surreal or random.\n- Keep it internally consistent: if they think it is the evening, do not also have them think they are at a morning appointment.\n\n- Training placeholder pending clinical review, not a validated clinical model.";

// --- AI timeline generation -------------------------------------------------
// Projects vitals forward from arrival (minute 0) assuming NO treatment is
// given, grounded in the scenario's own provisional dx/history/flags. All
// starting vitals come from parseScenarioVitals(), never from the AI; the AI's
// startingPain/startingNausea guess only fills in a scenario that authored none.
async function generateSimTimeline(scenario, guidance, env) {
  const startingVitals = parseScenarioVitals(scenario);
  const startingRhythm = parseScenarioStartingRhythm(scenario);
  const apiKey = await env.getAnthropicKey();
  const aiModel = env.models.sonnet;

  const systemPrompt = env.prompts.untreated;

  const userPrompt = `Current real-world date/time: ${currentDateTimeContext()}
Scenario: ${scenario.title || ''}
Provisional diagnosis: ${scenario.provisional || 'unspecified'}
CPG: ${scenario.cpg || 'unspecified'}
Category: ${scenario.category || ''} / ${scenario.subcategory || ''}
Medical history: ${(scenario.medical_conditions || []).filter(Boolean).join(', ') || 'none documented'}
Medications: ${(scenario.medications || []).filter(Boolean).join(', ') || 'none documented'}
Allergies: ${scenario.allergies || 'none documented'}
Flags: ${JSON.stringify(scenario.flags || [])}
Patient: ${(scenario.patient_meta && scenario.patient_meta.name) || 'unnamed'}, mood: ${(scenario.patient_meta && scenario.patient_meta.mood) || 'not specified'}
Starting vitals at arrival (minute 0): ${JSON.stringify(startingVitals)}
Presenting cardiac rhythm at arrival (minute 0, already handled — react to it, don't restate it): ${startingRhythm || 'not specified — assume an ordinary sinus rhythm at this HR unless the diagnosis implies otherwise'}

Project the deterioration/progression from these starting vitals assuming no treatment is given.`;
  // Admin's Regenerate Timeline guidance (see confirmRegenTimeline). Goes in
  // the USER turn, not the system prompt, so an admin-edited
  // UNTREATED_PROJECTION_PROMPT still applies unchanged underneath it.
  // Deliberately not persisted anywhere — it's a one-off correction.
  const userPromptFinal = guidance
    ? userPrompt + `

Assessor guidance for this projection: ${guidance}
This comes from the instructor, who reviewed an earlier projection of this scenario and judged it clinically wrong. Follow it — it overrides your own judgement about the pace, severity and endpoint of the course — while still obeying every output-format and arrest-cascade rule above. It does not change the diagnosis or the starting vitals.`
    : userPrompt;

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: aiModel, ...env.thinkingFor(aiModel), max_tokens: 4096, system: systemPrompt, messages: [{ role: 'user', content: userPromptFinal }] })
  });
  if (!response.ok) { const e = await response.json().catch(() => ({})); throw new Error(e.error?.message || `Anthropic API error ${response.status}`); }
  const data = await response.json();
  env.onUsage(aiModel, data.usage, 'baseline timeline');
  if (env.declineReason(data)) throw new Error(env.declineReason(data));
  const text = (data.content || []).map(b => b.text || '').join('');
  let parsed;
  try {
    parsed = extractJsonObject(text);
  } catch (e) {
    throw new Error('AI returned an unparseable timeline' + (text ? ': ' + text.slice(0, 150).replace(/\s+/g, ' ') : ''));
  }

  if (startingVitals.pain === null) {
    startingVitals.pain = typeof parsed.startingPain === 'number' ? Math.min(10, Math.max(0, parsed.startingPain)) : 0;
  }
  if (startingVitals.nausea === null) {
    startingVitals.nausea = typeof parsed.startingNausea === 'number' ? Math.min(10, Math.max(0, parsed.startingNausea)) : 0;
  }

  // Store as OFFSETS from arrival (T0=0), not absolute times — the real
  // start_time_ms only exists once an actual session is created from this.
  // Hard-clamped to 60 min even though the prompt already asks for this, in
  // case the AI overshoots.
  const overridesOffset = {};
  Object.entries(parsed.overrides || {}).forEach(([key, arr]) => {
    if (!Array.isArray(arr)) return;
    overridesOffset[key] = arr
      .filter(ov => typeof ov.targetValue === 'number' && typeof ov.startMin === 'number' && typeof ov.endMin === 'number')
      .map(ov => ({
        targetValue: ov.targetValue,
        startOffsetMs: Math.min(60, Math.max(0, ov.startMin)) * 60000,
        endOffsetMs: Math.min(60, Math.max(0, ov.endMin)) * 60000
      }));
  });
  // Rhythm is a different shape (label/startOffsetMs, no target/end) and a
  // different question from the vitals above — this is only the untreated
  // course's LATER changes; the scenario's authored starting rhythm (if
  // any) is seeded separately in createSession() from scenario.vitals.Rhythm.
  if (Array.isArray(parsed.rhythm) && parsed.rhythm.length) {
    overridesOffset.rhythm = parsed.rhythm
      .filter(ev => typeof ev.label === 'string' && ev.label.trim() && typeof ev.startMin === 'number')
      .map(ev => ({ label: ev.label.trim(), startOffsetMs: Math.min(60, Math.max(0, ev.startMin)) * 60000 }));
  }

  const spontaneousLines = global.SimEngine.cleanSpontaneousLines(parsed.spontaneousLines);

  // Drop the key entirely rather than persisting sat:null — isAgitationScripted
  // tests for the key's presence, and a stored null would read as "authored".
  if (startingVitals.sat == null) delete startingVitals.sat;
  return { starting_vitals: startingVitals, timeline_overrides: overridesOffset, spontaneous_lines: spontaneousLines };
}

// The patient's fixed disorientation picture, used only at GCS-Verbal 4 (see
// patient_voice.js's orientationBlock()). Built once per scenario and cached in
// the same timelines row, so every student meets the same confused patient.
// Failure returns {} and V4 then simply runs unscripted.
async function buildOrientationProfile(scenario, env) {
  try {
    const apiKey = await env.getAnthropicKey();
    const userPrompt = `Patient: ${(scenario.patient_meta && scenario.patient_meta.name) || 'unnamed'}, age ${(scenario.patient_meta && scenario.patient_meta.age) != null ? scenario.patient_meta.age : 'unknown'}, ${(scenario.patient_meta && scenario.patient_meta.gender) || 'unspecified'}
Scenario: ${scenario.title || ''}
Provisional diagnosis: ${scenario.provisional || 'unspecified'}
Medical history: ${(scenario.medical_conditions || []).filter(Boolean).join(', ') || 'none documented'}
Medications: ${(scenario.medications || []).filter(Boolean).join(', ') || 'none documented'}
Where they were found / what they told the crew: ${scenario.arrival_hx || scenario.dispatch || ''}
Actual time of day in the scenario: ${(scenario.vitals && scenario.vitals.TimeOfDay) || 'unspecified'}

Decide this patient's fixed disorientation picture.`;
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: env.models.haiku, ...env.thinkingFor(env.models.haiku), max_tokens: 400, system: env.prompts.orientation, messages: [{ role: 'user', content: userPrompt }] })
    });
    if (!res.ok) return {};
    const data = await res.json();
    env.onUsage(env.models.haiku, data.usage, 'orientation profile');
    if (env.declineReason(data)) throw new Error(env.declineReason(data));
    const text = (data.content || []).map(b => b.text || '').join('').trim();
    const parsed = JSON.parse(text.replace(/^```(?:json)?|```$/g, '').trim());
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    console.warn('orientation profile generation failed — V4 falls back to unscripted confusion:', e);
    return {};
  }
}

// Cache lookup/build for a scenario's sim timeline, keyed on the scenario's
// updated_at so editing the scenario invalidates it.
async function getOrBuildTimeline(scenario, env) {
  const cached = await env.sbFetch(`${env.tables.timelines}?scenario_id=eq.${encodeURIComponent(scenario.id)}&select=*`, { method: 'GET' });
  if (cached.length && cached[0].source_updated_at === scenario.updated_at) {
    return cached[0];
  }
  // Only the cache-miss path below is an actual AI call — a cache hit
  // above returns before this, deliberately not flagged as "thinking".
  if (env.onBuildStart) env.onBuildStart();
  let built;
  try {
    built = await generateSimTimeline(scenario, null, env);
  } finally {
    if (env.onBuildEnd) env.onBuildEnd();
  }
  const row = {
    scenario_id: scenario.id,
    starting_vitals: built.starting_vitals,
    timeline_overrides: built.timeline_overrides,
    spontaneous_lines: built.spontaneous_lines,
    orientation_profile: await buildOrientationProfile(scenario, env),
    source_updated_at: scenario.updated_at
  };
  await env.sbFetch(`${env.tables.timelines}?on_conflict=scenario_id`, {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=representation',
    body: JSON.stringify(row)
  });
  return row;
}

// Cached timeline (offsets from arrival) -> a session's absolute overrides.
// Shared by createSession() and confirmRegenTimeline().
function timelineToSessionOverrides(timelineOverrides, scenario, startMs) {
  const overrides = {};
  Object.entries(timelineOverrides || {}).forEach(([key, arr]) => {
    if (key === 'rhythm') return; // different shape — combined with the scenario's authored starting rhythm below
    overrides[key] = (arr || []).map(ov => ({
      targetValue: ov.targetValue,
      startMs: startMs + ov.startOffsetMs,
      endMs: startMs + ov.endOffsetMs
    }));
  });
  // Seed the rhythm timeline with whatever the scenario was actually
  // authored to present with (e.g. "SVT") so the ECG/graph indicator is
  // populated from minute 0 — plenty of scenarios don't start in plain
  // sinus rhythm, and that shouldn't depend on a treatment or scripted
  // event happening first. Any later untreated-course rhythm change the
  // AI projected (e.g. deteriorating to arrest) follows after it.
  const startingRhythm = parseScenarioStartingRhythm(scenario);
  const futureRhythm = ((timelineOverrides && timelineOverrides.rhythm) || [])
    .map(ev => ({ label: ev.label, startMs: startMs + ev.startOffsetMs }));
  overrides.rhythm = (startingRhythm ? [{ label: startingRhythm, startMs }] : []).concat(futureRhythm);
  return overrides;
}

// The row a brand-new session is created with: paused at creation, not yet
// started, clock frozen at startMs until Start folds the wait into
// total_paused_ms. Key order matches what sim_control.html always sent.
function newSessionRow(scenario, timeline, code, startMs) {
  const overrides = timelineToSessionOverrides(timeline.timeline_overrides, scenario, startMs);
  return {
    overrides,
    body: {
      session_code: code,
      scenario_id: scenario.id,
      baseline: timeline.starting_vitals,
      start_time_ms: startMs,
      treatments: [],
      overrides,
      baseline_overrides: overrides,
      previous_overrides: overrides,
      spontaneous_lines: timeline.spontaneous_lines || [],
      orientation_profile: timeline.orientation_profile || {},
      instant_mode: false,
      has_started: false,
      is_paused: true,
      paused_at_ms: startMs,
      total_paused_ms: 0
    }
  };
}

// Inserts a new session for a scenario whose timeline is already prepared,
// retrying on the rare session_code collision. `extra` adds columns (mci.html
// uses it for incident_session). Returns { code, startMs, overrides }.
async function insertSession(scenario, timeline, env, extra) {
  let lastErr = null;
  for (let attempts = 0; attempts < 5; attempts++) {
    const code = genCode();
    const startMs = Date.now();
    const row = newSessionRow(scenario, timeline, code, startMs);
    try {
      await env.sbFetch(`${env.tables.sessions}`, { method: 'POST', body: JSON.stringify(Object.assign(row.body, extra || {})) });
      return { code, startMs, overrides: row.overrides };
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Could not create a session.');
}

  global.SimSessionPrep = {
    UNTREATED_PROJECTION_PROMPT, ORIENTATION_PROFILE_PROMPT,
    currentDateTimeContext, extractJsonObject, genCode,
    parseScenarioVitals, parseScenarioStartingRhythm,
    generateSimTimeline, buildOrientationProfile, getOrBuildTimeline,
    timelineToSessionOverrides, newSessionRow, insertSession
  };
})(typeof window !== 'undefined' ? window : this);
