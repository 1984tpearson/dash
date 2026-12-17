// scenario_gen.js — shared single-patient scenario generation: the demographics
// roll, the generation prompt, and the post-processing of the AI's JSON.
//
// Extracted verbatim from generator.html (Dec 2026) so the MCI generator
// (mci.html) can generate each of its patients with exactly the same prompt
// rather than a hand-copied one — a copy is how patient_voice.js's two prompt
// versions drifted apart. Change the wording HERE; generator.html and mci.html
// both read it.
//
// Deliberately free of DOM, CPG-pack globals and network calls: everything that
// depends on the page (CPG context, which pack is active, the additional-CPG
// catalogue) is computed by the caller and passed in, so this file depends on
// no other file.
(function () {

// ── NAME POOLS + PATIENT GENERATOR ───────────────────────────────────────────
const NAME_POOLS = {
  anglo: {
    weight: 58,
    male:   ['James','William','Oliver','Jack','Noah','Henry','Thomas','Liam','Charlie','George','Patrick','Michael','David','Robert','Andrew','Daniel','Matthew','Ryan','Luke','Nathan','Connor','Ben','Sam','Jake','Ethan'],
    female: ['Charlotte','Olivia','Amelia','Isla','Mia','Grace','Sophie','Ava','Emma','Lily','Zoe','Chloe','Ruby','Ella','Isabella','Lucy','Hannah','Sarah','Emily','Kate','Jessica','Amy','Georgia','Alice','Holly'],
    nb:     ['Riley','Avery','Jordan','Sage','Quinn','Rowan','Hayden','Peyton','Morgan','Darcy'],
    last:   ['Smith','Jones','Williams','Brown','Wilson','Taylor','Johnson','White','Martin','Anderson','Thompson','Walker','Harris','Robinson','Clarke','Mitchell','Campbell','Turner','Hill','Evans','Cooper','Baker','Carter','Morris','Rogers','Murphy','Kelly','Ryan','O\'Brien','McDonald','Fraser','Reid','Scott','Stewart','Cameron','Murray','Graham']
  },
  european: {
    weight: 8,
    male:   ['Marco','Luca','Giovanni','Antonio','Alessandro','Dimitri','Nikolaos','Stefan','Klaus','Hans','Pierre','Jean','Christoph','Viktor','Andrei','Sergio','Miguel','Carlos','Lorenzo','Federico'],
    female: ['Sofia','Elena','Valentina','Giulia','Francesca','Maria','Katerina','Ingrid','Helene','Brigitte','Nadia','Vera','Elisa','Rosa','Lucia','Ines','Annika','Petra','Miriam','Clara'],
    nb:     ['Alex','Sasha','Claude','Luca','Nico'],
    last:   ['Russo','Ferrari','Esposito','Ricci','Marino','Greco','Costa','Bruno','Papadopoulos','Nikolaou','Georgiou','Müller','Schmidt','Weber','Meyer','Wagner','Becker','Hoffmann','Dubois','Laurent','Martin','Bernard','Thomas','Petit']
  },
  chinese: {
    weight: 5.5,
    male:   ['Wei','Ming','Jian','Hao','Yang','Fei','Bo','Lei','Tao','Cheng','Kai','Zheng','Jun','Liang','Peng','Xiao','Zhi','Feng','Gang','Hui','Kevin','Jason','Daniel','Andrew','Michael'],
    female: ['Ling','Mei','Xiu','Yan','Fang','Jing','Na','Ting','Xia','Ying','Hui','Zhen','Amy','Linda','Jennifer','Alice','Helen','Grace','Lily','Vivian'],
    nb:     ['Xin','Yuan','Jian','Chen','Wei'],
    last:   ['Wang','Li','Zhang','Liu','Chen','Yang','Huang','Zhao','Wu','Zhou','Xu','Sun','Ma','Zhu','Hu','Lin','Guo','He','Gao','Luo','Zheng','Liang','Tang','Xiao','Dong']
  },
  indian: {
    weight: 4,
    male:   ['Arjun','Rahul','Vikram','Aditya','Rohit','Sanjay','Raj','Priya','Amit','Suresh','Deepak','Vijay','Kiran','Manoj','Ravi','Sunil','Anand','Nikhil','Akash','Kartik','Naveen','Harish','Mohan','Ajay','Sachin'],
    female: ['Priya','Anjali','Pooja','Sunita','Rekha','Ananya','Divya','Kavya','Sneha','Meera','Nisha','Riya','Aisha','Simran','Pallavi','Neha','Swati','Tanvi','Ishita','Aarti'],
    nb:     ['Arya','Kiran','Jyoti','Sasha','Rohan'],
    last:   ['Sharma','Singh','Kumar','Patel','Gupta','Shah','Mehta','Joshi','Mishra','Rao','Nair','Pillai','Reddy','Iyer','Desai','Verma','Agarwal','Sinha','Malhotra','Bose']
  },
  seast_asian: {
    weight: 3,
    male:   ['Nguyen','Minh','Duc','Thanh','Quang','Huy','Khoa','Bao','Tuan','Duy','Jose','Juan','Miguel','Angelo','Carlo','Ramon','Eduardo','Romeo','Marlo','Danilo'],
    female: ['Linh','Huong','Mai','Phuong','Lan','Thi','Ngan','Thuy','Hoa','Yen','Maria','Ana','Rosa','Luz','Lorna','Belen','Marites','Cristina','Rowena','Jasmine'],
    nb:     ['Kim','Thai','Bui','Tran','Lee'],
    last:   ['Nguyen','Tran','Le','Pham','Hoang','Ngo','Do','Dao','Duong','Vu','Santos','Reyes','Cruz','Garcia','Dela Cruz','Gonzalez','Ramos','Flores','Torres','Mendoza']
  },
  arabic: {
    weight: 3,
    male:   ['Ahmed','Mohamed','Ali','Hassan','Omar','Khalid','Ibrahim','Yusuf','Tariq','Karim','Walid','Samir','Fadi','Nader','Ramzi','Adnan','Bilal','Ziad','Samer','Hasan'],
    female: ['Fatima','Aisha','Mariam','Nour','Sara','Layla','Rania','Dina','Hana','Yasmin','Samira','Nadia','Lina','Mona','Rana','Sana','Ruba','Abeer','Ghada','Iman'],
    nb:     ['Nour','Sami','Rami','Karim','Majd'],
    last:   ['Al-Hassan','El-Masri','Khalil','Mansour','Haddad','Nassar','Saleh','Khoury','Azar','Rizk','Ibrahim','Abdallah','Nasser','Yousef','Hamdan','Aoun','Chehab','Awad','Jaber','Shahin']
  },
  atsi: {
    weight: 3.2,
    male:   ['Jarrah','Bunjil','Tjapaltjarri','Koori','Wiremu','Tane','Matiu','Hemi','Rangi','Piripi','Dale','David','Shane','Jason','Matthew','Wayne','Troy','Kyle','Brett','Darren'],
    female: ['Kirra','Noongar','Yindi','Bindi','Marlee','Aroha','Hine','Mere','Tui','Roimata','Tracey','Kerry','Michelle','Sandra','Sharon','Donna','Debra','Rebecca','Leanne','Kylie'],
    nb:     ['Riley','Jamie','Kai','Morgan','Jordan'],
    last:   ['Briggs','Walker','Johnson','Williams','Murray','Anderson','Thomas','Jackson','Brown','Taylor','Smith','Jones','Davis','Wilson','Harris','White','Thompson','Martin','Lewis','Clarke']
  },
  nz_pacific: {
    weight: 2.5,
    male:   ['Liam','Ethan','Noah','Jack','William','Sione','Taufa','Peni','Jone','Vili','Fale','Tana','Mose','Sitiveni','Filipo'],
    female: ['Charlotte','Olivia','Isabella','Amelia','Sophie','Sela','Mele','Litia','Ana','Moana','Tina','Luisa','Sina','Fili','Vai'],
    nb:     ['Sam','Riley','Jordan','Taylor','Morgan'],
    last:   ['Tuilagi','Fifita','Taufa','Latu','Fono','Tonga','Soa','Vaka','Fisi','Nuku','Wilson','Brown','Thompson','Walker','Taylor','Davis','Anderson','Harris','Martin','White']
  },
  african: {
    weight: 1.5,
    male:   ['Kwame','Kofi','Emmanuel','Samuel','Daniel','Joseph','Michael','David','Peter','Paul','Abebe','Tesfaye','Dawit','Yohannes','Bekele','Chidi','Emeka','Obinna','Tunde','Seun'],
    female: ['Amara','Afia','Ama','Adwoa','Akosua','Fatou','Mariama','Aminata','Kadiatou','Fatoumata','Tigist','Mekdes','Selam','Hiwot','Almaz','Ngozi','Chioma','Adaeze','Blessing','Favour'],
    nb:     ['Kofi','Amara','Sasha','Jordan','Sam'],
    last:   ['Mensah','Asante','Owusu','Osei','Boateng','Adjei','Ofori','Appiah','Darko','Amoah','Haile','Bekele','Tadesse','Girma','Tekle','Okafor','Nwosu','Eze','Adeyemi','Afolabi']
  }
};

function weightedRandomName(gender) {
  // Build weighted pool
  const poolEntries = Object.entries(NAME_POOLS);
  const total = poolEntries.reduce((s, [, p]) => s + p.weight, 0);
  let r = Math.random() * total;
  let chosenKey = poolEntries[0][0];
  let chosen = poolEntries[0][1];
  for (const [key, pool] of poolEntries) {
    r -= pool.weight;
    if (r <= 0) { chosenKey = key; chosen = pool; break; }
  }
  const gKey = gender === 'Male' ? 'male' : gender === 'Female' ? 'female' : 'nb';
  const firstArr = chosen[gKey] || chosen.male;
  const first = firstArr[Math.floor(Math.random() * firstArr.length)];
  const last = chosen.last[Math.floor(Math.random() * chosen.last.length)];
  return { first, last, full: `${first} ${last}`, ethnicity: chosenKey };
}

// A name from one specific pool, for patients who must share a background and
// surname with someone else (a family in an MCI). lastName, when given, is used
// as-is. Same shape as weightedRandomName(). Unknown ethnicity -> anglo pool.
function nameForEthnicity(ethnicity, gender, lastName) {
  const key = NAME_POOLS[ethnicity] ? ethnicity : 'anglo';
  const pool = NAME_POOLS[key];
  const gKey = gender === 'Male' ? 'male' : gender === 'Female' ? 'female' : 'nb';
  const firstArr = pool[gKey] || pool.male;
  const first = firstArr[Math.floor(Math.random() * firstArr.length)];
  const last = lastName || pool.last[Math.floor(Math.random() * pool.last.length)];
  return { first, last, full: `${first} ${last}`, ethnicity: key };
}

// ageOverride/genderOverride (optional) come from
// parseExplicitDemographicsFromComplaint() below — when the user typed an
// explicit age/gender into the complaint/seed box, that wins over the
// random roll below rather than being silently discarded. Applied AFTER
// the category-specific roll (including paediatric's own age-range logic)
// so an explicit age deliberately overrides even the category's own
// range — if the user typed "58yo" while "Paediatric" was selected, the
// stated age wins; we don't silently second-guess it.
function randomAustralianPatient(category, ageOverride, genderOverride) {
  // ABS 2021: 49.3% male, 50.7% female; include small non-binary weight for representation
  const genderRoll = Math.random();
  let gender, age;

  if (category === 'Paediatric') {
    // Paediatric: 1 month–15 years. Weighted toward school-age for richer scenarios.
    gender = Math.random() < 0.5 ? 'Male' : 'Female';
    const ageRanges = [
      { min: 0.1, max: 1,  label: 'months', weight: 1 },  // infant
      { min: 1,   max: 4,  label: 'years',  weight: 2 },  // toddler
      { min: 5,   max: 11, label: 'years',  weight: 4 },  // school-age
      { min: 12,  max: 15, label: 'years',  weight: 3 },  // adolescent
    ];
    const totalW = ageRanges.reduce((s, r) => s + r.weight, 0);
    let roll = Math.random() * totalW;
    let chosen = ageRanges[ageRanges.length - 1];
    for (const r of ageRanges) { roll -= r.weight; if (roll <= 0) { chosen = r; break; } }
    if (chosen.label === 'months') {
      const months = Math.floor(Math.random() * 11) + 1;
      age = `${months} month${months > 1 ? 's' : ''}`;
    } else {
      age = Math.floor(Math.random() * (chosen.max - chosen.min + 1)) + chosen.min;
    }
  } else if (category === 'Maternity') {
    gender = 'Female';
    age = Math.floor(Math.random() * 22) + 18; // 18–39
  } else if (category === 'Newborn') {
    gender = Math.random() < 0.5 ? 'Male' : 'Female';
    age = 'newborn';
  } else {
    // Adult default: 18–87
    gender = genderRoll < 0.493 ? 'Male' : genderRoll < 0.985 ? 'Female' : 'Non-binary';
    age = Math.floor(Math.random() * 70) + 18;
  }

  if (genderOverride) gender = genderOverride;
  if (ageOverride != null) age = ageOverride;

  const name = weightedRandomName(gender);
  return { name: name.full, gender, age, ethnicity: name.ethnicity };
}

// Best-effort extraction of an explicit age/gender the user typed into the
// complaint/seed box (e.g. "58yo male with facial droop and arm
// weakness") — feeds randomAustralianPatient()'s ageOverride/genderOverride
// above. Confirmed-real bug this fixes: the AI is separately instructed to
// honour explicit seed demographics in its free text (see seedSection
// below) and does so correctly, but nothing previously told
// randomAustralianPatient() about the seed at all — it just rolled
// randomly regardless — so patient_meta (name/gender/age/ethnicity,
// always code-generated, never touched by AI output afterward) could end
// up describing a totally different person than the one the AI actually
// wrote into the scenario (e.g. the user asks for "58yo male", the AI's
// title/dispatch/hx correctly says 58yo male, but patient_meta — and
// therefore the avatar and TTS voice — is some unrelated random age/
// gender the roll happened to land on).
// Scoped deliberately narrow: only a bare "male"/"female" (word-boundary
// matched, so it can't match inside "female") plus a "NNyo"/"NN year(s)
// old"-style number, found anywhere in the text. Broader words like
// "man"/"woman"/"boy"/"girl" are deliberately excluded — those are more
// likely to describe a bystander ("found by a man walking his dog") than
// the patient themselves, and getting this wrong the other way (silently
// overriding the correct random roll with a bystander's demographics)
// would just be the same class of bug from a different direction. Never
// blocks generation — returns nulls when nothing reliable is found, same
// as every other best-effort check in this file.
function parseExplicitDemographicsFromComplaint(complaint) {
  if (!complaint) return { age: null, gender: null };
  const ageMatch = complaint.match(/\b(\d{1,3})\s*(?:yo\b|y\/o\b|yrs?\b|years?[\s-]?old\b)/i);
  const age = ageMatch ? parseInt(ageMatch[1], 10) : null;
  let gender = null;
  if (/\bfemale\b/i.test(complaint)) gender = 'Female';
  else if (/\bmale\b/i.test(complaint)) gender = 'Male';
  return { age, gender };
}

// Skin tone swatch (light to dark). Weighted by the ethnicity the name pool
// above already chose — a soft lean toward population-typical tones, not a
// rigid ethnicity->tone lookup: every ethnicity keeps a nonzero chance at
// every swatch, since real skin tone diversity within any population is
// substantial and a hard mapping would read as a caricature. Previously
// generated independently of ethnicity entirely; changed because "stored
// for future avatar/visual use" became true (see sim_patient.html's
// dynamic avatar) and an uncorrelated pick was actively working against
// the inclusive/representative goal that field exists for.
const SKIN_TONE_SWATCHES = ['#F5D5C5', '#EFC3A3', '#E0AC81', '#C68863', '#A96C4A', '#8D5A3B', '#6B4530', '#4A2F20'];
const SKIN_TONE_LEAN = {
  anglo:       [6,   5,   3,   1.5, 1,   0.5, 0.3, 0.2],
  european:    [4,   5,   4,   2,   1,   0.5, 0.3, 0.2],
  chinese:     [1,   3,   5,   3,   1.5, 0.5, 0.3, 0.2],
  seast_asian: [0.5, 2,   4,   4,   2.5, 1,   0.5, 0.3],
  indian:      [0.3, 0.8, 2,   3.5, 4,   3.5, 2,   1],
  arabic:      [0.5, 1.5, 3,   4,   3,   1.5, 0.8, 0.4],
  atsi:        [0.2, 0.3, 0.5, 1,   2,   3.5, 4,   3.5],
  nz_pacific:  [0.3, 0.5, 1,   2,   3,   4,   3.5, 2],
  african:     [0.2, 0.3, 0.5, 1,   1.5, 3,   4.5, 5]
};
function pickSkinToneForEthnicity(ethnicity) {
  const weights = SKIN_TONE_LEAN[ethnicity] || SKIN_TONE_SWATCHES.map(() => 1);
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < SKIN_TONE_SWATCHES.length; i++) {
    r -= weights[i];
    if (r <= 0) return SKIN_TONE_SWATCHES[i];
  }
  return SKIN_TONE_SWATCHES[SKIN_TONE_SWATCHES.length - 1];
}

const SCENARIO_JSON_TEMPLATE = `{"title":"","subtitle":"","category":"CAT","subcategory":"SUB","type":"","cpg":"","additional_cpgs":[],"level":"C/D","dispatch":"","vitals":{"GCS":{"E":0,"V":0,"M":0,"total":0,"description":""},"SpO2":"","RR":"","HR":"","BP":"","Temp":"","BGL":"","Rhythm":"","Weight":"","Ketones":"","EtCO2":"","PainScore":0,"NauseaScore":0,"SAT":null},"caller_hx":"","arrival_hx":"","hx":{"timeline":"","nature":"","prodromal":"","aggreliev":"","assoc":"","similar":""},"medical_conditions":["","",""],"medications":["","",""],"allergies":"","flags":{"red":[],"yellow":[]},"ddx":["","","",""],"provisional":"","ra":{"wob":"","skin":""},"ps_exposure":"","social":"","rsa":{"appearance":"","speech":"","breath_sounds":"","rhythm":"","wob":""},"secondary_survey":{},"life_threats":["",""],"baseline_cognitive_status":"","pregnancy_status":"","mood":"","trait":"","behavioural_state":"","kq":[{"q":"","max":2,"answer":"","cpgCode":""},{"q":"","max":2,"answer":"","cpgCode":""},{"q":"","max":1,"answer":"","cpgCode":""}]}`;
// Note: medical_conditions = short list e.g. ["Asthma (previous ICU admission)", "Type 2 Diabetes", "Hypertension"]
// medications = short list e.g. ["Metoprolol 50mg daily", "Aspirin 100mg", "Candesartan 8mg"]
// kq[].cpgCode = the CPG code (e.g. "A0402") from the "--- CPG: title (code) ---" context blocks below,
// identifying which specific guideline that question is testing. Must exactly match one shown in context.
// baseline_cognitive_status, pregnancy_status, mood and trait are folded into scenario.patient_meta after generation —
// see the post-processing block in generateAIScenario(). patient_name/gender/ethnicity/skin_colour are NOT
// AI-generated at all — they're set from the code-generated `patient` object so the exact name fed
// into the prompt is guaranteed to match what's stored, rather than hoping the AI echoes it back.

// Robustly extract the first valid JSON object from an AI response
function parseFirstJSON(raw) {
  // Strip markdown fences
  let s = raw.replace(/```json|```/g, '').trim();
  // Find first { and matching }
  const start = s.indexOf('{');
  if (start === -1) throw new Error('No JSON object found in response');
  // Braces inside quoted strings (e.g. "{see notes}" in a history field)
  // don't count, or an unmatched one would throw the count off.
  let depth = 0, end = -1, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end === -1) throw new Error('Unterminated JSON object in response');
  let jsonStr = s.slice(start, end + 1);
  // First attempt — try parsing as-is
  try { return JSON.parse(jsonStr); } catch(e1) {}
  // Second attempt — strip JS-style comments
  try {
    const stripped = jsonStr.replace(/\/\/[^\n\r"]*/g, '');
    return JSON.parse(stripped);
  } catch(e2) {}
  // Third attempt — fix trailing commas and single quotes
  try {
    const fixed = jsonStr
      .replace(/([{,\s])'([^']+)'\s*:/g, '$1"$2":')
      .replace(/:\s*'([^']*)'/g, ': "$1"')
      .replace(/,\s*}/g, '}')
      .replace(/,\s*]/g, ']');
    return JSON.parse(fixed);
  } catch(e3) {
    throw new Error('AI returned malformed JSON — please try generating again.');
  }
}


