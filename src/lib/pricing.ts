import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_FEE, ebanFee, type FeeSettings } from "@/lib/fees";

// EBAN's fixed prices (Accra → Mauritius). The same numbers live in platform_settings and the database
// functions traveler_pay_for / handling_fee_for / quote_parcel, so the app and the database always agree.

export type Band = { upto: number; per_kg: number };
export type HandlingBand = { upto: number; fee: number };
/** One row of the price table: at `kg`, the traveler gets `traveler`, EBAN handling is `handling`, the sender pays `total`. */
export type PriceRow = { kg: number; traveler: number; handling: number; total: number };
export type Route = { origin_country: string; origin_city: string; destination_country: string; destination_city: string };
export type HandoverMode = "eban_checked" | "direct";
/** Parcels without an agent: on or off, what the traveler earns on top for checking it themselves, and the heaviest one allowed. */
export type DirectRules = { on: boolean; bonus: number; maxKg: number };

export interface Pricing {
  firstKg: number;
  bands: Band[];
  handling: HandlingBand[];
  /** The editable price table. When set, it decides every price (weights in between are worked out smoothly). */
  table: PriceRow[] | null;
  /** "steps": every weight up to a row's kg pays that row's price. "smooth": in between rows is worked out on a straight line. */
  mode: "steps" | "smooth";
  maxKg: number;
  direct: DirectRules;
  route: Route;
  allowPriceChanges: boolean;
  fee: FeeSettings;
}

