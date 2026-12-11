// EBAN: starts an automatic identity check with Didit and returns the link to open.
// The person scans their passport or national ID card and does a live face check on Didit's page,
// then comes back to /verify. Didit sends the result to the "kyc-webhook" function.
// Secrets (Supabase > Edge Functions > Secrets):
//   DIDIT_API_KEY      – Didit console > Developers > API keys
//   DIDIT_WORKFLOW_ID  – the ID of your KYC workflow (Didit console > Workflows)
//   SITE_URL           – optional, defaults to https://www.ebancompany.com
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// "Verify JWT" stays ON: only signed-in people can start a check.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const url = Deno.env.get("SUPABASE_URL")!;
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return json({ error: "Please sign in again." }, 401);

  const apiKey = Deno.env.get("DIDIT_API_KEY");
  const workflowId = Deno.env.get("DIDIT_WORKFLOW_ID");
  if (!apiKey || !workflowId) return json({ state: "not_configured" });

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: can, error: canErr } = await admin.rpc("kyc_can_start", { p_user: user.id });
  if (canErr) return json({ error: "Something went wrong. Please try again." }, 500);
  if (can !== "ok") return json({ state: can });

  const site = (Deno.env.get("SITE_URL") ?? "https://www.ebancompany.com").replace(/\/$/, "");
  const res = await fetch("https://verification.didit.me/v3/session/", {
    method: "POST",
    headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ workflow_id: workflowId, vendor_data: user.id, callback: `${site}/verify?done=1` }),
  });
  if (!res.ok) {
    console.error("didit session failed", res.status, await res.text().catch(() => ""));
    return json({ error: "The identity check couldn't start. Please try again in a minute." }, 502);
  }
  const session = await res.json();
  if (!session?.session_id || !session?.url) return json({ error: "The identity check couldn't start." }, 502);

  await admin.rpc("kyc_record_session", { p_session: session.session_id, p_user: user.id });
  return json({ state: "ok", url: session.url });
});
