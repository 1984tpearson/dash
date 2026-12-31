# dash — Paramedic Training Simulation Tools

A collection of standalone HTML/JS tools for EMS/paramedic training. No
build step — everything is loaded either as static files (GitHub Pages,
auto-deploys on push to `main` via `.github/workflows/static.yml`) or as
absolute `https://1984tpearson.github.io/dash/...` `<script src>` references
between the tools themselves (not relative paths — matters when testing
locally, since a plain `python3 -m http.server` won't serve those cross-file
references without intercepting/redirecting them).

This repo is a fresh duplicate of the old `AV` repo (single-commit history,
duplicated deliberately to shed the Ambulance Victoria branding/name — see
the Gotchas entry below on remaining AV references still baked into the
content itself).

**`index.html` is the DASH verbal scenario assessment tool** — the main page,
served at the Pages root. It used to live at `scenario.html`, with `index.html`
being the small "other tools" landing grid; the two were swapped (Aug 2026) so
the site root lands on the tool itself rather than a link menu. The landing
grid is now `tools.html` (linked as "More Tools" in `nav.js`'s sidebar and as
"← Back to Tools" from `games.html`). **`scenario.html` still exists as a
deliberate redirect stub** — it forwards to `index.html` preserving the query
string, so previously shared `scenario.html?id=<uuid>` links keep working. It
is not dead code; don't remove it in a cleanup sweep.

