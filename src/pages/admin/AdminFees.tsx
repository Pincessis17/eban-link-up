// AD7 · Prices: one editable table. Each row is a weight; type what the traveler gets, the handling and what the
// sender pays. EBAN's part is what's left. Weights in between rows are worked out smoothly (same in the database).
import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminPage, adminCard, adminLabel } from "@/components/AdminPage";
import { errMsg, money } from "@/lib/marketplace";
import { DEFAULT_PRICING, pricingJson, quote, usePricing, type Pricing, type PriceRow } from "@/lib/pricing";
import { setRatesCache, useCurrency } from "@/lib/currency";

const field = "w-full min-h-11 rounded-xl border border-line bg-white px-3 font-body text-[15px] text-ink focus:border-ink focus:outline-none";
const cell = "w-full min-w-[84px] h-11 rounded-lg border border-white/15 bg-white/5 px-2.5 font-body text-[15px] text-paper focus:border-brass focus:bg-white/10 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none";
const num = (v: string) => (v === "" ? NaN : Number(v));
const ok = (n: number) => Number.isFinite(n) && n >= 0;
const START: PriceRow[] = [1, 2, 3, 5, 8, 10, 15, 23].map((kg) => {
  const q = quote(kg, "eban_checked", DEFAULT_PRICING);
  return { kg, traveler: q.traveler, handling: q.handling, total: q.total };
});

