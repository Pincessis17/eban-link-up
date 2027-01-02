import { useState } from "react";
import { Link } from "react-router-dom";
import { Minus, Plus, ShieldCheck, Lock, PackageCheck, ArrowRight } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { SenderNav } from "@/components/SenderNav";
import { TravelerNav } from "@/components/TravelerNav";
import { usePricing, quote, directOk, routeLabel } from "@/lib/pricing";
import { useCurrency } from "@/lib/currency";
import { CurrencySwitch, RupeesOnly, UsdNote } from "@/components/CurrencySwitch";

const QUICK = [1, 2, 5, 10, 23];

/** "How much for X kg?" Senders see what they pay, travelers what they get. Same numbers as booking, from the admin Prices page. */
const PriceCalculator = () => {
  const { profile } = useAuth();
  const isTraveler = profile?.role === "Traveller";
  const pricing = usePricing();
  const { fmt, rates, isLocal } = useCurrency();
  const [kgText, setKgText] = useState("2");
  const kg = Math.max(0, Number(kgText.replace(",", ".")) || 0);
  const tooHeavy = kg > pricing.maxKg;
  const q = quote(kg, "eban_checked", pricing);
  const amount = isTraveler ? q.traveler : q.total;
  const noAgent = directOk(kg, pricing) ? quote(kg, "direct", pricing) : null;
  const Nav = isTraveler ? TravelerNav : SenderNav;
  const setKg = (n: number) => setKgText(String(Math.max(0.5, Math.min(pricing.maxKg, Math.round(n * 2) / 2))));

  const points = isTraveler
    ? [
        [PackageCheck, "Checked and sealed by EBAN, unless you choose any parcel"],
        [Lock, "The sender pays EBAN before you fly"],
        [ShieldCheck, "Paid once EBAN receives it at arrivals"],
      ]
    : [
        [ShieldCheck, "EBAN checks and seals it at drop-off"],
        [Lock, "Nothing is charged until a traveler accepts"],
        [PackageCheck, "EBAN holds your money until it arrives"],
      ];

  return (
    <div className="min-h-screen bg-paper">
      <Nav />
      <main className="mx-auto max-w-5xl px-5 pt-6 pb-28 lg:pt-12">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="font-body text-[12px] font-extrabold tracking-[.14em] text-brass-deep">PRICES · {routeLabel(pricing.route).toUpperCase()}</p>
            <h1 className="mt-1 font-display text-[34px] leading-tight text-ink lg:text-[44px]">{isTraveler ? "What will you earn?" : "What will it cost?"}</h1>
          </div>
          <CurrencySwitch className="shrink-0" />
        </div>

        <div className="mt-6 overflow-hidden rounded-[28px] border border-line bg-white shadow-[0_1px_0_#E4DCCB,0_30px_60px_-36px_rgba(12,17,25,.5)] lg:grid lg:grid-cols-[1fr_1.05fr]">
          {/* Price first on phones, so it never hides below the fold */}
          <section className="relative bg-ink p-6 pb-5 text-paper lg:order-2 lg:p-9 lg:pb-9" aria-live="polite">
            <div className="absolute inset-x-0 top-0 h-1.5" style={{ background: "repeating-linear-gradient(90deg, #0C1119 0 18px, #D4A017 18px 30px, #1F7A4D 30px 44px, #B3261E 44px 52px)" }} />
            {kg <= 0 ? (
              <p className="pt-2 font-body text-paper/80">Type a weight to see the price.</p>
            ) : tooHeavy ? (
              <p role="alert" className="pt-2 font-body text-[15px] text-red-200">EBAN takes parcels up to {pricing.maxKg} kg. Split it into two parcels.</p>
            ) : (
              <>
                <p className="pt-2 font-body text-[12px] font-extrabold tracking-[.14em] text-brass">{isTraveler ? "YOU GET" : "YOU PAY · WITH AN EBAN AGENT"} · {kg} KG</p>
                <p className={`mt-2 font-display leading-none text-gold ${isLocal ? "text-[48px] lg:text-[64px]" : "text-[56px] lg:text-[84px]"}`}>{fmt(amount)}</p>
                <UsdNote usd={amount} className="mt-2 text-paper/60" />
                <p className="mt-3 font-body text-[15px] text-paper/80">{isTraveler ? "You keep all of it." : "One price, all in. Nothing else to pay."}</p>
                {noAgent && <p className="mt-2 font-body text-[15px] text-paper/80">{isTraveler ? "You check it yourself, with no agent" : "With no EBAN agent"}: <b className="text-gold">{fmt(isTraveler ? noAgent.traveler : noAgent.total)}</b></p>}
                <div className="hidden lg:block">
                <ul className="mt-6 space-y-3 border-t border-white/10 pt-5">
                  {points.map(([Icon, t]) => (
                    <li key={t as string} className="flex items-center gap-3 font-body text-[15px] text-paper">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10"><Icon className="h-4 w-4 text-gold" aria-hidden /></span>
                      {t as string}
                    </li>
                  ))}
                </ul>
                <Link to={isTraveler ? "/traveler/new-trip" : "/sender/trips"} className="mt-7 flex min-h-[56px] items-center justify-center gap-2 rounded-2xl bg-gold font-body text-[16px] font-bold text-ink hover:brightness-105">
                  {isTraveler ? "Post a trip" : "Find a traveler"} <ArrowRight className="h-5 w-5" aria-hidden />
                </Link>
                </div>
              </>
            )}
          </section>

          <section className="p-6 lg:order-1 lg:row-span-2 lg:p-9">
            <label htmlFor="calc-kg" className="font-body text-[12px] font-extrabold tracking-[.14em] text-slate">HOW HEAVY IS IT?</label>
            <div className="mt-3 flex items-center gap-3">
              <button type="button" onClick={() => setKg(kg - 0.5)} aria-label="Half a kilo less" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-ink text-ink hover:bg-ink hover:text-paper">
                <Minus className="h-6 w-6" aria-hidden />
              </button>
              <div className="flex h-16 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-line bg-paper px-3 focus-within:border-gold">
                <input
                  id="calc-kg"
                  inputMode="decimal"
                  value={kgText}
                  onChange={(e) => setKgText(e.target.value.replace(/[^0-9.,]/g, "").slice(0, 5))}
                  className="w-24 bg-transparent text-center font-display text-[40px] leading-none text-ink focus:outline-none"
                />
                <span className="font-body text-lg font-bold text-slate">kg</span>
              </div>
              <button type="button" onClick={() => setKg(kg + 0.5)} aria-label="Half a kilo more" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-ink text-paper hover:brightness-125">
                <Plus className="h-6 w-6" aria-hidden />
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
              className="mt-6 w-full accent-[#D4A017]"
            />
            <div className="mt-1 flex justify-between font-body text-[12px] text-slate"><span>0.5 kg</span><span>{pricing.maxKg} kg</span></div>
            <p className="mt-6 font-body text-[12px] font-extrabold tracking-[.14em] text-slate">QUICK PICKS</p>
            <div className="mt-2 grid grid-cols-5 gap-2">
              {QUICK.filter((n) => n <= pricing.maxKg).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setKgText(String(n))}
                  className={`min-h-12 rounded-xl font-body text-[15px] font-bold ${kg === n ? "bg-gold text-ink shadow-[0_6px_16px_-8px_rgba(212,160,23,.9)]" : "border border-line bg-paper text-ink hover:border-ink"}`}
                >
                  {n} kg
                </button>
              ))}
            </div>
            <p className="mt-6 rounded-2xl bg-paper p-4 font-body text-[13px] text-slate">
              Prices are set in US dollars. Rupees at Rs {rates.MUR} to $1{rates.updated ? `, updated ${rates.updated}` : ""}.
            </p>
            {!isTraveler && kg > 0 && !tooHeavy && <RupeesOnly usd={amount} className="mt-3" />}
          </section>

          {kg > 0 && !tooHeavy && (
            <section className="bg-ink px-6 pb-6 pt-1 text-paper lg:hidden">
                <ul className="space-y-3 border-t border-white/10 pt-5">
                  {points.map(([Icon, t]) => (
                    <li key={t as string} className="flex items-center gap-3 font-body text-[15px] text-paper">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10"><Icon className="h-4 w-4 text-gold" aria-hidden /></span>
                      {t as string}
                    </li>
                  ))}
                </ul>
                <Link to={isTraveler ? "/traveler/new-trip" : "/sender/trips"} className="mt-7 flex min-h-[56px] items-center justify-center gap-2 rounded-2xl bg-gold font-body text-[16px] font-bold text-ink hover:brightness-105">
                  {isTraveler ? "Post a trip" : "Find a traveler"} <ArrowRight className="h-5 w-5" aria-hidden />
                </Link>
            </section>
          )}
        </div>
      </main>
    </div>
  );
};

export default PriceCalculator;
