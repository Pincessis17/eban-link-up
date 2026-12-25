import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// How senders pay EBAN.
//
// PAYMENT_PROVIDER says which way payments are taken:
//   "manual"   – the sender sends money to the account details below, uploads proof, and an EBAN admin
//                confirms it on the Payments page. Travelers are paid by hand from the Payouts page.
//   "paystack" – (not built yet) the sender pays inside the app and the payment confirms itself.
//                When EBAN is registered and has a Paystack account, add a Paystack checkout next to
//                PayInstructions and a webhook that calls admin_confirm_payment; nothing else needs to change.
export const PAYMENT_PROVIDER: "manual" | "paystack" = "manual";

// Where senders send their money while payments are manual.
// Write each line as "Label: value". Anything left empty is hidden from users.
// Example details: ["MTN MoMo number: 024 000 0000", "Account name: EBAN Trading Company"]
export type PayMethod = { label: string; details: string[]; on?: boolean };

/** Used only until the saved details load (or if they can't be read). Admins edit the real ones on the Team page. */
export const PAYMENT_METHODS: PayMethod[] = [
  { label: "Mobile money", details: [] },
  { label: "Bank transfer (MCB, Mauritius)", details: ["Account name: Princess Nhyira Addai", "Account number: 000455659117"] },
];

export const paymentReference = (requestId: string) => `EBAN-${requestId.slice(0, 8).toUpperCase()}`;

/** "Account number: 000455659117" -> { label: "Account number", value: "000455659117" } */
export const detailParts = (line: string) => {
  const i = line.indexOf(":");
  return i === -1 ? { label: "", value: line.trim() } : { label: line.slice(0, i).trim(), value: line.slice(i + 1).trim() };
};

// ---- The saved payment details (platform_settings.payment_methods), loaded once and shared. ----
let saved: PayMethod[] | null = null;
let loading: Promise<void> | null = null;
const subs = new Set<() => void>();
const clean = (list: unknown): PayMethod[] =>
  (Array.isArray(list) ? list : [])
    .map((m: any) => ({ label: String(m?.label ?? "").trim(), on: m?.on !== false, details: (Array.isArray(m?.details) ? m.details : []).map((d: unknown) => String(d).trim()).filter(Boolean) }))
    .filter((m) => m.label);

export const loadPaymentMethods = (force = false) => {
  if (loading && !force) return loading;
  loading = (async () => {
    const { data } = await (supabase as any).from("platform_settings").select("payment_methods").maybeSingle();
    if (data && Array.isArray(data.payment_methods)) {
      saved = clean(data.payment_methods);
      subs.forEach((f) => f());
    }
  })();
  return loading;
};

/** Every saved way to pay, including ones switched off (for the admin editor). */
export const useAllPaymentMethods = (): PayMethod[] | null => {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    void loadPaymentMethods();
    return () => { subs.delete(f); };
  }, []);
  return saved;
};

/** The ways to pay senders see: switched on and with details filled in. */
export const usePaymentMethods = (): PayMethod[] => {
  const all = useAllPaymentMethods();
  return (all ?? PAYMENT_METHODS).filter((m) => m.on !== false && m.details.length > 0);
};

/** After an admin saves: show the new details everywhere straight away. */
export const setPaymentMethodsCache = (list: PayMethod[]) => {
  saved = clean(list);
  subs.forEach((f) => f());
};