// Builds the system + user prompt for one patient. Inputs that depend on the
// page are passed in, not read here:
//   category, subcategory, complaint (seed text, may be ''), complexity,
//   patient (from randomAustralianPatient), cpgContext (buildCPGContext output),
//   toxSubtypeHint (string|null), isAvPack (bool),
//   additionalCpgCatalogue (thunk -> string; only called for the AV pack).
// Returns { systemPrompt, userPrompt, kqCount }.
function buildScenarioPrompts(opts) {
  const { category, subcategory, complaint, complexity, patient, cpgContext, toxSubtypeHint, isAvPack, additionalCpgCatalogue } = opts;
  const categoryLabel = `${category} — ${subcategory}`;
  const _isAvPack = !!isAvPack;
  const complaintLine = complaint
    ? `SCENARIO SEED (use as a creative brief — honour these details but build a full, realistic scenario around them with appropriate context, backstory, and clinical depth): ${complaint}. Adapt ALL relevant fields to reflect this — including patient demographics, vitals, medical history, medications, flags, ddx, and any other fields as appropriate. Do not copy the seed text verbatim into the scenario fields.`
    : toxSubtypeHint
      ? `The scenario must be a ${toxSubtypeHint} presentation — this is the toxicology type provided in the CPG context. Do NOT default to opioids unless the CPG context specifies opioid toxicity.`
      : `Choose a realistic and educationally valuable ${categoryLabel} presentation.`;
  const complexityNote = {
    standard:     'Standard, core presentation with typical management.',
    complex:      'Include a complicating factor — comorbidity, atypical feature, or medication interaction.',
    'high-acuity':'High acuity, time-critical, multi-system with at least one life-threatening element.'
  }[complexity];
  const ageStr = (category === 'Newborn') ? 'newborn'
    : (typeof patient.age === 'string' && patient.age.includes('month')) ? `${patient.age} old`
    : `${patient.age}yo`;
  const patientNote = complaint
    ? `Default patient demographics (use only for any details not already specified in the scenario requirements above): ${ageStr} ${patient.gender}, name: ${patient.name}.`
    : `Patient demographics: ${ageStr} ${patient.gender}, name: ${patient.name}. These are FIXED and NON-NEGOTIABLE for the PATIENT — use this exact name, age, and gender everywhere the patient is described (subtitle, dispatch, caller_hx, arrival_hx, every hx.* field — the title is the exception and carries none of them, see the title rule below). Do NOT invent a different age or gender for the patient anywhere, including implicitly through how a bystander/caller refers to them — e.g. do not write a "husband"/"wife"/"his"/"her" framing that contradicts ${patient.gender}, and do not let the caller's own age or gender bleed into the patient's. The caller/bystander can be any relationship to the patient you like; the PATIENT's own demographics must stay exactly ${ageStr} ${patient.gender} in every field, with zero exceptions.`;

  // Pack-derived wording for the AI prompts below. hasAvLegalPack-equivalent
  // check (same gate as index.html's hasAvLegalPack()) — the strict
  // grounding/never-invent behavior itself doesn't change between packs,
  // only the wording used to describe the source, the knowledge-question
  // count, and whether questions are tagged to a specific guideline code.
  const _kqCount = _isAvPack ? 3 : 5;
  const _cpgSourceLabel = _isAvPack ? 'AV Clinical Practice Guidelines v3.13.1 (December 2025)' : 'standard, widely-recognised paramedic/EMS clinical practice';
  const _roleFraming = _isAvPack ? 'Ambulance Victoria (AV) paramedic education' : 'clinical training use across paramedic, nursing, and medical education';
  const _kqTaggingSentence = _isAvPack
    ? ` each item in "kq" must include a "cpgCode" field set to the exact CPG code (e.g. "A0402") of the guideline that specific question is testing, taken from the "--- CPG: title (code) ---" headers in the context provided — never leave it blank or invent a code that isn't shown. KQ QUESTION COUNT:`
    : ' KQ QUESTION COUNT:';
  const _kqCoverageNote = _isAvPack
    ? `if more than one CPG is present in the context below, distribute the ${_kqCount} questions across them rather than clustering all on a single guideline — with 2 CPGs, aim for roughly a 2/1 split; with 3 or more, cover as many distinct CPGs as possible. Each CPG genuinely used in this scenario should be tested by at least one question wherever practical.`
    : `if more than one guideline topic is present in the context below, distribute the ${_kqCount} questions across them rather than clustering all on a single topic. Each topic genuinely used in this scenario should be tested by at least one question wherever practical.`;
  const _antiAmericanismLine = _isAvPack ? 'This is an Ambulance Victoria scenario' : 'This is an Australian clinical scenario';
  const _kqFramingNote = _isAvPack ? '' : ' Phrase questions in general clinical language, not paramedic-specific jargon (e.g. avoid "pre-hospital"/"on-scene"/ambulance-specific phrasing) — this generic content may be used for nursing or medical training as well as paramedic training.';

  const cpgInstruction = (_isAvPack && cpgContext)
    ? `The CPG content below exists ONLY so you can (1) select the correct "cpg" code and any genuinely relevant "additional_cpgs", and (2) write the ${_kqCount} knowledge questions/answers grounded in real guideline content. Do NOT use it to determine vitals, presentation severity, thresholds, or any other clinical field — those must come from realistic clinical judgement, not from matching figures in the text below.${cpgContext}`
    : `Use your knowledge of ${_cpgSourceLabel} to generate an accurate, clinically realistic scenario — vitals and presentation should reflect sound clinical judgement, not a specific guideline document.`;

  const systemPrompt = `You are a clinical scenario writer for ${_roleFraming}. Write accurate ALS (Level C/D) verbal assessment scenarios grounded in ${_cpgSourceLabel}. Respond with valid JSON only — no markdown, no preamble. CRITICAL RULE: never invent or output any treatment/management steps or drug doses anywhere in the JSON — leave treatment_als and treatment_mica out entirely. The only field describing any kind of intervention is "life_threats", and only when a genuine immediate life threat is present — most scenarios should return an empty array there (see below), that is the correct, expected result, not an exception to populate around. KQ CPG TAGGING:${_kqTaggingSentence} the "kq" array must contain EXACTLY ${_kqCount} questions — never more, never fewer, regardless of how much CPG content is available to draw on. KQ CPG COVERAGE: ${_kqCoverageNote} KQ QUESTION STYLE: knowledge questions must be direct short-answer recall questions, NOT clinical vignettes or case presentations — never start a question with a patient description (e.g. "A 65-year-old presents with..."). Ask directly for the fact instead: a dose/route, a threshold/criterion, a contraindication, an indication, a definition, or what to do in a specific named situation${_isAvPack ? ' from the CPG' : ''} (e.g. "What is the adult dose of GTN sublingually?", "Name two contraindications to X.", "At what SpO2 threshold should oxygen be considered?"). Do not reference this specific patient, scenario, or any detail from it in the questions — these test the student's broader knowledge${_isAvPack ? ' of the same guideline content' : ''} beyond just this one case.${_kqFramingNote} Answers should be short and direct, not paragraphs. GCS FORMAT: vitals.GCS must always be a JSON object with four fields: E (eyes, integer 1–4), V (verbal, integer 1–5), M (motor, integer 1–6), total (integer, must equal E+V+M exactly), and description (a short clinical sentence describing the patient's observable behaviour matching those scores, e.g. "eyes open to pain only, inappropriate words, localising to pain"). A fully alert patient is E4 V5 M6 total 15. Never return GCS as a plain string or number. AUSTRALIAN TERMINOLOGY: Use Australian medical terminology and drug names throughout (e.g. adrenaline not epinephrine, paracetamol not acetaminophen, salbutamol not albuterol). Use mmol/L for BGL. Use Australian English spelling. ${_antiAmericanismLine} — do not use US EMS terminology, ACLS protocols, or American drug names anywhere in the output. ${cpgInstruction}`;

  const seedSection = complaint
    ? `\n== SCENARIO SEED (non-negotiable anchors) ==\n${complaint}\nThese details MUST appear in the scenario. Use them as a creative brief — build a rich, realistic backstory and narrative around them. Any name given must appear in the dispatch and subtitle. Any demographics given (age, gender) must be used exactly. Any clinical details (e.g. choking on watermelon, also septic, patient is blind) must be woven naturally into the relevant fields (dispatch, caller_hx, arrival_hx, medical_conditions, vitals, etc.). Do NOT invent contradictory details. Write a specific, believable scenario grounded in these anchors, not generic placeholder text.\n== END SEED ==\n`
    : '';

  const userPrompt = `Generate an ALS (Level C/D) verbal scenario${_isAvPack ? ' for Ambulance Victoria' : ' for clinical training purposes'}.
Category: ${categoryLabel}
${seedSection}${complaint ? '' : complaintLine + '\n'}${complexityNote}
${patientNote}
Do NOT generate treatment or management steps anywhere in this scenario. Leave treatment_als and treatment_mica out of the JSON entirely. Focus on generating an accurate, realistic scenario with correct vitals, flags, ddx, provisional diagnosis, and knowledge questions.
${_isAvPack ? `For the "cpg" field: set this to the CPG code(s) for this scenario. If multiple CPGs were provided in the context above, list all of them comma-separated (e.g. "A0401, A0408"). The correct codes are always shown in the CPG context headers in the format "--- CPG: Title (CODE) ---". Use those codes exactly — do NOT invent or guess CPG codes.
For the "additional_cpgs" field: return an array of CPG codes (e.g. ["A0301"]) for any OTHER guideline from the catalogue below that a paramedic would genuinely also need to consult for this specific patient — for example, a burns patient would very likely also need Pain Relief. Only include a code if it is clearly and specifically relevant to this patient's presentation, not just generically associated with the category. If nothing else is clearly relevant, return an empty array []. Every code returned must appear exactly as written in this catalogue, do NOT invent a code:
${additionalCpgCatalogue()}` : `For the "cpg" and "additional_cpgs" fields: leave "cpg" as an empty string and "additional_cpgs" as an empty array — this pack does not use CPG code references.`}
For the "dispatch" field: write a SHORT pager-style dispatch message — the brief alert a paramedic receives before attending. Format: "Priority [1/2/3] — [age]yo [Male/Female] — [chief complaint in 3–5 words]". Do NOT reveal the diagnosis or give clinical detail. Examples: "Priority 1 — 71yo Male — difficulty breathing", "Priority 1 — 34yo Female — unresponsive", "Priority 2 — 58yo Male — chest pain". The patient's name must NOT appear in the dispatch.
${_isAvPack ? `For the "flags" field: after generating the scenario's vitals and presentation, check them against AV CPG A0108 (Clinical Flags / Patient Safety) and populate red/yellow ONLY with flags actually met — this is a post-hoc consistency check, not mandatory content. Return {"red":[],"yellow":[]}. Leave either or both arrays empty if no criteria are met — most scenarios should have few or no flags. Each entry must state the specific criterion met, prefixed with the matching symbol: red entries start with "🔴 ", yellow entries start with "🟡 ".
RED FLAGS (mandate transport) — any of: HR >120, RR >30, SBP <90, SpO2 <90% (unless known chronic hypoxaemia), GCS <13, stridor, first presentation seizure, anaphylaxis (including resolved/post-adrenaline), ACS (even if resolved), ectopic pregnancy, primary obstetric issue, stroke/TIA, sudden onset headache, unable to walk (when usually able), post-tonsillectomy bleeding ≤14 days post-op.
YELLOW FLAGS (mandate medical review within 2 hours if not transported) — any of: ongoing patient/carer concern, infection not responding to community-based care, immunocompromised with suspected infection, surgical procedure within past 14 days, significant unexplained pain (≥5/10), syncope with normal vital signs/ECG, abdominal pain.
Example: {"red":["🔴 RR 34 (>30)","🔴 Stridor"],"yellow":["🟡 Abdominal pain"]}.` : `For the "flags" field: always return {"red":[],"yellow":[]} — this pack has no clinical-flag escalation framework defined.`}
For the "caller_hx" field: write what the caller/bystander reported to dispatch — 1–3 sentences from a layperson's perspective. Include context such as location, onset, and visible symptoms as a bystander would describe them. Do not use clinical terminology. Example: "Caller reports her husband suddenly started having trouble breathing about 30 minutes ago after eating at a restaurant. He is sitting up and looks very distressed. She says his throat looks swollen."
For the "arrival_hx" field: write the clinical picture found on arrival — 2–4 sentences describing what the paramedic observes at a glance and what the patient/bystander reports verbally on scene. Use clinical terminology appropriate for a paramedic assessor. Include patient positioning, general appearance/behaviour, the patient's own description of their symptoms, relevant history volunteered by the patient or bystander, and any pertinent negatives they state. CRITICAL — do NOT include vital signs (HR, BP, SpO2, RR, temp, BGL), ECG rhythm or 12-lead interpretation, GCS score, auscultation/palpation findings, or any other measurement or diagnostic finding that can only be obtained by performing an assessment step. Those belong solely in the vitals/rsa/ra/secondary_survey fields and must be discovered by the student, not stated as fact in the history. Example: "Patient sitting upright in tripod position, visibly distressed with audible inspiratory stridor. Reports sudden onset throat tightness and difficulty breathing 30 minutes after eating prawns. Wife confirms known shellfish allergy. Denies chest pain or previous similar episodes."
For life_threats: this field represents genuine immediate threats to life only — most scenarios have none, and that's the correct, expected result. Do NOT invent generic safety actions just to populate this field. If — and only if — something is immediately life-threatening and visually apparent from the primary survey alone (e.g. active haemorrhage, severe respiratory distress, unconsciousness, major trauma mechanism), provide 1–4 brief, immediate management actions a paramedic would perform right then, BEFORE any history, vital signs, or diagnosis. Actions must be physical and immediate: positioning, airway manoeuvres, adjuncts, oxygen delivery method and rate, haemorrhage control, spinal precautions, BVM ventilation, CPR, defibrillation. Do NOT include drug administration, IV access, monitoring, or any action requiring a diagnosis or vital signs. Use plain clinical language (e.g. "Apply direct pressure and tourniquet to arterial haemorrhage", "Position upright, apply non-rebreather mask 15 L/min", "Manual in-line cervical spine stabilisation"). Return as a flat array of strings — if there is no immediate life threat, return an empty array [].
For the "hx" field: provide brief, clinically appropriate hint text for each history sub-field. These are shown as info badges to help the CI/assessor know what the patient would say. Leave a field as "" if it is not relevant or not applicable (e.g. a child with no prior episodes, a trauma with no prodrome). Keep each value concise — one short sentence or phrase. Fields:
- hx.timeline: when symptoms started and how they progressed (e.g. "Onset 2 hours ago, gradually worsening")
- hx.nature: character/quality of the presenting complaint (e.g. "Tight, crushing chest pain radiating to left arm")
- hx.prodromal: symptoms preceding the main event, if any (e.g. "Nausea and diaphoresis for 30 minutes prior")
- hx.aggreliev: what makes it better or worse (e.g. "Worse on exertion, partially relieved by rest")
- hx.assoc: relevant associated symptoms or circumstances (e.g. "Shortness of breath, no cough or fever")
- hx.similar: any prior similar episodes (e.g. "One prior episode 6 months ago, self-resolved" or "" if none)
For medical_conditions: CRITICAL — this must be a concise array of pre-existing medical CONDITIONS ONLY. Do NOT put the history of the current presentation here. Do NOT put narrative text here. Examples of correct format: ["Asthma (diagnosed age 12)", "Type 2 Diabetes", "Hypertension"]. Use empty array [] if the patient has no relevant medical history (e.g. healthy child, young adult with no PMHx). Max 4 items.
For medications: provide a concise array of medication names with doses — no extra description (e.g. ["Levetiracetam 500mg BD", "Metformin 500mg daily", "Amlodipine 10mg"]). Max 6 items. Use empty array [] if none.
For allergies: this field must reflect a DOCUMENTED ALLERGY, not a current exposure. For anaphylaxis scenarios — ALWAYS populate this field with the causative allergen (e.g. "Prawns / shellfish", "Bee sting venom", "Penicillin"). For all other scenarios: approximately 25% of patients have a pre-existing allergy — vary the allergen using realistic Australian options: morphine, aspirin, ibuprofen, sulfonamides, latex, bee stings, nuts, shellfish, contrast dye, codeine, tramadol. Return "" if no known allergy.
For vitals.GCS: always return the structured object {E, V, M, total, description}. Choose component scores appropriate to the clinical presentation — do NOT default every scenario to GCS 15 / E4V5M6. Impaired consciousness should be reflected with realistic component scores. The description must match the scores (e.g. E2 V3 M5 = "eyes open to pain, inappropriate words, localising to pain").
For vitals.Rhythm: Always include a cardiac rhythm using standard clinical terms (e.g. "Atrial Fibrillation", "Sinus Tachycardia", "Normal Sinus Rhythm"). Rules: (1) Non-cardiac scenarios: default to rate-appropriate sinus rhythm — "Sinus Tachycardia" if HR >100, "Sinus Bradycardia" if HR <60, otherwise "Normal Sinus Rhythm". (2) Consider age-appropriate incidental rhythms that don't affect primary management — e.g. a 78yo with pneumonia may coincidentally be in Atrial Fibrillation; a 72yo trauma patient may have 1st Degree AV Block. This is realistic and encouraged for patients over 65. (3) Cardiac scenarios: use a clinically appropriate rhythm for the presentation. (4) PEA cardiac arrest: use "Pulseless Electrical Activity (PEA)" — do NOT use VF or Asystole for PEA. (5) Never leave Rhythm blank.
For vitals.TimeOfDay: the approximate time the crew arrives on scene, in strict 24-hour HH:MM format only (e.g. "03:15", "14:40") — no other words or units. Pick a time consistent with the scenario's narrative where one is implied (e.g. a nightclub intoxication or house-fire scenario is more plausible late at night; a school-related paediatric presentation during school hours) — otherwise any realistic time of day is fine. This is used only to let the simulated patient answer an orientation question correctly (e.g. "do you know roughly what time it is?") — it does not affect vitals, clinical reasoning, or any other field.
For vitals.Weight: always provide a realistic weight in kg appropriate to the patient's age and presentation (e.g. "82 kg", "14 kg"). For adults use a realistic Australian adult weight. For paediatric patients use an age-appropriate weight. Never leave blank.
For PAEDIATRIC scenarios: vitals MUST reflect the patient's age using the following${_isAvPack ? ' AV CPG' : ' standard paediatric'} normal ranges. Generate values appropriate to the clinical context — a sick child should have vitals OUTSIDE these normal ranges in clinically appropriate directions (e.g. tachycardia, tachypnoea, hypoxia, hypotension). Normal ranges by age group:
- Newborn (Birth–24hrs): HR 110–170, RR 25–60, sBP >60
- Small Infant (<3mo): HR 110–170, RR 25–60, sBP >60
- Large Infant (3–12mo): HR 105–165, RR 25–55, sBP >65
- Small Child (1–4yr): HR 85–150, RR 20–40, sBP >70
- Medium Child (5–11yr): HR 70–135, RR 16–34, sBP >80
- Adolescent (12–15yr): HR 60–120, RR 14–26, sBP >90
Do NOT generate adult-range vitals for paediatric patients (e.g. RR 18 is NOT elevated for a 7-year-old — it is normal). Weight should follow: Newborn ~3.5 kg, Small Infant ~5 kg, Large Infant ~8 kg, Small Child ~14–18 kg, Medium Child ~20–30 kg, Adolescent ~45–60 kg.
For CROUP scenarios specifically: always generate a child aged 6 months to 5 years (most common age group per CPG P0601). Present with barking cough, inspiratory stridor, hoarse voice, and increased work of breathing. Symptoms worse at night. Classify as mild, moderate, or severe and ensure vitals, behaviour, and RSA findings are consistent with that severity. Provisional diagnosis must be "Croup". CPG field must be "P0601". Do NOT generate epiglottitis or foreign body obstruction as a croup scenario — these are differentials to be considered, not the diagnosis.
For vitals.Ketones: always provide a realistic blood ketone value in mmol/L (e.g. "0.2 mmol/L"). Use elevated values (>1.5 mmol/L) for DKA, hyperglycaemia, or diabetic emergencies. Use normal/low values (0.1–0.5 mmol/L) for all other presentations. Never leave blank.
For vitals.EtCO2: always provide a realistic end-tidal CO₂ value in mmHg (e.g. "38 mmHg"). Use low values for hyperventilation or poor perfusion states; high values for hypoventilation, opioid OD, or severe respiratory failure; normal range (35–45 mmHg) for most presentations. Never leave blank.
For vitals.PainScore: an integer 0–10 (numeric pain score, not a string). Use 0 if pain is not a relevant feature of this presentation (e.g. unresponsive patient, primarily respiratory/medical complaint with no pain component). If pain is clinically relevant (e.g. chest pain, fractures, burns, abdominal pain, in-labour contractions), give a realistic score consistent with the presentation and severity.
For vitals.NauseaScore: an integer 0–10 (numeric nausea severity, not a string), independent of PainScore — a patient can have significant nausea with little/no pain (e.g. gastroenteritis, vestibular causes, DKA) or significant pain with little/no nausea (e.g. an isolated limb fracture). Use 0 if nausea is not a relevant feature of this presentation. If relevant, give a realistic score consistent with the presentation (e.g. persistent vomiting presentations should score highly, 7-9).
For "baseline_cognitive_status": a short phrase describing the patient's NORMAL baseline mental state when well, so an assessor does not mistake a patient's ordinary baseline for an acute deterioration. Use "Normal baseline cognition" for the great majority of scenarios. Deviate whenever medical_conditions includes something that genuinely alters baseline presentation — dementia, intellectual disability, acquired brain injury — and describe it in a way a crew could actually check against: which domains are affected, and what this person is normally like on an ordinary day (who they know, what they can tell you, what support they have). Do NOT just name the diagnosis. For an elderly patient this is a real part of the picture rather than an edge case: a meaningful minority of patients over 75, and more over 85, live with some degree of cognitive impairment, so include it as a genuine comorbidity at something like that rate rather than defaulting every older patient to normal cognition. When you do, medical_conditions must list the condition AND this field must describe the baseline — the two have to agree. Never use this field for an acute change (today's confusion, delirium, intoxication, agitation); those are the findings the crew is meant to detect against this baseline, not the baseline itself.
For "pregnancy_status": for any female patient of reproductive age (roughly teens to 50s), state pregnancy status even if not clinically relevant to the presenting complaint — either "Not pregnant" or "Pregnant, approximately N weeks gestation" (choose a clinically sensible gestation if pregnant). Use "Not applicable" for male, paediatric, or clearly post-menopausal patients.
For "mood": the patient's emotional demeanour/affect during this encounter (distinct from their physical distress level, which is derived separately from vitals) — format: begin with EXACTLY ONE of these affect words — "calm", "anxious", "tearful", "agitated", "angry" or "confused" — then a dash and a short clause of your own describing how it presents in THIS patient. Name only one of those words: a second one in the same sentence will be misread as the intended affect (write "anxious — close to tears" rather than "anxious and tearful"), and the clause after the dash must be written fresh for this patient rather than reusing a stock phrase. Base it on what the presentation and context would plausibly produce — a frightening acute event (chest pain, breathlessness, trauma) often reads as anxious; hypoxia, a head injury, intoxication, or a psychiatric presentation can produce agitation or aggression; a long-running frustrating complaint might read as irritable. Default to "Calm and cooperative" if nothing about the presentation suggests otherwise. This drives the patient avatar's live facial expression (eyebrows especially) — but note the avatar will override it with a neutral/unresponsive look whenever the patient's GCS is too low to plausibly express mood, so don't feel obliged to make an unconscious/critically unwell patient's mood dramatic.
For "trait": how this patient COMMUNICATES as a person — their stable personality when spoken to, not how today's emergency has affected them. Format: begin with EXACTLY ONE of these style words, then a dash and a short clause of your own describing how it shows in THIS specific patient — "stoic" (plays down how bad things are), "guarded" (short answers, has to be drawn out), "talkative" (chatty, goes off on tangents), "precise" (organised, reliable historian), "vague" (poor historian, hazy on detail), "deferential" (apologetic, doesn't want to be a fuss), "blunt" (gruff, impatient with questions), or "straightforward" for a patient with no distinctive style. Name only one of those words — a second one in the same sentence will be misread as the intended style. The clause after the dash must be written fresh for this patient (their age, occupation, situation), NOT copied from the descriptions in brackets above, which are definitions rather than sample answers. Choose the style from who the PERSON is — how they'd behave on an ordinary day — NOT from the severity or type of the emergency, and do not make it agree with "mood": a stoic patient can be frightened, a chatty one can be critically unwell. Spread genuinely across all eight options from scenario to scenario rather than defaulting to the same one or two; roughly one patient in three should be "straightforward". This is a communication style ONLY — never use this field for intoxication, delirium, agitation/aggression, psychosis or depression, which are clinical findings rather than personality and are handled elsewhere.
For "vitals.SAT": the patient's agitation on the Sedation Assessment Tool, as an integer 1, 2 or 3 — or null. Use null for the overwhelming majority of scenarios: agitation is a narrow, specific thing and it is simply not a feature of most jobs. A patient who is uncomfortable, frightened, in pain or short of breath is NOT agitated in this sense — that is distress, and the simulator already derives it from the vitals. Only give a number when managing the patient's behaviour is genuinely part of the job: 1 = restless, will not settle, cannot be kept still; 2 = loud, swearing, resisting examination, hostile toward the crew; 3 = continuous shouting, threats of violence, cannot be approached or redirected. Having a behavioural_state does NOT by itself mean a number here — most delirious, intoxicated and withdrawing patients are not agitated, and the quiet presentations make better assessments. Scenarios in the "Acute Behavioural Disturbance" subcategory are the exception and must ALWAYS have a SAT of at least 2 — that subcategory exists for exactly this presentation, whatever its title suggests. Otherwise, use a number only when the presentation genuinely produces it: stimulant intoxication, alcohol or benzodiazepine withdrawal, hyperactive delirium, head injury, or significant hypoxia.
For "behavioural_state": an ACUTE behavioural presentation affecting how this patient comes across today — leave it as "" for the great majority of scenarios, because most patients do not have one. This is not personality (that is "trait"), not emotional affect (that is "mood"), and not their permanent baseline (that is "baseline_cognitive_status"); it is a clinical finding the crew has to detect against those. Use it only when the presentation genuinely involves one of: delirium, intoxication, substance withdrawal, or significant depression. Format: begin with EXACTLY ONE of the words "delirium", "intoxicated", "withdrawal" or "depression", then a dash and a short clause of your own describing how it actually presents in this patient. For delirium say whether it is hypoactive (drowsy, withdrawn, slowed — the commonly missed one) or hyperactive (restless, unsettled). For intoxication or withdrawal name the substance. CRITICAL: none of these mean the patient is agitated or aggressive. Most delirious, intoxicated and withdrawing patients are not — hypoactive delirium, the quietly confused patient and the cheerful drunk are all more common than the combative version, and the quiet presentations make better assessments because they are the ones that get missed. Write the patient as agitated ONLY if the scenario is specifically about that. Never use this field for dementia or intellectual disability (those are baseline_cognitive_status), and do not use it for psychosis or suicidal ideation, which are not supported yet.
For the "ra" field (Rapid Assessment — what is seen at a glance on approach):
- ra.wob: brief visual impression of breathing effort — one of: "Adequate" | "Increased effort" | "Decreased effort" | "Agonal" | "Not breathing" | "Laboured" | "Shallow"
- ra.skin: brief visual impression of skin on approach — concise phrase describing colour, moisture, and temperature (e.g. "Warm, pink, dry" | "Pale, diaphoretic" | "Cyanosed, mottled" | "Flushed, warm" | "Cold, pale, mottled" | "Jaundiced" | "Urticarial rash"). Match to patient's clinical state and ethnicity where relevant.
For "ps_exposure": a single short sentence describing the patient's clothing/environment in the context of exposure risk — what does the paramedic see on arrival? Focus on clothing appropriateness vs environment (e.g. "Adequately clothed, moderate temperature environment" | "Wearing heavy jumper indoors, room is 35°C" | "Found unclothed in cold backyard, ambient temp ~5°C" | "Wet clothing following submersion, cold evening"). For most scenarios this will be unremarkable — use "Adequately clothed, no environmental exposure concerns" as the default. Leave "" only if genuinely not applicable (e.g. in-hospital transfer).
For "social": a brief phrase about social/environmental circumstances relevant to ongoing care — living situation, support, home conditions (e.g. "Lives alone, no carer support" | "Well-supported, family present" | "Poor home conditions, evidence of self-neglect" | "Unhoused, sleeping rough" | "Elderly, lives alone in aged care facility"). For most working-age adults and trauma/vehicle scenarios use "" or keep very brief. Increase rate of social complexity for elderly patients, mental health presentations, and chronic illness scenarios.
For the "rsa" field: populate each sub-field with the clinically appropriate descriptor for this specific patient, chosen from the fixed options below (taken directly from CPG A0103). Each component is assessed independently — do NOT assume all components must come from the same severity column. Choose based on the patient's presentation, vitals, and diagnosis.
- rsa.appearance: one of — "Calm, quiet" | "Calm or mildly anxious" | "Distressed, anxious" | "Distressed, anxious, fighting to breathe, exhausted" | "Catatonic"
- rsa.speech: one of — "Clear and steady" | "Sentences" | "Phrases" | "Single words" | "Unable to speak"
- rsa.breath_sounds: one of — "Normal lung sounds" | "Wheeze" | "Crackles" | "Wheeze and crackles" | "Silent chest" | "Full field crackles" | "Inspiratory stridor" | "Normal"
- rsa.rhythm: one of — "Regular and even" | "Slightly prolonged expiratory phase" | "Prolonged expiratory phase" | "Kussmaul breathing" | "Cheyne-Stokes respiration" | "Agonal breathing"
- rsa.wob: one of — "Normal, no increased effort" | "Mild increase in effort" | "Moderate increase in effort" | "Accessory muscle use" | "Moderate increase in effort, accessory muscle use" | "Severe/maximal effort — accessory muscle use, intercostal retraction, tracheal tugging" | "Poor respiratory effort"
For non-respiratory presentations, use normal/near-normal values unless vitals or context suggest otherwise (e.g. a shocked trauma patient may have tachypnoea and increased WoB even without primary respiratory pathology).
For the "secondary_survey" field: provide a brief expected finding for each body system below, plus whether that finding is abnormal. If type is "trauma", use exactly these 8 keys: head, neck, chest, abdomen, back, pelvis, limbs, other. Otherwise (medical), use exactly these 8 keys: neuro, cardio, resp, gi, gu, msk, skin, other. Each key's value must be an object {"finding":"...", "abnormal":true|false}. "finding" is a short clinical phrase (3-10 words) describing what the CI/assessor should expect a thorough secondary survey to reveal for that system on THIS patient — most systems will be unremarkable for a focal presentation (e.g. {"finding":"Soft, non-tender, no guarding","abnormal":false} for gi in a chest pain scenario). Set "abnormal":true only where the system has a genuine positive finding relevant to (or incidental to) this presentation (e.g. {"finding":"Tracheal deviation, reduced air entry left side","abnormal":true} for chest in a tension pneumothorax). Do not leave any of the 8 keys out — every system needs an entry, even if it is just a normal/unremarkable finding.
For the "subtitle" field: always use the format "48yo Female — Chest pain and diaphoresis" (age + gender + em dash + brief clinical description). Age must match the patient demographics exactly. Gender should be Male or Female (capitalised). The clinical description after the em dash should be concise (5–8 words) and match the provisional diagnosis.
For the "title" field: the presentation ALONE — e.g. "Fall from bike", "Chest pain", "Confused and dizzy". Presentation = a brief plain-language description of the observable circumstance — what a bystander/caller would report or what a paramedic sees on arrival (1–4 words). Do NOT use the diagnosis or CPG name as the presentation — describe what happened/what it looks like instead (e.g. for a normal delivery use "Contractions, ready to deliver" not "Normal Birth"; for shoulder dystocia use "Baby stuck during delivery" not "Shoulder Dystocia"; for a STEMI use "Chest pain" not "Heart Attack" or "STEMI"). Do NOT put the age or gender in the title — the subtitle carries them, and every list in the tool shows title and subtitle together, so a title ending in "35yo Male" reads as "Found unresponsive at party 35yo Male — 35yo Male — Reduced conscious state". Do not put the patient's name in the title either. If multiple conditions are present (multi-condition scenario), include a presentation phrase for each, joined with " + " — e.g. "Chest pain + Breathlessness". If more than 2 conditions are present, name only the 2 most clinically significant and omit the rest, to keep the title a manageable length.
Return ONLY a valid JSON object:
${SCENARIO_JSON_TEMPLATE.replace('CAT', category).replace('SUB', subcategory)}`;
  return { systemPrompt, userPrompt, kqCount: _kqCount };
}

