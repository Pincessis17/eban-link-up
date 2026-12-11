// EBAN: receives Didit's identity-check results.
// Didit signs every webhook. We check the signature and the time, then ask Didit's API for the
// decision ourselves (so the result never comes from the webhook body alone), and save it.
// Secrets (Supabase > Edge Functions > Secrets):
//   DIDIT_API_KEY         – same key as kyc-start
//   DIDIT_WEBHOOK_SECRET  – Didit console > Developers > Webhooks > the secret for this URL
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deploy with "Verify JWT" turned OFF: Didit can't sign in. The Didit signature protects it instead.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const hmac = async (secret: string, data: string) => {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
};
const same = (a: string, b: string) => {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
// Didit's V2 signature: keys sorted at every level, compact JSON, Unicode kept as is.
const canonical = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as Record<string, unknown>).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
};

// deno-lint-ignore no-explicit-any
const pick = (d: any) => {
  const idv = d?.id_verifications?.[0] ?? d?.id_verification ?? {};
  const name = (idv.full_name ?? [idv.first_name, idv.last_name].filter(Boolean).join(" ")) || null;
  const warnings = (idv.warnings ?? []).map((w: { short_description?: string; risk?: string }) => w.short_description ?? w.risk).filter(Boolean);
  return {
    docType: idv.document_type ?? null,
    country: idv.issuing_state_name ?? idv.issuing_state ?? null,
    name,
    reason: warnings.slice(0, 2).join(". ") || null,
  };
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const secret = Deno.env.get("DIDIT_WEBHOOK_SECRET");
  const apiKey = Deno.env.get("DIDIT_API_KEY");
  if (!secret || !apiKey) return new Response("not configured", { status: 503 });

  const raw = await req.text();
  const ts = Number(req.headers.get("x-timestamp") ?? 0);
  if (!ts || Math.abs(Date.now() / 1000 - ts) > 300) return new Response("stale", { status: 401 });

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }

  const v2 = await hmac(secret, canonical(body));
  const rawSig = await hmac(secret, raw);
  const ok = [req.headers.get("x-signature-v2"), req.headers.get("x-signature-v2-previous")].some((s) => same(s ?? "", v2))
    || [req.headers.get("x-signature"), req.headers.get("x-signature-previous")].some((s) => same(s ?? "", rawSig));
  if (!ok) return new Response("bad signature", { status: 401 });

  const sessionId: string | undefined = body?.session_id;
  if (!sessionId) return new Response("ok", { status: 200 });

  // The decision comes from Didit's API, not from the webhook body.
  const res = await fetch(`https://verification.didit.me/v3/session/${encodeURIComponent(sessionId)}/decision/`, {
    headers: { "x-api-key": apiKey },
  });
  if (!res.ok) {
    console.error("didit decision failed", res.status);
    return new Response("retry", { status: 502 }); // Didit retries
  }
  const decision = await res.json();
  const status: string = decision?.status ?? body?.status ?? "";
  const p = pick(decision);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc("kyc_apply_result", {
    p_session: sessionId, p_status: status, p_doc_type: p.docType, p_country: p.country, p_doc_name: p.name, p_reason: p.reason,
  });
  if (error) {
    console.error("save failed", error.message);
    return new Response("retry", { status: 500 });
  }
  return new Response(JSON.stringify({ result: data }), { headers: { "Content-Type": "application/json" } });
});
