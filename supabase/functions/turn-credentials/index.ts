// Eban: short-lived relay (TURN) logins for in-app calls.
// Phones on strict mobile networks can't always reach each other directly; Cloudflare's TURN
// relay passes the audio along for them. The relay key stays here on the server; the app only
// gets logins that stop working after a few hours.
// Secrets this function reads (Supabase > Edge Functions > Secrets):
//   CF_TURN_KEY_ID     – the TURN key's ID (Cloudflare > Realtime > TURN Server)
//   CF_TURN_KEY_TOKEN  – that key's API token (shown once when the key is created)
// Without them it returns public STUN servers only, so calls still work on most networks.
// Only signed-in people can call it ("Verify JWT" stays on).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const STUN_ONLY = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const auth = req.headers.get("Authorization") ?? "";
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return json({ error: "sign in" }, 401);

  const keyId = Deno.env.get("CF_TURN_KEY_ID");
  const token = Deno.env.get("CF_TURN_KEY_TOKEN");
  if (!keyId || !token) return json({ iceServers: STUN_ONLY, relay: false });

  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 4 * 60 * 60 }),
    });
    if (!res.ok) throw new Error(`cloudflare ${res.status}`);
    const { iceServers } = await res.json();
    return json({ iceServers, relay: true });
  } catch (e) {
    console.error("turn credentials failed", (e as Error).message);
    return json({ iceServers: STUN_ONLY, relay: false });
  }
});
