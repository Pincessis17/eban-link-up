import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_FEE, calcServiceFee, type FeeSettings } from "@/lib/fees";

// EBAN's fixed prices (Accra → Mauritius). The same numbers live in platform_settings and the database
// functions traveler_pay_for / handling_fee_for / quote_parcel, so the app and the database always agree.

export type Band = { upto: number; per_kg: number };
export type HandlingBand = { upto: number; fee: number };
export type Route = { origin_country: string; origin_city: string; destination_country: string; destination_city: string };
export type HandoverMode = "eban_checked" | "direct";

export interface Pricing {
  firstKg: number;
  bands: Band[];
  handling: HandlingBand[];
  maxKg: number;
  route: Route;
  allowPriceChanges: boolean;
  fee: FeeSettings;
}

export const DEFAULT_PRICING: Pricing = {
  firstKg: 15,
  bands: [
    { upto: 3, per_kg: 10 },
    { upto: 5, per_kg: 8 },
    { upto: 10, per_kg: 7 },
    { upto: 23, per_kg: 5 },
  ],
  handling: [
    { upto: 5, fee: 7 },
    { upto: 8, fee: 9 },
    { upto: 10, fee: 9.5 },
    { upto: 15, fee: 12 },
    { upto: 23, fee: 20 },
  ],
  maxKg: 23,
  route: { origin_country: "Ghana", origin_city: "Accra", destination_country: "Mauritius", destination_city: "Port Louis" },
  allowPriceChanges: false,
  fee: DEFAULT_FEE,
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** What the traveler gets for a parcel of `kg` (bands add up, like tax bands). */
export const travelerPay = (kg: number, p: Pricing = DEFAULT_PRICING): number => {
  if (!kg || kg <= 0) return 0;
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

export const quote = (kg: number, mode: HandoverMode, p: Pricing = DEFAULT_PRICING): Quote => {
  const traveler = travelerPay(kg, p);
  const fee = calcServiceFee(traveler, p.fee);
  const handling = mode === "eban_checked" ? handlingFee(kg, p) : 0;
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
  const f = calcServiceFee(traveler, fee);
  const h = Number(handling ?? 0);
  return { traveler, fee: f, handling: h, total: r2(traveler + f + h) };
};

export const routeLabel = (r: Route) => `${r.origin_city} → ${r.destination_country}`;

export function usePricing(): Pricing {
  const [p, setP] = useState<Pricing>(DEFAULT_PRICING);
  useEffect(() => {
    let alive = true;
    (supabase as any)
      .from("platform_settings")
      .select("*")
      .maybeSingle()
      .then(({ data }: { data: any }) => {
        if (!alive || !data) return;
        const pr = data.pricing ?? {};
        setP({
          firstKg: Number(pr.traveler?.first_kg ?? DEFAULT_PRICING.firstKg),
          bands: (pr.traveler?.bands as Band[]) ?? DEFAULT_PRICING.bands,
          handling: (pr.handling as HandlingBand[]) ?? DEFAULT_PRICING.handling,
          maxKg: Number(pr.max_kg ?? DEFAULT_PRICING.maxKg),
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
  max_kg: p.maxKg,
});
