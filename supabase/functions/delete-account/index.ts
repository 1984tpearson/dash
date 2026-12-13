import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Deletes the CALLER's own account (Dec 2026). Called from nav.js's Settings
// → "Delete my account", after two confirmations there.
// Order matters: photos first and personal details next, so a failure part
// way leaves a working (if emptier) account rather than an auth-less orphan.
// Admin accounts are refused — deleting the only admin would lock everyone
// out of the admin tools.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS }
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "Not signed in" }, 401);

  let body: { confirm?: string } = {};
  try { body = await req.json(); } catch { /* handled below */ }
  if (body.confirm !== "DELETE") return json({ error: "Confirmation missing" }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  if (userErr || !userData?.user) return json({ error: "Your sign-in has expired. Sign in again and retry." }, 401);
  const userId = userData.user.id;

  const { data: profile } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (profile?.role === "admin") return json({ error: "Admin accounts can't be deleted from here." }, 403);

  // 1. Photos (everything under <uid>/ in the avatars bucket).
  const { data: files, error: listErr } = await admin.storage.from("avatars").list(userId, { limit: 1000 });
  if (listErr) {
    console.error("delete-account list error:", listErr);
    return json({ error: "Could not read your photos. Nothing was deleted." }, 500);
  }
  if (files && files.length) {
    const { error: rmErr } = await admin.storage.from("avatars").remove(files.map((f) => `${userId}/${f.name}`));
    if (rmErr) {
      console.error("delete-account remove error:", rmErr);
      return json({ error: "Could not remove your photos. Nothing else was deleted." }, 500);
    }
  }

  // 2. Personal details in every table (see delete_account_data()).
  const { error: dataErr } = await admin.rpc("delete_account_data", { target: userId });
  if (dataErr) {
    console.error("delete-account data error:", dataErr);
    return json({ error: "Could not remove your details. Your photo may already be gone; your account is still there." }, 500);
  }

  // 3. The sign-in itself.
  const { error: delErr } = await admin.auth.admin.deleteUser(userId);
  if (delErr) {
    console.error("delete-account auth error:", delErr);
    return json({ error: "Your details were removed but the sign-in could not be deleted. Please tell the site admin." }, 500);
  }

  return json({ ok: true });
});
