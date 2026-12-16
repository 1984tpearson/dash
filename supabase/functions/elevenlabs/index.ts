// ElevenLabs for the patient's conversation on sim_patient.html: the
// listening (Scribe realtime speech-to-text) and the patient's spoken voice.
// The key lives ONLY in the Edge Function secret ELEVENLABS_API_KEY — never in
// app_config, never in a page.
//
//   GET  ?op=status   -> { configured: boolean }
//   POST ?op=token    -> { token }   single-use token for the Scribe realtime
//                                    WebSocket (15 min, consumed on first use,
//                                    so a reconnect asks for a new one)
//   POST ?op=tts  { text, gender, ageBand, seed, mode, tag }
//                     -> audio/mpeg stream
//                        headers X-Dash-Voice / X-Dash-Model say what spoke
//
// Same gate as `ai`, `deepgram-token` and `hume`: a signed-in user, or the
// anon key plus `x-dash-session` naming a live session.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { CORS_HEADERS, err, gate, json } from "../_shared/dash_gate.ts";

const API = "https://api.elevenlabs.io";
const MAX_TTS_CHARS = 1200;

// Tried in order. A model this endpoint refuses (400/404/422) moves on to the
// next, so a model name ElevenLabs renames or restricts costs one failed
// request, not the patient's voice. "expressive" is the v3/v4 family that acts
// the line and understands audio tags like [shouting]; "fast" leads with the
// low-latency models and ends on Flash.
const MODEL_CHAINS: Record<string, string[]> = {
  expressive: ["eleven_v3", "eleven_v3_conversational", "eleven_multilingual_v2"],
  fast: ["eleven_flash_v2_5", "eleven_turbo_v2_5"],
};
// Only these models understand [audio tags]; everything else would read the
// brackets aloud, so the tag is dropped for them.
const TAG_MODELS = new Set(["eleven_v3", "eleven_v3_conversational", "eleven_v4", "eleven_v4_turbo"]);

type Voice = { voice_id: string; name: string; gender: string; age: string; owner?: string };

// --- Voice choice ----------------------------------------------------------
// Australian voices only. Tim's own ElevenLabs voice library comes first, so
// he can curate it in their website (add or remove voices) and this follows
// without a code change. Where his library has no Australian voice of the
// right gender and age, the most-used one from ElevenLabs' shared library is
// added to his library once and used from then on.
const LIB_TTL_MS = 10 * 60 * 1000;
let libCache: { at: number; voices: Voice[] } | null = null;

function ageFor(band: string) {
  if (band === "child" || band === "teen") return "young";
  if (band === "senior") return "old";
  return "middle_aged";
}

function label(v: Record<string, unknown>, k: string) {
  const labels = (v.labels || {}) as Record<string, string>;
  return String(labels[k] || v[k] || "").toLowerCase();
}

async function ownAustralianVoices(key: string): Promise<Voice[]> {
  if (libCache && Date.now() - libCache.at < LIB_TTL_MS) return libCache.voices;
  const out: Voice[] = [];
  let token = "";
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({ page_size: "100" });
    if (token) q.set("next_page_token", token);
    const res = await fetch(`${API}/v2/voices?${q}`, { headers: { "xi-api-key": key } });
    if (!res.ok) break;
    const data = await res.json();
    for (const v of data.voices || []) {
      if (!label(v, "accent").includes("austral")) continue;
      out.push({ voice_id: v.voice_id, name: v.name, gender: label(v, "gender"), age: label(v, "age").replace(/[\s-]+/g, "_") });
    }
    if (!data.has_more || !data.next_page_token) break;
    token = data.next_page_token;
  }
  libCache = { at: Date.now(), voices: out };
  return out;
}

const sharedCache = new Map<string, { at: number; voice: Voice | null }>();
async function sharedAustralianVoice(key: string, gender: string, age: string): Promise<Voice | null> {
  const ck = `${gender}:${age}`;
  const hit = sharedCache.get(ck);
  if (hit && Date.now() - hit.at < LIB_TTL_MS) return hit.voice;
  const voice = await fetchSharedAustralianVoice(key, gender, age);
  sharedCache.set(ck, { at: Date.now(), voice });
  return voice;
}
async function fetchSharedAustralianVoice(key: string, gender: string, age: string): Promise<Voice | null> {
  const q = new URLSearchParams({
    accent: "australian", language: "en", page_size: "20", sort: "usage_character_count_1y",
  });
  if (gender) q.set("gender", gender);
  if (age) q.set("age", age);
  const res = await fetch(`${API}/v1/shared-voices?${q}`, { headers: { "xi-api-key": key } });
  if (!res.ok) return null;
  const data = await res.json();
  const v = (data.voices || [])[0];
  return v ? { voice_id: v.voice_id, name: v.name, gender, age, owner: v.public_owner_id } : null;
}

