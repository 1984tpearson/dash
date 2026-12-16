// Shared gate for the functions that hold dash's AI and voice keys
// (`ai`, `deepgram-token`, `elevenlabs`). The keys live ONLY in Edge Function
// secrets; no page ever sees them. A caller gets through with either:
//   - a signed-in user's access token (Authorization: Bearer <jwt>), or
//   - the public anon key plus `x-dash-session: <code>` naming a LIVE sim
//     session (sim_sessions / mci_sim_sessions, not ended, < 12 h old). That
//     is how a student's patient device (guest, never signed in) talks to the
//     patient. Anyone without a running session code gets nothing.
import { createClient, SupabaseClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-dash-session, x-dash-purpose",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

// Anthropic-shaped error body, so the pages' existing
// `e.error?.message || ...` handling shows it unchanged.
export function err(message: string, status: number) {
  return json({ type: "error", error: { type: "dash_gate", message } }, status);
}

export type Caller =
  | { kind: "user"; userId: string; isAdmin: boolean; supabase: SupabaseClient }
  | { kind: "session"; sessionCode: string; supabase: SupabaseClient };

const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export async function gate(req: Request): Promise<Caller | Response> {
  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (jwt) {
    const { data } = await supabase.auth.getUser(jwt);
    if (data?.user) {
      const { data: prof } = await supabase
        .from("profiles").select("role").eq("id", data.user.id).maybeSingle();
      return { kind: "user", userId: data.user.id, isAdmin: prof?.role === "admin", supabase };
    }
  }
  const code = (req.headers.get("x-dash-session") || "").trim();
  if (code && code.length <= 64) {
    const since = new Date(Date.now() - SESSION_MAX_AGE_MS).toISOString();
    for (const table of ["sim_sessions", "mci_sim_sessions"]) {
      const { data } = await supabase
        .from(table).select("session_code")
        .eq("session_code", code).is("ended_at", null).gte("created_at", since)
        .maybeSingle();
      if (data) return { kind: "session", sessionCode: code, supabase };
    }
  }
  return err("Please sign in to use AI features.", 401);
}

// Secret first. TEMPORARY fallback to the old public app_config row so the
// preview works before the new keys are pasted in; delete the fallback in the
// cleanup step that empties app_config (see CLAUDE.md, "AI and voice keys").
export async function secret(supabase: SupabaseClient, envName: string, appConfigKey: string) {
  const fromEnv = Deno.env.get(envName);
  if (fromEnv) return fromEnv;
  const { data } = await supabase.from("app_config").select("value").eq("key", appConfigKey).maybeSingle();
  return (data?.value as string | undefined) || null;
}