export const DEFAULT_PRICING: Pricing = {
  firstKg: 16,
  bands: [
    { upto: 3, per_kg: 11 },
    { upto: 5, per_kg: 9 },
    { upto: 10, per_kg: 8 },
    { upto: 23, per_kg: 6 },
  ],
  handling: [
    { upto: 5, fee: 8 },
    { upto: 8, fee: 10 },
    { upto: 10, fee: 10.5 },
    { upto: 15, fee: 13 },
    { upto: 23, fee: 21 },
  ],
  table: null,
  mode: "smooth",
  maxKg: 23,
  direct: { on: false, bonus: 0, maxKg: 5 },
  route: { origin_country: "Ghana", origin_city: "Accra", destination_country: "Mauritius", destination_city: "Port Louis" },
  allowPriceChanges: false,
  fee: DEFAULT_FEE,
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The table's numbers at any weight: below the first row it's the first row; in between, a straight line. Same as price_point in the database. */
export const pricePoint = (kg: number, p: Pricing): { pay: number; handling: number; total: number } | null => {
  const t = p.table && p.table.length ? [...p.table].sort((a, b) => a.kg - b.kg) : null;
  if (!t || !kg || kg <= 0) return null;
  const at = (r: PriceRow) => ({ pay: r.traveler, handling: r.handling, total: r.total });
  if (p.mode === "steps") return at(t.find((r) => kg <= r.kg) ?? t[t.length - 1]);
  if (kg <= t[0].kg) return at(t[0]);
  for (let i = 1; i < t.length; i++) {
    const a = t[i - 1];
    const b = t[i];
    if (kg <= b.kg) {
      const f = b.kg === a.kg ? 1 : (kg - a.kg) / (b.kg - a.kg);
      return { pay: a.traveler + f * (b.traveler - a.traveler), handling: a.handling + f * (b.handling - a.handling), total: a.total + f * (b.total - a.total) };
    }
  }
  return at(t[t.length - 1]);
};

/** What the traveler gets for a parcel of `kg` (bands add up, like tax bands). */
export const travelerPay = (kg: number, p: Pricing = DEFAULT_PRICING): number => {
  if (!kg || kg <= 0) return 0;
  const pt = pricePoint(kg, p);
  if (pt) return r2(pt.pay);
  let v = p.firstKg;
  let prev = 1;
  for (const b of p.bands) {
    if (kg <= prev) break;
    v += (Math.min(kg, b.upto) - prev) * b.per_kg;
    prev = b.upto;
  }
  return r2(v);
};

/** EBAN's handling for an EBAN-checked parcel: getting it to the traveler. */
export const handlingFee = (kg: number, p: Pricing = DEFAULT_PRICING): number => {
  if (!kg || kg <= 0) return 0;
  const pt = pricePoint(kg, p);
  if (pt) return r2(pt.handling);
  let last = 0;
  for (const b of p.handling) {
    last = b.fee;
    if (kg <= b.upto) return b.fee;
  }
  return last;
};

export interface Quote {
  traveler: number; // what the traveler gets
  fee: number; // EBAN's fee
  handling: number; // EBAN handling (EBAN-checked only)
  total: number; // what the sender pays
}

/** No agent: what the traveler gets when the trip to the drop-off was wasted. Same as wasted_trip_pay in the database. */
export const wastedTripPay = (kg: number | null | undefined) => (Number(kg ?? 0) <= 5 ? 3 : 5);

/** Can a parcel this heavy go without an agent? */
export const directOk = (kg: number, p: Pricing) => p.direct.on && kg > 0 && kg <= p.direct.maxKg;

/** ", up to 5 kg" when no-agent parcels have their own limit; nothing when sender and traveler decide. */
export const directLimit = (p: Pricing) => (p.direct.maxKg < p.maxKg ? `, up to ${p.direct.maxKg} kg` : "");

/** The price for a weight, with an EBAN agent or without. Same as quote_parcel in the database. */
export const quote = (kg: number, mode: HandoverMode, p: Pricing = DEFAULT_PRICING): Quote => {
  const base = baseQuote(kg, mode, p);
  if (mode !== "direct" || !(kg > 0)) return base;
  return { ...base, traveler: r2(base.traveler + p.direct.bonus), total: r2(base.total + p.direct.bonus) };
};

const baseQuote = (kg: number, mode: HandoverMode, p: Pricing): Quote => {
  const pt = pricePoint(kg, p);
  if (pt) {
    const traveler = r2(pt.pay);
    const handling = mode === "eban_checked" ? r2(pt.handling) : 0;
    const total = mode === "eban_checked" ? Math.round(pt.total) : Math.round(pt.total - pt.handling);
    const fee = Math.max(r2(total - traveler - handling), 0);
    return { traveler, fee, handling, total: r2(traveler + fee + handling) };
  }
  const traveler = travelerPay(kg, p);
  const handling = mode === "eban_checked" ? handlingFee(kg, p) : 0;
  const fee = ebanFee(traveler, p.fee, handling);
  return { traveler, fee, handling, total: r2(traveler + fee + handling) };
};

/** A parcel's price from its saved numbers (the price the traveler gets is fixed when it's created). */
export const quoteFromSaved = (
  price: number | null | undefined,
  handling: number | null | undefined,
  fee: FeeSettings,
): Quote | null => {
  if (price == null) return null;
  const traveler = Number(price);
  const h = Number(handling ?? 0);
  const f = ebanFee(traveler, fee, h);
  return { traveler, fee: f, handling: h, total: r2(traveler + f + h) };
};

export const routeLabel = (r: Route) => `${r.origin_city} → ${r.destination_country}`;

export function usePricing(): Pricing {
  const [p, setP] = useState<Pricing>(DEFAULT_PRICING);
  useEffect(() => {
    let alive = true;
    (supabase as any)
      .from("platform_settings")
      .select("fee_percent, fee_minimum, pricing, route, allow_price_changes, fx")
      .maybeSingle()
      .then(({ data }: { data: any }) => {
        if (!alive || !data) return;
        const pr = data.pricing ?? {};
        setP({
          firstKg: Number(pr.traveler?.first_kg ?? DEFAULT_PRICING.firstKg),
          bands: (pr.traveler?.bands as Band[]) ?? DEFAULT_PRICING.bands,
          handling: (pr.handling as HandlingBand[]) ?? DEFAULT_PRICING.handling,
          mode: pr.mode === "steps" ? "steps" : "smooth",
          table: Array.isArray(pr.table) && pr.table.length ? (pr.table as any[]).map((r) => ({ kg: Number(r.kg), traveler: Number(r.traveler), handling: Number(r.handling), total: Number(r.total) })) : null,
          maxKg: Number(pr.max_kg ?? DEFAULT_PRICING.maxKg),
          direct: { on: pr.direct?.on === true, bonus: Math.max(0, Number(pr.direct?.bonus ?? 0)), maxKg: Number(pr.direct?.max_kg ?? 5) },
          route: (data.route as Route) ?? DEFAULT_PRICING.route,
          allowPriceChanges: Boolean(data.allow_price_changes ?? false),
          fee: { percent: Number(data.fee_percent ?? DEFAULT_FEE.percent), minimum: Number(data.fee_minimum ?? DEFAULT_FEE.minimum) },
        });
      });
    return () => {
      alive = false;
    };
  }, []);
  return p;
}

/** Turns settings back into the jsonb the database stores. */
export const pricingJson = (p: Pricing) => ({
  traveler: { first_kg: p.firstKg, bands: p.bands },
  handling: p.handling,
  ...(p.table ? { table: [...p.table].sort((a, b) => a.kg - b.kg) } : {}),
  mode: p.mode,
  max_kg: p.maxKg,
  direct: { on: p.direct.on, bonus: p.direct.bonus, max_kg: p.direct.maxKg },
});
