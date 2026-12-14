// Hands the patient page a Deepgram token that lasts 30 seconds, so the real
// key never reaches a browser. The token only has to be valid while the
// WebSocket opens; the stream then stays up until it is closed. The page
// opens the socket with the ['bearer', token] subprotocol (the same form
// Deepgram's own JS SDK uses). The Deepgram key needs Member access or
// higher for /v1/auth/grant to work.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { CORS_HEADERS, err, gate, json, secret } from "../_shared/dash_gate.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  const caller = await gate(req);
  if (caller instanceof Response) return caller;

  const key = await secret(caller.supabase, "DEEPGRAM_API_KEY", "deepgram_api_key");
  if (!key) return err("Realtime Voice is not configured yet.", 503);

  const res = await fetch("https://api.deepgram.com/v1/auth/grant", {
    method: "POST",
    headers: { "Authorization": `Token ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ttl_seconds: 30 }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    console.error("deepgram grant failed", res.status, JSON.stringify(data));
    return err("Could not start Realtime Voice.", 502);
  }
  return json({ access_token: data.access_token, expires_in: data.expires_in });
});