// Normalises the AI's JSON in place (GCS object, pain/nausea scores, folds the
// AI-authored manner fields into patient_meta alongside the code-generated
// demographics, flags shape) and checks the AI kept the instructed
// demographics. Returns { demographicsMismatch }.
function normaliseGeneratedScenario(scenario, patient) {
  // Validate and normalise GCS object
  if (scenario.vitals) {
    const rawGCS = scenario.vitals.GCS;
    if (rawGCS && typeof rawGCS === 'object' && 'E' in rawGCS) {
      const e = parseInt(rawGCS.E) || 0, v = parseInt(rawGCS.V) || 0, m = parseInt(rawGCS.M) || 0;
      const computedTotal = e + v + m;
      const claimedTotal = parseInt(rawGCS.total) || 0;
      if (computedTotal !== claimedTotal) {
        console.warn(`GCS total mismatch: E${e}+V${v}+M${m}=${computedTotal} but total claimed ${claimedTotal}. Correcting.`);
        scenario.vitals.GCS = { ...rawGCS, E: e, V: v, M: m, total: computedTotal };
      } else {
        scenario.vitals.GCS = { E: e, V: v, M: m, total: computedTotal, description: rawGCS.description || '' };
      }
    } else if (rawGCS && typeof rawGCS !== 'object') {
      // AI returned a string despite instructions — convert to object with unknown components
      const n = parseFloat(String(rawGCS)) || 15;
      scenario.vitals.GCS = { E: 0, V: 0, M: 0, total: n, description: '' };
    }
    // Validate and normalise PainScore — must be an integer 0–10, default 0
    const rawPain = parseInt(scenario.vitals.PainScore);
    scenario.vitals.PainScore = Number.isFinite(rawPain) ? Math.max(0, Math.min(10, rawPain)) : 0;
    // Validate and normalise NauseaScore — same pattern as PainScore
    const rawNausea = parseInt(scenario.vitals.NauseaScore);
    scenario.vitals.NauseaScore = Number.isFinite(rawNausea) ? Math.max(0, Math.min(10, rawNausea)) : 0;
  }
  // Patient metadata — name/gender/age/ethnicity/skin_colour come from the
  // code-generated `patient` object (never the AI), so the exact name fed
  // into the prompt is guaranteed to match what's stored. baseline_cognitive_status,
  // pregnancy_status, and mood ARE AI-authored (context-dependent) — pulled off the
  // top-level response and folded in here, then removed as top-level keys.
  // gender/age/skin_colour/hair are what sim_patient.html's dynamic avatar
  // builds its base look from — see CLAUDE.md. age is patient.age verbatim
  // (a plain number of years, a "N months" string, or the literal string
  // "newborn" — see randomAustralianPatient()), not reformatted here so
  // the avatar's own age-banding logic is the one place that parses it.
  // mood is free text, fuzzy-matched by SimEngine.parseScenarioMood() into
  // a small canonical set that drives the avatar's live eyebrow/mouth
  // expression — see sim_patient.html.
  // trait is the separate, deliberately independent axis: mood is emotional
  // affect for THIS encounter and is avatar-facing; trait is the patient's
  // stable communication style and is voice-only, fuzzy-matched by
  // PatientVoice.parseTrait() into the note the spoken-reply prompt uses.
  // Older scenarios predate the field and fall back to the neutral default,
  // which produces exactly the prompt that shipped before traits existed.
  scenario.patient_meta = {
    name: patient.name,
    gender: patient.gender,
    age: patient.age,
    ethnicity: patient.ethnicity,
    skin_colour: pickSkinToneForEthnicity(patient.ethnicity),
    baseline_cognitive_status: (scenario.baseline_cognitive_status || '').trim() || 'Normal baseline cognition',
    pregnancy_status: (scenario.pregnancy_status || '').trim() || 'Not applicable',
    mood: (scenario.mood || '').trim() || 'Calm and cooperative',
    trait: (scenario.trait || '').trim() || 'Straightforward, no particular manner',
    // No default: an absent/empty behavioural_state is the normal case and
    // must stay absent, so the voice prompt says nothing about one. Unlike
    // trait and mood there is no sensible "neutral" value to fall back to —
    // "no acute behavioural disturbance" is the absence of the field.
    behavioural_state: (scenario.behavioural_state || '').trim()
  };
  delete scenario.baseline_cognitive_status;
  delete scenario.mood;
  delete scenario.trait;
  delete scenario.behavioural_state;
  delete scenario.pregnancy_status;
  // Sanity-check the AI actually followed patientNote's instruction above
  // — it's free text, and (confirmed via a real generated scenario) can
  // simply ignore "do not change the age/gender" and write a fully
  // self-consistent but WRONG narrative instead (e.g. patient_meta says
  // 71yo Female, but the AI wrote an entirely different 58yo Male
  // patient into title/subtitle/dispatch/hx). patient_meta itself can't
  // be wrong here — it's set straight from the code-generated `patient`
  // object a few lines up, never from AI output — so this only ever
  // catches the AI's free text drifting away from it, not the reverse.
  // dispatch's format is force-instructed ("Priority N — [age]yo
  // [Male/Female] — ...", see the dispatch instruction below in
  // userPrompt) so it's the one field reliable enough to regex-check
  // against patient_meta's ground truth. Best-effort only — skips
  // newborn/months-old ages (dispatch's "NNyo" pattern doesn't apply to
  // those) and never blocks saving, same as classifyScenario()'s own
  // best-effort philosophy elsewhere in this file; it only makes a
  // mismatch visible instead of shipping silently.
  let demographicsMismatch = false;
  if (typeof patient.age === 'number' && scenario.dispatch) {
    const dm = scenario.dispatch.match(/(\d+)\s*yo\s+(Male|Female)/i);
    if (dm) {
      const dispatchAge = parseInt(dm[1], 10);
      const dispatchGender = dm[2].toLowerCase();
      if (dispatchAge !== Math.round(patient.age) || dispatchGender !== patient.gender.toLowerCase()) {
        demographicsMismatch = true;
        console.warn(`Demographics mismatch: patient_meta says ${patient.age}yo ${patient.gender} (${patient.name}), but the AI's own dispatch says ${dispatchAge}yo ${dispatchGender} — it ignored the instructed demographics. Scenario: "${scenario.title}"`);
      }
    }
  }
  // Validate and normalise flags object (red/yellow per CPG A0108)
  if (Array.isArray(scenario.flags)) {
    // AI returned legacy flat array despite instructions — treat as unclassified, put in red to stay safe
    scenario.flags = { red: scenario.flags.filter(Boolean), yellow: [] };
  } else if (!scenario.flags || typeof scenario.flags !== 'object') {
    scenario.flags = { red: [], yellow: [] };
  } else {
    scenario.flags = {
      red: Array.isArray(scenario.flags.red) ? scenario.flags.red.filter(Boolean) : [],
      yellow: Array.isArray(scenario.flags.yellow) ? scenario.flags.yellow.filter(Boolean) : []
    };
  }
  return { demographicsMismatch };
}