**`about.html` is the public About page** (Dec 2026): a scroll-driven pitch
with toys (an ECG toy whose colour slowly drifts, a pretend reacting patient, an animated mass
casualty board). Order (Tim's choice): hero, Why DASH, case library, a "three formats"
overview, 1 Verbal Scenario, 2 Live Simulation, the ECG toy, then 3 Mass
Casualty Simulation. Each format has its own colour, with a floating
switcher between them. Mass casualty copy says several triage systems are
built in (including SMART), not SMART alone. Tim wants the three formats kept clearly
apart on this page. Screenshots live in `about/`. Linked from the nav.js
sidebar, the index.html footer and the tools.html footer. Keep it to the
pitch: no legal, pricing, competitor or AV content, never claim automatic
grading (scoring is the assessor's own marks), and describe the ECG the
way Tim put it: a dynamic, realistic ECG built into the whole system and
used in several places. Don't explain how it's made, and don't call it an
accurate or "real" ECG engine (see the ECG accuracy TODO). The ECG toy is
full width with no box, five rhythms (sinus, AF, VT, VF, inferior STEMI),
no Surprise me.

**Front page backdrop** (`#home-bg` in `index.html`, Dec 2026): the About
page's fixed grid and drifting glows, in the front page's own blues (Tim's
ask: About's style, front page's colour). It uses `--hero-*`, so it follows
the themes, and it only exists inside `#home-screen`.

**User-facing format names (Tim's choice, Dec 2026):** **Verbal Scenario**
(`index.html`'s fixed one-pass assessment view), **Live Simulation** (the
real-time sim, `sim_control.html` + `sim_patient.html`; formerly shown as
"Live Scenario") and **Mass Casualty Simulation** (`mci.html`). Use these in
any visible text. Internal names (`mode === 'live'`, `omm-live`, `sim_*`
files, `mci_*` tables, URL params) were deliberately left as they are.

Backend is Supabase (`sim_sessions`, `scenarios`, `scenario_sim_timelines`
tables; anon key is hardcoded client-side, this is a training tool not a
security boundary). The anon key being public is fine; **the AI and voice
keys are not** — see the Gotchas entry "AI and voice keys never reach a
browser". Three edge functions exist (`generate-avatar`,
`generate-featured-blurb`, `generate-popular-blurb`) — all unrelated to the
sim engine below; the latter two are covered in their own section further
down.

## Full screen (Dec 2026)

Tim wanted all of dash, the sim monitor most of all, full screen or as close
as the browser allows. `fullscreen.js` does it; `nav.js` loads it on every
nav page and adds a "Full screen" sidebar item. A `<span data-dash-fs-slot>`
in a topbar gets a button (sim_patient, sim_control, sim_selftest,
sim_combo, mci, monitor); `data-float` on the script tag gives a corner
button instead (ecg, games, quizotron). Browsers only allow full screen
after a tap, and drop it on every page change, so once it's on
(localStorage `dash_fullscreen`) the first tap on the next page puts it
back; leaving on purpose (button, Esc, Android back) turns it off. In an
iframe it draws nothing and passes taps up to the top page.
`manifest.webmanifest` (display `fullscreen`, icons in `icons/`) makes Add to
Home screen / Install open with no browser bars; the buttons hide there.
iPhone Safari has no page full screen (iPad has), so the button explains Add
to Home Screen. New pages: copy the manifest/theme-color/apple head block.

## SpO2 pleth wave (Dec 2026)

Tim asked for a pleth on the Live Simulation monitor (17 Dec 2026): blue (the
monitor's SpO2 `#4fc3f7`), shown while SpO2 is applied, hidden while the
12 lead grid is on screen ("Show Lead II" brings it back), with fixed
variations like the ECG. `pleth.js` (`PlethWave`) draws it in its own canvas
in `#ecg-display-wrap`, below the lead II strip and anchored to the bottom
of that box (Tim: "sit more toward the bottom of the screen"); `sim_patient.html`'s
`updatePleth()` drives it from `tick()`. Beat shape is the one Tim approved
from a sample: quarter-sine upstroke over ~12% of the beat, rounded fall to
~45% by 0.38, small dicrotic notch, slow fall `0.45*(1-s)^1.6`.
- **Timing:** with the ECG applied, `ECGEngine#setStripHook(fn)` (added for
  this) calls `fn(x, leadII, msPerColumn, width)` per rhythm strip column, so
  the pleth writes at the ECG's own x (sweeps line up) and finds each QRS by
  slope (25% of a fading peak, refractory 60% of the expected RR), starting a
  pulse ~180-250 ms later. So AF, ectopics, CHB and pacing follow the ECG. A
  short preceding interval gives a smaller pulse. With no ECG (or the engine
  quiet for 400 ms) it runs its own 6 s sweep and beats from HR, irregular
  for AF-type labels.
- **Height:** drops with systolic BP below 100 (to ~35% at 60), varies a
  little with breathing (more below 90 systolic). Flat for PEA, VF, asystole
  and pulseless VT (`SimEngine.classifyRhythmForPulse`); small compression
  waves while `overrides.cpr.active`.
- **Variations:** four presets (classic, elastic, stiff, cool: notch depth,
  peak shape, delay, height) picked from the avatar's seed, so a patient keeps
  the same pleth across reconnects and devices; plus small beat-to-beat wobble.
- With SpO2 on and no ECG yet, the "Apply ECG" cover shrinks to the ECG band
  so the pleth shows below it.

## Access levels: student, assessor, admin (Dec 2026)

- **Tester (Tim, 19 Dec 2026).** `profiles.role = 'tester'`, given by an admin
  like assessor. Sees what an admin sees, including features still in
  testing (`AVNav.seesTestFeatures()`: ECG Lab and Mass Casualty in the
  sidebar; mci.html lets testers in via `isTesterView()`), but none of the
  admin controls (Users, Usage & Costs, CPG Editor, Sim Config, service
  pack, View as, editing others' scenarios, featured/blurb/image buttons):
  every page's `isAdmin()` still means role 'admin' only. The database gives
  a tester assessor rights: every admin rule checks `is_admin()` (role =
  'admin'), and the edge functions check role === "admin". Admins can
  View as Tester. index.html's `isStudentView()` lists tester as staff.

Tim's spec (17 Dec 2026): three levels, with room for more. **Admin** and
**assessor** get the full site as before. **Student** gets self-directed
Live Simulation only. New sign-ups start as student; moving to assessor needs
an admin's approval. Accounts that existed before keep their access.

- **Where it lives:** `profiles.role` (`student` | `assessor` | `admin`, plus
  the legacy `user`, which every account had before levels and which means
  the same as assessor; it was deliberately not renamed). Default for new rows
  is `student`. `profiles.role_request` / `role_requested_at` hold a pending
  "make me an assessor" request. Migration
  `supabase/migrations/20261217000000_user_levels.sql` (applied to the live
  database 17 Dec 2026).
- **Who can change a level:** trigger `guard_profile_access_level` on
  `profiles`. Only an admin (`is_admin()`), or a server-side call with no user
  (`auth.uid()` null: the signup trigger, the service role), can change
  `role`. Anyone else's own insert is forced to `student` and their update
  keeps the old role; a student may only set `role_request` to `assessor` or
  clear it. Before this, the "Users can update own profile" policy let anyone
  make themselves admin from the browser console. Helpers:
  `current_access_level()`, `is_student()`.
- **Database limits on students:** restrictive policies `students_no_insert` /
  `students_no_update` / `students_no_delete` on `scenarios`, `mci_scenarios`,
  `mci_incidents`, `sim_config`, `scenario_corrections` (signed-in student
  requests can't change library content). **Limit:** those tables are still
  readable and writable with the public anon key by design (patient devices
  and the sim pages use it, and `sim_control.html`'s `sbFetch` sends the anon
  key, not the user's token), so this stops casual changes, not a determined
  student. Same for reading case answers. See the TODO.
- **Site side (`nav.js`):** `ACCESS_LEVELS` / `ASSIGNABLE_LEVELS` /
  `STUDENT_PAGES` at the top of the access block; add a level there.
  `AVNav.accessLevel()`, `isStudent()`, `isAdmin()`. A student opening any
  page not in `STUDENT_PAGES` is sent to `index.html` (in `init()`, after
  the profile loads; a cached level in localStorage `dash_access_level` hides
  the page before first paint to avoid a flash). `sim_control.html` is allowed
  for a student only inside `sim_selftest.html`'s iframe
  (`STUDENT_EMBED_PAGES`). Student menu: Home (index.html, student mode), Practise a case,
  Join a session, Settings, About. Settings → Access shows the level and lets a
  student ask for assessor access. Admins see "Users (N waiting for approval)",
  approve/decline at the top of Users, and can set anyone's access in Edit
  user (confirm before demoting yourself).
- **"View the site as" (admin only):** Settings → Access → View the site as
  Student / Assessor. Stored only in localStorage `dash_view_as`; the database
  still treats them as admin. A purple "Viewing as … · Back to admin" pill sits
  bottom right. Pages with their own admin check (index, generator, mci,
  cpg_editor, sim_config_admin, sim_control `checkIsAdmin`) also read
  `dash_view_as` so admin-only buttons hide. A new page-local admin check
  must do the same.
- **Student home = `index.html` in student mode (Tim: "the student page to
  look the same as the assessor version").** `isStudentView()` /
  `applyStudentMode()` put `body.student-mode` on: same library (featured,
  recently added, popular, favourites, categories, search), but
  `loadScenario`, `scenarioLinkClick` and random picks go to
  `sim_selftest.html?scenario=<id>` (`openStudentSim`). The Random Scenario
  tile opens an age group + presentation picker that links to
  `sim_selftest.html?random=1&age=&pres=`. `.staff-only` (Create New
  Scenario, My Scenarios, Generate) is hidden and `.student-only` (Join a
  Session tile) shown. `student.html` is now only a redirect to index.html.
- **No student colour tint (Tim, 17 Dec 2026).** Teal and fresh green were
  tried and turned down: "let's just go back to the original blue". Student
  view uses the same colours as assessor view.
- **`sim_selftest.html`:** the self-directed run. Hides `sim_control.html`
  (`?embed=1&student=1`) at zero size as the engine, shows
  `sim_patient.html?embed=1&nogate=1`. Picker: Age group (Adult = category
  Adult/Maternity/Treat and Refer; Paediatric = Paediatric/Newborn) and
  Presentation (Cardiac, Respiratory, Trauma, Neuro, Maternity & newborn,
  Mental health & tox, Medical, mapped from `scenario_type` in
  `presentationGroup()`), a Random case button that picks within those filters
  without showing which, or a pick from the library list (title and
  demographics only, never the subtitle). Marks its session
  `sim_sessions.solo = true`. Links from the library (`?scenario=`, `?random=1&age=&pres=`)
  start the run straight away (`startFromLink`). A "2nd device" button shows the session code and a QR
  (`sim_patient.html?code=`) so the student can add their own phone or
  tablet as an extra patient view (Monitor Only / Avatar Only), the same way
  extra devices join an assessor-run session. Solo runs stay out of the join
  list and out of "Join Most Recent Session", so only someone shown the code
  can join.
- **Self-test start popup and screen split (Tim, 17 Dec 2026).** Once a case
  is ready, `#st-intro` shows basic instructions, Start and 2nd device, and a
  note that the run can be paused and a second device added later (the
  device box returns to it until the run starts). A Pause/Resume button on
  the topbar calls the control page's `toggleRun()`. On a solo run the second
  device (`sim_patient.html`, not embedded, `row.solo`) and the practice page
  meet on Supabase presence channel `sim_devices_<code>`; each reports
  phone/tablet/computer (coarse pointer + short screen edge < 500px = phone;
  tablet and computer count as the same size). Different sizes: bigger screen
  Monitor Only, smaller Avatar Only, sent to the other screen by broadcast
  `assign`. Same size: `#st-same` asks which screen shows the monitor. If the
  second device leaves, the practice page goes back to Standard. Each run
  starts the practice page on Standard (`pairPatientFrame`).
- **Self-test refresh resumes (Tim, 17 Dec 2026).** Once a case loads, the
  address becomes `sim_selftest.html?session=<code>` (`rememberSession`). On a
  refresh the control frame is loaded with `&session=<code>` and rejoins
  through its own deep link (`handleScenarioDeepLink` -> `joinSession`);
  `resumeSession()` waits for its `#code-display`, re-pairs the patient frame
  and rejoins the device channel, so a second device splits again. An ended
  or missing session drops back to the picker. New Case goes to the bare page.
- **End report:** with `?student=1`, `sim_control.html`'s `showDebrief()`
  adds "Full case details" (`renderFullCaseHtml`): dispatch, history,
  background, initial obs, primary and secondary survey, flags, priority
  actions, provisional diagnosis and differentials. `kq` is left out.
- **Join a session:** `sim_patient.html`'s join screen lists unended
  sessions from the last 12 hours (`loadSessionPicker`, not in MCI mode, not
  with `nogate`), leaving out `solo` runs, refreshing every 5s.

## The real-time scenario simulator — "Live Simulation" in the UI (most active area)

Three files work together:

- **`sim_engine.js`** — shared deterministic vitals engine. Both
  `sim_control.html` (assessor) and `sim_patient.html` (student) load it
  and independently compute the same vitals from the same inputs
  (baseline, override list, elapsed time) — no server-side ticking, only
  the override/treatment data needs to sync (via Supabase polling, ~3s).
- **`sim_control.html`** — assessor/instructor control panel: trajectory
  graph, treatment log, "Script an Event" command field, session
  creation.
- **`sim_patient.html`** — student-facing patient view: monitor, ECG,
  voice-driven "Treat / Assess / Talk" interactions.
- **`ecg_engine.js`** — shared with *other* tools in this collection
  (`monitor.html`, `index.html`, etc), not written for this sim
  specifically, but fully appropriate to reuse here. Renders real
  waveform morphology per named rhythm key (`nsr`, `af`, `vf`, `asys`,
  `stemi-inf`, ~40 more) and has `mapRhythm(text, hr)` to fuzzy-match
  free clinical text to an engine key.

### Vitals model: baseline + overrides

`cfg.overrides[vitalKey] = [{ targetValue, startMs, endMs }, ...]`. A vital's
value at time T interpolates toward `targetValue` between `startMs`/`endMs`;
once an override completes, it becomes a permanent additive offset (the
raw baseline trend "resumes drifting" from that point, not freezing) — see
`applyOverrides()` in `sim_engine.js`. **Chained entries must run end-to-end
with no gaps** — the renderer doesn't interpolate between chain links.

### AI trajectory generation — three call sites, one shared splice rule

- `generateSimTimeline(scenario)` — the untreated baseline course, run once
  per scenario and cached in `scenario_sim_timelines` (keyed by
  `scenario.updated_at`, so editing a scenario invalidates the cache).
  An admin-only **Regenerate Timeline** button (Projected Trajectory
  toolbar, shown only before Start — so Advanced view only, since Basic
  hides that panel) re-runs it with optional free-text guidance ("with a
  more rapid deterioration into PEA") to correct a badly projected course,
  overwriting both the cache and the not-yet-started session's overrides.
  The guidance goes in the user turn and is deliberately NOT stored. It lives
  on the dashboard, not the scenario picker, because the homepage deep link
  skips the picker entirely. Distinct from Script an Event, which adds to a
  running scenario rather than correcting its projection.
- `regenerateTimelineAfterTreatment(action, givenAtMs)` — reasons about a
  crew treatment's actual pharmacological effect. Skeptical by design: no
  real mechanism → no effect, even if "something was done."
- `regenerateTimelineForScriptedEvent(command, givenAtMs)` — the assessor
  directly authors a clinical event ("put patient into cardiac arrest in
  5 minutes"). Authoritative by design: it's a direct command, not
  something to second-guess for plausibility.

**All three are Sonnet-only, deliberately.** `classifyTreatmentWithHaiku()`
is the *only* legitimate Haiku call in the treatment path — it's a router
that fuzzy-matches free text against a fixed catalogue of already-reviewed
simple actions (aspirin, tourniquet, etc.) so obvious cases skip an AI
reasoning call entirely. Full physiological reasoning (either of the two
functions above) must never run on Haiku — it was previously configurable
via a model picker and that's exactly why the cascade bugs below existed;
the picker was removed for this reason. Don't reintroduce a Haiku option
for those two calls.

Both `regenerateTimeline*` functions share `spliceAiOverridePlan()` — the
non-obvious part of this whole system:
1. An override key the AI didn't mention in its response is left **completely
   untouched**, including its future — omission means "nothing changes here,"
   not "erase what was scheduled." This took two iterations to get right;
   see the comment above `spliceAiOverridePlan` for the two bugs it fixes.
2. For a key the AI *did* touch: anything already fully in the past is kept
   as history, anything mid-transition right now is truncated to end exactly
   at `givenAtMs` (frozen at its real current value), and anything still in
   the future is dropped before the new chain is spliced in. Otherwise a
   stale wide-window override keeps "winning" over the new plan for its
   entire original duration (the engine always uses whichever override, in
   start-time order, contains "now").

**Cascade rule baked into both prompts**: if an event causes cardiac arrest /
severe shock / LOC change, the AI must write overrides for *every* vital that
state implies (HR, BP, SpO2, EtCO2, RR, GCS) — not just the one it reasoned
about first — or the graph shows a contradictory picture (e.g. HR flatlined
at 0 while RR keeps breathing normally on its old schedule). Pain/nausea are
self-reported and must cut to 0 in lockstep with LOC, not fade out
independently.

### Rhythm — separate from vitals, deliberately

HR is a number; a rhythm (VF vs asystole vs PEA vs sinus) is a distinct
concept that can't be inferred from HR alone (all three of those can be
"HR 0" but render completely differently, and PEA specifically looks
organized despite no pulse). `overrides.rhythm` is a **step-function** list
— `{ label, startMs }`, no `endMs`/`targetValue` — read via
`SimEngine.getRhythmAt(cfg, nowMs)` (last entry at-or-before `nowMs` wins,
`null` if nothing's been scripted). Spliced separately via
`spliceRhythmPlan()` (much simpler than the vitals splice: no in-progress
truncation needed since it's discrete, just drop superseded future entries).

Both AI prompts can return an optional `rhythm` array alongside `overrides`,
using the ECG engine's recognised terminology (sinus rhythm/tachy/brady, AF,
VF, asystole, PEA, heart blocks, STEMI territories, etc — see the prompt
text for the full list `mapRhythm` understands). Cardiac arrest **always**
needs a rhythm entry — never leave it to the engine to guess.

`generator.html` has long had a per-scenario `vitals.Rhythm` free-text field
(e.g. "SVT") for other tools in this collection — plenty of scenarios
*start* with an abnormal rhythm already showing, not just one reached via a
treatment/event. `createSession()` seeds `overrides.rhythm` from
`scenario.vitals.Rhythm` (via `parseScenarioStartingRhythm()`) at session
creation, so this doesn't depend on any AI call firing first.

`sim_patient.html`'s `ensureECG()` prefers this explicit scripted rhythm
over the old `deriveRhythmFromHR()` fallback (which only ever picks
sinus brady/normal/tachy — falls back to it only when nothing's been
scripted). `sim_control.html`'s `renderGraph()` draws a vertical marker +
label at each in-scenario rhythm change in view, plus a persistent
"♥ CURRENT RHYTHM" badge (skips drawing a marker line for the scenario's
starting entry itself — the badge already covers that).

### Patient orientation: real-world date vs. in-scenario time-of-day

`sim_engine.js`'s `getScenarioFictionalNow(timeOfDayRaw, cfg, nowMs)` is the
patient's own in-fiction sense of "what time is it" — today's real calendar
date (so a GCS orientation question doesn't get answered with some earlier
year from a model's training cutoff, or a stale device clock) at the
scenario's authored baseline time-of-day (`vitals.TimeOfDay`, a
`generator.html` free-text-with-fallback field parsed by
`SimEngine.parseTimeOfDay()` — same pattern as `vitals.Rhythm` above, e.g.
"03:15" for a scenario that opens as a 3am callout), advanced by however
much scenario time has genuinely elapsed since arrival via the SAME
pause-aware clock (`getSimNow()`) the vitals engine itself runs on — so
pausing the session doesn't also age the patient's sense of time, and
rewinding the playhead moves it backward too since it's recomputed fresh
each call rather than accumulated separately. Returns `null` if
`timeOfDayRaw` doesn't parse (older scenarios that predate the field) —
both call sites below fall back to the real device clock in that case, same
as before this field existed. Kept in `sim_engine.js` and called
independently from both pages, same as the vitals themselves, rather than
syncing one computed value between them:

- `sim_control.html`'s `scenarioFictionalDateTime()` feeds `callPatientAI()`'s
  user prompt (the "Talk to Patient" AI path, gcsV 4-5) — distinct from
  `currentDateTimeContext()` (the real device clock), which stays wired into
  the trajectory/projection prompts (`generateSimTimeline`,
  `TREATMENT_UPDATE_PROMPT`, `SCRIPTED_EVENT_PROMPT`) purely to ground the
  model's pharmacological/clinical reasoning in the real calendar date —
  unrelated to what the patient believes, so left untouched.
  `PATIENT_VOICE_PROMPT`'s system-prompt text also explicitly tells the
  model to trust the given date/time over any date it might otherwise
  assume, rather than relying on the user-turn wording alone.
- `sim_patient.html`'s `scenarioFictionalDateTime()` feeds the same prompt
  line on the Realtime Voice path, and its `updateScenarioClock()`, called
  every `tick()`, drives the "Scene time" row in the Patient / Scene Info
  panel — a 24-hour HH:MM readout of the scenario's own in-fiction time,
  deliberately separate from the topbar's `#scenario-timer` (a T+mm:ss
  elapsed-time countup) so a student can tell "what time is it in the
  scenario" apart from "how long have we been on scene."

### The patient's spoken voice lives in `patient_voice.js`

Both pages ask Claude to speak as the patient — `sim_control.html`'s
`callPatientAI()` (legacy `student_queue` path) and `sim_patient.html`'s
`generateRealtimePatientReply()` (Realtime Voice). The system prompt, the
GCS-Verbal-4 confusion note, the GCS tiering and the user-prompt builder
are shared via **`patient_voice.js`** (`window.PatientVoice`), loaded by
both pages plus `sim_config_admin.html`.

This was two hand-synced copies with a "keep in sync by hand" comment,
which is exactly how it failed — three separate drifts, and once Realtime
Voice became the default the stale copy was the one students actually
heard: the corrected V4 note reached neither copy for days, real PMHx
replaced the dead `key_hx` field in only one, and `sim_patient.html` sent
the *device* wall clock where `sim_control.html` sent the patient's
in-fiction scenario clock (so a 3am callout answered orientation questions
with the tester's local time). **Don't reintroduce a local copy of either
prompt string or the user-prompt shape.**

**Every one of the tables below is admin-editable**, via
`sim_config_admin.html`'s **Patient Manner & Agitation** section
(`sim_config_schema.js`'s `manner`) — both the *notes* (`TRAIT_NOTES`,
`MOOD_NOTES`, `COGNITIVE_NOTES`, `BEHAVIOURAL_NOTES`, `SUBSTANCE_NOTES`,
`SAT_NOTES`, `SAT_DELIVERY`) and the *parsers* that reach them (`TRAIT_MAP`,
`COGNITIVE_MAP`, `COGNITIVE_NORMAL`, `BEHAVIOURAL_LEADS`, `BEHAVIOURAL_MAP`,
`BEHAVIOURAL_NONE`, `SUBSTANCE_MAP`), plus the assessor-facing
`TRAIT_PICKER_LABELS`/`MOOD_PICKER_LABELS`. Notes without parsers would be
half a feature: you could rewrite what `dementia` says but not make
`vascular dementia` resolve to it. Note the picker *lists* still come from
the maps, so a trait added to `TRAIT_MAP` appears automatically but shows as
a bare key until it has a label — add both together. This is all prose the model is shown verbatim,
so it belongs with the AI prompts rather than in code, and it was the one
recently-added area with no editor at all. Four things worth knowing:
- `PatientVoice.applyConfigOverrides()` **mutates the tables in place** rather
  than reassigning them. They are exported by reference and `sim_control.html`
  builds its Manner pickers straight off `PatientVoice.TRAIT_MAP` — a
  reassignment would leave that picker on the pre-config array.
- Called from BOTH pages' `loadSimConfig()`, guarded on `window.PatientVoice`
  existing, same hand-synced glue as everything else in those two functions.
- As everywhere else here, **the schema copy is the one that runs.** Change the
  wording in `patient_voice.js` alone and nothing happens.
- `SAT_DELIVERY` was split out of `satNoteFor()` for this: `mild` at +1,
  `shouted` at +2 and above, `footer` appended at every level, and
  `precedence` at +2 and above. The footer
  is separate deliberately — it carries the rule that agitation moves from the
  series only, so editing the tone instructions can't drop it.
  **`precedence` resolves a real self-contradiction in the assembled prompt.**
  The trait and behavioural-state notes are written defensively against the
  model's agitation stereotype (see the paragraph below on why), so several of
  them assert the patient is calm: `TRAIT_NOTES.blunt` says "Not aggressive or
  a threat to the crew" with no qualifier at all, `TRAIT_NOTES.guarded` says
  "Not hostile", and `BEHAVIOURAL_NOTES.intoxicated` says "play them as
  cooperative". Those are right when nothing has scripted agitation and a flat
  contradiction of `SAT_NOTES[2]`/`[3]` when something has — an intoxicated
  blunt patient at +3 was being told "not a threat to the crew" and "make
  explicit threats" in one prompt. The four behavioural notes that carry an
  "unless separately told otherwise" hatch still relied on the model inferring
  that the SAT block is what that refers to. Stating precedence explicitly was
  the smaller fix than rewriting six admin-editable strings and losing the
  defensive intent they were written with. **Not emitted at +1**, where there
  is nothing to resolve — `SAT_NOTES[1]` itself says the patient is still
  cooperative and still answering, so it agrees with those notes. Verified:
  unscripted and +1 output byte-identical to before, +2/+3 gain exactly this
  one line.
- Mood *matching* is NOT here; it stays `medications.MOOD_MAP`, which
  `sim_engine.js` owns because the avatar reads it too. Only the per-mood voice
  note lives in `manner`.
Verified: applying the shipped schema defaults produces a byte-identical system
prompt to the pre-config code path, and every trait key still round-trips
through `parseTrait`.

The editor gained one field type for this, **`map_str_text`** — a
`map_str_str` whose values render as textareas. These notes run to a paragraph
each and were uneditable in a one-line input.

Three more things were missing an editor and now have one. `prompts` gained
**`ORIENTATION_PROFILE_PROMPT`** (a full Sonnet system prompt that was simply
never listed), **`DIVERGENCE_NOTE`** and **`CPR_PROMPT_NOTE`** — the two
fragments appended to the trajectory *user* messages. The CPR one took a
`{{ratioLabel}}` token to become data rather than a template literal. `voice`
gained **`VOICE_AGE_BANDS`** (its `match` is now a regex SOURCE STRING
compiled at use, same as `VOICE_ACCENT_PATTERNS` — a pattern that won't
compile degrades that band to no pattern rather than throwing) and
**`VOICE_HISTORY_TURNS`**. And `voice.VOICE_ACCENT` was typed `'str'`, not
`'string'`, so it had been rendering as "(no editor for type str)" — the one
voice setting that could never actually be changed. A type audit over the
whole schema is a two-line script and worth re-running after adding fields;
nothing else was wrong.

Deliberately NOT exposed, so this doesn't get "finished" later by mistake:
Supabase URL/key and `ADMIN_UUID` (credentials/identity), `MODEL_PRICING`,
graph-render internals (`SAMPLES`, `HIT_RADIUS`, `UNDO_STACK_MAX`,
`HEALTH_COLOR_STOPS`, `MINI_GRAPH_*`), the Realtime timing constants
(`BARGE_IN_*`, `RT_CONNECT_TIMEOUT_MS`, `RT_MAX_RECONNECTS`,
`MIN_SEGMENT_CHARS`, `HUME_DIRECTION_MAX`, `SPEAKING_STUCK_MS`), the trend
arrows (`TREND_*`), `PULSE_SITES`, and the spontaneous-lines constants (the
feature is switched off at `SPONTANEOUS_LINES_ENABLED`). These are mechanism,
not wording — each is documented against a specific reason in code, and an
admin turning them by hand is more likely to break the thing than tune it.

What deliberately stays per-page: where the scenario/vitals/treatments are
read from (`currentScenario`/`liveConfig` vs `scenarioMeta`/`testConfig`),
what happens to the reply afterwards (logged and written back for the
patient device, vs spoken straight out), and `max_tokens` — 300 in
`sim_control.html` vs 120 in `sim_patient.html`, a deliberate latency
tradeoff documented at that call site.

The prompt carries three things beyond the scenario basics, all built in
that one file so both paths get them identically:
- the scenario's authored `hx` block (onset/nature/aggravating/associated/
  similar), so the patient answers "when did this start?" from the same
  text the assessor is marking against instead of inventing it;
- at GCS-Verbal 4 only, the **orientation profile** — see below;
- **conversation history**, as real user/assistant turns rather than a text
  blob, so the patient stays consistent with what they have already said
  about anything the scenario never authored. Stored in
  `sim_sessions.voice_transcript` (`{id, atMin, q, a}`, trimmed to the last
  12), appended by whichever page answered, and merged rather than replaced
  on poll (`PatientVoice.mergeTranscript`) because a page routinely holds a
  just-recorded exchange the row has not caught up with. Only exchanges
  that actually reached the model are recorded — the canned V2/V3 sounds
  are not the patient holding a conversation. Ids come from
  `PatientVoice.nextTranscriptId()`, not a bare `Date.now()`: two turns in
  the same millisecond collide, and the merge dedupes by id, so one would
  be silently dropped.

**Answer scope vs. personality are separate concerns, and both prompts hold
the line between them.** The patient used to volunteer unasked findings — "what's
going on?" returned a full OPQRST account, "any medical history?" returned the
conditions plus how the diabetes was managed. The cause was prompt shape, not
the model: `historyBlock()` ships the whole authored hx every turn under labels
reading "answer from it", the PMHx/meds/allergies lines are flat lists, and the
only restrictive rules were about diagnosis/reasoning/vitals — nothing told the
patient to withhold something they legitimately know, and "brief (1-3 short
sentences)" is a length cap that the model satisfies by compressing rather than
omitting. Fixed prompt-side: a scope rule in the system prompt (match answer
breadth to question breadth, under-reporting is in character), the hx block
reframed as REFERENCE ONLY with "do not add the next line unprompted", and the
same "not a list to read out" framing on the PMHx lines. The occasional
unprompted aside is deliberately preserved — real patients do that; reciting a
whole medication list off one question is what isn't real. **Constrain what the
patient SAYS, not what it KNOWS** — the hx block still goes over in full every
turn, because trimming it is what brings back the invention bug it was added to
fix.

**`patient_meta.trait` — communication style, deliberately a different axis
from `mood`.** Trait is who the patient is when you talk to them (stoic /
guarded / talkative / precise / vague / deferential / blunt, plus `plain` for
no distinctive style), stable for the whole scenario, and it changes only the
texture of speech. `mood` is emotional affect for THIS encounter, is
avatar-facing (`SimEngine.parseScenarioMood()` drives eyebrows/mouth), and
loses to physiology. They compose rather than compete — a stoic patient who is
frightened is a frightened person understating their symptoms. Authored by `generator.html` (told explicitly to pick it from who the *person*
is, not from the severity of the emergency, and not to make it agree with
`mood`), fuzzy-matched by **`PatientVoice.parseTrait()`** — which lives in
`patient_voice.js`, not `sim_engine.js`, because nothing outside the voice
prompt consumes it and keeping it there means `patient_voice.js` still depends
on no other file. Every trait note is written to leave the answer-scope rule
above intact; `talkative` is the one that could quietly undo it, so its note is
explicit that the tangents are personal life detail and never extra clinical
findings. Suppressed below V5: a V4 patient is already being told to give
specific wrong details, and layering "poor historian" on top muddies the one
signal the student is meant to read (`precise` outright contradicts it).
Substituted via a `{{traitNote}}` token, but with a **fallback append when the
token is absent** — unlike `{{confusedNote}}` this token postdates prompts that
may already be saved in `sim_config`, and a stale override would otherwise drop
traits silently. Unset/older scenarios produce byte-identical output to the
pre-trait prompt. `sim_control.html` shows trait and mood to the assessor on
their own **Manner** tab, so a scripted poor historian isn't marked as the
student failing to elicit.

**Both fields are authored as "one keyword — then your own clause", and that
shape is load-bearing.** A quoted example in one of these free-text
instructions gets copied verbatim far more often than it gets used as a
pattern: of the 11 scenarios that had a `mood` before this format landed, 6
were the literal string "Anxious and tearful" — the single example the prompt
gave. So neither instruction offers a sample answer any more. Both require the
value to *begin with exactly one* recognised keyword (the parsers' canonical
set) followed by a clause written fresh for that patient, and both say
explicitly that the bracketed descriptions are definitions, not text to reuse.
"Exactly one" also removes a real ambiguity: both parsers are first-match-wins
over a map whose order encodes priority (most specific/severe first). That
ordering is deliberate — don't reorder `MOOD_MAP` to "fix" it.

**But the format rule alone was not enough, and both parsers now anchor on the
leading keyword** (full-string scan kept only as a fallback for values that
ignored the format), the same fix `parseBehaviouralState` already had. The
format rule governs the keyword; it says nothing about the *clause*, and the
clause routinely contains another key's keywords. Measured against the real
library: **4 of 10 authored traits resolved to the wrong key** —
`deferential — ... downplays how unwell he feels` became `stoic` (on
"downplay"), `blunt — gives short answers ...` became `guarded` (on "short
answers") — and 1 of 8 moods did (`anxious — tearful and frightened` →
`tearful`). Anchoring takes both to zero, leaves every canonical picker key
round-tripping, and incidentally reads the older free-text values the way a
human does (`Anxious and tearful` → `anxious`). Worth re-running that check
against the library after adding any keyword to either map.

**Nothing backfills, deliberately** — see the Gotchas entry on existing
scenarios not being precious, which is the general rule this is one instance
of. `trait` is written at generation time, so scenarios generated before it
existed have no field and resolve to `plain`: no note, byte-identical output
to the pre-trait prompt. The assessor pickers work on any scenario regardless
of what was authored, so an old scenario can still be given a trait for the
length of a session. Same story for `mood`, which most of the library also
predates (11 of 94 at the time of writing).

**Both are assessor-editable live, via `sim_sessions.manner`.**
`sim_control.html`'s **Manner** tab (its own tab in the Scenario Info panel —
these are the only live controls in an otherwise read-only reference panel,
and they were easy to miss and slow to reach as a block buried under
History's presenting-complaint rows) is two pickers (`mannerPickerHtml()` →
`setMannerOverride()`) writing `{trait, mood}` as **canonical keys** to a
`manner` jsonb column. Adding it exposed a real trap in `switchInfoTab()`,
now fixed: it matched buttons to tab names **by index** into
`INFO_TAB_ORDER`, and that array has a **second copy in
`sim_config_schema.js`** whose default `applyConfigOverrides()` *prefers over
the in-page value* — so the schema copy is the one that actually runs. Adding
the tab to `sim_control.html` alone left seven buttons against a six-name
array: Manner highlighted nothing and every tab after it highlighted its
neighbour, while the panels (looked up by id) switched correctly and hid the
cause. Buttons now carry `data-tab` and are matched on that, so a new tab
highlights correctly from the markup alone; `INFO_TAB_ORDER` remains only as
a fallback. Both copies are updated, but **if you add a tab, update the
schema copy too** — it is the live one. Each picker's default option shows the *resolved*
label, with the authored sentence rendered underneath rather than inside the
option: a `<select>` clips option text at the control's width with no
wrapping, so the authored free text pushed the resolved key out of view — the
one part the assessor most needs. An "overridden" tag appears next to any
field currently carrying an override, since with the authored value available
as an option there is otherwise no way to tell "the scenario asked for this"
from "I changed it earlier". Canonical keys, not free text, because both parsers
collapse free text to those keys anyway — offering a text box would mean the
assessor types something and silently gets a different one. Every key in both
sets round-trips through its own parser unchanged (verified), which is what
lets an override and an authored value share one read path: resolve
`override || authored`, then run the same fuzzy matcher over whichever it is.
The first option is always "Scenario default — <authored text> (<resolved
key>)" with an empty value, so selecting it *clears* the override rather than
freezing today's resolved key, and a later scenario edit still flows through.
The option lists are built from `PatientVoice.TRAIT_MAP` and
`SimEngine.MOOD_MAP` (newly exposed for this) rather than relisted, so adding
a trait or mood shows up in the picker automatically — only the fall-through
defaults `plain`/`calm` are prepended by hand, since nothing maps *to* them.
Three things worth knowing:
- The two differ in reach, and the picker labels say so: **trait is voice-only,
  mood is voice + avatar.** Mood is resolved eagerly in
  `sim_patient.html`'s `applySessionRow` because the avatar reads `patientMood`
  every tick; trait is read at prompt-build time and only needs storing.
- `sim_control.html` is the **only writer**, so `manner` is read on resume but
  deliberately left out of `applySessionRow`'s poll select there — re-reading
  it could only ever let a stale row briefly revert a change just made. The
  patient device does poll it, since it is purely a reader.
- `enterSession()` had to be reordered so `liveConfig = cfg` precedes
  `renderScenarioInfoPanel()`: the pickers read the saved override off
  `liveConfig`, and rendering first made a *resumed* session display "Scenario
  default" while the patient device was actually running the override.

**`patient_meta.baseline_cognitive_status` — the patient's permanent floor,
and a third distinct axis.** Dementia, intellectual disability, acquired brain
injury: how this person always is, as opposed to trait (personality) or mood
(today's affect) or GCS-V4 confusion (acute). Authored by `generator.html`
since long before `patient_voice.js` existed and, until now, **read by
nothing**. Wired into the voice via `PatientVoice.parseCognitiveBaseline()`
(returns `null` for a normal baseline, so an ordinary patient renders
byte-identical to a prompt without the field) plus `COGNITIVE_NOTES` per kind,
with the **authored sentence passed verbatim** alongside the note — the
specifics ("usually oriented to person only, lives with family support") are
what make a baseline assessable and no generic note can carry them. Unlike
trait it is NOT suppressed by GCS tier, because the point is that it
*composes* with the V4 confusion note: baseline dementia plus acute delirium
on top is the commonest presentation in this whole group, and the assessment
being trained is telling those two apart. Shown read-only on the Manner tab
(read-only because it is a floor, not something to dial for a session), and
hidden entirely for a normal baseline.

A trap worth knowing if this ever looks broken: the generator instruction used
to say to deviate from "Normal baseline cognition" only when
`medical_conditions` already listed a qualifying condition, but nothing ever
told it to *add* one — so across 94 scenarios, **zero** had dementia,
cognitive impairment, ID or brain injury in their condition list, and the
field had never once been non-normal. Wiring alone would therefore have
changed nothing visible. The instruction now asks for baseline impairment at
roughly its real prevalence in older patients, and requires
`medical_conditions` and this field to agree.

**`patient_meta.behavioural_state` — the acute behavioural presentation, and
a fourth axis.** Delirium (hypoactive/hyperactive), intoxication, withdrawal,
depression: what is different about this patient TODAY, as opposed to trait
(personality), mood (affect) or `baseline_cognitive_status` (their permanent
floor). Parsed by **`PatientVoice.parseBehaviouralState()`** into
`{kind, subkind, substance, text}`, with the authored sentence passed verbatim
alongside the per-kind note, same as the cognitive baseline. Absent on almost
every scenario and renders nothing at all when absent — `generator.html`
deliberately writes **no default**, because unlike trait and mood there is no
neutral value: the absence of the field *is* "no acute behavioural
disturbance". Not suppressed by GCS tier.

Two things about the parser worth not undoing:
- It matches the **leading keyword** (the authored format is "one keyword —
  then a clause"), falling back to a deliberately narrow substring scan only
  if the value ignored the format. Free substring scanning over the whole
  value is what made `depression — flat and WITHDRAWN` parse as *withdrawal*.
- `delirium tremens` is special-cased to **withdrawal** ahead of everything
  else, since it starts with the word "delirium" and would otherwise win the
  anchored match, losing the entire alcohol-withdrawal picture.

**A behavioural state does NOT imply agitation, and every note is written
defensively about it.** The model's stereotype is strong enough that
"delirium" alone produces a shouting patient nearly every time. Hypoactive
delirium is the presentation that actually gets missed in the field, the
pleasantly confused patient is more common than the combative one, and most
drunk people are not fighting anyone — so the quiet versions are both more
realistic and better assessments. An unqualified `delirium` gets the neutral
note, never the hyperactive one. Agitation is a separate opt-in axis (below);
nothing in `patient_voice.js` may imply it.

### Agitation — `overrides.sat`, a series, absent by default

Not a tag like the states above but a *scale*, and the output several of them
can produce rather than a peer of them: delirium, stimulant intoxication and
withdrawal each present with or without it. **`SimEngine.getSatAt(cfg, nowMs,
gcsTotalOpt)` returns `null`, not 0, when nothing has scripted it** — the same
shape as `getRhythmAt` and for the same reason. Agitation is irrelevant to the
overwhelming majority of scenarios, and 0 would assert "measured, and calm"
where null says "not a thing here": no tile, no graph trace, no prompt text,
no token cost. `isAgitationScripted(cfg)` is the presence test (baseline key
or a non-empty override array).

**+1..+3 only.** The real SAT runs −3..+3, but the negative half is sedation
depth, which GCS already represents here; modelling it twice would let the two
disagree.

Deliberate details, several of which are the opposite of how vitals behave:
- **Not in `getVitalsRaw`.** It is not a vital. `vitalsSnapshotWithSat()` in
  `sim_control.html` is the "vitals at this instant" snapshot used for the
  splice/fork helpers and the AI user prompts, and it adds the key **only when
  the scenario has agitation** — so ordinary prompts are byte-identical to
  before the feature existed and the model is never shown a `sat: 0` it might
  feel obliged to act on.
- **Gated to 0 at GCS ≤ 8**, the opposite gating to pain/nausea: those ask
  "can the patient report it", this asks "can the patient do it". Matters most
  right after sedation, where the scripted plan and the GCS it caused would
  otherwise contradict each other on the graph.
- `'sat'` **is** in `VITAL_KEYS`, so `clearFutureFromFork`/`spliceAiOverridePlan`
  fork it like any other series. Both truncate an in-progress override to
  `vitalsNow[key]`, which is exactly why the snapshot helper above exists — a
  plain `getVitalsRaw` would write `undefined`.
- `rawTrendAt` treats a **missing baseline as 0** rather than `NaN`, so
  agitation can be scripted into a live session that never had a baseline for
  it. Every physiological key is always seeded, so this changes nothing for
  them.
- The **tile is the toggle** (`toggleVitalVisibility`), so filtering the SAT
  tile out of `tickVitals()` when unscripted is what hides the whole feature —
  and `graphSeriesOn.sat` is switched on at `enterSession` when the scenario
  *is* about agitation, so it doesn't need finding.
- **Four `sim_config_schema.js` copies had to be updated** for this one
  feature — `VITAL_DEFS` (plus a new `isSat` column), `GRAPH_DEFAULT_ON`,
  `OVERRIDE_KEY_LABELS`, `MOUTH_VARIANT`. Those schema defaults are preferred
  over the in-page values, so a change in the page alone does nothing. This is
  the same trap that broke the Manner tab's highlighting.
  A fifth was missed at the time and has since been added: `GRAPH_SERIES` had
  no `sat` row, so the agitation trace's colour/range were the one part of the
  feature not admin-editable. That one is merged BY KEY rather than replaced
  wholesale (the `get` accessors are closures, not data), which is why a
  missing row degraded silently instead of erroring. The same audit found
  `health`'s colour and `plotMax` had drifted between the two copies, with the
  schema's stale values winning — both now match the page.

**The voice ladder** (`PatientVoice.SAT_NOTES`) is read from the live series at
prompt-build time, so it changes mid-scenario as the patient escalates or is
sedated — unlike trait/mood/behavioural state, which are static. It is written
to be genuinely confronting at +3 (real profanity, explicit threats, crude
sexual remarks where they fit the person) because this is occupational
violence and aggression training and a sanitised version teaches nothing. Two
limits are deliberate: discriminatory abuse is conveyed **in register rather
than as written-out slurs** (the training value is in the crew's response,
which survives the substitution), and **nothing escalates in response to the
crew** — the note says so explicitly to the model, on top of SAT only ever
moving from the series.

**Neither TTS engine has emotional prosody**, so an agitated reply is spoken
in exactly the same calm voice as a normal one — Deepgram Aura-2 cannot sound
angry and Web Speech certainly cannot. Two things compensate, and the first
matters more than the second:
- **Written form.** `SAT_NOTES` asks for short shouted bursts, repetition and
  cut-offs rather than flowing sentences, because punctuation and sentence
  length are what TTS engines actually take their delivery from. An angry line
  written as one even sentence comes out sounding calm however hostile the
  words are. (No capitals — some engines spell them out.)
- **Speaking rate.** `SAT_SPEECH_RATE` (1.05/1.12/1.18 by level) is applied as
  `utterance.rate` on the Web Speech path and `audio.playbackRate` on Realtime
  Voice. It is set on **every** utterance, not only when agitated, because
  `_rtAudioEl` is reused for the whole session and a rate left over from a +3
  reply would otherwise keep a sedated patient talking fast. `preservesPitch`
  is switched off whenever the rate is above 1 so pitch rises with speed —
  that is the tightening you hear in an angry voice rather than just a faster
  calm one. Past ~1.2 it stops sounding urgent and starts sounding comic.

The same trick is available in reverse and is NOT used yet on the Deepgram
path: a slower rate plus ellipsis-heavy phrasing would suit hypoactive
delirium and depression, which otherwise sound exactly like everyone else.

**ElevenLabs is the patient's voice and ears (Tim's choice, 16 Dec 2026).**
Replaces Hume (voice, closed) and, once tried on a device, Deepgram (listening)
too, so the patient conversation runs on one vendor. Key: the Edge Function
secret **`ELEVENLABS_API_KEY`** only (Supabase, Edge Functions, Secrets), never
`app_config`, never a page. The **`elevenlabs`** edge function
(`supabase/functions/elevenlabs/`, gated by `_shared/dash_gate.ts`, the same
gate the `ai`/`deepgram-token`/`hume` functions on the unmerged
`move-ai-keys-server-side` branch use; deployed independently of that branch)
has three ops: `status` (is the secret set), `token` (a single-use Scribe
realtime token: one WebSocket each, so every reconnect asks again) and `tts`
(streams MP3). Until the secret exists `status` says not configured and the page
runs the Deepgram path exactly as before.
- **Listening** (`startElevenCapture`): Scribe realtime over a WebSocket, raw
  16kHz PCM from an AudioContext + ScriptProcessor (downsampled in
  `makeDownsampler`), so no MediaRecorder, which is what lets an iPad/Safari run
  Realtime Voice. VAD commits end a question (`ELEVEN_VAD_SILENCE_SECS`). Scribe
  has no "speech started" event, so barge-in is a non-echo partial transcript of
  2+ words past the usual grace windows. The AudioContext is created in the Talk
  tap (`primeRealtimeAudioContext`) for iOS. Any failure there marks
  `_elevenSttBroken` and drops to Deepgram (Chrome) or tap-to-talk.
- **Voice** (`fetchElevenSpeech`): Australian voices only. The function prefers
  Tim's own ElevenLabs library (any voice labelled Australian, matched by gender
  and age band), and otherwise takes the most-used shared Australian voice of
  that gender/age and adds it to his library, so at most about 6 "dash ..."
  voices appear there. He can curate them on the ElevenLabs site. **Fast /
  Expressive** is a per-device select beside the Realtime Voice box
  (`localStorage.dash_voice_model`, default Fast): Expressive is the v3 family
  (acts the line, takes `[audio tags]` from `elevenAudioTag()`: SAT, then
  behavioural state, pain, GCS-V4, mood) and gets no playback speed-up; Fast is
  Flash (tags stripped server-side) with the `satSpeechRate()` lift. The model
  chains live in the function's `MODEL_CHAINS`; a refused model falls to the
  next. A failure falls to Deepgram TTS, then Web Speech.
- Not live-tested from here (the sandbox can't reach ElevenLabs). Once Tim
  confirms it on a device, the Deepgram code and `deepgram_api_key` can go.

**UPDATE 16 Dec 2026: Hume is gone.** Hume shut down its Octave TTS (and EVI)
API on 13 Nov 2026, which silently broke the patient's voice on Realtime Voice.
`fetchPatientSpeech()` now speaks through **Deepgram**, using the same
`deepgram_api_key` as the STT: Flux TTS (`/v2/speak`, Australian voices Ross /
Tegan / Sharon) first, then Aura-2 (`/v1/speak`, Hyperion / Theia) if `/v2`
won't answer from the browser, then Web Speech. Every TTS request has an 8s
timeout to first byte so a dead provider can never mean silence again. The SAT
speed-up is `audio.playbackRate` again. The Hume notes below are history; the
Hume functions are still in the file but nothing calls them. No emotional
acting for now; if that's wanted back, it needs a new provider.

**Hume Octave is the optional third TTS provider, and the real fix for this.**
Where Aura-2 reads text flatly, Octave is an LLM-based TTS that interprets the
text semantically and *acts* it, and takes a plain-English acting instruction
per utterance on top. It streams MP3 at comparable latency, so it reuses
`playStreamedMp3` unchanged, and costs roughly a quarter of Aura-2 per
character. **Unused since Hume's TTS API shut down on 13 Nov 2026:** its key
and `hume` function are gone and `getHumeKey()` always returns null, so none
of this path runs. Kept for reference only.
- `fetchHumeSpeech()` posts to `/v0/tts/stream/file` with **`instant_mode`**,
  which is the low-latency path and **requires a named voice** and
  `num_generations: 1`. It returns null (rather than falling back to a
  dynamically generated voice) when no voice resolves, because such a voice
  would also differ between turns. `strip_headers: true` matters for the same
  reason MP3 does — the chunks must concatenate into one valid stream for
  MediaSource to play progressively.
- A Hume failure **degrades to Deepgram** rather than losing the reply, so a
  bad key or an outage costs you the expressive voice, not the conversation.
- **Speed is applied natively** (`utterance.speed`) instead of via
  `audio.playbackRate`, because the engine resynthesises at the new rate
  rather than resampling finished audio. `playbackRate` is therefore reset to
  1 on the Hume path — `_rtAudioEl` is shared, so a rate left over from a
  Deepgram-path reply would otherwise compound with it.
- `HUME_SAT_DIRECTION` / `HUME_STATE_DIRECTION` are the acting instructions.
  Keep them **under 100 characters** — Hume's own guidance is that longer
  directions degrade delivery rather than improve it. Agitation wins over
  behavioural state when both apply. This is also where hypoactive delirium
  and depression finally get their own delivery.
- **Hume is the only TTS provider on the Realtime path.** Deepgram Aura-2 was
  removed once Octave landed — it has no emotional prosody, which is the
  whole point here. **Deepgram is still the STT**, though: `/v1/listen` is
  what powers continuous capture and barge-in, so "drop Deepgram" means the
  TTS half only. A Hume failure now falls through to the browser's Web Speech
  voice rather than to Aura-2 — clearly worse, but never silence.
- **A deliberate stop is not a synthesis failure** (`isDeliberateStop`). A
  confirmed barge-in pauses `_rtAudioEl` while its `play()` promise is still
  pending, and the browser rejects that with `AbortError`. That rejection
  used to reach `speakRealtimeReply`'s catch, which speaks the reply through
  Web Speech — so **interrupting the patient once swapped their voice for the
  rest of the session**. Predates Hume; it was just less obvious when the
  two voices were Aura-2 and the system voice. All three teardown paths
  (streaming `play()`, non-streaming `play()`, and the reader loop's catch)
  now resolve instead of rejecting when the stop was ours.
- `HUME_TTS_VOICE_POOL` is **empty by default**, and that is the expected
  state: gender is a filterable *tag* on the voice library
  (`filter_tag=GENDER:Female`), so `humeVoiceLibrary()` simply asks for the
  right voices rather than needing them curated by ear — which is what the
  pool was originally there to work around. Fill it in only to narrow to
  favourites. While empty, `humeVoiceFor()` picks deterministically from the
  fetched (gender-filtered, name-sorted — the seeded index is only stable if
  the list it indexes into is) library, stable per patient via the same
  `avatarBuild.voiceSeed` as the face. A trap worth
  knowing: the schema stores this as `map_str_str` (comma-separated strings,
  which is what the admin editor can edit) while the page declares arrays, and
  the schema copy wins — so `humeVoiceFor()` coerces. Indexing the raw string
  would pick single *characters* as voice names.

**Age is a second axis on the voice pick, and the half that curation can't
be avoided on.** `voiceAgeBand(years)` reads `avatarBuild.ageYears` into four
bands — child ≤12, teen ≤19, adult, senior 65+. Four hard bands, *not* the
continuous `ageRamp()` the face uses: a face changes gradually with age, a
voice changes at two physical events (puberty, and an older voice thinning).
- **Gender is filtered server-side, age client-side**, because Hume's age tag
  vocabulary isn't known to this code — guessing `AGE:Child` and getting it
  wrong returns nothing, silently. Instead each library voice is kept as
  `{name, text}` where `text` is the whole voice object lowercased, and
  `VOICE_AGE_BANDS[].match` is run over that. No vocabulary knowledge needed,
  and it self-corrects if Hume renames anything. The library fetch is also
  paged (3 × 100, deduped by name) — a band as narrow as "child" can have its
  only entries past page one, which is the whole point.
- Those regexes are **deliberately narrow, and under-matching is the intended
  failure**. "girl next door" and "middle-aged" are ordinary *adult* voice
  descriptions; matching `boy`/`girl`/`aged` would hand a seven-year-old an
  adult voice while the log claimed a child voice was found. No match falls
  through to the adult pool and logs a warning naming the pool key to fill in.
- **Hume's stock library is adult voices.** No acting direction turns an adult
  voice into a seven-year-old — timbre is the voice, not the performance. The
  real fix is to design 2-3 child voices once in Hume's Voice Design UI, save
  them to the account, and paste the names into
  `HUME_TTS_VOICE_POOL.child_male`/`child_female` via the admin config. Hence
  the pool being re-keyed `<band>_<gender>`, with a bare `male`/`female` key
  still covering the adult band.
- `HUME_AGE_DIRECTION` is the stopgap and stays useful afterwards: it
  **prefixes** the SAT/behavioural direction rather than competing with it (a
  frightened seven-year-old is still seven), and where an exact age is known
  it renders as "a 7 year old child", a far stronger instruction to an
  LLM-based TTS than "a young child". The composed string is truncated at a
  word boundary to Hume's 100-character guidance.
- The Web Speech fallback path has had its own crude version of this for a
  while — `youthVoiceRate()` on `utterance.pitch`. Unrelated code, same
  problem.

**Accent is a third axis, matched the same self-correcting way.** `VOICE_ACCENT`
(default `australian`) plus `VOICE_ACCENT_PATTERNS`, both admin-editable,
regex-matched over the voice's own tag text — no knowledge of Hume's
vocabulary needed. Before this the accent was simply whatever the seeded index
landed on, which in a stock library that is mostly American means American
patients in Australian scenarios.
- **One setting for the whole tool, deliberately NOT derived from
  `patient_meta.ethnicity`.** Most people of any background born here sound
  Australian, so mapping ethnicity to accent would be wrong most of the time
  and would be exactly the caricature the skin-tone weighting was careful to
  avoid. A first-generation accent is worth portraying but has to be authored
  per scenario — a `patient_meta.accent` field is the right home and this pick
  would then prefer it. Not built.
- The two filters degrade **one at a time**, most specific first: accent+age →
  age only → accent only → whole library. Age is surrendered LAST because an
  age mismatch is the one a listener cannot forgive; a wrong accent is merely
  not Australian.
- When the pool cannot supply the accent, `humeActingDirection()` asks for it
  instead — but ONLY then, since restating what the voice already does would
  eat into the ~100-character budget the age/SAT text needs more.
- `adult` is defined by what it is NOT: it excludes anything a narrow band
  claims. It used to be a pure fall-through matching the entire library, so an
  adult patient could draw a voice tagged "child".

**Reply latency is attacked at four points, all the same trick — start a
stage before the previous one has finished.** In the order they fire:
- **Prompt caching.** `cache_control: {type:'ephemeral'}` on the system
  prompt. It is byte-identical across every turn of a session (persona, the
  full hx block, trait/mood/behaviour notes), so from turn two on this cuts
  both time-to-first-token and cost. Cheapest of the four and probably the
  biggest. This is why the SAT note — the one part that *does* move
  mid-scenario — sits at the END of the assembled block: anything that
  changes invalidates the cache from that point on.
- **Voice prefetch.** `prefetchHumeVoice()` at session connect, right after
  `buildAvatarBase()` (it must follow it — the pick is seeded off
  `avatarBuild.voiceSeed`). Lazily resolved, the voice-library round trip sat
  in series with the first synthesis; this only moves *when* it happens.
- **Streamed completion into segmented TTS.** `readAnthropicTextStream()`
  hands the caller the first sentence as soon as it lands and everything
  after it at the end — **at most two segments, never per-sentence.** Each is
  a separate Hume synthesis, and with replies this short a third buys nothing
  while adding a join the listener can hear. A head segment needs ≥30
  characters before the boundary *and* text after it: `"Ow."` on its own
  costs more in join than it saves. `createSpeechQueue()` fires each
  segment's Hume request the moment its text exists — in parallel with the
  model still writing and with the previous segment still playing — while
  keeping *playback* strictly ordered.
- **MediaSource playback.** `playStreamedMp3()`, unchanged: audio starts on
  the first MP3 chunk.

The non-obvious consequence of segmenting: **a reply is no longer one audio
element's lifetime**, so anything that used to key off `_rtAudioEl`'s
`ended`/`_rtSpeaking` is now wrong at the join between two segments. Hence a
**speech "run"**: `cancelSpeechRun()` is explicit and called only from the
confirmed-barge-in and call-teardown paths, because `stopRealtimeAudio()` is
*also* called at the end of every normal reply and by the Web Speech fallback
— piggybacking cancellation on it would kill segment two of every reply.
`requestEndRealtimeCall()` waits on the run's callback list rather than on
`_rtAudioEl`'s `ended`, since the first segment finishing is not the patient
finishing their sentence. `playRealtimeSegment()` deliberately does NOT clear
`_rtSpeaking` at its end — the queue does that once, after the last segment.

**Cancellation has to be re-checked after every `await`, not just at the
queue gate.** Both segments' Hume requests are fired up front, so the instant
segment one ends, segment two is already *inside* `playRealtimeSegment`
awaiting its fetch — past the `run.cancelled` check the queue does before
calling it. A barge-in doesn't change `callId`, so the `callId` guard can't
catch it either, and the patient calmly finished the sentence you just
interrupted. `playRealtimeSegment` and `playStreamedMp3` now both re-test the
run after each await. The general rule: on this path `callId` covers "the
call ended", `run.cancelled` covers "this reply was interrupted", and they
are not interchangeable.

**Object URLs must be revoked — this is what killed long sessions.** Every
reply creates a blob or MediaSource URL, and segmenting made it two per
reply. None were ever revoked, and a MediaSource is a scarce resource that
iOS caps far lower than Chrome does. Symptom: the voice dies after roughly
8-10 exchanges on Chrome/Android and 2-3 on an iPad — same leak, two caps —
presenting either as silence or as a drop to the Web Speech voice (the
failure lands in `speakRealtimeReply`'s catch). `setAudioSrc()` revokes the
previous URL as it sets the next, so exactly one is ever live; a call
teardown calls `releaseRealtimeAudio()`. **Anything new that calls
`URL.createObjectURL` on this path must go through `setAudioSrc`.**

**The patient hearing itself is suppressed by TEXT, not by timing.**
`BARGE_IN_GRACE_MS` only ever protected the start of a reply, and segmenting
it into two (see above) stopped it protecting the second half at all: the
grace clock is per REPLY — deliberately, so interrupting the back half of a
sentence doesn't wait out a fresh 600ms of deafness — so by the time segment
two starts it has long expired and every millisecond of it is armed. Any echo
the browser's AEC doesn't fully cancel then both arms AND confirms a barge-in
against the patient's own voice, cutting the reply off, and the same words
then reach `speech_final` and are sent back to the model as the student's
next question. That is "it hears itself and interjects over its own reply" —
and it also eats the student's real next question, which arrives while the
patient is answering its own echo. It presents as an iPad-only fault only
because AEC there is weaker than Chrome's, not because iOS is special.

Timing cannot separate the two speakers, but the exact words the patient is
saying are known: `looksLikeSelfEcho()` calls a transcript echo when
`RT_ECHO_MATCH_RATIO` (0.7) or more of its words appear in what is currently
being spoken. Echo neither confirms a barge-in nor accumulates into
`_rtPendingText`. Four things worth keeping:
- **It only applies while there is live echo to be confused with** — during
  playback plus `RT_ECHO_MEMORY_MS` after it (the room's decay plus
  Deepgram's own lag). Outside that window nothing is ever suppressed, which
  is what keeps the false-positive surface small.
- **Segments accumulate** (`noteSpokenText` per segment, reset per reply in
  `createSpeechQueue`): segment one's words are still in the room while
  segment two plays, and are exactly what comes back late.
- Registered **just before playback**, past every cancellation check, so
  words that are never actually spoken can't suppress a real question later.
- Requiring MOST of the transcript to be the patient's words, rather than
  some overlap, is what keeps ordinary follow-ups clear of it — those reuse a
  noun or two at most. Verified against 13 realistic pairs (5 echo, 8 genuine
  follow-ups): no misses, no false positives. A student who repeats the
  patient's words back verbatim is the one case it can misread.

`BARGE_IN_SEGMENT_GRACE_MS` (200ms) adds a short grace at each segment start
on top of the per-reply one, covering the moment the join itself is loudest.
The per-reply clock is deliberately NOT restarted there — that is the exact
behaviour that was removed for making interruption sluggish.

**`socket.onclose` is not a no-op.** It used to be, on the assumption that
`endRealtimeCall()` was the only thing that ever ended a stream. Deepgram
hangs up on an idle stream (~10-12s — which a backgrounded phone tab
produces, since MediaRecorder is throttled there), and mobile networks drop
sockets unprompted. The page stayed visually perfect — mic badge lit, status
reading "Listening…" — while being deaf for the rest of the scenario. Now:
`KeepAlive` every 8s, up to `RT_MAX_RECONNECTS` reconnects, and a real
message to the student if it gives up. `stopRealtimeCapture()` nulls
`_rtSocket` *before* calling `close()` precisely so `onclose` can tell a
deliberate teardown (`_rtSocket !== socket`) from a real drop.

Don't grow `TRAIT_MAP` or `BEHAVIOURAL_NOTES` into this, and don't extend
`mood` to carry it either.

### EVI — evaluated and rejected (don't rebuild it without new information)

Hume's speech-to-speech product (`wss://api.hume.ai/v0/evi/chat`) replaces the
whole voice stack in one socket: mic capture, STT, turn detection,
interruption, the Claude call and TTS. It was built as a parallel opt-in path,
tested on two scenarios, and **removed**. Recording why, because the appeal
(one vendor instead of Deepgram + Hume) is real and will come up again:

- **Per-minute billing is the blocker.** Roughly $0.04–0.07/min against the
  current stack's ~$0.25 for a 30-minute scenario — call it 5–8x. Scenarios
  are long and mostly silent (crews spend minutes taking a BP or drawing up a
  drug), so a per-minute model is a bad fit for this specific product even
  though it suits ordinary voice agents. **One thing was never settled**:
  whether billing counts wall-clock connection time or only active
  conversation. If it is the latter, the gap narrows a lot and this is worth
  revisiting — the Hume usage dashboard against a known session length would
  answer it.
- **Interruption, the main reason to want EVI, was already fixable here** —
  see `isDeliberateStop` above. That bug was ours, not Deepgram's.
- Two faults were found and never fixed, both mine rather than EVI's, and
  both would need redoing: the scenario briefing never reached the model
  (`buildSystemPrompt` carries the persona and rules, but the case details —
  provisional diagnosis, hx, PMHx — live in `buildUserPrompt`, which that
  path did not use, so the patient invented a complaint), and the voice modal
  was never opened, so no transcript or reply text appeared on screen.
- **Hume has no standalone STT.** Their SDK exposes only `tts` and
  `empathicVoice`; transcription exists only inside EVI. So "one vendor" via
  Hume means EVI or nothing. Their own docs assistant could not confirm
  otherwise. Note the SDK omits Expression Measurement entirely, so that
  conclusion rests on possibly incomplete evidence.
- Setup needed a second `app_config` row (`hume_evi_config_id`) because the
  model choice is not settable per session — it lives in a stored config.

**Deepgram therefore stays as the STT** (`/v1/listen`), with Hume for TTS.
Two vendors, deliberately.
### Monitor alarms and defib sounds (`sim_patient.html` + `monitor_alarms.js`)

Real-monitor alarms on the patient device's monitor, plus the defib's own
sounds. **No QRS or SpO2 pulse beeps, deliberately** (Tim: "Hollywood
nonsense"): in prehospital use they are mostly off or ignored, and in an MCI
room they would bury the alarms that matter. Don't add them.

- **`monitor_alarms.js`** (`window.MonitorAlarms`) is the pure logic: which
  conditions alarm, at what priority, the onset/clear delays (`createTracker`)
  and turning the log into debrief lines. Loaded by `sim_patient.html` and
  `sim_control.html` (debrief only). No DOM, no audio, no other dependencies.
- **Only connected things alarm** (no ECG leads, no HR/rhythm alarm; NIBP
  from the last completed reading). Red `***` alarms (asystole, VF/VT, VT,
  extreme brady/tachy, desat) cannot be switched off; each parameter's yellow
  `**` limit alarms can. A lethal rhythm replaces the HR limit alarms, and the
  rhythm comes from `_currentRhythmKey`, i.e. what the ECG is actually drawing.
- **The crew sets limits on the device** (Alarms key in the defib strip).
  Defaults are per patient category (adult / paed 1-12 / infant), chosen from
  `patient_meta.age` once the scenario loads, admin-editable in the schema's
  `alarms` section. Limit changes apply live but are logged on Done as a diff,
  so stepping 120 to 150 logs one change, not six.
- **Alarm Pause** silences audio for `PAUSE_MS` (2 min); visual alarms carry on.
  The device's Sound checkbox is a per-device setting (localStorage) but
  switching it off is still logged.
- **Stored in `sim_sessions.monitor_alarms`** (`{limits, log}`; and in
  `mci_sim_sessions`). Written only by a device that shows the monitor, so in
  a two-device split the Avatar Only device never overwrites the log; read by
  the debrief's **Monitor Alarms** section, fetched on open rather than added
  to `pollSession`'s select, so a missing column can only break that section.
  The patient page saves through its own best-effort PATCH for the same reason.
- **Sound is `<audio>` elements primed by the first tap, not Web Audio** (same
  reason as the ready chime: oscillators never sounded on iOS). Two elements,
  alarm and defib, so a charge never cuts off an alarm. The WAVs are
  synthesised by `sounds/make_sounds.py`: IEC 60601-1-8-shaped patterns,
  nothing recorded, no licence question. The charging whine is one 6 s file
  started part-way in (`#t=`) so it ends with the charge at any energy.
- **Flashing is a timer toggling `flash-hi`/`flash-med` on `#monitor-col`**,
  not a CSS animation: `renderMonitor()` rebuilds the vital blocks every tick,
  which would restart an animation once a second. The alarm bar is a fixed
  height for a similar reason: showing/hiding it would resize the ECG area,
  and a resize rebuilds the ECG engine.
- **Defib auto-disarm** after `defib.AUTO_DISARM_MS` (60 s), as on a real
  manual defib; the Charge key reads "Disarmed" briefly so the crew can tell.

### Patient avatar (`sim_patient.html` only)

The `#head-wrap` placeholder is a hand-built inline SVG face, not a photo —
deliberately no AI/image generation involved. The artwork itself lives in
`avatar_assets.js`, extracted once from DiceBear's "Avataaars" style (MIT
core, art free for personal/commercial use — see that file's header for the
full licensing note and extraction method) rather than calling DiceBear at
runtime: this repo is otherwise all static files, and a live external
avatar-service call is a new failure mode this training tool doesn't need.
`window.AvatarAssets = { eyes, eyebrows, mouth, top, headBodyPaths }` — hair
(`top`) keeps a `__HAIRCOLOR__` token, the head/body path a `__SKINCOLOR__`
token, substituted at render time rather than baked in, so colour stays
dynamic. Two layers on top of that shared data:

- **Build** (fixed per scenario): skin tone from `scenario.patient_meta.skin_colour`
  (hex swatch, already stored by `generator.html` — see
  `pickSkinToneForEthnicity()`, weighted by the same `patient.ethnicity` the
  name pool picked via `SKIN_TONE_LEAN`, one weight table per ethnicity key
  — a soft lean toward population-typical tones, not a lookup: every
  ethnicity keeps a nonzero chance at every swatch, verified against 5000
  draws per ethnicity. Previously generated fully independently of
  ethnicity "to avoid caricature" — changed because in practice an
  uncorrelated pick was actively working against the inclusive/
  representative goal the field exists for, not serving it),
  hair style/colour and eyebrow style all picked deterministically from a hash
  of `scenario_id` (each with a differently-suffixed hash so they don't land
  in lockstep) so they're stable across reconnects rather than re-rolling
  each page load. Hair style is softly weighted by `patient_meta.gender` via
  `HAIR_STYLE_LEAN` (each of the 34 styles tagged masc/femme/neutral-leaning)
  and `weightedPick()` — a *soft* bias (male ≈70% masc/6% femme/24% neutral
  in practice, mirrored for female), not a hard filter: gender-unset scenarios
  and eyebrow/colour selection stay fully unweighted. The opposite-gender
  weight was 0.5 until Aug 2026, which worked out at ~12% of male patients
  drawing an outright feminine cut — noticeable in use; 0.25 halves that
  without hardening the filter.

  **The dominant cause of wrong-looking hair is missing data, not the
  weights.** `patient_meta.gender` only started being written on 2026-08-01
  (verified: 22 of 103 scenarios have it, and the split by `created_at` is
  clean — every scenario from that date on, none before). `connectSession()`
  falls back to a `\bmale\b`/`\bfemale\b` scan of the title, which covers 56
  of 103; the remaining **47 resolve no gender at all** and hit the flat
  `{m:1,n:1,f:1}` weights, where a male patient draws a femme style ~39% of
  the time. Nothing is broken in the pick — those scenarios simply predate
  the field, and per the "existing scenarios are NOT precious" rule below,
  the fix is regenerating them rather than adding a pronoun-scanning
  fallback. Both labs (`avatar_lab.html`, `avatar_tuning_lab.html`) keep
  their own copy of `leanWeights` — update all three together. Went through two prior
  versions of this: first hard-restricted to 2-3 hand-drawn hair shapes by
  gender (too rigid), then dropped gender entirely once real variety existed
  (came across as arbitrary — see conversation history) — this weighted
  middle ground is what stuck. `buildAvatarBase()` in `sim_patient.html`.
  `hashStr()` is a simple rolling hash with poor avalanche behaviour for
  inputs differing only in a short numeric suffix (e.g. sequential test
  seeds) — fine for real `scenario_id` UUIDs (verified: near-uniform
  distribution across 300 real-shaped seeds) but worth knowing if ever
  seeding from something more patterned.

  `CASUAL_HEADWEAR` (hat, the four winter hats — NOT hijab/turban, see
  `HEADWEAR` below) gets an extra 0.3x knocked off its weight within
  whichever `HAIR_STYLE_LEAN` category it's tagged into: it's plain
  'n'-tagged, same as several real hairstyles (curly, dreads, fro, etc), so
  it was landing on ~1 in 7 patients — reads as costume variety rather than
  a real hairstyle, unlike hijab/turban which represent real day-to-day
  headwear for a portion of the population and are deliberately left at
  normal weight. Verified: ~5.6% casual headwear / ~6.4% hijab+turban /
  ~88% real hair across 500 real-shaped seeds, down from casual headwear's
  previous ~14.7%.

  Clothing colour — the patient's own, not a uniform — is picked the same
  way: `CLOTHES_COLOURS`, unweighted (no gender/age lean; a pool this broad
  doesn't need one). Rendered as a flat-colour fill only, no separate
  neckline/collar graphic: a duplicate of `headBodyPaths` re-filled
  (`#av-clothes-static-path`, plus `#av-chest-path` reused from the
  breathing layer below), both sharing `#av-chest-clip` (y=199, the same
  boundary the breathing layer uses) rather than a separate, higher
  boundary of their own. Went through two prior versions: DiceBear's own
  hand-drawn neckline graphics (crew neck, v-neck, hoodie, etc, layered on
  top for visual variety) first — dropped, since those are positioned for
  stock Avataaars' eye/eyebrow placement, which sits higher than ours
  (`#av-eyes` is at y90-112 here), so every one of them (and especially
  decorative details like the hoodie's drawstrings around y63-110) crossed
  the eyes/eyebrows instead of sitting on the shoulders. Then a flat fill
  clipped higher, at y175 — verified pixel-for-pixel against the rendered
  SVG to sit well clear of the head/jaw path geometry — which still visibly
  read as the collar touching the chin: y175 is only ~15px below the
  mouth's own drawn shape (origin y134), not the wide margin the path
  geometry alone suggested. Matching the breathing layer's own y199 is far
  more conservative (no collar creeping up the neck at all — the shirt
  starts right at the shoulder line) but guarantees clothing can't read as
  touching the face again, regardless of age band or head-bulge amount.

  `#av-chest-clip`'s rect height is 81 (covering y199 to y280), not 61
  (which would stop at y260, the viewBox's own bottom edge) — the
  `headBodyPaths` `d` actually reaches y280, past what's visible at
  `AGE_SCALE=1`. For a shrunk-down pediatric figure, `av-scale-group`'s
  scale pulls that y260-280 sliver up into the visible frame, so a clip
  that only covered the viewBox's edge left a bare skin gap right at the
  bottom of the frame below the shirt for every band except adult, while
  invisibly doing nothing wrong at adult scale (hence not caught until a
  younger band was actually checked against it).

`patient_meta.age` (verbatim `patient.age` from generator.html — a plain
number of years, a "N months" string, or the literal string "newborn";
older scenarios predate the field and fall through to 'adult', not a guess)
drives two more build-time effects, added after a paediatric scenario
rendered as a literal middle-aged adult:
- **`ageRamp(years, atZero, atEighteen)`**: every age-scaling property below
  is a continuous function of `avatarBuild.ageYears` (exact age in years,
  separate from the discrete `ageBand` string used for hair-pool/grey-weight
  decisions), linearly interpolating from its `atZero` (newborn) value to
  its `atEighteen` (adult/normal) value — reaching "normal" exactly at 18,
  not at a banded cutoff. Previously these were keyed by the 5 discrete
  `ageBand` buckets (infant/toddler/child/teen/adult), which both capped out
  at the 'teen' value for anyone up to 17 (never actually reaching the adult
  look until crossing into the 'adult' band at 18) and jumped
  discontinuously at each band boundary (e.g. age 4.99 vs 5.0) instead of
  scaling smoothly. Unknown age (`years == null`) returns the adult value,
  matching `ageBandFromMeta()`'s own fallback.
- **`AGE_SCALE_AT_ZERO` (0.94, tuned via `avatar_tuning_lab.html`)**: the
  whole figure is scaled (`av-scale-group`, anchored at the top of the head
  at (140,36) so it shrinks toward that point rather than the viewBox
  origin), reaching 1 (no shrink) at 18. Kept close to 1 (an earlier version
  went down to 0.6, then 0.78, for infants) — most of the "younger" cue
  comes from `HEAD_BULGE_RX_AT_ZERO`/`HEAD_BULGE_RY_AT_ZERO` below rather
  than shrinking the whole figure hard, which read as "a tiny adult" and
  made infants disappear on screen rather than looking younger.
- **`ADULT_ONLY_HAIR`**: a small set of structured/receding-hairline-prone
  cuts (theCaesar, theCaesarAndSidePart, shavedSides, sides) excluded from
  the hair pool below teen — a hard filter, unlike the gender lean, since
  there's no equivalent "some variety is good here" case for a toddler
  landing on a middle-aged man's haircut. Infants skip the hair pool
  entirely (`avatarBuild.hairStyle = null`, `#av-top` left empty) — real
  babies are frequently bald or near-bald and nothing in the pool reads as
  "infant hair," the shortest options are still styled cuts.
- **`FACE_FRAMING_HEADWEAR`** (hijab, turban): also excluded below teen,
  same cutoff as `ADULT_ONLY_HAIR` but for a different reason — these drape
  down around the neck/shoulders, a fixed part of the artwork that a hair
  scale/offset tuned for the head alone can't correctly stretch to match.
  On a younger patient's proportionally bigger head this either fell short
  of the shoulders or gaped visibly at the neck/back of the head. `hat`/the
  four winter hats don't have this problem (they only cover the top of the
  head, no neck drape) so stay in the pool at every age. (Hair itself is no
  longer scaled with age at all — see `HAIR_SCALE_AT_ZERO` below — so this
  mismatch is specific to hijab/turban's drape, not a general hair-scaling
  problem.)
- **`EYE_SCALE_X_AT_ZERO`/`EYE_SCALE_Y_AT_ZERO`/`FACE_LOWER_OFFSET_AT_ZERO`**:
  the classic cartoon "younger = bigger eyes, face sits lower/rounder" cues,
  layered on top of the whole-figure scale since eyes/eyebrows/mouth are
  already independent groups that can move/scale on their own — `#av-eyes`
  scales around its own on-screen centre (56,22), while eyes/eyebrows shift
  down as a unit by `FACE_LOWER_OFFSET_AT_ZERO`'s ramp. X and Y scale
  separately rather than one shared factor: scaling around the two-eye
  centre moves each eye away from it by the same factor it grows them, so
  an earlier single `EYE_SCALE` of 1.45 for infants also pushed the two eyes
  45% further apart — read as wall-eyed/alien rather than "big eyed". Y
  still does most of the work (1.6 at age 0) for the bigger/rounder look; X
  stays close to 1 (1.1 at age 0) so eyes grow without spreading far apart.
  The mouth uses its own `MOUTH_LOWER_OFFSET_AT_ZERO` (6.5, not 12) rather
  than sharing the eyes/eyebrows offset — at the shared value, newborn
  mouths sat too low (too close to the chin/jaw curve); 6.5 was tuned
  visually via `avatar_tuning_lab.html` (an earlier pass had landed on 4,
  before the head-bulge/figure-scale retune below shifted where "too low"
  actually was).
- **`HEAD_BULGE_RX_AT_ZERO`/`HEAD_BULGE_RY_AT_ZERO`** (1.16/1.19, tuned via
  `avatar_tuning_lab.html`): makes the head outline itself read as
  proportionally bigger for younger ages (ramping down to 1, no bulge, at
  18), which `EYE_SCALE`/`FACE_LOWER_OFFSET` alone don't touch — the
  head/body outline is one rigid path shared with the torso, no separate
  head/body art to scale independently. RX and RY are independently
  tunable (not one shared radius) specifically so the bulge can be
  stretched TALLER to reach further down toward the jaw/chin without also
  over-widening the cheeks/temples — added after noticing there was no way
  to affect the jaw/chin/neck contour at all (it's part of the same rigid
  head+torso path, untouched by anything else here). Went through two
  prior single-radius (`HEAD_BULGE_AT_ZERO`) values before the RX/RY split:
  1.7 (bulge diameter ~190px, aimed at matching `headBodyPaths`' own
  ~200px hem width on the reasoning that a newborn's head circumference is
  roughly equal to their chest circumference) read as "ridiculous" once
  rendered; 1.445 (1.7 dialled back 15%) was themselves not the final
  answer — visual tuning landed on the current, smaller RX/RY pair instead
  once independent width/height was available. Worked around with
  `#av-head-bulge`, a same-fill ellipse
  behind `#av-head-path` centred on the head arc's own centre (cx=132,
  cy=92, matching the path's own "a56 56" head arc) at a LARGER radius:
  because it's an ellipse, it naturally tapers to zero width well above
  the jaw/neck curve, so a bigger radius reads as a wider/rounder
  head+cheeks with no clipping and no seam against the body below —
  avoids the whole "second chin" class of bug by
  construction, since there's no hard edge to mismatch.
- **`HAIR_SCALE_AT_ZERO`/`HAIR_OFFSET_Y_AT_ZERO`** (1 / -2): hair used to be
  tied 1:1 to the head bulge's own ratio, growing by the same amount —
  once RX/RY landed on smaller, more modest values (see above) that no
  longer needed matching, so hair now just holds its normal size at every
  age (`HAIR_SCALE_AT_ZERO = 1`, i.e. a no-op) with a small upward
  `HAIR_OFFSET_Y_AT_ZERO` nudge at younger ages instead, ramping back to 0
  by 18. Kept as independent constants (not deleted along with the 1:1
  tie) since `avatar_tuning_lab.html` exposes them as their own sliders —
  a future retune of the head bulge doesn't have to also mean retuning
  hair.
- **`greyWeight()`**: separately, hair *colour* (not style) softly ramps
  toward grey/silver/white (`GREY_HAIR_COLOURS`) as age climbs from 40 to
  75+ (≈7% grey at 20, ≈47% at 45, ≈83% at 80 — verified against 500
  seeds per age) — same weighted-pick mechanism as the gender lean, low but
  nonzero baseline at any age rather than a hard young/old split. Eyebrows
  are NOT recoloured to match — `avatar_assets.js`'s eyebrow paths have
  their fill baked in (`fill="#000"`, no `__COLOR__` token like hair has),
  so this would need SVG surgery on the asset file to add; skipped as
  out of scope for now. Excludes `HEADWEAR` (hat, hijab, turban, the four
  winter hats) — those `top` entries share the same `__HAIRCOLOR__` token
  for lack of a more specific one, but they're a garment, not hair, so
  greying them with age makes no sense; an elderly patient in a hijab or
  turban gets an unweighted colour draw instead of a grey-leaning one.
- **Live state** (re-derived every tick): eyes are NOT one of
  `avatar_assets.js`'s pre-baked variants — several of those (including
  `default`, the plain look) are just flat pupil dots with no sclera
  underneath, and none expose the pupil as independently sizeable. Sclera
  (`av-eye-l/r-sclera`) and pupil (`av-eye-l/r-pupil`) are separate elements
  instead, deliberately so pupil size/reactivity can later be driven by
  clinical state (dilated/pinpoint/unequal — anisocoria, blown pupils) as
  its own axis, not baked into a fixed shape per eye-openness level. Both
  stay full-size at all times; "droopy" (GCS E2) is a skin-toned eyelid
  path (`av-eye-l/r-lid`) occluding the top ~70% of each eye instead of
  shrinking the eyeball — shrinking it used to still read as a small OPEN
  eye rather than a heavy/half-closed one. `closed` still reuses the real
  `AvatarAssets.eyes.closed` asset (a plain eyelid crease, no sclera
  needed) via the always-present `av-eyes-closed-overlay` group, toggled
  visible instead of swapped in. Skin appearance (pallor/flush/cyanosis,
  applied to `#av-head-path`/`#av-head-bulge`/eyelids only — clothing is
  deliberately NOT tinted, since these wouldn't show through fabric) and
  diaphoresis are covered in their own section below. Resting mouth
  expression (neutral/mild/distress/grimace/slack, plus mood states —
  mapped onto Avataaars' named mouth shapes; `avatar_assets.js` has all 12
  of DiceBear's mouth variants, including `grimace` and `serious`, so
  `MOUTH_VARIANT` maps `grimace`/`mild` straight to those literal keys — a
  prior pass here mis-detected the two as missing, because the key-scan
  regex used only matched values starting with `` `<path` `` and both
  `grimace`/`serious` happen to start with `` `<rect` ``, and "fixed" it by
  routing them to `vomit`/`default` instead, which is what actually broke
  the pain≥7 grimace) comes from pain score, distress level, consciousness,
  and mood (see below).
  Driven by `SimEngine.getAppearanceState(v)` — the same severity bands
  (`hrSeverity`/`rrSeverity`/`spo2Severity`/`painSeverity`/`bpSysSeverity`)
  `sim_control.html`'s assessor-facing Appearance tab computes
  independently, kept in `sim_engine.js` as the one shared source rather
  than two threshold tables drifting apart.
  `updateAvatarFace()`, called from `tick()` — always as the LAST thing
  tick() does, wrapped in try/catch (see Gotchas): tick() runs once
  synchronously before the setInterval(tick,...) that keeps the page live
  even gets registered, so a throw anywhere earlier in the avatar path would
  silently freeze vitals/override-sync too, not just the avatar.

### Mood (eyebrows, and mouth when physiology is otherwise unremarkable)

`patient_meta.mood` is scenario-authored free text (generator.html's AI
prompt, e.g. "Anxious and tearful", "Agitated and uncooperative" — same
free-text-plus-fuzzy-match pattern as `vitals.Rhythm`), fuzzy-mapped by
`SimEngine.parseScenarioMood()` into one of calm/anxious/tearful/agitated/
angry, stored in `patientMood`. **`confused` is deliberately NOT a mood**
(it used to be): real confusion is GCS-Verbal 4, pinned by the cached
orientation profile and read by the voice from there, whereas as a mood it
only ever selected an eyebrow shape — a bewildered face on a patient who
answered every question correctly, i.e. a clinical state masquerading as an
affect. `updateAvatarFace()` now derives that brow from `gcsV === 4` instead,
so the face agrees with the actual GCS, and any real mood outranks it.
Fluctuating confusion with disorganised thinking is *delirium* — acute
behavioural state, belonging on the time-varying axis with agitation, not
here. Mood also reaches the **voice** now (`PatientVoice.MOOD_NOTES`, passed
in already-resolved by both pages): until that landed it drove the avatar
only, so an angry patient answered in the same even tone as a calm one while
the assessor's picker advertised "voice + avatar". The notes colour tone and
rhythm only — the answer-scope rule still governs what is actually said. Re-resolved whenever the session
row changes rather than only at connect — the assessor can now override it
live (see the Manner pickers below), so `applyResolvedMood()` recomputes
`patientMood` from `mannerOverride.mood || authoredMood` on every
`applySessionRow`. It is still NOT recomputed per tick: nothing about it
varies with time, only with an explicit assessor change. `calm` (the default/unset case)
deliberately has no eyebrow-shape entry in `MOOD_EYEBROW` — it means "use
this patient's own per-scenario neutral eyebrow pick"
(`avatarBuild.eyebrowStyle`, chosen once for variety, same as hair/eyebrow
style always were) rather than forcing every calm patient onto one
identical shape. Eyebrows were previously fixed at build time only (picked
once, never touched again) — mood is what makes them a live, tick-driven
element like the mouth already was (`setEyebrows()`, called from
`updateAvatarFace()` alongside `setMouth()`).

Vitals still win over mood, deliberately: `updateAvatarFace()` only applies
mood (`moodActive = !app.unresponsive && patientMood !== 'calm'`) when the
patient isn't unresponsive — an angry patient at GCS 3 shows the same
neutral/relaxed expression as any other unresponsive patient, not angry
eyebrows on a slack face. Within mood-active states, physiological findings
still take priority for the MOUTH specifically (severe pain still grimaces,
significant physiological distress still looks distressed) — mood only
supplies the mouth when physiology is otherwise in the unremarkable range,
though it always drives eyebrows whenever active, since there's no
physiological eyebrow signal to compete with.

GCS eye-opening (E) maps to clinical exam findings, not a linear scale: E4
open spontaneously, E3 ("opens to voice") droopy/half-open at rest and only
opens fully while `_voiceModalOpen` is true (i.e. a crew member is actively
mid-interaction via Treat/Assess/Talk — that's the actual voice stimulus
being modelled, not just cosmetic). E2 ("opens to pain") and E1 ("none")
both render closed — there's no pain-stimulus interaction modelled here, so
E2 has nothing to open in response to and stays closed, same as E1. An
earlier version had this backwards (E2 droopy/half-open, E3 closed at rest)
which read as the patient looking MORE responsive at a lower GCS than a
higher one — ordering it E4 > E3(droopy, or open mid-interaction) > E2/E1
(closed) is what actually matches the clinical severity gradient.

Driven by `gcsE` ALONE — deliberately not folded together with
`app.unresponsive` (`getAppearanceState()`'s overall-GCS-≤8 flag, used
elsewhere for e.g. resting mouth expression), even though an earlier
version did exactly that. E is specifically the eye-opening component of
the scale; a real E4/V1/M1 presentation (eyes open, no other response) is
rare but clinically possible and should still render open eyes, which
`app.unresponsive` (4+1+1=6 ≤ 8) would otherwise force closed.

Idle animations run independently of the 1s vitals tick (a 1s-stepped
animation reads as a slideshow, not motion), all inside one
`requestAnimationFrame` loop (`idleMotionLoop()`):

- **Blink** every ~2.5–6s (`scheduleNextBlink()`/`doBlink()`, only from a
  fully-open resting state — skipped for droopy/closed, restores to
  whatever `_restingEyeLevel` is AT RESTORE time so a vitals change
  mid-blink isn't clobbered back open).
- **Breathing** is two independently-driven layers, both period-matched to
  live RR and stopping dead at RR≤0 (an apnoeic patient shouldn't still
  look like they're breathing): `#av-chest-group` is a same-shape
  duplicate of the head/body path, clipped to just the shoulder region
  (`av-chest-clip`, a `<rect>` over the lower part of the shape) and
  sitting BEHIND `#av-face-group` — at rest the two perfectly overlap so
  the clipped duplicate is invisible, only becoming visible as "shoulder
  rise" once its own transform diverges from the face group's. This is
  the primary, always-present breathing cue. The clip's top edge (y=199)
  matters more than it looks: it's set just past where the path's
  neck-to-shoulder curve resolves into the flat shoulder taper — set any
  higher (into the curvy jaw/neck transition) and that curve peeks out as
  a visible "second chin" whenever the chest offset diverges enough from
  the face's. The *head* itself (`#av-face-group`) barely moves normally —
  real quiet breathing doesn't bob the head; visible head movement is
  actually a laboured-breathing sign (accessory muscle use, tripoding) —
  so its amplitude is scaled by `_wobAmplitude`, set from
  `SimEngine.getAppearanceState(v).wob` in `updateAvatarFace()`,
  near-zero for a calm patient and progressively more pronounced toward
  agonal/severe distress. Phase is a running angle accumulator
  (`_breathAngle`, advanced each frame by `(dt/period)*2π`) rather than
  recomputed fresh from the absolute rAF timestamp — RR can change
  mid-breath, and recomputing `sin(tsMs/period)` straight from `tsMs` kept
  the numerator growing while the denominator jumped, causing a visible
  phase discontinuity on nearly every RR change (read as the breathing
  "resetting" and looking too fast). Accumulating means a period change
  only changes the rate of future advancement, not the current position
  in the cycle — verified by sampling chest-Y across a live RR change:
  smooth acceleration, no jump.

There used to be a slow ~7s idle side-to-side sway here too (`#av-face-group`
X, plus a parallax version on `#av-top`), purely "not a frozen photo" and
unrelated to any vital sign. Removed — its horizontal motion competed with
the chest/head breathing rise (the actual RR cue) for attention, making
respiratory rate harder to read at a glance than it should be. If a "not a
frozen photo" idle cue is wanted again, it should avoid moving anything on
the same axis the breathing animation uses.

Mouth also flaps between a talking frame and the current resting expression
while patient TTS is actually speaking (`utter.onstart`/`onend` in
`checkForPatientReply()` drive `startTalkAnimation()`/`stopTalkAnimation()`)
— so a distressed patient still looks distressed mid-sentence, not neutral.

`avatar_lab.html` is a standalone playground (sliders for vitals/GCS, build
controls including direct hair/eyebrow pickers, preset states, dropdowns to
browse every raw eyes/mouth variant by name, an SVG-source viewer) that runs
the exact same avatar functions against slider input instead of a real
session — for iterating on the artwork/thresholds without needing a live
scenario. It loads `avatar_assets.js` the same way `sim_patient.html` does
(shared data, no duplication), but keeps its own copy of the render
functions (`updateAvatarFace()` etc — not shared via a script include) since
the two have different plumbing around them (real session state vs. slider
state).

`avatar_tuning_lab.html` is a companion tool, not a replacement for
avatar_lab.html — it exposes every age-scale constant (whole-figure scale,
head bulge, eye scale X/Y, eyes/brows and mouth Y offset, plus hair
scale/X/Y which aren't independently adjustable in the shipped code, only
tied 1:1 to the head bulge ratio) and every skin-severity constant
(cyanosis/pallor/flush/mottled thresholds, blend amounts, and colours) as
live sliders, each showing the value actually applied at a separately
adjustable "preview age" — for dialling in numbers visually instead of
describing adjustments back and forth in chat. An "Export current values"
panel lists only the constants that differ from shipped defaults, as
paste-ready `const` lines. Values tuned here need to be manually applied to
sim_patient.html/avatar_lab.html afterward — this tool doesn't write to
them directly.

### Graph rendering

`renderGraph()` in `sim_control.html` is hand-rolled SVG (no charting
library) — fixed `viewBox` coordinate math (`xForMin`/`yFor`), with
ghost-line overlays for "no treatment" baseline and "plan before the last
change." If extending it, follow the existing layering order (grid →
rhythm markers → ghosts → main paths → hit-paths → override markers →
playhead → ...) — later layers draw on top.

### Manual editing — Add/Move/Remove tools, rebuild-from-flat-list model

Edit Mode lets the assessor hand-author overrides directly on the graph.
Arm a tile (`handleVtileClick`), then use one of three tools (icon buttons,
bottom-left of the graph, `setEditTool()`):

- **Add** — tap/drag anywhere after "now" drops a point there.
- **Move** — drags ANY existing future point (including ones from the
  scenario's original AI-generated timeline, not just manually-added
  ones) to a new value/time, and it's free to cross past a neighbouring
  point in time to reorder them — "now" is the only floor, there's no
  constraint against crossing siblings.
- **Remove** — tap a point (confirm) to delete it.

All three funnel through `handleGraphZonePointerDown()`, which branches on
`editTool`. Move/Remove locate the target point via `findNearestFuturePoint()`
— a generous-radius distance check in pixel space, not native SVG hit-testing
against a tiny circle (which was unreliable on touch — see Gotchas). Marker
circles are purely decorative (`pointer-events:none`) for exactly that
reason: without it, an inert circle silently swallows taps meant for the
invisible catcher underneath.

The underlying model: rather than upserting one entry in place, a
series' entire future is rebuilt every time from a flat, unordered
`{value, atMs}` target list (`futureTargetsFor()` reads the current one,
`rebuildSeriesArray()`/`rebuildGcsArrays()` sort it by time and re-chain
end-to-end with no gaps). This is what makes reordering — and deleting
out of the middle without leaving a gap — both just work: nothing holds
a point by reference to its neighbours, everything is recomputed from
scratch each time a point is added, moved, or removed. Releasing commits
immediately (`commitPendingPoint()`, no confirm step for Add/Move) and
leaves the tool armed for the next action.

BP arms two series at once (sys+dia sharing one tile); Add resolves a
click to whichever series is visually closer in Y at that moment
(`resolveArmedSeriesAtClick`).

This only changes the *editing interaction* — the underlying interpolation
is still the same straight-line ramp `sim_engine.js` always computed, so
what the patient's monitor displays is unaffected.

**Performance**: this whole area re-renders the entire SVG on every
pointermove while dragging, which was genuinely laggy/unresponsive on
iPad. Two mitigations: `scheduleGraphRender()` throttles renders to one
per animation frame instead of one per pointer event, and `SAMPLES` (the
per-series sample count in `renderGraph()`) drops while `pendingDrag` is
set. Separately, `sim_engine.js`'s `applyOverrides()` now caches the
sorted overrides array per array reference (WeakMap) instead of
re-sorting on every single sample — it was re-sorting the same small
array dozens of times per render, across both pages, not just while
editing.

## Mass casualty incidents (MCI) — "Mass Casualty Simulation" in the UI, in progress (Dec 2026)

Multi-patient incidents (a two-car head-on, a gas leak, a fire) run live: one
overview controller showing every patient, each patient on its own iPad running
the ordinary `sim_patient.html`. Being built in phases on branch
`claude/mass-casualty-scenarios-vkdaok`; agreed with Tim:

- **Phase 1:** `scenario_gen.js` (done), `mci_*` tables (done), the `mci.html`
  generator, and `?mode=mci` on `sim_control.html` / `sim_patient.html`.
- **Phase 2 (done):** launch every patient's session in one go, incident-wide
  start/pause/end, a patient picker on the iPads.
- **Phase 3 (done):** the overview (`mci.html`'s incident view). It is a table,
  one patient per row with live vitals; clicking a patient shows that patient's normal
  `sim_control.html` **in the same tab** with a "← Back to incident" link.

Decisions that shape everything else:
- **Triage is SMART**, stored as `mci_incidents.triage_system` so other systems
  can be added later. Students use physical tags; the tool only holds the
  correct category, for the controller.
- **Say "device", never "iPad", in anything a user sees.** Tim designs for
  iPads but the patient page runs on any tablet, computer or phone; the code
  comments and these notes say iPad only as shorthand.
- **`sim_patient.html` is used unchanged** apart from the table switch. Tim was
  explicit: no MCI-specific patient view, so a change to the patient page never
  has to be made twice. Voice stays as it is; the same-room mic cross-talk
  problem is parked, not solved.
- **Walking wounded are roster entries only**: no scenario row, no session, no
  iPad. Shown on the overview. **Deceased** are handled the same way. The
  planning prompt tells the model deaths are normal for a lethal mechanism
  (fire, crush, high-speed crash, explosion, drowning, fall from height); the
  earlier "only if plausible" wording left a 10-patient house fire with none.
- **Three counts, not one.** The planning form asks separately for assessable
  patients (full scenario, own device), walking wounded and deceased; an empty
  box means the AI decides. Tim: an assessor asking for 8 patients means 8
  they can assess, with walking wounded and deceased as extras on top. The
  plan returns a `kind` per patient; `normalisePlan` holds each kind to the
  count asked for and the preview flags any shortfall rather than silently
  padding it. Assessable patients are listed first.
- **Assessable P3s are deliberate.** The planning prompt asks for the
  occasional patient who can walk (so the sieve says P3) but has a serious
  problem it misses: the under-triage lesson. `patientSeed` tells generation
  to make that problem findable on a proper assessment and the reason they
  deteriorate if missed. The roster flag is `hidden_problem` (set for planned
  assessable P3s, a checkbox in the preview); `hidden_note` names the problem
  when the controller supplied one. An assessable P3 WITHOUT the flag is told
  the opposite: genuinely minor, exactly as described, stable.
- **A walking wounded can be made assessable** from its Details modal
  (`upgradeWalking`): kind becomes `device`, they stay P3, the ordinary
  generation runs for that slot. **The hidden problem is opt-in there** (a
  checkbox, off by default). Tim gave two reasons an assessor does this: to
  add a genuine extra patient, or because a crew over-triaged a walking
  patient as sicker than they are; the second needs them to stay exactly as
  well as they were. During a live run they are added to it, ready to
  start ("Start new patient", which starts only the ready sessions, so that
  patient's clock begins then).
- **Up to 10 assessable patients** as a setting (`MCI_MAX_PATIENTS`), not a
  design limit. Walking wounded and deceased have their own cap of 15 each
  (`MCI_MAX_EXTRAS`), since they cost no generation, session or control page.
- **Treatments use the existing AI path unchanged.** A per-incident cost switch
  was considered and dropped (about US$1.50–2.50 per 10-patient exercise at
  Dec 2026 prices).

**Separate tables, same Supabase project.** `mci_incidents` (scene, roster,
triage system) plus `mci_scenarios`, `mci_scenario_sim_timelines` and
`mci_sim_sessions`, created `LIKE` the single-scenario tables (migration
`20261208000000_mci_tables.sql`). Separate tables rather than an `incident_id`
column on the shared ones, so an MCI patient can never appear in a recent list,
the verbal tool, the featured/popular cards or session resume. A forgotten
filter would have leaked them. Config, API keys, accounts and `ai_usage_log`
stay shared.

**The trap: `LIKE` copies columns once.** A column added to `scenarios`,
`scenario_sim_timelines` or `sim_sessions` must also be added to its `mci_*`
copy, in the same migration, or MCI mode breaks on the first read or write that
names it. `REPLICA IDENTITY FULL` and the realtime publication are not copied by
`LIKE` either; the migration sets both for `mci_sim_sessions` by hand.

**`scenario_gen.js` is the single-patient generation prompt**, shared by
`generator.html` and the MCI generator. It holds the demographics roll, the
system and user prompt, `SCENARIO_JSON_TEMPLATE`, `parseFirstJSON` and the
post-generation normalisation. Change the wording there, not in either page. It
takes everything page-specific (CPG context, active pack, the additional-CPG
catalogue) as input and depends on no other file. The extraction was verified
byte-identical (Anthropic request body and saved row) across both packs.

**Patients know each other.** The plan gives each patient a `knows` list
(`[{patient, relation}]`, from that patient's own side: "wife", "best mate,
calls him Tommo"), editable in the preview, saved on the roster as
`[{slot, relation}]`. `companionsFor()` resolves it to names and fills in the
reverse of a one-sided link ("you are their wife"). It reaches each patient
twice: in the generation seed, so caller_hx/arrival_hx can mention them, and
set code-side as `patient_meta.companions` (`[{name, relation}]`), which
`patient_voice.js`'s `companionsBlock()` renders into the voice prompt. The
patient knows who they are, not how hurt they are. This is deliberately
separate from `family`, which only decides shared surnames (a spouse may keep
their own). Absent on single-patient scenarios, where the prompt is
byte-identical to before.

**`?mode=mci` is the whole of the sim pages' MCI support.** Both
`sim_control.html` and `sim_patient.html` read every table name from
`SIM_TABLES` (`SimEngine.simModeFromSearch(location.search)`, in
`sim_engine.js` so the mapping has one copy): the REST paths, the realtime
`postgres_changes` subscription, everything. Nothing else differs. Three
places carry the mode onward, since losing it silently points a page at the
single-scenario tables: the join QR adds `&mode=mci`, the login redirect keeps
the whole query in MCI mode, and the guest bounce goes to
`sim_patient.html?mode=mci`. The patient gate's heading reads "Join Incident
Patient" in MCI mode, because a code typed on a plain `sim_patient.html`
looks in `sim_sessions` and will not find an MCI session. **Any new table
reference in either page must go through `SIM_TABLES`**, or it reads the
single-scenario table in MCI mode. Verified by reversing the substitution
(single mode is textually the pre-change pages plus the declaration) and a
mocked run of both pages in both modes that logged every table hit.

**Session preparation is shared: `sim_session_prep.js`** (`window.SimSessionPrep`).
Starting-vitals parsing, the untreated-course projection
(`generateSimTimeline`), the V4 orientation profile, the timeline cache
(`getOrBuildTimeline`), offsets-to-overrides and the new-session row
(`newSessionRow` / `insertSession`) moved out of `sim_control.html` so
`mci.html` can prepare every patient. Everything page-specific comes in an
`env` object (key fetch, `sbFetch`, tables, models, thinking/decline helpers,
usage logging, admin-resolved prompts); `sim_control.html`'s `prepEnv()` builds
it fresh per call and its old function names remain as thin wrappers, so its
call sites did not change. The two prompt literals' defaults now live there
(`let UNTREATED_PROJECTION_PROMPT = SimSessionPrep....`); the schema copy still
wins, as everywhere. Verified identical: every Anthropic request body, every
database write, the session code and state, for creation and Regenerate
Timeline. **The moved code is deliberately not indented inside the IIFE**: the
first attempt indented it and so added two spaces to every continuation line
of the multi-line prompt template literals, which the equivalence test caught.

**Runs.** A run is one play-through: one session per iPad patient, sharing an
`incident_session` id. `mci.html` builds each patient's timeline right after
generating them (so Launch makes no AI calls), creates the run with
`insertSession`, and drives Start / Pause / Resume / End all by patching every
session with ONE shared timestamp and the same arithmetic as `toggleRun()` /
`endScenario()` — so the clocks stay in step, and an open `sim_control.html`
just picks the new state up on its next poll (external End locks it and shows
View Debrief, but does not pop the debrief). Every run is kept; the newest is
the one the page controls. The iPad picker is on `sim_patient.html`'s join
screen only. The incident's QR carries `&incident=<id>`, which lists only that
incident's newest unfinished run; a bare `?mode=mci` lists every incident's
unfinished runs from the last 12 hours; its "Device joined" tag is
`patient_connected`, which is never cleared, so it is a hint, not a lock.
`sim_control.html` in MCI mode shows **← Back to incident** (no leave-confirm).

**The overview (Phase 3).** `mci.html`'s incident view is laid out to fit one
iPad screen without scrolling for up to 4 iPad patients, in either orientation:
a one-line header, the scene (collapsible, remembered in
`localStorage.mci_scene_open`), a run strip with the join **QR** (tap to
enlarge), and the patient table taking the rest: **one patient per row**, which
Tim chose over a card grid. Walking wounded and deceased are rows too, below
the assessable patients, faded and without vitals (there is no session to
compute them from); tapping one opens its Details. There is **one run clock**,
in the run strip, not a timer per row: every session starts and pauses
together, so a per-row timer repeated the same number and, in proportional
digits, made its column change width every second.
The table is one CSS grid with each row a `subgrid`, so the header and every row
share column widths; padding on a subgrid comes out of its edge tracks, which is
why the row's side padding sits on its first and last cells. Below 1000px wide
(iPad portrait) each row wraps onto a second line holding labelled vitals.
**Landscape is the intended orientation**; Tim is happy with portrait as it is
and does not want effort spent on it. Each
row shows triage, name, run state, whether a device has joined, the
scenario's `provisional` and `life_threats`, and vitals computed **here** from
the session row with the same `SimEngine.getVitals` / `getSimNow` maths the sim
pages use (refreshed every second; rows re-polled every 3s). Before a run a row
shows the authored starting vitals, dimmed. The long roster summary, who they
know and the triage reason are in a Details modal, as they are needed once.

**Every live patient's control page runs in the background.** Crew actions on
an iPad (Treat / Assess / Talk) go into that session's `student_queue`, and only
an open `sim_control.html` processes them (`processStudentQueue`). So
`mci.html` keeps one `sim_control.html?mode=mci&mci_overview=1&session=CODE`
per run session in a stacked, full-screen, `visibility:hidden` iframe
(`#ctl-stack`, loads staggered 1.2s apart). Tapping a card shows that one;
its "← Back to incident" and its logo call the parent's `mciCloseControl()`
instead of navigating the frame, and the browser/iPad back gesture does the
same via `pushState`/`popstate`. Two things about this worth keeping:
- **`visibility:hidden`, not `display:none`**, so each page still lays out at
  full size and its graph is right the moment it is shown.
- **A background page skips `tickVitals()`** (`_mciBackground`, toggled by the
  parent through `mciSetForeground()`), which is its per-second graph redraw.
  It still polls, subscribes and processes its queue. Without this, ten hidden
  pages would each redraw a full SVG graph every second.
**The scene map** (`openMap()`, the **Map** button in the incident header) is
how the controller matches a row to a body on the ground once devices are spread
across a room, an oval or a mock crash. It is a sketch of the **training venue,
not the scenario world**: the fiction (a bus on a highway) is already in the
scene text, and the controller needs to know where the devices physically are.
A resizable room box on a grid (fills the map area by default), each roster
patient a person figure in their triage colour with their number on it and
name underneath; walking wounded and deceased are included, faded, since they
are physically somewhere too. Unplaced patients wait in a tray below.
**Long press (450ms) drags**, so a stray tap never moves anyone; a quick tap
opens a small card with live vitals, Details and Open ›. Saved **per incident**
(Tim's call, so every run reuses the layout) in `mci_incidents.scene_map`:
`{room:{w,h}}` as a fraction of the map area and `{pos:{<slot>:{x,y}}}` as a
fraction of the room, so resizing the room carries the patients with it. The
tray has a fixed height for that reason: if it shrank as it emptied, the stage
and so the room would change size. `renderMap()` is skipped while a finger is
down, because the 3s poll re-render would otherwise replace the element under
a drag and drop its pointer capture. Other ideas for the same problem were
raised and turned down by Tim: a location line per row, printable setup cards
with a per-patient QR, and a "find this device" flash.

Two additions on top. **Drawing tools** (Pen, Note, Erase, Undo, beside
Patients in the map's toolbar) for barriers, entries, "fire truck" and the
like: one ordered list in `scene_map.drawing` (`{t:'line',pts}` /
`{t:'text',x,y,text}`, room fractions like everything else), so Undo just pops
it and the sketch stretches with the room. Four pen colours
(`MAP_PEN_COLOURS`); each line and note stores its own `c`, red when absent.
Tapping a swatch switches to the Pen unless a Note is being placed, since
notes take the colour too. In a drawing tool a transparent
catcher (`.map-catch`) takes the pointer and the figures ignore it, so you can
draw over a patient without moving them; in Patients mode it is the other way
round. Erase is a pixel-distance hit test, not SVG hit-testing, for the same
touch-reliability reason as the graph's Move tool.

**Transported** is marked three ways: the 🚑 button on an overview row, the
patient's Details modal or map card, or dragging them into the map's
Transported area (`toggleTransported` / `setTransported`). It **pauses that
patient's session** (Tim: once transported they no longer exist in the
scenario's world, and a continued decline would be unfair in the debrief), and
Start / Pause / Resume all skip transported sessions so Resume all cannot wake
them. Bringing a patient back resumes them only if the rest of the run is
running; during an incident-wide pause they stay paused for Resume all. End all
still ends them. Stored as `scene_map.transported = {run, slots}`: it belongs
to ONE run (`_run.id`), while the rest of the map belongs to the incident, so a
new run starts with nobody transported; any other run's value, or the old
bare-array shape, reads as nobody. A transported patient keeps their map
position for the same reason. Not offered for the deceased.
**It reaches the debrief two ways.** For an assessable patient, marking (and
undoing) appends a `source:'mci_transport'` entry to that session's
`treatments`, read fresh before the write so a just-written crew action is not
lost: it shows in the patient's own debrief under Management Given, as a marker
on its graph and in the control page's Log, and since the session pauses there,
the debrief's duration ends at handover. Treatments are a record only and do
not drive the vitals. Separately, `transported.at` keeps the wall-clock time per
slot, including walking wounded (who have no session), for the incident debrief.

The queue claim is an optimistic lock on `student_queue_ack_id`, so a second
copy of a control page open elsewhere cannot double-process an action.
A quick real run (Dec 2026) worked at a glance, but a full 10-patient run on a
tablet has not been checked: up to ten control pages in one tab is the
memory risk to watch. If it struggles, the fallback is loading frames only for
patients whose iPad has joined.

## The homepage cards' blurb + image pipeline

`index.html`'s **Featured Scenario** and **Most Popular** cards each show an AI
teaser over an AI-generated background image, produced by two Supabase edge
functions — `generate-featured-blurb` (weekly cron via pg_cron + the admin's
"Mark as Featured Scenario" / "Regenerate image" buttons) and
`generate-popular-blurb` (whichever scenario currently has the most
favourites). Results are cached in `featured_case_blurbs` /
`popular_case_blurbs`; images land in the `featured-scenario-images` bucket
and only the public URL is stored.

**Everything not card-specific lives in
`supabase/functions/_shared/scenario_image.ts`** — the image brief and its
fallback, the Wiro client, the storage upload, the teaser prompt, the scenario
column list, the Anthropic key lookup. The two functions were hand-copied from each other before this
existed, `generate-popular-blurb`'s own comment said so ("Mirrors
buildImagePrompt() in generate-featured-blurb"), and they had already drifted.
What stays per-function is only what genuinely differs: how the target
scenario is chosen, which table it writes, the storage path prefix, and the
card's name in the teaser prompt. **A change here reaches both cards — which
is the point, but it also means a mistake breaks both.**

`generate-popular-blurb` was live for a long time with its source in nobody's
repo (only `generate-avatar` and `generate-featured-blurb` were tracked). If a
function seems to be doing something the code doesn't explain, check
`list_edge_functions` against `supabase/functions/` before assuming.

### The teaser: only a checked blurb is ever saved (31 Dec 2026)

Twice in Dec 2026 the front page showed the AI's own notes ("Wait, note: the
case detail says 32yo Male but describes a pregnant patient…"). The case was a
pregnant transgender man, which the history says plainly, but the writer was
sent only title, category and subtitle, so it looked like a mistake; and
whatever text came back was saved whole. `generateBlurb` now:
- **sends the history** (`blurbSourceFor`: age, gender, pregnancy, dispatch,
  caller and arrival history) and tells the writer the case is right as written;
- **asks for JSON** (`output_config.format`) with `blurb` and `remarks` apart, so
  a comment has somewhere to go. `remarks` is only logged;
- **checks `blurb`** (`blurbProblem`: one paragraph, sane length, no markup, no
  wording that talks about the text instead of the patient), retries once, then
  throws `BlurbError`. **Never save text that failed the check.**

On failure the weekly job features the case under its own `subtitle`; an admin
gets the error and keeps what was saved; the popular card shows the subtitle
until a later visit succeeds.

**To test it without touching the front page**, send `generate-featured-blurb`
`{ scenario_id, blurb_preview: true }`: it returns a blurb and saves nothing.

### The image prompt is a photograph brief, not the handover

The old prompt pasted `arrival_hx` into "Photorealistic photo of the patient
described here: …" and got back exactly what it asked for. Four things were
wrong with it, and all four are the reason `IMAGE_BRIEF_PROMPT` is written the
way it is:
- **Most of a handover is unphotographable.** "Wife states", "no known
  psychiatric history", "not himself for the past two days" describe a
  history, not a moment, and dilute the few words that are an image.
- **Negations were actively harmful.** Diffusion models don't negate, so
  "denies any witnessed seizure activity, recent head trauma" put *seizure*
  and *head trauma* into the prompt — asking for the injuries the scenario
  says are absent. Hence the rule forbidding any statement that something is
  absent, normal, ruled out or denied.
- **It fought itself about the caller.** `arrival_hx` routinely features them,
  so the prompt appended "not the person who called for help" to argue with
  its own input. Leaving them out of the brief is the fix; that trailing
  instruction is gone.
- **The patient was missing.** `patient_meta` carries age, gender and
  ethnicity and none of it reached the image — the function didn't even
  select the column. It does now, along with `vitals.TimeOfDay` for the light.

So the brief is written by **its own Haiku call** (`buildImageBrief`), not by
string concatenation: turning a handover into one photographable instant is a
language task. It is deliberately a **separate call from the teaser**, because
`image_only` skips the teaser to avoid rewording something the admin was happy
with — sharing a call would break that. A failed brief falls back to
`buildFallbackImagePrompt` (demographics plus the first sentence of the scene)
rather than costing the caller their blurb.

**Do not reinstate a "cinematic lighting / editorial / shallow depth of field"
tail.** That keyword-stuffing is what produced the over-produced stock-photo
gloss that reads as AI-generated; newer models follow plain description better
without it.

The brief being AI-written is also why `index.html` asks the server for it
(`prompt_only`) instead of mirroring it client-side. `buildFcImagePrompt()`
worked only while the prompt was a template literal; a copy can't reproduce an
AI call, and would have quietly shown the admin something other than what the
server sends. `prompt_only` writes nothing, and each card asks its own
function.

### Wiro (`api.wiro.ai`) — the image provider, and its traps

Replaced Dezgo (Flux 1), whose output was the complaint that started this.
Four things about this API are non-obvious and all four cost a round of
debugging:

- **It takes FORM FIELDS, not JSON — and you must not set `Content-Type`.**
  The body is a `FormData` so `fetch` writes the header with its own boundary.
  Wiro's published curl example hand-sets `Content-Type: multipart/form-data`
  and then sends a JSON string body, which is not multipart at all and cannot
  ever have worked as printed. Copying it verbatim produced `Request parameter
  [prompt] required` for every required field — nothing parsed, no task
  created, and so nothing visible in the Wiro dashboard either. Values are
  stringified going in: `watermark` travels as `"false"`.
- **Run is ASYNCHRONOUS.** `POST /v1/Run/<owner>/<model>` returns
  `{taskid, socketaccesstoken}`, not the image. Results come by polling,
  websocket, or `callbackUrl`; polling is used because the caller is an admin
  waiting on the Regenerate Image modal, and a callback would need a second
  function plus a round trip back to the browser. Poll `POST /v1/Task/Detail`
  and read `tasklist[0]`: `task_postprocess_end` is done, `task_cancel` is
  dead, everything else means keep waiting. The image is
  `tasklist[0].outputs[0].url`.
- **The model is in the URL and there is no account default**, so one must be
  named in code — `WIRO_DEFAULT_MODEL`, currently `bytedance/seedream-v5-pro`
  (Seedream was picked to get something working; FLUX.1-Krea-dev is the
  stronger candidate for photorealistic people and is worth trying).
  `WIRO_IMAGE_MODEL` overrides it and `WIRO_IMAGE_PARAMS` (a JSON object)
  overrides the body fields, so swapping models is secrets, not a deploy —
  which matters because models disagree on the body entirely (Seedream takes
  `resolution` + `aspectRatio`, FLUX takes `width`/`height`).
- **Auth has two modes.** API-Key-Only sends just `x-api-key` (what this
  project uses); Signature projects additionally need `x-nonce` and
  `x-signature`, a hex HMAC-SHA256 over `secret + nonce` keyed with the API
  key. Setting `WIRO_API_SECRET` is what switches modes. Each request re-signs
  — the nonce must be fresh, so headers can't be hoisted out of the poll loop.

Image generation is **non-fatal throughout**: an unset key, a failed run or a
timeout logs and returns null, the teaser still saves, and the card renders in
its plain image-less styling. That is why a broken image path looks like
"nothing happened" rather than an error — **check the function logs, not the
Wiro dashboard**, since a request rejected at parameter validation never
becomes a task.

**Note `wiro.ai` is blocked by the egress proxy in Claude Code web sessions**,
so their docs can't be fetched from there. Paste the model's
`llms-full.txt` in instead — it carries the exact body params and task shape.

## Looking at the body

Layers in the ECG Lab has "Body and electrodes", off to start with: the
seven cross-sections the torso was solved on, drawn as rings with lines down
between them, and the nine electrodes as labelled dots (chest amber, limbs
green). The view zooms out to fit the body, and the heart's own zoom still
works from there. The rings come from DASH_TORSO.torso.levels, which is the
same shape the boundary-element solve ran on, so what you see is where the
electrodes really sit against this heart, not a drawing of one.

## The note users see on opening the Lab

ecg_lab.html shows #noteModal the first time a device opens it, remembered
in localStorage under dashEcgLabNote. The "i" button beside Help opens it
again. If localStorage is refused, as in private browsing, the note shows
every time, which is the safer way round for a notice. Its wording is
Tim's own, chosen on 26 Dec from four options: educational use in ECG
principles only, every effort made at accuracy but a simulation may
contain inaccuracies, intended for clinical educators. Don't lengthen it
or add a pointer to anything; a longer version was tried and he turned it
down. Keep the Help list of known gaps true all the same.

## Known inaccuracies in the simulated heart

- **R in V2 and V3 is too tall.** Measured 26 Dec 2026 over ten patients,
  after the Purkinje and fibre work went live: V2 0.59 to 1.39 mV against a
  real 0.2 to 1.2, and V3 1.01 to 2.09 against a real 0.3 to 1.5. Every other
  chest lead improved in the same change, and V4 and V5 came into range for
  the first time, so this is the one that went the wrong way. It came in with
  the denser Purkinje junctions and does not shift when the fibre network's
  speed changes, so it is the junctions and not the speed. Best guess, not yet
  measured: the denser junctions make the septum and the front wall fire too
  much together, so their forces stop cancelling. Tim accepted it as a known
  fault to fix next.
- **The R wave does not grow across the chest leads the way it should.**
  Measured 24 Dec 2026 over ten patients, R wave medians: V1 0.62, V2 0.66,
  V3 0.52, V4 0.40, V5 1.40, V6 1.70 mV. On a real chest R grows steadily
  from V1 to about V5. Here it falls from V2 to V4 and then jumps. R in V1
  (0.49 to 0.83) is at or over the top of normal, which in a patient would
  read as a posterior infarct or a thick right ventricle, and S in V6 (0.44
  to 1.08) is about twice what it should be. This is NOT the torso's doing:
  the same shape is there before it, with bigger numbers (V1 1.03, V2 1.23,
  V3 1.00, V4 0.74, V5 2.25, V6 2.66). The likely cause is where V1 to V4
  sit against this heart, or how the heart is turned. The torso did halve the
  sizes: R in V5 or V6 passes 2.6 mV in 1 patient of 10 now, where before it
  reached 4.68 and would have passed in most.

- **The body is a torso, but an invented one.** Since 24 Dec 2026 the heart
  no longer sits in endless tissue. ecg_torso.js holds the field each of the
  nine electrodes sees, solved once with a boundary element method on a
  homogeneous adult torso and sampled on a 1 cm grid through the heart. The
  solver was checked against a dipole in a sphere, which has a known answer,
  and agreed to 0.7 per cent; refining the torso mesh past 2,520 triangles
  moves the answer about 2 per cent, and reading the 1 cm grid costs 0.1 per
  cent. What is still approximate:
  - the torso's shape is built from elliptical cross-sections of an average
    adult, not from a scan of anyone;
  - it is one conductivity throughout. Real lungs conduct badly and blood
    conducts well, and both change the chest leads. That is a separate job;
  - the limb electrodes sit at the roots of the limbs, at the shoulders and
    the left hip. An arm makes no signal of its own, so its far end sits at
    almost the potential of its root, which is why this stands in for a
    wrist, but it is the same approximation a Mason-Likar ECG makes and it is
    not identical to a true limb lead;
  - a patient's own electrode placement, their chest wall and their body size
    are applied by moving the heart for that electrode rather than solving
    the torso again, which is near enough for the centimetre or two involved
    but is not exact.

Measured, understood and left alone on purpose. Tim's call, 23 Dec 2026: these
two are complex enough to risk breaking what works, so they are recorded here
rather than fixed. Say so plainly if a rhythm's appearance traces back to one
of them, and don't quietly work around it.

- **Too few Purkinje ends, and far too few ways back in.** The network has
  1,673 fibre cells, 730 places where a fibre hands its beat to muscle and
  only 129 where muscle gets back into a fibre, across a ventricle of 13,791
  cells. A real heart has hundreds of thousands of junctions. A beat that
  starts in muscle therefore walks through muscle nearly the whole way instead
  of jumping into the network and re-emerging somewhere far off, so ectopic,
  paced and idioventricular beats spread over 220 to 260 ms where a real one
  takes 140 to 180. Adding junctions means more blocks, which costs run time.
- **VF's height is now about right, but coarse and fine still look alike.**
  With the torso in, coarse VF reads 0.361 to 0.602 mV in lead II (median
  0.455) against a normal QRS of 1.04 to 1.49 there, so VF is about a third
  of a normal beat, which is what a real one is. The note below about VF
  being half as tall as it should be is now out of date. What still stands: Tim, 23 Dec
  2026: "it will do for now. Just keep a note that it needs review." Across ten seeds
  coarse reads 0.341 to 0.497 mV in lead II and fine 0.221 to 0.399, two
  ranges that almost entirely overlap, where on a real monitor the two are
  plainly different. Both now come from the heart with nothing forcing their size,
  which is right, so the difference has to come from how patchy the recovery
  is rather than from a number applied to the trace.
- **Why VF's waves break up the way they do.** Measured 23 Dec 2026, before
  the torso. Coarse VF reads 0.32 mV in lead II against a normal beat's
  1.94 to 2.45 in the same heart, where in life VF is nearer a third of a
  normal beat. The ventricle is not quiet: 87 to 89 thousand cells fire every
  second whatever the settings. The trace is small because the waves wander.
  The biggest one's centre moves 2.45 cm every 50 ms and roams a box 3.0 by
  3.6 by 4.7 cm, so a firing cell adds only 0.28 to the heart's vector against
  0.69 in a normal beat: about 60 per cent cancels itself. Narrowing VF's
  patchy recovery from 30 per cent to 10 takes the wave count from 17 to 7 but
  makes the trace smaller still, so breaking up and size are separate
  problems. What a real heart has here and this one lacks is anchors on the
  endocardium for a rotor to catch on: papillary muscles and trabeculae. Scar,
  the one anchor the model does have, makes VF worse rather than better, so
  anchors are not a safe bet. Papillary muscles were scoped at about 300
  blocks, under 2 per cent, and not built. The fibre twist and the wall
  thickness are NOT the problem: the fibres already wind from plus 80 degrees
  inside to minus 60 outside, and the left wall is three or more blocks thick
  nearly everywhere.
- **The atria carry about three times the muscle they should.** The atrial
  wall came to 83 g against a real 30. The wall was set to 5 mm and is now 3,
  which brings it to 52 g; the rest is that the atrial blobs take in the
  appendages and the vein sleeves. A wall cannot be thinner than one 2.5 mm
  block. The ventricles are right: 226 g in total, 45 on the right, against a
  real 250.

- **The atrial signal is small beside this heart's QRS.** Measured 23 Dec
  2026, before and after the 3 mm wall went in. The sinus P in lead II fell
  from 0.27 mV to 0.14, flutter waves in II from 0.21 to 0.077, and AF's
  fibrillation waves hardly moved, 0.057 to 0.041, so AF was already flat.
  The QRS did not change, so this is the atria and not the gain. Remeasured the same day
  across ten seeds: P in II 0.101 to 0.156 (median 0.138), flutter in II
  0.051 to 0.083 (0.074), AF in II 0.032 to 0.051 (0.041).

  The P is right, in two ways. A real P in II is 0.1 to 0.25 mV, and against
  this heart's own lead II QRS it sits at about 1 to 9, which is the real
  ratio. The three-seed version of this note said the QRS in II was 1.7 mV
  and oversized: that was the biggest of three. Across ten it is 1.025 to
  1.871, median 1.268, which is normal for lead II.

  What IS oversized is the tallest lead of the twelve: 2.85 to 6.44 mV peak
  to peak, median 3.67, against a real 1.5 to 2.5, and the spread between
  patients is the real problem. The gain (line ~2182) is 1.1 divided by the
  biggest deflection anywhere in the twelve, so a patient whose chest leads
  come out huge has the whole trace squashed, P waves included, while another
  patient's look right. That, not the atria, is why the atrial signal looks
  flat on some patients and not others.

  Flutter at 0.051 to 0.083 is genuinely too small, below a real 0.1 to 0.3
  and below this heart's own P, which is backwards.

## How numbers in this file are measured

Tim, 23 Dec 2026, after asking how many examples each check used: any number
used to judge the heart or decide a change comes from **at least ten seeds**,
and is reported as a range, saying how many seeds it came from. One patient is
not enough, because the seed moves the chest wall, the electrode distance, the
heart's angle and the conduction speed, so a single reading can be the patient
rather than the heart. Say "one script said" until a second method agrees: on
this task four different width measures, a VF frequency and the first flutter
heights were all wrong the first time.

## Open TODOs

- **The fibre network has far too few ends (measured 23 Dec 2026).** Asked for
  by Tim: "remind me we need to check the heart size". Measured, and the size
  is not the problem. The heart is 12.0 cm base to apex, the ventricles weigh
  226 g (45 right, 181 left and septum) against a real 250, and the mass is
  where it should be. The atrial wall comes to 83 g against a real 30, because
  a wall cannot be thinner than one 2.5 mm cell. The network is the gap: 1,673
  fibre cells, only 730 places where a fibre hands its beat to muscle across a
  ventricle of 13,791 cells, and only 129 places where muscle gets back into a
  fibre, where a real heart has hundreds of thousands of junctions. That is
  why a beat starting in muscle takes 221 to 261 ms where a real ectopic takes
  140 to 180, and why paced and idioventricular beats are wide. The AV node is
  short too: its recovery falls to about 190 ms when beats come fast, where a
  real one holds 300 or more, so nothing blocks at flutter rates. Nothing has
  been changed; Tim is choosing which to take on.

- **Live sim monitor: a Capture 12-lead button (Tim, 22 Dec 2026).** His
  words: "the monitor side of the live sim needs a 'capture' function the
  same as the ECG lab, that shows a simulated printout of the 12 lead". So
  the patient device gets the same button the Lab has, and it shows the
  printed 12-lead for the patient the monitor is already running. The control
  screen has one already; this is the same thing on the monitor side.

- **ECG Lab: print a captured 12-lead (Tim, 19 Dec 2026, for later).** His
  words: "at some point i want to be able to print a capture of the 12 lead,
  in standard 12 lead dimensions and layout". What is wanted: take the
  12-lead the Lab has recorded and print or export it on the standard grid at
  25 mm/s and 10 mm/mV, in the usual four columns of three leads with a
  rhythm strip along the bottom, sized so it comes off a printer true to
  scale (a 1 mm square really 1 mm). Not started.

- **ECG per patient (Dec 2026, Tim, for later).** If the ECG Lab heart model
  replaces the current engine, vary each patient's simulated heart by age,
  conditions, weight and randomisation. Simulate a fresh heart per patient and
  loop it, not a fixed library of pre-made strips. Prototype: `ecg_lab.html` +
  `ecg_lab_model.js` (not linked from menus).
  Tim (18 Dec 2026, for once most of the Lab is settled):
  - **Normal healthy variation** as an option, not disease: slightly different
    heart size and shape, wall thickness, position and rotation in the chest,
    and chest shape, as real people differ.
  - **Normal changes with age**, newborn through children to old age: newborn
    right ventricle dominance (right axis, tall R in V1), juvenile T wave
    inversion in V1 to V3, faster rates and shorter intervals in children;
    in older adults left axis drift, longer PR and lower voltages.
  - **Defib outcome (Tim, 18 Dec 2026).** The Lab's Defib button always
    converts (shock, about 1.5 s flat, then sinus); his words: "in this version
    it's fine that it always works but keep in mind we have calculated fail
    rates of defib over at the live simulation". When the Lab heart drives the
    live site, a shock's result must come from Live Simulation's existing
    calculation (`computeShockableOutcome` and the energy factor in
    `sim_engine.js`: converted, unchanged or post-shock asystole), not always
    convert. The Lab engine already has the pieces: `sc.shockAt` /
    `sc.shockPause` for converted; for unchanged, keep the old rhythm running.
  - **About page ECG section (Tim, 18 Dec 2026, once the Lab heart is built
    into the whole site; don't build before).** His words: "add to the about
    page where the current ECG is. "Have a heart..." - explains and shows this
    system "...and break it - shows the end result like already exists on that
    page. The ECG you can change/shock etc, but using the new build". So the
    ECG section of `about.html` becomes two parts: "Have a heart..." showing
    and explaining the 3D heart, then "...and break it", the changeable,
    shockable ECG demo like the current one but driven by the new engine.
    Keep the About page rules (pitch wording, "Simplified version for
    demonstration purposes only." under the demo).
- **ECG Lab: Wolff-Parkinson-White (Tim, 18 Dec 2026). DONE 19 Dec 2026.**
  His words: "Wolf Parkinsons white. Since that requires a whole new set of
  conduction pathways". The `wpw` rhythm adds a left-sided accessory pathway
  from the left atrium to the base of the left ventricle, which misses the AV
  node, so the short PR and delta wave come out of the anatomy (PR 86 ms,
  QRS 112 ms, positive V1, the old "Type A"). The pathway is drawn on the
  conduction view in violet, lighting up as it conducts, labelled with where
  it crosses. Where it crosses now varies by seed (Tim, 19 Dec 2026: "Yes,
  vary it by seed"): `AP_SITES` in `ecg_lab_model.js` holds left free wall
  0.50, posteroseptal 0.25, right free wall 0.18, anteroseptal 0.07, each a
  direction out to the valve ring, turned up to about 24 degrees around the
  ring per seed, with the atrial end offset along the ring so the strand
  crosses at a slant. The reference heart (no patient, or seed 0) keeps the
  left free wall pathway, so the reviewed WPW is unchanged. Measured on 120
  seeds the patterns come out right: left free wall positive V1 with a right
  axis, right free wall negative V1, posteroseptal negative inferior leads
  with a superior axis, anteroseptal negative V1 with positive inferior leads.
  Multiple pathways (about 1 in 10 people) are not built.
- **ECG Lab: what the Lab is for (Tim, 19 Dec 2026).** His words: "the lab
  builds the rythms, other parts of dash decide how they behave long term. Ie
  the live simulator builds a patient that goes into vt if untreated etc. so
  the lab is just to build what they look like". So a rhythm picked in the Lab
  shows itself, continuously. Bursts, self-termination, degenerating into
  something else and untreated progression are the simulator's business, not
  the Lab's. Torsades was rebuilt on this basis, and self-terminating VF is a
  simulator item, not a Lab one.
- **ECG Lab: torsades de pointes (Tim, 19 Dec 2026). DONE, rebuilt three times
  the same day.** His words, in order: "No put torsades on the site"; of the
  first attempt, "the end result with torsades isn't looking like what I was
  lead to believe it would look like" (it was bursts out of sinus; the strips
  are a continuous fast polymorphic run); then "Build two-source"; then, of
  that, "every time I try towards now it starts off chaotic and then settles
  into a consistent unchanging shape closer to regular VT"; then "The
  wandering source option you mentioned earlier might be the way to go?".
  What `tdp` is now: the long QT substrate (`LQT` on every ventricular cell,
  the same the condition gives, nothing else), the AV node held closed, and a
  `tdp` kick that fires the next of `TDP_SITES` (24) places on an even ring
  round the middle of the ventricles every 60000/`TDP_RATE` (185) ms, so the
  source of each beat travels one step round and the vector turns with it.
  Where a place is still refractory the beat starts at the next one 70 ms
  later. The ring's start angle, direction and the rate come from the seed.
  Measured on eleven seeds over 40 s of run time, every one is still
  polymorphic at 40 s, 179 to 286/min, with runs of 6 to 13 beats of one
  polarity on the steadier seeds: that is the twist.
  Two sources at slightly different rates (TDP_FAST 212, TDP_SLOW 188, one in
  each ventricle, neither resetting the other) is what Tim saw fail. It twists
  for about six seconds and then the faster captures the slower and it locks
  at 212/min. Short tests (2 to 5 s) missed it, which is why 40 s runs are now
  the standard check for any self-sustaining rhythm. Walling each focus off
  with a shell of non-conducting tissue (entrance block, a gap left for the
  exit) did not help: it still locked. Two free-running sources in the same
  muscle entrain.
  Also tried and rejected, all measured: a single rotor on the long QT
  substrate (dies, or settles into a two-beat pattern at 100/min); a local
  spiral re-lit at drifting points round the ring (the rotor kick blocks as
  much as it drives, 48/min); a midwall band with a longer action potential,
  and restitution turned up (`restA` 0.78, `tauF` 2.0), both of which made the
  two sources fall into step. Ring sizes: 12 places at 200/min alternates beat
  to beat (bidirectional), 24 at 185 gives the gradual swell and flip.
  The AV node closure is the one simplification left, and the page notes say
  so. A long QT heart slow enough for torsades usually has the block anyway.
- **ECG Lab: the rhythm picker, grouped and searchable, with conditions on
  their own (Tim, 19 Dec 2026). DONE.** His words: "Sounds like a good plan but
  I don't agree with all of your grading in what's important... any other
  suggestions to make it easier to navigate?", then "Okay that all sounds good
  except for the recently used and educator sets. Go ahead and do the rest".
  Three changes. (1) `RHYTHMS` is grouped by what the strip looks like, not by
  importance: sinus first, then Slow, Fast narrow, Wide, Arrest, Paced. (2) The
  rhythm control is now a button and a pop-up list with a search box, over the
  same hidden `<select id="rhythm">`, so every other piece of code still reads
  and sets `$('rhythm').value`. `FIND_WORDS` gives each rhythm a few extra
  words to search on, so "brug" finds Brugada and "delta" finds WPW. (3) The
  conditions left the rhythm list for their own `CONDITIONS` table and their
  own dropdown, passed as `sc.condition`, so they sit on top of any rhythm the
  way bundle branch block and infarct already did. An old scene that names a
  condition as its rhythm still works (it becomes sinus with that condition).
  Torsades already carries the long QT, so Prolonged QT on top of it is
  ignored. He did NOT want: recently used, educator sets.
- **ECG Lab: the ectopic patterns get their own entries (Tim, 19 Dec 2026).
  DONE.** His words: "as is its not intuitive to find where bigemini etc is as
  its hidden in the pvc rythm settings", then "Build both". `RHYTHMS` has a
  new Ectopy group holding Sinus with PVCs, Bigeminy, Trigeminy, Couplets and
  R on T. The four new ones are the PVC rhythm with its settings already made,
  through an `ECTOPY` table in `makeEngine` (bigem every 2, trigem every 3,
  couplet 'occ' with pair, ront 'occ' with coupling `RONT_GAP` 350 ms so the
  beat lands while the T wave is still going). A scene can still override any
  of it, and Sinus with PVCs keeps the How often control for custom work, so
  the named four carry no second control of their own.
  Couplets needed one new thing in the engine: a coupled pacemaker with
  `pair` goes again once, `PAIR_GAP` (340 ms) after itself. 430 ms was tried
  first and the second beat was blocked by the next sinus beat.
- **ECG Lab: pathway names and the heart vector start off (Tim, 19 Dec
  2026). DONE.** His words: "pathway names and heart vector (on the heart
  model) need to be off by default". `show.vec` and `show.cslab` start false
  and their buttons start without `on`.
- **ECG Lab: dashed lines on paced beats (Tim, 19 Dec 2026). DONE.** His
  words: "can we give paced rhythms dashed vertical lines like some monitors
  do?". The engine keeps `paceLog`, the time of every pacing spike it puts
  out (in `addSpike`, trimmed like the other logs, exposed on the engine).
  The page draws a dashed vertical line at each of those times: light blue on
  the monitor sweep (`paceMark`, over the full height of each lead's cell,
  found with a binary search `firstFrom` into the log) and darker blue on the
  12-lead, in every column and on the rhythm strip (`pace` inside
  `drawPaper`, which now takes the marks as its second argument). It is a
  display mark over the trace, like the green defib mark, and changes nothing
  in the model: the spike in the waveform is still the one from the lead tip.
  Tim allowed exactly this in his no-forcing rule ("nothing should be forcing
  the end ECG appearance except the vertical dashed lines in paced rhythms").
- **ECG Lab: an early notch in the action potential, then hypothermia and
  digoxin (Tim, 19 Dec 2026). DONE.** His word: "Build the notch". Two new
  per-cell knobs in the engine. `ntc[i]` is phase 1: how far the top of the
  action potential dips before the dome brings it back, as a fraction of its
  height, over `NOTCH_DIP` 12 ms down and `NOTCH_RISE` 26 ms back up. It is
  booked as three slope events through the new `addSlope` helper, and the
  three cancel, so the plateau carries on where it would have been and
  `finalize`'s level arithmetic still holds. `dropF[i]` scales how steeply
  that plateau sags (1 = as before). Both default to neutral: with the notch
  off the V2 trace is byte for byte what it was, and the whole rhythm
  regression is unchanged.
  `hypoth` (Hypothermia): `HYP` gives ventricular cells outside tf 0.4 a notch
  of up to 0.65 of their height (half that in the RV), APD 1.25x, muscle 1.35x
  slower, atria 1.3x, the cables 1.25x. At 60/min: PR 139, QRS 80, QT 438,
  J wave +0.53 in II, +0.95 V5, +1.14 V6, -0.66 aVR. Known gap, in the page
  notes: III and V3 come out the wrong way up, where real strips are upright.
  `dig` (Digoxin effect): APD 0.78x everywhere in the ventricle (QT 291 at
  75/min against 346), AV node 1.6x slower (PR 161), and `dropF` 1.8 in the
  inner layer (tf < 0.4), which gives 1.5 to 2 mm of sagging ST depression
  running into a flat or slightly inverted T in II, aVF, V5 and V6.
  HONESTY NOTE, also on the page: the short action potential and the slow AV
  node are what digoxin is known to do. Which layer's plateau produces the sag
  is not settled (LITFL calls the ST and T changes "secondary repolarisation
  changes"; the Queen's teaching page gives no mechanism), so the inner layer
  is the model's assumption, chosen because it is the same one the model
  already makes for ischaemia there. Told Tim in those terms.
- **ECG Lab: missing rhythms, batch 2 (Tim, 19 Dec 2026). PART DONE.** Two new
  conditions, both built out of the cells and not drawn: `tca` (tricyclic
  overdose: `TCA`, sodium-channel block, ventricular muscle 1.8x slower, the
  His-Purkinje cables 2.1x, the right bundle 3.0x, atria 1.3x, APD 1.12x;
  measured PR 190, QRS 123, QT 393, terminal R in aVR 0.59 mV against 0.36
  normal) and `wellens` (`WEL`, the LAD open again, outer half of the anterior
  LV recovering 1.45x longer; measured T -0.9 in V2, -1.9 in V3, -1.8 in V4,
  ST on the line, which is the textbook type B). Both layer on any rhythm.
  NOT built, and why: de Winter was tried (anterior subendocardial ischaemia,
  `amp` 0.78 and APD 0.78 in the inner half) and gives ST depression with an
  INVERTED T, because shortening the inner layer reverses the normal
  recovery gradient. Its tall upright T is not explained by a mechanism this
  model holds, and the real one is still argued over, so building it would
  mean choosing the appearance first, which is what Tim ruled out. Hypothermia
  (Osborn waves) and digoxin's sagging ST both need a new piece in the cell
  model: an early notch in the action potential, deeper in the outer layer
  (a per-cell notch depth and a short extra droop at the start of the
  plateau). That is core work on the waveform, so ask before building it.
- **ECG Lab: the QT now shortens with rate (Tim, 19 Dec 2026). DONE.** His
  words: "Okay well address that once the torsades is sorted". Ventricular
  muscle and Purkinje in `KIND` went from `{apd 270, a 0.6, tau 150}` and
  `{apd 300, ...}` to `{apd 310, a 0.8, tau 300}` and `{apd 340, ...}`:
  a longer action potential at rest, shortening further and from longer
  diastolic intervals when the beats come fast. Measured on the reference
  heart in sinus: QT 384 ms at 45/min, 368 at 60, 346 at 75, 314 at 100, 281
  at 130 (QTc 333, 368, 387, 405, 414). Before it was 350/348/343/332/311
  (QTc 303 to 458), which is 11% shortening across that range against a real
  heart's 25 to 30%; it is 27% now, and the Bazett QTc rises gently with rate
  the way it does in life instead of swinging 155 ms. Every other rhythm's
  rate, PR and QRS came out unchanged (AF's QRS 71 to 70). Checked as well:
  torsades still polymorphic at 30 s, VF still running at 20 s, polymorphic
  VT unchanged.
  The depth of restitution is what killed the two-source torsades: at `a` 0.85
  the ventricle recovers early enough for the faster source to capture the
  slower every beat. The travelling source does not care, which is why this
  change went in after that rebuild and not before.
- **ECG Lab: polymorphic VT (Tim, 19 Dec 2026). DONE.** His words: "Also we
  should add polymorphic vt to the lab". `pvt`, in the Wide group. The
  migrating-source mechanism that was built for torsades and set aside: a wave
  that circles the ventricles and breaks out one step further round a
  `PVT_SITES` (12) point ring each cycle, every 60000/`PVT_RATE` (210) ms, the
  ring's start angle, direction and the rate all from the seed. Where the next
  place is still refractory it breaks out at the following one 70 ms later,
  which is part of why the rate wanders. The heart's QT is normal (no `LQT`),
  which is what separates it from torsades, and the AV node is left open as it
  is for `vt` — at this rate the ventricle is nearly always refractory, so
  sinus beats rarely capture. Measured across eight seeds: 186 to 210/min,
  peak V2 2.1 to 3.9 mV (`vt` is 1.5 to 2.0, VF 0.4 to 0.6), RR 258 to 349 ms,
  three or four axis flips over twenty beats — shape changing beat to beat
  with no steady twist, which is the ischaemic kind. Rejected: picking the
  exit site by whichever ring point had recovered longest (settles on one site
  and goes monomorphic), and stepping 5 or 7 places round the ring (looks
  right but is choreography, not a circling wave).
- **ECG Lab: missing rhythms, batch 1 (Tim, 19 Dec 2026). DONE.** Agonal
  rhythm (`agonal`, one slow deep ventricular focus, no atrial activity, broad
  low complexes, rate control from 6/min up), 2:1 and high-grade AV block
  (`avb2`, only every nth impulse gets through the His, 2:1, 3:1 or 4:1; at
  3:1 and worse the junctional escape usually takes over, which is what
  happens in real life), sinus arrhythmia (`sarrh`, the sinus interval rises
  and falls with a 4 s breath, swing adjustable and varied by seed), sinus
  pause and arrest (`spause`, the sinus node misses a beat now and then; two
  in a row leave a gap long enough for an escape beat), and the three
  pacemaker faults as a control on AAI, VVI and DDD: failure to capture (spike
  with nothing after it), failure to sense (shown on a heart whose own
  conduction works, so the AV node is left alive and the beats compete) and
  oversensing (the box holds its beat, leaving pauses).
- **ECG Lab: the rest of the missing rhythms (Tim, 19 Dec 2026, to-do,
  started after the picker).** His words: "Start them after". The list of 24
  gaps is in the thread; build them in batches, each into its type group,
  varying by seed, pushing each batch to main. Pre-excited AF, the fascicular
  blocks and self-terminating VF stay on this list unless a batch picks them
  up naturally.
- **ECG Lab: self-terminating VF (Tim, 19 Dec 2026, to-do, NOT a Lab item).**
  This is behaviour over time, so under the rule above it belongs to the live
  simulator, not the Lab. The Lab holds VF until it is shocked. Original note:** His words: "Add it to the list", after we talked about VF dying
  out on its own. Since the fix below, VF is held until it is shocked, which is
  the right default for teaching, because VF in a sick heart usually keeps
  going. But non-sustained VF is real, so offer it as a choice: switch off the
  `vfwatch` kick (and let the sinus beats come back through) when the person
  asks for a run that stops on its own. A control beside "Coarse or fine" would
  do it. Worth saying on the page that an adult arresting in VF very rarely
  converts without a shock.
- **ECG Lab: VF could come out as sinus (Tim, 19 Dec 2026). FIXED.** His words:
  "on two occasions ive hard the rhythm set to VF and then randomised the seed,
  the ecg has then shown what looks like a sinus rythm", with seeds 15417 and
  31044. Cause: the two starting rotors are jittered by the seed (+/- 0.5 cm),
  and from some starting points every wavelet dies within a second, after
  which the sinus beats conduct normally, so the strip reads as sinus. 33 of
  200 seeds failed. Radius and timing tuning did not fix it (the break-up is a
  knife edge, and a bigger radius helped some seeds and broke others), so
  `ecg_lab_model.js` now keeps a watch on VF: a `vfwatch` kick every 200 ms
  that starts another wave at one of `VF_SEEDS` if no ventricular cell has
  fired for 260 ms. `vfWatch` is switched off by `afterShock`, and the page's
  Defib rebuilds the engine as sinus anyway, so defibrillation is unaffected.
  120 seeds of VF now all sustain, the reference VF trace is unchanged to the
  sample, and the other 12 rhythms hold their own rate and width across seeds.
- **ECG Lab: the cell model was removed (Tim, 19 Dec 2026).** His words: "lets
  get rid of the cell model idea, thats a dead end i think, we can come back to
  it later if we want but it causes lag, doesnt work well and i dont see much
  value in it." The second engine (every muscle cell with its own membrane
  voltage, Mitchell-Schaeffer) is gone from `ecg_lab_model.js`, with the Engine
  picker and the face list it needed. Commit `de8b262` is the last one that
  has it, so `git show de8b262:ecg_lab_model.js` brings it back if we ever
  want it. The rule engine is unchanged: every rhythm measures the same
  before and after.
- **ECG Lab: patients and randomisation (Tim, 19 Dec 2026). First pass DONE.**
  His words: the heart should have "slightly different shape/s as is normal
  across humans", "the changes with age stuff", and "randomisation across
  rythms (for example not every VT looks the same)", so that scenarios can
  "create ecgs that reflect the age etc of the patient", randomised within the
  rhythm and then fixed for that patient. `ecg_lab_model.js` now has
  `makePatient({seed, age, sex, weight})` and `lab.forPatient(p)`, which
  returns `{info, rate, engine, record}` with the patient folded into every
  call. One seed fixes everything, so a patient's ECG stays theirs. The
  variation is the body around the heart (how far the electrodes sit, chest
  wall thickness, how the heart is turned and tilted, where V1 to V6 really
  landed) plus the cells themselves (conduction speed, action potential
  length, muscle mass, the right ventricle's share), and each rhythm's own
  settings (focus position, circuit rate, VF coarseness, PVC coupling). The
  anatomy is never rebuilt, so a patient costs nothing. With no `patient` in
  the scene the reference heart is used, unchanged. Still to do: hook it up
  when the Lab heart drives the rest of dash, so a scenario's patient id
  becomes the seed.
- **ECG Lab: pre-excited atrial fibrillation (Tim, 19 Dec 2026, to-do, not
  started).** His words: "Add it to the list", after we talked through how WPW
  varies. AF conducting down the accessory pathway instead of the AV node:
  fast, irregular, wide, with the QRS shape changing beat to beat, and it can
  degenerate into VF. The teaching point is that AV node blockers are
  dangerous in it. The pieces are already there (the `af` substrate and the
  `wpw` pathway), so it is mostly letting the fibrillating atria drive the
  pathway. The other two WPW rhythms, orthodromic and antidromic AVRT, are
  still on the later list, as are concealed and intermittent pathways and
  right-sided or septal ones.
- **Access levels follow-ups (Dec 2026, from the student version work).**
  (1) Case content is still readable with the public key, so a determined
  student could read a case's answers before running it; locking reads down
  would need the sim pages and patient devices to read through a signed-in
  token or a server function. (2) The legacy `user` role on older accounts
  still means assessor; could be renamed to `assessor` if Tim wants it tidy.
  (3) Student progress over time (a history of their self-test reports) isn't
  kept anywhere yet.
- **Improve the pleth wave variations (Tim, 17 Dec 2026).** The four fixed
  presets in `pleth.js` (`PRESETS`) are "good enough for now"; Tim wants the
  variations improved later.
- **Get better screenshots (Tim, Dec 2026).** The app screenshots used on the
  About page (`about/*.png`), the printed A4 summary and the pitch deck need
  replacing with better ones.
- **See whether the ECG engine can be made more accurate (Tim, Dec 2026).**
  `ecg_engine.js` draws each rhythm from shapes Tim described by hand, back and
  forth, rather than from a model of cardiac electrophysiology, so in his
  words it's "a clever trick", not a true ECG engine. Worth exploring whether
  it can produce more faithful waveforms (lead-by-lead morphology, rate-related
  changes, how rhythms change into one another). Until then, nothing
  user-facing should call it an accurate or real ECG engine.
- **MCI follow-ups parked with Tim (Dec 2026)**, not forgotten:
  - an **incident debrief**: one view across every patient in a run, with
    the order patients were reached and how long each waited, what was done
    for each and when, and anyone missed or reached late (assessable P3s
    flagged, so a missed hidden injury stands out). It cannot mark triage
    accuracy, since students use physical tags the tool never sees; it can
    show the correct categories alongside for the assessor to compare. It
    should list who was transported and when (`scene_map.transported.at`, and
    the `mci_transport` treatment entries), walking wounded included;
  - a per-patient **presentation brief** ("how to play this patient, what
    props to use") for actors, mannequins or an assessor reading aloud. It would
    suit single-patient scenarios too;
  - **raising the 10-patient cap**: mostly generation batching and overview
    layout, nothing architectural;
  - **mic isolation with several iPads in one room**. Self-echo suppression only
    knows that iPad's own speech, so a neighbouring patient's voice reads as a
    question. Options discussed: push-to-talk, sharing the text every patient
    is currently saying across the incident, or close-talk headsets.
- **Two old AV leftovers in `index.html`, flagged Dec 2026, parked by Tim**
  (he asked for them on this list, not removed yet):
  - `#disclaimer-modal` ("Not an Official AV Product") is never opened by
    anything: `acceptDisclaimer()` only closes it and writes
    `av_disclaimer_accepted`, which nothing reads. Dead code, and its wording
    is AV-specific. The temporary `dev_notice.js` notice now covers the
    general "may be wrong, not clinical guidance" message.
  - The site footer's copyright paragraph still says "the digital adaptation
    of AV verbal scenario assessment processes", unconditionally, whatever
    service pack is active.
  Ask Tim how he wants each handled before changing either.
- **Drop AV guideline matching (Tim, Dec 2026). Not started.** In AV mode
  the AI links each scenario to a primary AV CPG and several secondary ones.
  That is too hard to keep current as AV updates its guidelines, and Tim
  wants to step away from it. Replace the matching with one plain line:
  "Refer to AV CPGs for current recommended management."
- **Delete the orphaned `hume_evi_config_id` row from `app_config`.** Left
  behind when EVI was removed (see "EVI — evaluated and rejected"); nothing
  reads it any more. Harmless, flagged Nov 2026, deliberately parked by Tim —
  just tidy it up next time you're in there. If EVI is ever revisited it would
  be recreated anyway.
- **Generator has no model picker any more, deliberately.** The admin-only
  Sonnet 4.6 / Haiku 4.5 options were removed in Nov 2026 at Tim's request
  ("happy with how things are"); generation always uses `AVNav.MODEL_SONNET`.
  Not a TODO — listed here so it isn't "restored" as a missing feature.
- **Split `index.html` into `index.html` + `index.js` + `index.css`.**
  Agreed with Tim as the right next step, deliberately deferred — not
  urgent, do it when there's a reason to be in the file anyway. The file is
  ~7.6k lines of which only ~1.6k is actual markup; the rest is one inline
  `<script>` and one inline `<style>`. Extracting both to sibling files is
  the single biggest readability win left, and it's mechanical.
  **The one constraint that matters: the JS must stay a plain
  `<script src="index.js">`, NOT `type="module"`.** Every interactive
  element in the rendered assessment sheet uses inline `onclick="foo()"`
  attributes, which resolve against globals; module scope would break all
  of them at once and force a full migration to `addEventListener` across
  hundreds of dynamically-generated call sites. That's the expensive,
  risky refactor this split is specifically avoiding — keep the globals.
  Cost of the split: three files to keep in sync instead of one, plus two
  extra HTTP requests (irrelevant on Pages).
- **Corrections Log — the review path is Claude reading the table, NOT the
  admin modal. Do not "clean up" the corrections system as dead code.**
  The `openCorrectionsModal` cluster in `index.html` is currently
  unreachable (its only entry point was a link inside the Manage Custom
  Scenarios modal, superseded by `nav.js`'s `AVNav.openManageMine()` and
  removed; `nav.js` has no replacement link). That does NOT make the
  feature dead — per Tim, the intended consumer is Claude periodically
  scanning the `scenario_corrections` Supabase table directly and advising
  on site/prompt fixes it implies. The modal is just one human-facing
  viewer of that table, not the delivery mechanism.
  The write path is live and independent of it: "🚩 Flag Error"
  (`toggleFlagMode`) → per-field popover (`openCorrectionPopover`) →
  `saveCorrection()` → `scenario_corrections`.
  What makes the table genuinely analysable in aggregate: `field_key` is a
  stable enumerated key from `CORRECTABLE_FIELDS`/`SS_FIELD_LABELS`
  (`field_provisional`, `vital_GCS`, `field_ss_chest`, …), not free text —
  so repeated corrections against the same key across unrelated scenarios
  are a direct signal about `generator.html`'s prompts rather than about
  any one scenario. Each row also carries `original_value` +
  `corrected_value` + the submitter's `comment`, which is what separates
  "the AI got this wrong" (fix the prompt) from "the assessor disagreed"
  (no action). Keep that field-key stability in mind before renaming keys —
  renames silently break the historical trend.
  **Corrections are live-applied, not queued for approval.**
  `loadScenario()` patches the scenario through
  `applyCorrectionsToScenario()` before rendering, so any row with
  `status:'active'` immediately changes that scenario's content for every
  user. Writing one is gated only by `guestBlocked()` — any signed-in user,
  not just admins. `revertCorrection()` sets `status:'reverted'` but is
  reachable only from the popover on that specific scenario+field, so you
  have to already know which one is wrong.
  Open question (Tim's call, low urgency): that leaves no cross-scenario
  view of what's currently been altered. Largely covered in practice by the
  Claude-scanning path above, and low risk while accounts are limited to
  trusted users — worth revisiting if a wider cohort ever gets logins.
- **Broaden beyond paramedics (Tim, Dec 2026, not started).** Let scenarios
  suit other emergency clinicians, such as ED doctors and nurses. The likely
  change is the opening presentation, e.g. "you are presented with a patient
  complaining of..." instead of "you arrive at a house...". Tim wants to
  solidify the current version first, so don't start on this until he says.
- **Hospital and pre-hospital modes (Tim, 17 Dec 2026, idea only, don't
  build until he says).** Same case library, but hospital mode sets the scene
  in a hospital (ED or ward) instead of the field. Goes with the item above.
  Notes from the discussion:
  - Make the mode a per-account setting (hospital / pre-hospital) kept
    separate from the access level (student / assessor / admin), rather than
    multiplying levels. See "Access levels" near the top.
  - Live Simulation mostly needs the AI patient brief told it's in hospital,
    plus maybe hospital-flavoured quick buttons.
  - Investigations: Tim's view is that bloods and imaging mostly won't come
    back within a ~20 minute scenario; point-of-care results (e.g. VBG) might.
    Decide how to show requests and results.
  - The guideline packs are pre-hospital, so hospital mode needs its own or none.
  - Field-only cases (entrapment, scene safety etc.) need a hospital version
    or a flag to leave them out in hospital mode.
  - Verbal Scenarios only need the setting and opening presentation changed.

## Maybe

Ideas Tim has floated but doesn't want built yet. Don't start any of these
until he says.

- **ECG Lab: virtual coronary arteries (Tim, 18 Dec 2026).** His words:
  "Virtual heart vessels (ie LAD etc) that you can interact with. Give them a
  clot or whatever, that causes infarction." Fits the Lab's existing per-cell
  infarct settings: a blocked vessel would mark the muscle it supplies.
  - Collateral vessels as part of this (Tim asked, 18 Dec 2026): they grow
    mostly with long-standing narrowing, not age alone. Good collaterals give
    a smaller, patchier infarct from the same clot, so one blockage can look
    different in two patients.
- **ECG Lab: implanted pacemakers (Tim, 18 Dec 2026).** His words: "virtual
  pacemakers (as in the type that get surgically inserted, not the pacemaker
  points we've added to the manual side) so it would be visible on the 3d
  model and show their conduction etc."

## Gotchas

- **AI and voice keys never reach a browser (Dec 2026).** The Anthropic,
  Deepgram and ElevenLabs keys live ONLY as Edge Function secrets
  (`ANTHROPIC_API_KEY`, `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY`). Claude
  and Deepgram calls go
  through `dash_ai.js` (`window.DashAI`), which every AI page loads right
  after `dev_notice.js`:
  - `DashAI.messages(init, { purpose })` replaces
    `fetch('https://api.anthropic.com/v1/messages', init)` and returns the
    same Response (streaming included). It sends the body to the `ai`
    function; any headers in `init` are ignored. `purpose: 'generate'` marks
    the generator's main call, which the function limits to 5 a day for
    non-admins by counting `ai_usage_log`.
  - `DashAI.deepgramToken()` gets a 30-second Deepgram token from
    `deepgram-token` (reused for up to 20 s). The listening socket opens with
    `['bearer', token]`; Deepgram speech sends `Authorization: Bearer token`
    (never `Token`, which is for real keys).
  - ElevenLabs goes through its own `elevenlabs` function (see the patient
    voice section), gated the same way.
  - The functions (gate in `supabase/functions/_shared/dash_gate.ts`) let in
    a signed-in user, or a guest patient device that has called
    `DashAI.setSessionCode(code)` for a live, unended session under 12 h
    old. Session callers get small `max_tokens` and no tools.
  - **Never add a key to `app_config` or any page again.** A new AI page
    loads `dash_ai.js` and uses `DashAI.messages`.
  - Done 16 Dec 2026: the old key rows were deleted from `app_config`, its
    anon read rule dropped, and the code no longer falls back to it. The
    old Anthropic and Deepgram keys were to be cancelled by Tim.
- **People's details live ONLY in `profiles` (Dec 2026).** `scenarios`,
  `mci_scenarios`, `mci_incidents`, `scenario_corrections` and `sim_config`
  are readable by anyone with the public key, so they carry just the
  person's uuid (`creator_uuid`, `corrected_by_uuid`, `updated_by` = user
  id). The old `creator_name/_avatar_url/_role/_level` and
  `corrected_by_name/_svcnum` columns are kept but blanked, and a trigger
  (`strip_shared_row_personal_details`) keeps them blank; the old values are
  in the admin-only `personal_details_archive`. Displays show "you" for your
  own rows; admins resolve names through `profiles`
  (`loadPeopleDirectory()` / `personFor()` in index.html); everyone else
  sees no person. **Never copy a name, photo, role, level, service number or
  email onto a shared row again.**
- **The `avatars` bucket is private.** Stored `avatar_url`s keep the old
  public-URL form purely as a locator; always render through
  `AVNav.avatarSrc(url)` (signed URL, cached) or `AVNav.avatarImgHtml(url)`,
  never as a raw `<img src>`. You can sign your own photo, an admin anyone's.
  Presets (non-bucket URLs) pass through unchanged.
- **Backfill UPDATEs on `scenarios` bump `updated_at`** (trigger
  `scenarios_updated_at`), which invalidates every cached sim timeline.
  Disable that trigger around bulk data fixes.
- **Delete account:** Settings → Delete my account → edge function
  `delete-account` (removes `avatars/<uid>/*`, calls service-role-only
  `delete_account_data(uuid)`, then deletes the auth user). Admins are
  refused. Scenarios they made stay in the library, unattributed. Add any new
  table holding a user id to `delete_account_data`.

- **Temporary "in development" notice — `dev_notice.js` (added Dec 2026).**
  Every page except the `scenario.html` redirect stub loads
  `<script src="dev_notice.js"></script>` in its `<head>`. It shows a small
  fixed badge (bottom-left, `pointer-events:none` so it never blocks taps)
  and a first-load notice that must be acknowledged once per browser
  (`localStorage.dash_dev_notice_ack`; bump `NOTICE_VERSION` to re-show it
  everywhere). Printed output gets the same notice as a line at the top via
  CSS `::before` on `#summary-inner` / `#debrief-inner` / `body`, so it
  survives those sheets being rebuilt with `innerHTML`. It skips itself inside
  a same-origin iframe (`sim_combo.html`). All wording lives at the top of
  that file. **Any new page must include it too** until Tim says dash is
  ready. To remove: set `ENABLED = false`, or delete the file and grep out the
  `dev_notice.js` script lines.

- **Existing scenarios are NOT precious — never bend code to fit them.**
  Per Tim: the scenario library is disposable and cheaply regenerated. Do
  not add backfills, migrations, compatibility shims, or defensive
  fallbacks whose only purpose is to keep already-generated scenarios
  working with a new feature, and do not water a design down because the
  current library predates a field. Build the feature the way it should
  be, and **tell Tim** which existing scenarios won't exercise it — he is
  happy to delete old ones and generate fresh ones to test against.
  This has come up repeatedly and the answer has been the same every time:
  of 94 scenarios, most predate `patient_meta.age`, `mood`, `trait` and
  `baseline_cognitive_status` entirely, and none has ever had a non-normal
  cognitive baseline.
  Two things this does NOT license. Fields still need a sane fallback when
  absent, because a missing field must never throw or render as "undefined"
  mid-session — that is ordinary robustness, not retrofitting. And it says
  nothing about the *live* `sim_sessions` rows or DB columns, where an
  in-progress session breaking is a real problem; it is about the authored
  scenario content only.

- **The DASH logo in a page's topbar always links to the homepage**
  (`index.html`; on index itself it's `goHome()`). Any new page with the
  logo should do the same. Pages where leaving loses live state confirm
  first rather than not linking: `sim_control.html` (`confirmLeaveControl`,
  while a session is running) and `sim_patient.html` (`confirmLeavePatient`,
  while connected; its link is lifted above `#session-gate` so it still works
  from the join screen). The generator needs no confirm — its generation
  overlay covers the logo for the whole run.

- **Keep a casual eye out for dead code — flag it, don't hunt for it.**
  Same posture as the AV-text entry below: while working in a file for
  some other reason, notice unreferenced functions, orphaned CSS, stubs
  left behind by a superseded feature, or markup nothing renders — and
  tell Tim rather than silently leaving it or silently deleting it. Don't
  start a dedicated sweep unless asked.
  Two sweeps have already been done (Aug 2026): `index.html` and
  `generator.html`. Worth knowing what those found, because the same
  patterns are the ones to watch for elsewhere:
  - The damage isn't usually the dead code itself, it's what it *hides*.
    `buildSidebar()` was still being called from five places after its
    `#scenario-list` element was removed with the old sidebar, so every
    call threw and aborted the rest of its caller — silently killing the
    tail of `saveEditedScenario()` (the re-render and modal close) and
    both delete paths. That bug was invisible until the dead code around
    it was cleared.
  - The recurring cause is a feature being **superseded rather than
    removed** — most often by `nav.js` taking something over (the sidebar,
    Manage Scenarios, auth, theming all moved there and left duplicates
    behind in `index.html`). When you move something into `nav.js`,
    delete the old copy in the same commit.
  - Other repeat offenders: markup deleted while its JS stayed (the whole
    retired dev-notes cluster), hidden `<div style="display:none">` shim
    fields kept for code that no longer reads them, and CSS added as a new
    appended `<style>` block overriding earlier rules instead of editing
    them in place.
  **Verifying a cleanup or a pure-move refactor:** there's no test suite,
  but the renderers are deterministic, so before/after equivalence is
  directly checkable and is much stronger evidence than a screenshot.
  Serve the repo locally, drive it with Playwright (intercept the
  `1984tpearson.github.io` and supabase-js CDN requests to serve local
  copies — see the no-build-step note at the top), stub `Math.random` for
  determinism, set `localStorage.av_guest_mode='true'` to get past the
  login gate and `localStorage.av_service` to cover both packs, then diff
  `renderScenario()` / `renderSection1()` (both medical and trauma) /
  `renderSection2()` output, the home-screen DOM, the `window` global
  list, and `getComputedStyle` on a sample of selectors. For anything
  that's purely a move, all of it must come out identical — any diff at
  all is a bug, which makes reordering far safer here than "no test
  suite" suggests. Normalise the per-render random ids
  (`cpg-block-*`/`cpg-accordion-*`/`cpg-expand-*`) before diffing.

- **Service-pack de-branding from Ambulance Victoria (AV) — status and the
  IP reasoning behind what did/didn't change.** This repo was duplicated
  from the old `AV` repo specifically to shed Ambulance Victoria's
  branding/IP while keeping AV's content available as an optional,
  explicitly-loaded pack (`nav.js`'s `SERVICE_PACKS`, `'none'` vs `'av'`,
  persisted per-browser in `localStorage.av_service`). Still keep an eye
  out for leftover unconditional "AV"/"Ambulance Victoria" text while
  working nearby — don't go hunting for it — and flag anything found to
  Tim rather than silently leaving or silently fixing it.
  Three-tier IP analysis this was all built on, decided directly with Tim,
  worth not re-litigating without a reason to revisit it:
  1. **Condition/category taxonomy** (`category_pack_*.js`'s `CATEGORIES`
     etc) — NOT an IP concern. Standard, industry-wide EMS categorization
     (Cardiac Arrest / Respiratory / Trauma / etc), not a distinctive AV
     creative arrangement. Left as-is for both packs.
  2. **The verbal assessment STRUCTURE itself** (RABCDE primary survey,
     pre-arrival → primary → life threats → history → vitals → secondary
     survey → focused assessments → risk/DDx → care pathway → implement,
     the three-section division and its scoring skeleton, all in
     `index.html`) — also left identical between packs, deliberately.
     RABCDE/primary-secondary-survey sequencing is standard clinical
     practice taught broadly, not AV's invention, and a 3-section
     (assessment / diagnosis+treatment / knowledge check) split is a
     generic, low-distinctiveness way to organize any clinical
     assessment — low risk, and Tim didn't want to rebuild it without a
     real reason to. What DOES differ per pack is the AV-*sourced content*
     living inside that shared structure — see `hasAvLegalPack()` in both
     `index.html` and `generator.html`, which gates: Section 2's
     CPG-derived management-detail box/hint/Browse-CPGs button (generic
     pack shows a plain "consult your local guidelines/protocols" row
     instead, using the same tick mechanism as every other row); the AI
     system prompts' wording (Ambulance Victoria phrasing, CPG source
     labels, the `AV CPG A0108` flags reference); and Section 3 knowledge
     questions (AV pack: exactly 3, `cpgCode`-tagged; generic pack: 5,
     untagged, explicitly told to avoid paramedic-specific phrasing since
     Tim wants the generic content usable for nursing/medical training
     too — narrower per-profession targeting deferred to future packs).
  3. **The CPG clinical content itself** (`cpg_pack_av.js` — verbatim
     Ambulance Victoria ALS-MICA guideline text, see that file's own
     header) — clearly AV's IP, and per Tim: genuinely less central to
     what the tool does over time anyway, more a "here's what the site
     thinks should apply, you as assessor decide if that's right" aid
     than the core mechanism. `cpg_pack_none.js`/`category_pack_none.js`
     are the generic pack's equivalent, but NOT symmetrically placeholder
     — `category_pack_none.js`'s taxonomy (CATEGORIES/CATEGORY_TO_CPG/
     COND_TO_CPG_KEY/CPG_SUBTYPE_LABELS) is a full, deliberate copy of
     `category_pack_av.js`'s, same ~69-condition breadth, because the
     condition list itself is standard industry categorization, not AV's
     IP (see tier 1 above) — no reason for the generic pack to offer a
     reduced picker. `cpg_pack_none.js`'s actual clinical CONTENT is the
     part that's still a genuine placeholder (currently only 6 of those
     ~69 keys have an entry) — explicitly NOT copied/derived from AV's
     text (that would remove the very attribution that makes AV's own
     content reproduction defensible, not just relabel it), ordinary
     general clinical knowledge in plain wording, marked in its own
     header as a placeholder Tim intends to properly fill out over time.
     A condition selected in the generic pack that doesn't have a
     matching `cpg_pack_none.js` entry yet just falls back to the AI's
     general knowledge at generation time (`buildCPGContext` returns
     empty for it) rather than injected CPG text — not broken, just less
     tightly grounded until more entries get written.
  Also worth knowing: `cpg_editor.html` always loads/patches
  `cpg_pack_av.js`/`category_pack_av.js` directly, never through
  `cpg_pack_loader.js` — it's an authoring tool for the real AV content
  specifically, so its own AI prompts staying AV-worded is correct, not a
  leftover to fix.
  Architecture note for whoever adds a second real service pack later:
  the generic pack was built as the *same* assessment-view template/
  renderer with pack-supplied content swapped in (branching on
  `hasAvLegalPack()`/`AVNav.getServicePack()`), not a genuinely pluggable
  per-pack renderer — deliberate, to avoid over-engineering a plugin
  system before a second pack actually exists that needs a different
  section skeleton. If that day comes, the `hasAvLegalPack()` branches are
  the seams to generalize into a real per-pack renderer choice.
- **A model that thinks by default will spend `max_tokens` on reasoning and
  can return no text at all.** The suite runs on two models, named in
  `nav.js` as `AVNav.MODEL_SONNET` / `AVNav.MODEL_HAIKU`. Sonnet 5 runs
  adaptive thinking whenever no `thinking` parameter is sent (Sonnet 4.6 did
  not), and thinking tokens come out of `max_tokens` — so moving generation
  to it broke the page outright: 4000 max_tokens, 4000 spent thinking, an
  empty response, and a misleading "No JSON object found" from the parser
  rather than anything naming the real cause. Every Anthropic call here asks
  for a bounded JSON or prose answer with nothing to reason about, so all of
  them pass `...thinkingFor(model)`, which reads the `THINKING_OFF` table.
  **It is a table, not a list, because the off-switch differs by model**:
  since Nov 2026 the suite runs on **Sonnet 5.5 / Haiku 5.5**, and Sonnet 5.5
  *rejects* `{type:'disabled'}` with a 400 — it takes `{type:'between_tools'}`
  instead (valid at the default `high` effort or below; nothing else may sit
  beside it in `thinking`). Haiku 5.5 takes `{type:'disabled'}`. A model absent
  from the table gets no `thinking` field at all (Haiku 4.5 400s on it).
  **Anything new that calls the Messages API must spread it too**, and a new
  model needs its own row — check whether it defaults thinking on, and what its
  off value is, rather than assuming either. The table is mirrored in four
  places for load-order reasons that are each commented at the site: `nav.js`
  is the source; `cpg_editor.html` does not load nav.js at all;
  `sim_control.html` loads it after the inline script runs; and
  `pack_overlay.js` guards every other AVNav use behind `window.AVNav &&`, so
  it must not start assuming it. Two more places set it without the table:
  `sim_patient.html`'s streamed voice call (`PATIENT_VOICE_MODEL`) and the edge
  functions' `_shared/scenario_image.ts`.
- **A safety-classifier decline is an HTTP 200, not an error.** The 5.5 models
  can return `stop_reason: 'refusal'` (with `stop_details.category`) and
  little or no text — which, unchecked, surfaces as the same misleading "No
  JSON object found" as the thinking bug above. `AVNav.declineReason(data)`
  (mirrored as `declineReason` in `sim_control.html` / `cpg_editor.html`)
  turns it into a readable error; JSON-producing calls throw on it, the
  patient-voice calls log a warning and fall back to their canned reply. The
  likeliest trigger here is `general_harms` on scripted agitation (SAT +3).
  Server-side `fallbacks` were deliberately not added: they only retry `cyber`
  / `frontier_llm` declines, neither of which this content produces.
- **`MODEL_PRICING` prices an unknown model at $0 rather than throwing**, so a
  model added without a pricing row logs real spend as $0.00 and nothing says
  so. That is not hypothetical — it happened the day Sonnet 5 landed. All three
  copies (`nav.js`, `sim_control.html`, `cpg_editor.html`) now `console.warn`
  on a miss, but the row still has to be added by hand in each — plus
  `BLURB_PRICING` in `_shared/scenario_image.ts` for the edge functions, which
  until Nov 2026 inserted no `cost_usd` at all (every featured/popular row
  logged $0.00). An optional `cacheRead` on a row overrides the default 0.1x
  cache-read rate (Sonnet 5.5's is 0.05x).
- **Every AI call in the suite writes to `ai_usage_log`**, including the sim
  pages since Nov 2026: `sim_control.html` logs from `addAiCost()` (the one
  funnel all seven of its calls already used for the topbar counter, now with
  a per-call label), `sim_patient.html` from `generateRealtimePatientReply()`
  (usage read off the SSE stream's `message_start`/`message_delta`). Both
  pass prompt-cache token counts, which `logAIUsage` prices into `cost_usd`
  only — the table has no cache columns, so `input_tokens` stays the uncached
  count. Hume/Deepgram/Wiro spend is not in this table.
- **Backticks inside a prompt string break the JS parse.** The AI system
  prompts are themselves JS template literals (backtick-delimited) — never
  use `` ` `` for markdown-style emphasis inside that text (use single
  quotes instead). Always run a syntax check after editing a prompt block:
  `python3 -c "import re; ..."` to extract `<script>` contents, then
  `node --check`.
- No test suite. Verify changes by extracting/checking JS syntax and, for
  UI changes, a local `http.server` + Playwright screenshot (remote
  `1984tpearson.github.io` script/asset URLs need request interception to
  serve local copies when testing offline).
- **A decorative SVG element without `pointer-events:none` silently
  swallows clicks meant for whatever's underneath it** — it doesn't need
  an `onclick`/`onpointerdown` to intercept the event, just to exist on
  top in z-order. Bit the graph's marker circles once already (drawn
  after the invisible catcher rect, with no handlers, no `pointer-events`
  override — any tap landing on one did nothing instead of reaching the
  catcher). Anything added to `renderGraph()`'s output purely for display
  needs `pointer-events:none` if it can overlap an interactive layer
  drawn earlier.
- `renderGraph()`-local closures (`xForMin`, `yFor`) are NOT the same
  functions as the standalone `minForX`/`valForY`/`xForMinVal`/`yForVal`
  outside it, despite near-identical names/math — code called from
  outside a render pass (hit-testing, tool logic) must use the standalone
  versions (which read `_lastLayout`), not assume the local ones are in
  scope. Mixing them up is a silent `ReferenceError` at the call site.
- **Once Tim has approved a push to `main` in a session, keep pushing
  finished work there for the rest of it without asking again** (rebase onto
  latest `main` if it moved, then fast-forward; don't open a PR). This is a
  solo project with no review step, and a branch sitting unmerged means
  GitHub Pages never redeploys, which defeats the point. The approval is
  per-session, not standing: ask the first time, then treat it as granted
  until he says otherwise. He can revoke it at any point for a task or for
  the rest of the session — "stay on the branch", "don't push yet" — and
  that sticks until he says otherwise again.
- **`max-height:<percent>` on an element inside a flex column compounds with
  the container's own flex-shrink, instead of just capping it once.** Bit
  `sim_patient.html`'s avatar: its containing block (`#head-wrap`, sized
  by content) has no explicit height, so the percentage resolves against
  whatever *already-shrunk* height the flex algorithm just gave it — every
  time something elsewhere in the column grows (e.g. the voice-modal panel
  taking more vertical space), the avatar shrinks by 45% of an already-
  reduced box, not 45% of the original one, compounding on every layout
  pass. `#patient-graphic img { max-width:100%; max-height:100%; object-fit:
  contain; }` doesn't have this problem — `object-fit:contain` scales
  exactly once against whatever final box the flex layout settles on. Any
  new image/SVG dropped into a flex column here should use that pattern,
  not an ad hoc percentage.
- **A flex item's default `min-height`/`min-width` is `auto`, which resolves
  to its own content size — not 0 — and silently wins over `max-height`/
  `max-width` when they conflict.** Bit `#head-wrap` when the avatar's SVG
  grew from a small hand-drawn placeholder to real artwork sized to its full
  viewBox: `max-height:100%` looked like it should cap the element, but the
  browser was still enforcing an implicit minimum equal to the SVG's
  intrinsic height (from its `width`/`height` attributes) — so instead of
  shrinking, `#head-wrap` refused to shrink and got pushed out of its
  `overflow:hidden` container by `#patient-graphic`'s `justify-content:
  center` (the *top* of the face — eyes, eyebrows — went missing, since
  centering overflow clips symmetrically and head-wrap is the first child).
  Setting `min-height:0` fixes the clip but can overcorrect the other way —
  once nothing protects it, `#head-wrap` can lose ALL the flex-shrink
  contest to sibling elements with their own intact auto-minimums (here,
  `#voice-fab-strip` has `flex-shrink:0`, so all the pressure landed on
  `#head-wrap` alone and it collapsed toward 0). The actual fix is a small
  explicit floor — `min-height:50px; min-width:50px;` — small enough to let
  real shrinking happen under space pressure, non-zero so the avatar can't
  fully disappear. Any element sized from an SVG/image's own intrinsic
  dimensions inside a shrinking flex container needs an explicit min-size;
  never assume `max-*` alone is enough.
