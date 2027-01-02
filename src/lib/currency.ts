import { useEffect, useState, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";

// EBAN charges and stores everything in US dollars. People can choose to see Mauritian rupees too,
// at the rate the admin sets on the Prices page (platform_settings.fx). The jsonb keeps room for
// more currencies later, e.g. {"MUR": 47.4, "GHS": 11.2, "updated": "2026-12-21"}.

export type Currency = "USD" | "MUR";
export const CURRENCIES: { code: Currency; label: string }[] = [
  { code: "USD", label: "USD" },
  { code: "MUR", label: "Rs" },
];

export interface Rates {
  MUR: number;
  /** Ghana cedis for $1. Only used on the admin Prices page for now. */
  GHS?: number;
  updated?: string | null;
}
export const DEFAULT_RATES: Rates = { MUR: 47.4, updated: null };

/** "$72" (or "$72.50"), "Rs 3,413". Local currencies are whole numbers. */
export const formatMoney = (usd: number | string | null | undefined, currency: Currency, rates: Rates = DEFAULT_RATES): string => {
  if (usd == null || usd === "" || Number.isNaN(Number(usd))) return "-";
  const n = Number(usd);
  if (currency === "MUR") return `Rs ${Math.round(n * (rates.MUR || DEFAULT_RATES.MUR)).toLocaleString("en-US")}`;
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  return `$${whole ? Math.round(n).toLocaleString("en-US") : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** What a refund is in rupees: at the rate the payment was made at, or today's if that wasn't saved. "Rs 237 ($5)". */
export const refundText = (usd: number | string | null | undefined, paidRate: number | string | null | undefined, rates: Rates = DEFAULT_RATES): string =>
  `${formatMoney(usd, "MUR", Number(paidRate) > 0 ? { MUR: Number(paidRate) } : rates)} (${formatMoney(usd, "USD")})`;

/** The plain number to send, for copy buttons: "72" / "72.50" / "3413". */
export const amountFor = (usd: number | null | undefined, currency: Currency, rates: Rates = DEFAULT_RATES): string => {
  if (usd == null || Number.isNaN(Number(usd))) return "";
  const n = Number(usd);
  if (currency === "MUR") return String(Math.round(n * (rates.MUR || DEFAULT_RATES.MUR)));
  return Math.abs(n - Math.round(n)) < 0.005 ? String(Math.round(n)) : n.toFixed(2);
};

export const parseRates = (fx: any): Rates => ({
  MUR: Number(fx?.MUR) > 0 ? Number(fx.MUR) : DEFAULT_RATES.MUR,
  GHS: Number(fx?.GHS) > 0 ? Number(fx.GHS) : undefined,
  updated: typeof fx?.updated === "string" ? fx.updated : null,
});

// ---- The chosen currency: one value for the whole app, remembered on this device. ----
const KEY = "eban.currency";
const listeners = new Set<() => void>();
let current: Currency = (() => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "MUR" ? "MUR" : "USD";
  } catch {
    return "USD";
  }
})();
const setCurrent = (c: Currency) => {
  current = c;
  try {
    localStorage.setItem(KEY, c);
  } catch {
    /* private mode: keep it for this visit only */
  }
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// ---- Rates: loaded once per visit. ----
let ratesCache: Rates | null = null;
let ratesPromise: Promise<Rates> | null = null;
const loadRates = () =>
  (ratesPromise ??= (supabase as any)
    .from("platform_settings")
    .select("fx")
    .maybeSingle()
    .then(({ data }: { data: any }) => (ratesCache = parseRates(data?.fx)))
    .catch(() => (ratesCache = DEFAULT_RATES)));
/** After an admin saves new rates. */
export const setRatesCache = (r: Rates) => {
  ratesCache = r;
  ratesPromise = Promise.resolve(r);
  listeners.forEach((l) => l());
};

export function useCurrency() {
  const currency = useSyncExternalStore(subscribe, () => current, () => "USD" as Currency);
  const [rates, setRates] = useState<Rates>(ratesCache ?? DEFAULT_RATES);
  useEffect(() => {
    let alive = true;
    loadRates().then((r) => alive && setRates(r));
    const l = () => ratesCache && setRates(ratesCache);
    listeners.add(l);
    return () => {
      alive = false;
      listeners.delete(l);
    };
  }, []);
  return {
    currency,
    setCurrency: setCurrent,
    rates,
    /** In the chosen currency. */
    fmt: (usd: number | string | null | undefined) => formatMoney(usd, currency, rates),
    /** Always in dollars. */
    usd: (usd: number | string | null | undefined) => formatMoney(usd, "USD", rates),
    isLocal: currency !== "USD",
  };
}
