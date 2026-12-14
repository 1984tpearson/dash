// Proxy for the two Hume calls the patient page makes, so the Hume key never
// reaches a browser:
//   GET  ?op=status              -> { configured: boolean }
//   GET  ?op=voices&<hume query> -> /v0/tts/voices (voice library listing)
//   POST ?op=tts  <hume body>    -> /v0/tts/stream/file (mp3 stream)
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { CORS_HEADERS, err, gate, json, secret } from "../_shared/dash_gate.ts";

const MAX_TTS_CHARS = 1500;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  const caller = await gate(req);
  if (caller instanceof Response) return caller;

  const url = new URL(req.url);
  const op = url.searchParams.get("op");
  const key = await secret(caller.supabase, "HUME_API_KEY", "hume_api_key");
  if (op === "status") return json({ configured: !!key });
  if (!key) return err("Hume is not configured.", 503);

  if (op === "voices" && req.method === "GET") {
    const q = new URLSearchParams(url.searchParams);
    q.delete("op");
    const res = await fetch("https://api.hume.ai/v0/tts/voices?" + q.toString(), {
      headers: { "X-Hume-Api-Key": key },
    });
    return new Response(res.body, {
      status: res.status,
      headers: { ...CORS_HEADERS, "Content-Type": res.headers.get("Content-Type") || "application/json" },
    });
  }

  if (op === "tts" && req.method === "POST") {
    const raw = await req.text();
    if (raw.length > MAX_TTS_CHARS * 4) return err("Text too long", 400);
    const res = await fetch("https://api.hume.ai/v0/tts/stream/file", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Hume-Api-Key": key },
      body: raw,
      signal: req.signal,
    });
    return new Response(res.body, {
      status: res.status,
      headers: { ...CORS_HEADERS, "Content-Type": res.headers.get("Content-Type") || "audio/mpeg", "Cache-Control": "no-store" },
    });
  }
  return err("Unknown operation", 400);
});
