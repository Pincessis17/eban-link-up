import { useState } from "react";
import { Link } from "react-router-dom";
import { Minus, Plus, ShieldCheck, Handshake, Calculator } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { SenderNav } from "@/components/SenderNav";
import { TravelerNav } from "@/components/TravelerNav";
import { usePricing, quote, routeLabel } from "@/lib/pricing";
import { useCurrency } from "@/lib/currency";
import { CurrencySwitch, UsdNote } from "@/components/CurrencySwitch";

const QUICK = [1, 2, 5, 10, 23];

/** "How much for X kg?" for senders and travelers. Same numbers as booking, from the admin Prices page. */
const PriceCalculator = () => {
  const { profile } = useAuth();
  const isTraveler = profile?.role === "Traveller";
  const pricing = usePricing();
  const { fmt, rates, isLocal } = useCurrency();
  const [view, setView] = useState<"send" | "carry">(isTraveler ? "carry" : "send");
  const [kgText, setKgText] = useState("2");
  const kg = Math.max(0, Number(kgText.replace(",", ".")) || 0);
  const tooHeavy = kg > pricing.maxKg;
  const checked = quote(kg, "eban_checked", pricing);
  const direct = quote(kg, "direct", pricing);
  const Nav = isTraveler ? TravelerNav : SenderNav;

  const setKg = (n: number) => setKgText(String(Math.max(0.5, Math.min(pricing.maxKg, Math.round(n * 2) / 2))));

  return (
    <div className="min-h-screen bg-background">
      <Nav />
      <div className="bg-ink text-[#FAF6EE]">
        <div className="h-1.5" style={{ background: "repeating-linear-gradient(90deg, hsl(var(--ink)) 0 18px, #D4A017 18px 30px, #1F7A4D 30px 44px, #B3261E 44px 52px)" }} />
        <div className="mx-auto max-w-xl px-5 pt-6 pb-8">
          <p className="font-body text-[12px] font-bold tracking-[.12em] text-gold flex items-center gap-2">
            <Calculator className="w-4 h-4" aria-hidden /> PRICES · {routeLabel(pricing.route).toUpperCase()}
          </p>
          <div className="flex items-end justify-between gap-3 mt-2">
            <h1 className="font-display text-[32px] leading-tight min-w-0">What will it cost?</h1>
            <CurrencySwitch dark className="shrink-0" />
          </div>

          <div role="tablist" aria-label="Show prices for" className="mt-5 flex gap-1 p-1 rounded-2xl bg-[#1C222E]">
            {([["send", "I'm sending"], ["carry", "I'm carrying"]] as const).map(([k, label]) => (
              <button
                key={k}
                role="tab"
                type="button"
                aria-selected={view === k}
                onClick={() => setView(k)}
                className={`flex-1 min-h-11 rounded-xl font-body text-sm font-bold ${view === k ? "bg-gold text-ink" : "text-[#FAF6EE]"}`}
              >
                {label}
              </button>
            ))}
          </div>

          <label htmlFor="calc-kg" className="block mt-6 font-body text-sm text-[#B9B2A4]">Weight</label>
          <div className="mt-2 flex items-center gap-3">
            <button type="button" onClick={() => setKg(kg - 0.5)} aria-label="Half a kilo less" className="h-14 w-14 shrink-0 rounded-2xl border border-[#3A4150] flex items-center justify-center hover:bg-white/10">
              <Minus className="w-6 h-6" aria-hidden />
            </button>
            <div className="flex-1 min-w-0 flex items-baseline justify-center gap-2 rounded-2xl bg-[#1C222E] border border-[#3A4150] focus-within:border-gold h-14 px-3">
              <input
                id="calc-kg"
                inputMode="decimal"
                value={kgText}
                onChange={(e) => setKgText(e.target.value.replace(/[^0-9.,]/g, "").slice(0, 5))}
                className="w-20 bg-transparent text-center font-display text-[32px] leading-none text-gold focus:outline-none"
              />
              <span className="font-body text-lg text-[#B9B2A4]">kg</span>
            </div>
            <button type="button" onClick={() => setKg(kg + 0.5)} aria-label="Half a kilo more" className="h-14 w-14 shrink-0 rounded-2xl border border-[#3A4150] flex items-center justify-center hover:bg-white/10">
              <Plus className="w-6 h-6" aria-hidden />
            </button>
          </div>
          <input
            type="range"
            min={0.5}
            max={pricing.maxKg}
            step={0.5}
            value={Math.min(Math.max(kg, 0.5), pricing.maxKg)}
            onChange={(e) => setKgText(e.target.value)}
            aria-label="Weight in kg"
            className="mt-4 w-full accent-[#D4A017]"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {QUICK.filter((q) => q <= pricing.maxKg).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setKgText(String(q))}
                className={`min-h-11 px-4 rounded-xl font-body text-sm font-bold ${kg === q ? "bg-gold text-ink" : "border border-[#3A4150] text-[#FAF6EE] hover:bg-white/10"}`}
              >
                {q} kg
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-xl px-5 py-6 pb-28 space-y-4">
        {kg <= 0 ? (
          <p className="font-body text-slate">Type a weight to see the price.</p>
        ) : tooHeavy ? (
          <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 font-body text-sm text-destructive">
            EBAN takes parcels up to {pricing.maxKg} kg. Split it into two parcels.
          </p>
        ) : view === "carry" ? (
          <>
            <section className="rounded-3xl bg-ink text-[#FAF6EE] p-6 font-body">
              <p className="text-xs font-bold tracking-[.1em] text-gold">YOU GET FOR {kg} KG</p>
              <p className="font-display text-[48px] leading-none text-gold mt-2">{fmt(checked.traveler)}</p>
              <UsdNote usd={checked.traveler} className="text-[#B9B2A4] mt-2" />
              <p className="text-sm mt-4">You keep all of it. EBAN's fee is paid by the sender, on top.</p>
            </section>
            <section className="rounded-2xl border border-border bg-card p-4 font-body text-sm">
              <p className="font-semibold text-ink mb-2">What the sender pays</p>
              <div className="flex justify-between py-1.5"><span className="text-slate">EBAN-checked</span><strong className="text-ink">{fmt(checked.total)}</strong></div>
              <div className="flex justify-between py-1.5"><span className="text-slate">Direct handover</span><strong className="text-ink">{fmt(direct.total)}</strong></div>
            </section>
            <Link to="/traveler/new-trip" className="flex items-center justify-center min-h-[52px] rounded-2xl bg-gold font-body font-bold text-ink">
              Post a trip
            </Link>
          </>
        ) : (
          <>
            {([
              { q: checked, title: "EBAN-checked", tag: "SAFEST", icon: ShieldCheck, line: "Drop it at EBAN. We check it, seal it and hand it over.", dark: true },
              { q: direct, title: "Direct handover", tag: null, icon: Handshake, line: "You meet the traveler yourself.", dark: false },
            ] as const).map(({ q, title, tag, icon: Icon, line, dark }) => (
              <section
                key={title}
                className={`relative rounded-3xl p-5 font-body ${dark ? "bg-ink text-[#FAF6EE] border-[3px] border-gold" : "bg-card border border-border text-ink"}`}
              >
                {tag && <span className="absolute -top-3 right-5 rounded-full bg-gold px-3 py-1 text-[11px] font-bold text-ink">{tag}</span>}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-bold text-[16px]"><Icon className={`w-5 h-5 ${dark ? "text-[#3FBF7F]" : "text-gold-dark"}`} aria-hidden /> {title}</p>
                    <p className={`text-[13px] mt-1 ${dark ? "text-[#B9B2A4]" : "text-slate"}`}>{line}</p>
                  </div>
                  <p className={`font-display ${isLocal ? "text-[28px]" : "text-[34px]"} leading-none shrink-0 whitespace-nowrap ${dark ? "text-gold" : "text-ink"}`}>{fmt(q.total)}</p>
                </div>
                <UsdNote usd={q.total} className={`mt-2 text-right ${dark ? "text-[#B9B2A4]" : "text-slate"}`} />
                <div className={`mt-3 pt-3 border-t text-[13px] space-y-1 ${dark ? "border-[#3A4150] text-[#B9B2A4]" : "border-border text-slate"}`}>
                  <div className="flex justify-between"><span>Traveler gets</span><span>{fmt(q.traveler)}</span></div>
                  <div className="flex justify-between"><span>EBAN fee</span><span>{fmt(q.fee)}</span></div>
                  {q.handling > 0 && <div className="flex justify-between"><span>Handling</span><span>{fmt(q.handling)}</span></div>}
                </div>
              </section>
            ))}
            <Link to="/sender/trips" className="flex items-center justify-center min-h-[52px] rounded-2xl bg-gold font-body font-bold text-ink">
              Find a traveler
            </Link>
          </>
        )}
        <p className="font-body text-xs text-muted-foreground">
          EBAN charges in US dollars.{isLocal && ` Rupees at Rs ${rates.MUR} to $1${rates.updated ? `, updated ${rates.updated}` : ""}.`}
        </p>
      </div>
    </div>
  );
};

export default PriceCalculator;