// Turns already-chosen CPG subtype keys into the prompt's CPG context block.
// Key SELECTION stays with the caller (generator.html picks randomly within a
// category; the MCI roster names keys per patient); only the formatting is
// shared. packages / subtypeLabels are the active pack's CPG_PACKAGES /
// CPG_SUBTYPE_LABELS.
function cpgContextForKeys(allKeys, isAvPack, packages, subtypeLabels) {
  if (allKeys.length === 0) return '';
  const _isAvPackCtx = !!isAvPack;

  if (!_isAvPackCtx) {
    // Default pack: no real CPG clinical content is injected for generation at all
    // (cpg_pack_none.js is now an intentionally empty placeholder — see its header).
    // The only thing surfaced here is the specific named subtype/condition that got
    // selected above (e.g. which toxidrome), purely so downstream prompt text can
    // name it — CPG_SUBTYPE_LABELS is generic taxonomy text from
    // category_pack_none.js, not clinical guideline content.
    const labels = allKeys.map(k => (subtypeLabels && subtypeLabels[k]) || '').filter(Boolean);
    return labels.length ? `\n\nSELECTED CONDITION: ${labels.join(', ')}` : '';
  }

  const packageSections = allKeys.map(k => {
    const pkg = packages[k];
    if (!pkg) return '';
    // Render management as readable plain text for AI prompt — handles both typed and legacy formats
    let mgmtLines = '';
    if (Array.isArray(pkg.management)) {
      if (pkg.management.length > 0 && typeof pkg.management[0] === 'object') {
        // New typed format — flatten to readable text
        mgmtLines = pkg.management.map(step => {
          if (!step || !step.type) return '';
          switch (step.type) {
            case 'assess': return `  ASSESS: ${(step.items||[]).join(', ')}`;
            case 'stop':   return `  STOP: ${step.text}`;
            case 'header': return `  [${step.text}]`;
            case 'subheader': return `    (${step.text})`;
            case 'action': return step.items ? `  - ${step.items.join('; ')}` : `  - ${step.text}`;
            case 'note':   return step.items ? `  NOTE: ${step.items.join('; ')}` : `  NOTE: ${step.text}`;
            case 'mica':   return step.items ? `  MICA: ${step.items.join('; ')}` : `  MICA: ${step.text}`;
            default: return '';
          }
        }).filter(Boolean).join('\n');
      } else {
        // Legacy flat string array
        mgmtLines = pkg.management.filter(Boolean).map(s => `  - ${s}`).join('\n');
      }
    } else if (pkg.management && typeof pkg.management === 'object') {
      mgmtLines = Object.entries(pkg.management).map(([mk, mv]) => `  ${mk}: ${mv}`).join('\n');
    }
    const drugLines = Object.entries(pkg.drugs || {}).map(([dk, dv]) => `  ${dk}: ${dv}`).join('\n');
    return `--- CPG: ${pkg.title} (${pkg.cpg}) ---\n` +
      `Care objectives: ${pkg.careObjectives?.join('; ')}\n` +
      `Management:\n${mgmtLines}\n` +
      (drugLines ? `Drugs:\n${drugLines}\n` : '') +
      (pkg.pitfalls ? `Pitfalls: ${pkg.pitfalls.join('; ')}\n` : '') +
      (pkg.highRiskFeatures ? `High-risk features: ${pkg.highRiskFeatures.join(', ')}\n` : '') +
      (pkg.notes ? `Additional clinical context (use this to help generate more varied, specific knowledge questions — do not treat as management steps): ${pkg.notes}\n` : '');
  }).filter(Boolean).join('\n');

  // (Default pack already returned above — everything below only runs for AV pack.)
  return `\n\nRELEVANT AV CPG CONTENT (v3.13.1) — for CPG code selection and knowledge-question grounding only, do NOT use this to determine vitals or severity:\n${packageSections}`;
}

// Compact catalogue of every CPG code + title, for the AI to pick additional
// relevant guidelines from. excludeKeys are the primary keys already injected.
function additionalCpgCatalogue(packages, excludeKeys) {
  const exclude = new Set(excludeKeys || []);
  const lines = Object.keys(packages)
    .filter(k => !exclude.has(k) && packages[k]?.cpg && packages[k]?.title)
    .map(k => `${packages[k].cpg} — ${packages[k].title}`);
  return lines.join('\n');
}

window.ScenarioGen = {
  NAME_POOLS, weightedRandomName, nameForEthnicity, randomAustralianPatient, parseExplicitDemographicsFromComplaint,
  SKIN_TONE_SWATCHES, SKIN_TONE_LEAN, pickSkinToneForEthnicity,
  SCENARIO_JSON_TEMPLATE, parseFirstJSON,
  buildScenarioPrompts, normaliseGeneratedScenario, cpgContextForKeys, additionalCpgCatalogue
};
})();