async function addSharedVoice(key: string, v: Voice) {
  if (!v.owner) return false;
  const res = await fetch(`${API}/v1/voices/add/${encodeURIComponent(v.owner)}/${encodeURIComponent(v.voice_id)}`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ new_name: `dash ${v.name}`.slice(0, 60) }),
  });
  if (res.ok) {
    libCache = null; // the next pick should see it as one of his own
    try { const d = await res.json(); if (d?.voice_id) v.voice_id = d.voice_id; } catch (_) { /* keep shared id */ }
  }
  return res.ok;
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

async function pickVoice(key: string, gender: string, ageBand: string, seed: string): Promise<Voice | null> {
  const g = gender === "female" ? "female" : "male";
  const age = ageFor(ageBand);
  const own = await ownAustralianVoices(key);
  // Most specific first, then loosen: gender+age, then gender alone. Age is
  // the one a listener notices most, but a wrong gender is worse still.
  const exact = own.filter((v) => v.gender === g && v.age === age);
  const sameGender = own.filter((v) => v.gender === g);
  let pool = exact.length ? exact : [];
  if (!pool.length) {
    const shared = await sharedAustralianVoice(key, g, age);
    if (shared) return shared;
    pool = sameGender;
  }
  if (!pool.length) return null;
  const sorted = [...pool].sort((a, b) => a.voice_id.localeCompare(b.voice_id));
  return sorted[hash(seed + ":" + ageBand) % sorted.length];
}

function stripTags(s: string) {
  return s.replace(/\[[^\]]{1,40}\]\s*/g, "").trim();
}

async function tts(key: string, voiceId: string, model: string, text: string, signal: AbortSignal) {
  return await fetch(`${API}/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: model }),
    signal,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  const caller = await gate(req);
  if (caller instanceof Response) return caller;

  const op = new URL(req.url).searchParams.get("op");
  const key = Deno.env.get("ELEVENLABS_API_KEY") || null;
  if (op === "status") return json({ configured: !!key });
  if (!key) return err("ElevenLabs is not configured.", 503);

  if (op === "token" && req.method === "POST") {
    const res = await fetch(`${API}/v1/single-use-token/realtime_scribe`, {
      method: "POST",
      headers: { "xi-api-key": key },
    });
    const body = await res.text();
    if (!res.ok) return err(`ElevenLabs token failed (${res.status}) ${body.slice(0, 300)}`, res.status === 401 ? 502 : res.status);
    let token = "";
    try { token = JSON.parse(body).token || ""; } catch (_) { /* fall through */ }
    if (!token) return err("ElevenLabs returned no token", 502);
    return json({ token });
  }

  if (op === "tts" && req.method === "POST") {
    let p: Record<string, unknown>;
    try { p = await req.json(); } catch (_) { return err("Bad request", 400); }
    const text = String(p.text || "").trim();
    if (!text) return err("No text", 400);
    if (text.length > MAX_TTS_CHARS) return err("Text too long", 400);
    const tag = String(p.tag || "").replace(/[^a-z \-]/gi, "").slice(0, 30).trim();
    const chain = MODEL_CHAINS[String(p.mode)] || MODEL_CHAINS.fast;

    const voice = await pickVoice(key, String(p.gender || ""), String(p.ageBand || "adult"), String(p.seed || ""));
    if (!voice) return err("No Australian ElevenLabs voice found", 502);

    let last = "";
    let added = false;
    for (let i = 0; i < chain.length; i++) {
      const model = chain[i];
      const line = TAG_MODELS.has(model) ? (tag ? `[${tag}] ${text}` : text) : stripTags(text);
      const res = await tts(key, voice.voice_id, model, line, req.signal);
      if (res.ok) {
        return new Response(res.body, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": "audio/mpeg",
            "Cache-Control": "no-store",
            "Access-Control-Expose-Headers": "X-Dash-Voice, X-Dash-Model",
            "X-Dash-Voice": encodeURIComponent(voice.name),
            "X-Dash-Model": model,
          },
        });
      }
      last = await res.text().catch(() => "");
      // A shared library voice not yet in his library: add it once, then
      // retry the same model.
      if (!added && voice.owner && /voice/i.test(last) && /not.?found|does not exist|add/i.test(last)) {
        added = true;
        if (await addSharedVoice(key, voice)) { i--; continue; }
      }
      // Key, credit, quota and rate problems are the same for every model.
      if (![400, 404, 422].includes(res.status)) {
        return err(`ElevenLabs speech failed (${res.status}) ${last.slice(0, 300)}`, res.status === 401 ? 502 : res.status);
      }
      console.warn(`[elevenlabs] model ${model} refused (${res.status}): ${last.slice(0, 200)}`);
    }
    return err(`ElevenLabs speech failed on every model: ${last.slice(0, 300)}`, 502);
  }

  return err("Unknown operation", 400);
});