const AdminFees = () => {
  const loaded = usePricing();
  const [p, setP] = useState<Pricing>(DEFAULT_PRICING);
  const [rows, setRows] = useState<PriceRow[]>(START);
  const [saving, setSaving] = useState(false);
  const [tryKg, setTryKg] = useState("4");
  useEffect(() => {
    setP(loaded);
    setRows(loaded.table ?? [1, 2, 3, 5, 8, 10, 15, 23].filter((k) => k <= loaded.maxKg).map((kg) => {
      const q = quote(kg, "eban_checked", loaded);
      return { kg, traveler: q.traveler, handling: q.handling, total: q.total };
    }));
  }, [loaded]);
  const { rates } = useCurrency();
  const [mur, setMur] = useState("");
  const [ghs, setGhs] = useState("");
  const [conv, setConv] = useState<{ cur: "USD" | "MUR" | "GHS"; v: string }>({ cur: "USD", v: "28" });
  const [fxDate, setFxDate] = useState("");
  useEffect(() => {
    setMur(String(rates.MUR));
    setGhs(rates.GHS ? String(rates.GHS) : "");
    setFxDate(rates.updated ?? new Date().toISOString().slice(0, 10));
  }, [rates]);

  const set = (patch: Partial<Pricing>) => setP((x) => ({ ...x, ...patch }));
  const setRow = (i: number, patch: Partial<PriceRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const rowProblem = (r: PriceRow) =>
    !(Number.isFinite(r.kg) && r.kg > 0) ? "Weight must be more than 0"
    : ![r.traveler, r.handling, r.total].every(ok) ? "Fill in every price"
    : r.total < r.traveler + r.handling ? "Sender pays is less than traveler + handling"
    : null;
  const dupKg = new Set(rows.map((r) => r.kg)).size !== rows.length;
  const tableOk = rows.length > 0 && rows.every((r) => !rowProblem(r)) && !dupKg;
  const valid =
    tableOk && p.maxKg > 0 && p.fee.percent >= 0 && p.fee.percent <= 50 && p.fee.minimum >= 0 &&
    ok(p.direct.bonus) && p.direct.maxKg > 0 && p.direct.maxKg <= p.maxKg &&
    [p.route.origin_city, p.route.origin_country, p.route.destination_country].every((x) => x.trim().length > 1) &&
    Number(mur) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(fxDate);

  const murRate = Number(mur) > 0 ? Number(mur) : 0;
  const ghsRate = Number(ghs) > 0 ? Number(ghs) : 0;
  const inLocal = (usd: number) =>
    !Number.isFinite(usd) ? "" : [murRate ? `Rs ${Math.round(usd * murRate).toLocaleString("en-US")}` : null, ghsRate ? `GH₵ ${Math.round(usd * ghsRate).toLocaleString("en-US")}` : null].filter(Boolean).join(" · ");
  const convUsd = (() => {
    const n = Number(conv.v.replace(",", "."));
    if (!(n > 0)) return null;
    if (conv.cur === "USD") return n;
    if (conv.cur === "MUR") return murRate ? n / murRate : null;
    return ghsRate ? n / ghsRate : null;
  })();
  const draft: Pricing = useMemo(() => ({ ...p, table: tableOk ? rows : p.table }), [p, rows, tableOk]);
  const tk = Number(tryKg.replace(",", "."));
  const tq = tk > 0 && tk <= p.maxKg ? quote(tk, "eban_checked", draft) : null;
  const td = tq && draft.direct.on && tk <= draft.direct.maxKg ? quote(tk, "direct", draft) : null;
  const biggest = Math.max(0, ...rows.map((r) => r.kg || 0));

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    const sorted: Pricing = { ...p, table: [...rows].sort((a, b) => a.kg - b.kg) };
    const { error } = await (supabase as any)
      .from("platform_settings")
      .update({
        fee_percent: sorted.fee.percent,
        fee_minimum: sorted.fee.minimum,
        pricing: pricingJson(sorted),
        route: sorted.route,
        allow_price_changes: sorted.allowPriceChanges,
        fx: { MUR: Number(mur), ...(Number(ghs) > 0 ? { GHS: Number(ghs) } : {}), updated: fxDate },
        updated_at: new Date().toISOString(),
      })
      .eq("id", true);
    setSaving(false);
    if (error) return toast({ title: "Couldn't save", description: errMsg(error), variant: "destructive" });
    setP(sorted);
    setRows(sorted.table!);
    setRatesCache({ MUR: Number(mur), GHS: Number(ghs) > 0 ? Number(ghs) : undefined, updated: fxDate });
    toast({ title: "Prices saved", description: "New and unpaid parcels use them now. Paid parcels keep their price." });
  };

  const saveBtn = (
    <button onClick={save} disabled={!valid || saving} className="min-h-[52px] rounded-2xl bg-brass px-8 font-body text-[16px] font-extrabold text-ink shadow-[0_10px_24px_-14px_rgba(212,160,23,.9)] hover:brightness-105 disabled:opacity-50">
      {saving ? "Saving…" : "Save prices"}
    </button>
  );

  return (
    <AdminPage title="Prices" sub="One price per weight. Senders see what they pay; travelers see what they get." action={saveBtn}>
      <div className="space-y-6">
        {/* Quick converter: $ / Rs / GH₵, using the rates below */}
        <section className={`${adminCard} flex flex-wrap items-center gap-x-5 gap-y-3 p-4 md:p-5`} aria-label="Currency converter">
          <p className={adminLabel}>Converter</p>
          <div className="flex items-center gap-2">
            <input aria-label="Amount to convert" inputMode="decimal" value={conv.v} onChange={(e) => setConv((c) => ({ ...c, v: e.target.value.replace(/[^0-9.,]/g, "").slice(0, 9) }))} className="h-11 w-28 rounded-xl border-2 border-line bg-white px-3 font-display text-[20px] text-ink focus:border-ink focus:outline-none" />
            <div role="radiogroup" aria-label="Currency" className="flex rounded-xl bg-paper p-1 font-body text-[13px] font-bold">
              {([["USD", "$"], ["MUR", "Rs"], ["GHS", "GH₵"]] as const).map(([c, l]) => (
                <button key={c} type="button" role="radio" aria-checked={conv.cur === c} onClick={() => setConv((x) => ({ ...x, cur: c }))} className={`min-h-9 rounded-lg px-3 ${conv.cur === c ? "bg-ink text-paper" : "text-slate hover:text-ink"}`}>{l}</button>
              ))}
            </div>
          </div>
          <p className="font-body text-[15px] text-ink">
            {convUsd == null ? (
              <span className="text-slate">{conv.cur === "GHS" && !ghsRate ? "Add the GH₵ rate below first." : "Type an amount."}</span>
            ) : (
              <>
                {conv.cur !== "USD" && <><b className="font-display text-[20px]">${convUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}</b><span className="mx-2 text-slate">·</span></>}
                {conv.cur !== "MUR" && murRate > 0 && <><b className="font-display text-[20px]">Rs {Math.round(convUsd * murRate).toLocaleString("en-US")}</b>{conv.cur !== "GHS" && ghsRate > 0 && <span className="mx-2 text-slate">·</span>}</>}
                {conv.cur !== "GHS" && ghsRate > 0 && <b className="font-display text-[20px]">GH₵ {Math.round(convUsd * ghsRate).toLocaleString("en-US")}</b>}
                {conv.cur === "GHS" && murRate > 0 && <b className="font-display text-[20px]">Rs {Math.round(convUsd * murRate).toLocaleString("en-US")}</b>}
              </>
            )}
          </p>
          <p className="w-full font-body text-[12px] text-slate">Rates: $1 = Rs {murRate || "–"}{ghsRate ? ` · $1 = GH₵ ${ghsRate}` : " · GH₵ rate not set"}. Change them in Route and rupees below.</p>
        </section>

        {/* The table people see, editable */}
        <section className="overflow-hidden rounded-3xl bg-ink text-paper shadow-[0_30px_60px_-40px_rgba(12,17,25,.8)]">
          <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5 md:px-6">
            <div>
              <p className="font-body text-[12px] font-extrabold tracking-[0.14em] text-brass">WHAT PEOPLE SEE · TAP A PRICE TO CHANGE IT</p>
              <p className="mt-1 font-body text-[13px] text-paper/60">EBAN keeps what's left after the traveler and handling.</p>
            </div>
            <div role="radiogroup" aria-label="Weights between rows" className="flex rounded-xl bg-white/5 p-1 font-body text-[13px] font-bold">
              {([["steps", "Price bands"], ["smooth", "Smooth"]] as const).map(([m, l]) => (
                <button key={m} type="button" role="radio" aria-checked={p.mode === m} onClick={() => set({ mode: m })} className={`min-h-10 rounded-lg px-3 ${p.mode === m ? "bg-brass text-ink" : "text-paper/70 hover:text-paper"}`}>{l}</button>
              ))}
            </div>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] font-body text-[14px]">
              <thead className="text-left text-paper/60">
                <tr>
                  <th className="px-5 py-2 font-medium md:px-6">{p.mode === "steps" ? "Up to (kg)" : "Weight (kg)"}</th>
                  <th className="px-2 py-2 font-medium">Traveler gets</th>
                  <th className="px-2 py-2 font-medium">Handling</th>
                  <th className="px-2 py-2 font-medium text-brass">Sender pays</th>
                  <th className="px-2 py-2 font-medium">EBAN keeps</th>
                  <th className="w-12 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const keeps = Math.round((r.total - r.traveler - r.handling) * 100) / 100;
                  const prob = rowProblem(r) || (dupKg && rows.filter((x) => x.kg === r.kg).length > 1 ? "Two rows have this weight" : null);
                  return (
                    <tr key={i} className="border-t border-white/10 align-top">
                      <td className="px-5 py-2 md:px-6">
                        {p.mode === "steps" && Number.isFinite(r.kg) && (() => {
                          const sorted = [...rows].filter((x) => Number.isFinite(x.kg)).sort((a, b) => a.kg - b.kg);
                          const k = sorted.findIndex((x) => x === r);
                          const from = k <= 0 ? 0 : sorted[k - 1].kg;
                          return <p className="mb-1 text-[11px] font-bold text-brass">{k <= 0 ? `Up to ${r.kg} kg` : `Over ${from} to ${r.kg} kg`}</p>;
                        })()}
                        <input aria-label={`Row ${i + 1} weight in kg`} type="number" min="0.5" step="0.5" inputMode="decimal" className={`${cell} font-bold`} value={Number.isNaN(r.kg) ? "" : r.kg} onChange={(e) => setRow(i, { kg: num(e.target.value) })} />
                      </td>
                      {(["traveler", "handling"] as const).map((k) => (
                        <td key={k} className="px-2 py-2">
                          <div className="relative">
                            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-paper/50">$</span>
                            <input aria-label={`${r.kg} kg ${k === "traveler" ? "traveler gets" : "handling"}`} type="number" min="0" step="0.5" inputMode="decimal" className={`${cell} pl-6`} value={Number.isNaN(r[k]) ? "" : r[k]} onChange={(e) => setRow(i, { [k]: num(e.target.value) })} />
                          </div>
                          {k === "traveler" && inLocal(r.traveler) && <p className="mt-1 whitespace-nowrap text-[11px] text-paper/55">{inLocal(r.traveler)}</p>}
                        </td>
                      ))}
                      <td className="px-2 py-2">
                        <div className="relative">
                          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-brass/70">$</span>
                          <input aria-label={`${r.kg} kg sender pays`} type="number" min="0" step="1" inputMode="decimal" className={`${cell} pl-6 border-brass/40 font-display text-[18px] text-brass`} value={Number.isNaN(r.total) ? "" : r.total} onChange={(e) => setRow(i, { total: num(e.target.value) })} />
                        </div>
                        {inLocal(r.total) && <p className="mt-1 whitespace-nowrap text-[11px] text-paper/55">{inLocal(r.total)}</p>}
                      </td>
                      <td className="px-2 py-2">
                        <p className={`flex h-11 items-center ${prob ? "text-[#FF9C8F]" : "text-paper/80"}`}>{Number.isFinite(keeps) ? money(keeps) : "–"}</p>
                        {prob && <p className="-mt-1 max-w-[160px] text-[12px] leading-tight text-[#FF9C8F]">{prob}</p>}
                      </td>
                      <td className="px-3 py-2">
                        <button type="button" aria-label={`Remove the ${r.kg} kg row`} disabled={rows.length <= 1} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="flex h-11 w-11 items-center justify-center rounded-lg text-paper/50 hover:bg-white/10 hover:text-[#FF9C8F] disabled:opacity-30">
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-4 md:px-6">
            <button
              type="button"
              onClick={() => {
                const last = [...rows].sort((a, b) => a.kg - b.kg).pop();
                setRows((x) => [...x, last ? { kg: last.kg + 1, traveler: last.traveler, handling: last.handling, total: last.total } : { kg: 1, traveler: 16, handling: 8, total: 27 }]);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 px-4 font-body text-[14px] font-bold text-paper hover:border-brass hover:text-brass"
            >
              <Plus className="h-4 w-4" aria-hidden /> Add a weight
            </button>
            <div className="flex flex-wrap items-center gap-3 font-body text-[14px]">
              <label htmlFor="pf-try" className="whitespace-nowrap text-paper/70">Try a weight</label>
              <input id="pf-try" inputMode="decimal" value={tryKg} onChange={(e) => setTryKg(e.target.value.replace(/[^0-9.,]/g, "").slice(0, 5))} className="h-11 w-20 rounded-lg border border-white/15 bg-white/5 px-2 text-center font-body text-[15px] text-paper focus:border-brass focus:outline-none" />
              <span className="whitespace-nowrap text-paper/70">kg →</span>
              {tq ? (
                <span className="text-paper">
                  sender pays <b className="font-display text-[18px] text-brass">{money(tq.total)}</b> · traveler gets <b>{money(tq.traveler)}</b>
                  {td && <span className="block text-paper/70">No agent: sender pays <b className="text-brass">{money(td.total)}</b> · traveler gets <b>{money(td.traveler)}</b></span>}
                </span>
              ) : (
                <span className="text-paper/60">up to {p.maxKg} kg</span>
              )}
            </div>
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className={`${adminCard} space-y-4 p-5`}>
            <h2 className="font-display text-[22px] text-ink">Parcels</h2>
            <div>
              <label htmlFor="pf-max" className={`${adminLabel} mb-1.5 block`}>Heaviest parcel (kg)</label>
              <input id="pf-max" type="number" min="1" step="1" className={field} value={Number.isNaN(p.maxKg) ? "" : p.maxKg} onChange={(e) => set({ maxKg: num(e.target.value) })} />
              {biggest > 0 && biggest < p.maxKg && <p className="mt-1.5 font-body text-[13px] text-brass-deep">Parcels over {biggest} kg pay the {biggest} kg price. Add a {p.maxKg} kg row to price them.</p>}
            </div>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 font-body text-[14px]">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-[#0C1119]" checked={p.direct.on} onChange={(e) => set({ direct: { ...p.direct, on: e.target.checked } })} />
              <span>
                <span className="block font-bold text-ink">Allow parcels with no agent</span>
                <span className="text-slate">The sender meets the traveler. They pay no handling, and the traveler gets extra for checking it.</span>
              </span>
            </label>
            {p.direct.on && (
              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-paper p-3">
                <div>
                  <label htmlFor="pf-dkg" className={`${adminLabel} mb-1.5 block`}>No agent: up to (kg)</label>
                  <input id="pf-dkg" type="number" min="1" step="1" className={field} value={Number.isNaN(p.direct.maxKg) ? "" : p.direct.maxKg} onChange={(e) => set({ direct: { ...p.direct, maxKg: num(e.target.value) } })} />
                </div>
                <div>
                  <label htmlFor="pf-dbonus" className={`${adminLabel} mb-1.5 block`}>Traveler's extra (USD)</label>
                  <input id="pf-dbonus" type="number" min="0" step="0.5" className={field} value={Number.isNaN(p.direct.bonus) ? "" : p.direct.bonus} onChange={(e) => set({ direct: { ...p.direct, bonus: num(e.target.value) } })} />
                </div>
              </div>
            )}
            <label className="flex min-h-11 cursor-pointer items-start gap-3 font-body text-[14px]">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-[#0C1119]" checked={p.allowPriceChanges} onChange={(e) => set({ allowPriceChanges: e.target.checked })} />
              <span>
                <span className="block font-bold text-ink">Let travelers change the price</span>
                <span className="text-slate">Off: everyone pays the table above.</span>
              </span>
            </label>
            {p.allowPriceChanges && (
              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-paper p-3">
                <p className="col-span-2 font-body text-[13px] text-slate">EBAN's fee when a traveler sets their own price:</p>
                <div>
                  <label htmlFor="pf-pct" className={`${adminLabel} mb-1.5 block`}>% of their price</label>
                  <input id="pf-pct" type="number" min="0" max="50" step="0.5" className={field} value={p.fee.percent} onChange={(e) => set({ fee: { ...p.fee, percent: num(e.target.value) } })} />
                </div>
                <div>
                  <label htmlFor="pf-min" className={`${adminLabel} mb-1.5 block`}>At least (USD)</label>
                  <input id="pf-min" type="number" min="0" step="0.5" className={field} value={p.fee.minimum} onChange={(e) => set({ fee: { ...p.fee, minimum: num(e.target.value) } })} />
                </div>
              </div>
            )}
          </section>

          <section className={`${adminCard} space-y-4 p-5`}>
            <h2 className="font-display text-[22px] text-ink">Route and rupees</h2>
            <div className="grid grid-cols-2 gap-3">
              {([
                ["origin_city", "From (city)"],
                ["origin_country", "From (country)"],
                ["destination_city", "To (city)"],
                ["destination_country", "To (country)"],
              ] as const).map(([k, l]) => (
                <div key={k}>
                  <label htmlFor={`pf-${k}`} className={`${adminLabel} mb-1.5 block`}>{l}</label>
                  <input id={`pf-${k}`} className={field} value={p.route[k]} onChange={(e) => set({ route: { ...p.route, [k]: e.target.value } })} />
                </div>
              ))}
              <div>
                <label htmlFor="pf-mur" className={`${adminLabel} mb-1.5 block`}>Rs for $1</label>
                <input id="pf-mur" type="number" min="1" step="0.1" className={field} value={mur} onChange={(e) => setMur(e.target.value)} />
              </div>
              <div>
                <label htmlFor="pf-ghs" className={`${adminLabel} mb-1.5 block`}>GH₵ for $1</label>
                <input id="pf-ghs" type="number" min="0" step="0.01" placeholder="e.g. 15.5" className={field} value={ghs} onChange={(e) => setGhs(e.target.value)} />
              </div>
              <div>
                <label htmlFor="pf-fxdate" className={`${adminLabel} mb-1.5 block`}>Rates updated</label>
                <input id="pf-fxdate" type="date" className={field} value={fxDate} onChange={(e) => setFxDate(e.target.value)} />
              </div>
            </div>
            <p className="font-body text-[13px] text-slate">Prices are set in US dollars and senders pay in rupees at this rate, so check it often.{Number(mur) > 0 && ` $72 is Rs ${Math.round(72 * Number(mur)).toLocaleString("en-US")}.`}</p>
          </section>
        </div>

        {!valid && <p role="alert" className="font-body text-[14px] text-kente">Fix the rows marked in red, and check the route and the rupee rate, then save.</p>}
        <div className="md:hidden">{saveBtn}</div>
      </div>
    </AdminPage>
  );
};

export default AdminFees;
