import { Banknote } from "lucide-react";
import { CURRENCIES, formatMoney, useCurrency } from "@/lib/currency";

/** USD | Rs. The choice is shared by every screen and remembered on this device. */
export const CurrencySwitch = ({ dark = false, className = "" }: { dark?: boolean; className?: string }) => {
  const { currency, setCurrency } = useCurrency();
  return (
    <div role="radiogroup" aria-label="Show prices in" className={`inline-flex gap-1 p-1 rounded-xl ${dark ? "bg-[#1C222E]" : "bg-secondary"} ${className}`}>
      {CURRENCIES.map((c) => {
        const on = c.code === currency;
        return (
          <button
            key={c.code}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => setCurrency(c.code)}
            className={`min-h-11 min-w-[52px] px-3 rounded-lg font-body text-sm font-bold ${
              on ? (dark ? "bg-gold text-ink" : "bg-ink text-[#FAF6EE]") : dark ? "text-[#FAF6EE]" : "text-ink"
            }`}
          >
            {c.label}
          </button>
        );
      })}
    </div>
  );
};

/** Wherever a sender sees what they'll pay: EBAN takes rupees only for now, and how many. */
export const RupeesOnly = ({ usd, className = "" }: { usd?: number | null; className?: string }) => {
  const { rates } = useCurrency();
  return (
    <div className={`flex items-start gap-3 rounded-2xl bg-[#F5E3B5] p-3.5 font-body text-ink ${className}`}>
      <Banknote className="mt-0.5 h-6 w-6 shrink-0 text-[#A33327]" aria-hidden />
      <div>
        <p className="text-[16px] font-bold leading-snug"><span className="text-[#A33327]">Rupees only for now.</span>{usd ? <> You pay <span className="whitespace-nowrap">{formatMoney(usd, "MUR", rates)}.</span></> : null}</p>
        <p className="mt-0.5 text-[14px] leading-snug">EBAN takes payment in Mauritian rupees (Rs), by bank transfer.</p>
        <p className="mt-1.5 text-[14px] font-bold leading-snug">No rupee account? Ask someone in Mauritius to pay for you.</p>
      </div>
    </div>
  );
};

/** Under a big local amount: "$72 · the price in US dollars". Shows nothing when the choice is USD. */
export const UsdNote = ({ usd, className = "", label = "the price in US dollars" }: { usd: number | null | undefined; className?: string; label?: string }) => {
  const { isLocal, usd: fmtUsd } = useCurrency();
  if (!isLocal || usd == null) return null;
  return <p className={`font-body text-[13px] ${className}`}>{fmtUsd(usd)} · {label}</p>;
};
