import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminNav, ADMIN_SIDEBAR_OFFSET_CLASS } from "@/components/AdminNav";
import { errMsg, money } from "@/lib/marketplace";
import { DEFAULT_PRICING, pricingJson, quote, usePricing, type Pricing } from "@/lib/pricing";
import { setRatesCache, useCurrency } from "@/lib/currency";

const PREVIEW = [1, 2, 3, 5, 8, 10, 15, 23];

const input =
  "w-full min-h-11 bg-background border border-border rounded-xl px-3 font-body text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring";
const label = "font-body text-[13px] font-semibold text-foreground mb-1.5 block";
const num = (v: string) => (v === "" ? NaN : Number(v));

/** EBAN's prices: what travelers get by weight, EBAN's fee, handling for EBAN-checked parcels, and the route. */
const AdminFees = () => {
  const loaded = usePricing();
  const [p, setP] = useState<Pricing>(DEFAULT_PRICING);
  const [saving, setSaving] = useState(false);
  useEffect(() => setP(loaded), [loaded]);
  const { rates } = useCurrency();
  const [mur, setMur] = useState("");
  const [fxDate, setFxDate] = useState("");
  useEffect(() => {
    setMur(String(rates.MUR));
    setFxDate(rates.updated ?? new Date().toISOString().slice(0, 10));
  }, [rates]);

  const set = (patch: Partial<Pricing>) => setP((x) => ({ ...x, ...patch }));
  const valid =
    p.fee.percent >= 0 && p.fee.percent <= 50 && p.fee.minimum >= 0 && p.firstKg >= 0 && p.maxKg > 0 &&
    p.bands.every((b) => b.upto > 1 && b.per_kg >= 0) && p.handling.every((h) => h.upto > 0 && h.fee >= 0) &&
    [p.route.origin_city, p.route.origin_country, p.route.destination_country].every((x) => x.trim().length > 1) &&
    Number(mur) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(fxDate);

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    const sorted: Pricing = { ...p, bands: [...p.bands].sort((a, b) => a.upto - b.upto), handling: [...p.handling].sort((a, b) => a.upto - b.upto) };
    const { error } = await (supabase as any)
      .from("platform_settings")
      .update({
        fee_percent: sorted.fee.percent,
        fee_minimum: sorted.fee.minimum,
        pricing: pricingJson(sorted),
        route: sorted.route,
        allow_price_changes: sorted.allowPriceChanges,
        fx: { MUR: Number(mur), updated: fxDate },
        updated_at: new Date().toISOString(),
      })
      .eq("id", true);
    setSaving(false);
    if (error) return toast({ title: "Couldn't save", description: errMsg(error), variant: "destructive" });
    setP(sorted);
    setRatesCache({ MUR: Number(mur), updated: fxDate });
    toast({ title: "Prices saved", description: "New and unpaid parcels use them now. Paid parcels keep their price." });
  };

  return (
    <div className="min-h-screen bg-background">
      <AdminNav />
      <div className={ADMIN_SIDEBAR_OFFSET_CLASS}>
        <div className="container mx-auto px-4 sm:px-6 py-10 max-w-3xl space-y-6">
          <div>
            <h1 className="font-display text-3xl md:text-[38px] leading-tight text-ink">Prices</h1>
            <p className="font-body text-sm text-muted-foreground mt-1">One price per weight. Senders see the total; travelers see what they get.</p>
          </div>

          {/* Preview first: the numbers people actually see. */}
          <div className="rounded-2xl bg-ink text-paper overflow-hidden">
            <p className="px-5 pt-4 font-body text-[12px] font-bold tracking-[0.14em] text-brass">WHAT PEOPLE SEE</p>
            <div className="overflow-x-auto">
              <table className="w-full font-body text-sm mt-2">
                <thead className="text-paper/60 text-left">
                  <tr>
                    <th className="px-5 py-2 font-medium">Weight</th>
                    <th className="px-3 py-2 font-medium">Traveler</th>
                    <th className="px-3 py-2 font-medium">Fee</th>
                    <th className="px-3 py-2 font-medium">Handling</th>
                    <th className="px-3 py-2 font-medium text-brass">Sender pays</th>
                    <th className="px-5 py-2 font-medium">Direct</th>
                  </tr>
                </thead>
                <tbody>
                  {PREVIEW.filter((kg) => kg <= p.maxKg).map((kg) => {
                    const q = quote(kg, "eban_checked", p);
                    return (
                      <tr key={kg} className="border-t border-white/10">
                        <td className="px-5 py-2.5 font-semibold">{kg} kg</td>
                        <td className="px-3 py-2.5">{money(q.traveler)}</td>
                        <td className="px-3 py-2.5">{money(q.fee)}</td>
                        <td className="px-3 py-2.5">{money(q.handling)}</td>
                        <td className="px-3 py-2.5 font-display text-lg text-brass">{money(q.total)}</td>
                        <td className="px-5 py-2.5 text-paper/70">{money(quote(kg, "direct", p).total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <section className="bg-card border border-border rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-xl text-ink">What the traveler gets</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pf-first" className={label}>First kg (USD)</label>
                <input id="pf-first" type="number" min="0" step="0.5" className={input} value={p.firstKg} onChange={(e) => set({ firstKg: num(e.target.value) })} />
              </div>
              <div>
                <label htmlFor="pf-max" className={label}>Heaviest parcel (kg)</label>
                <input id="pf-max" type="number" min="1" step="1" className={input} value={p.maxKg} onChange={(e) => set({ maxKg: num(e.target.value) })} />
              </div>
            </div>
            <p className="font-body text-[13px] text-muted-foreground">Then each extra kg, up to:</p>
            {p.bands.map((b, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-3 items-end">
                <div>
                  <label htmlFor={`pf-bu${i}`} className={label}>Up to (kg)</label>
                  <input id={`pf-bu${i}`} type="number" min="1" step="0.5" className={input} value={b.upto} onChange={(e) => set({ bands: p.bands.map((x, j) => (j === i ? { ...x, upto: num(e.target.value) } : x)) })} />
                </div>
                <div>
                  <label htmlFor={`pf-bp${i}`} className={label}>USD per kg</label>
                  <input id={`pf-bp${i}`} type="number" min="0" step="0.5" className={input} value={b.per_kg} onChange={(e) => set({ bands: p.bands.map((x, j) => (j === i ? { ...x, per_kg: num(e.target.value) } : x)) })} />
                </div>
                <button type="button" aria-label={`Remove band up to ${b.upto} kg`} onClick={() => set({ bands: p.bands.filter((_, j) => j !== i) })} className="min-h-11 w-11 rounded-xl border border-border flex items-center justify-center text-muted-foreground hover:text-destructive">
                  <Trash2 className="w-4 h-4" aria-hidden />
                </button>
              </div>
            ))}
            <button type="button" onClick={() => set({ bands: [...p.bands, { upto: (p.bands[p.bands.length - 1]?.upto ?? 1) + 5, per_kg: 5 }] })} className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-xl border border-border font-body text-sm font-semibold">
              <Plus className="w-4 h-4" aria-hidden /> Add a band
            </button>
          </section>

          <section className="bg-card border border-border rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-xl text-ink">EBAN's fee</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pf-pct" className={label}>% of the traveler's pay</label>
                <input id="pf-pct" type="number" min="0" max="50" step="0.5" className={input} value={p.fee.percent} onChange={(e) => set({ fee: { ...p.fee, percent: num(e.target.value) } })} />
              </div>
              <div>
                <label htmlFor="pf-min" className={label}>At least (USD)</label>
                <input id="pf-min" type="number" min="0" step="0.5" className={input} value={p.fee.minimum} onChange={(e) => set({ fee: { ...p.fee, minimum: num(e.target.value) } })} />
              </div>
            </div>
          </section>

          <section className="bg-card border border-border rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-xl text-ink">Handling (EBAN-checked)</h2>
            <p className="font-body text-[13px] text-muted-foreground -mt-2">Covers getting the parcel to the traveler.</p>
            {p.handling.map((h, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-3 items-end">
                <div>
                  <label htmlFor={`pf-hu${i}`} className={label}>Up to (kg)</label>
                  <input id={`pf-hu${i}`} type="number" min="0.5" step="0.5" className={input} value={h.upto} onChange={(e) => set({ handling: p.handling.map((x, j) => (j === i ? { ...x, upto: num(e.target.value) } : x)) })} />
                </div>
                <div>
                  <label htmlFor={`pf-hf${i}`} className={label}>Handling (USD)</label>
                  <input id={`pf-hf${i}`} type="number" min="0" step="0.5" className={input} value={h.fee} onChange={(e) => set({ handling: p.handling.map((x, j) => (j === i ? { ...x, fee: num(e.target.value) } : x)) })} />
                </div>
                <button type="button" aria-label={`Remove handling up to ${h.upto} kg`} onClick={() => set({ handling: p.handling.filter((_, j) => j !== i) })} className="min-h-11 w-11 rounded-xl border border-border flex items-center justify-center text-muted-foreground hover:text-destructive">
                  <Trash2 className="w-4 h-4" aria-hidden />
                </button>
              </div>
            ))}
            <button type="button" onClick={() => set({ handling: [...p.handling, { upto: (p.handling[p.handling.length - 1]?.upto ?? 0) + 5, fee: 10 }] })} className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-xl border border-border font-body text-sm font-semibold">
              <Plus className="w-4 h-4" aria-hidden /> Add a step
            </button>
          </section>

          <section className="bg-card border border-border rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-xl text-ink">Route</h2>
            <div className="grid grid-cols-2 gap-3">
              {([
                ["origin_city", "From (city)"],
                ["origin_country", "From (country)"],
                ["destination_city", "To (city)"],
                ["destination_country", "To (country)"],
              ] as const).map(([k, l]) => (
                <div key={k}>
                  <label htmlFor={`pf-${k}`} className={label}>{l}</label>
                  <input id={`pf-${k}`} className={input} value={p.route[k]} onChange={(e) => set({ route: { ...p.route, [k]: e.target.value } })} />
                </div>
              ))}
            </div>
            <label className="flex items-start gap-3 font-body text-sm cursor-pointer min-h-11">
              <input type="checkbox" className="mt-1 w-5 h-5" checked={p.allowPriceChanges} onChange={(e) => set({ allowPriceChanges: e.target.checked })} />
              <span>
                <span className="font-semibold text-foreground block">Let travelers change the price</span>
                <span className="text-muted-foreground">Off: everyone pays the table above.</span>
              </span>
            </label>
          </section>

          <section className="bg-card border border-border rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-xl text-ink">Rupees</h2>
            <p className="font-body text-[13px] text-muted-foreground -mt-2">People can see prices in Rs. EBAN still charges in US dollars.</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pf-mur" className={label}>Rs for $1</label>
                <input id="pf-mur" type="number" min="1" step="0.1" className={input} value={mur} onChange={(e) => setMur(e.target.value)} />
              </div>
              <div>
                <label htmlFor="pf-fxdate" className={label}>Rates updated</label>
                <input id="pf-fxdate" type="date" className={input} value={fxDate} onChange={(e) => setFxDate(e.target.value)} />
              </div>
            </div>
            {Number(mur) > 0 && <p className="font-body text-[13px] text-muted-foreground">$72 shows as Rs {Math.round(72 * Number(mur)).toLocaleString("en-US")}.</p>}
          </section>

          {!valid && <p role="alert" className="font-body text-sm text-destructive">Check the numbers: bands need a weight over 1 kg, and the route needs all three places, and the rupee rate needs a number and a date.</p>}
          <button onClick={save} disabled={!valid || saving} className="w-full sm:w-auto min-h-[52px] bg-gradient-gold text-accent-foreground font-body text-base font-bold px-8 rounded-2xl hover:opacity-90 disabled:opacity-50">
            {saving ? "Saving..." : "Save prices"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AdminFees;
