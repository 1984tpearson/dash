// Proxy for every Claude call dash makes (pages call DashAI.messages() in
// dash_ai.js). The request body is an ordinary Anthropic Messages body; the
// response is Anthropic's own response passed straight through, streaming
// included, so callers parse it exactly as before. See dash_gate.ts for who
// may call it.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { CORS_HEADERS, err, gate, secret } from "../_shared/dash_gate.ts";

const MAX_TOKENS_USER = 16000;
const MAX_TOKENS_SESSION = 1024; // patient replies are 1-3 sentences
const MAX_WEB_SEARCHES = 5;
const GENERATOR_DAILY_LIMIT = 5; // matches generator.html's usage bar

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return err("POST only", 405);

  const caller = await gate(req);
  if (caller instanceof Response) return caller;

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return err("Bad request body", 400); }

  // Keep the proxy to what dash actually does, so a leaked session code or
  // account can't turn it into a general-purpose Claude endpoint.
  if (typeof body.model !== "string" || !body.model.startsWith("claude-")) return err("Unknown model", 400);
  const cap = caller.kind === "user" ? MAX_TOKENS_USER : MAX_TOKENS_SESSION;
  const mt = Number(body.max_tokens) || 0;
  if (mt <= 0 || mt > cap) return err(`max_tokens must be 1-${cap}`, 400);
  if (Array.isArray(body.tools)) {
    if (caller.kind !== "user") return err("Tools need a signed-in account", 403);
    for (const t of body.tools as Record<string, unknown>[]) {
      if (!String(t?.type || "").startsWith("web_search")) return err("Only web search is allowed", 400);
      if (!t.max_uses || Number(t.max_uses) > MAX_WEB_SEARCHES) t.max_uses = MAX_WEB_SEARCHES;
    }
  }

  // The generator's 5-a-day limit, checked here rather than trusted to the
  // page's localStorage counter. Counts today's (UTC) main generation calls
  // the generator has logged for this user; admins are unlimited.
  if (req.headers.get("x-dash-purpose") === "generate") {
    if (caller.kind !== "user") return err("Please sign in to generate scenarios.", 401);
    if (!caller.isAdmin) {
      const start = new Date(); start.setUTCHours(0, 0, 0, 0);
      const { count } = await caller.supabase
        .from("ai_usage_log").select("id", { count: "exact", head: true })
        .eq("user_id", caller.userId).eq("source", "generator")
        .not("model", "ilike", "%haiku%")
        .gte("created_at", start.toISOString());
      if ((count ?? 0) >= GENERATOR_DAILY_LIMIT) {
        return err("Daily limit reached. Resets at midnight UTC.", 429);
      }
    }
  }

  const key = await secret(caller.supabase, "ANTHROPIC_API_KEY", "anthropic_api_key");
  if (!key) return err("AI is not configured yet. Ask the administrator.", 503);

  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(body),
    signal: req.signal,
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": upstream.headers.get("Content-Type") || "application/json",
      "Cache-Control": "no-store",
    },
  });
});
