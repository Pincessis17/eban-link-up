import { CURRENCIES, useCurrency } from "@/lib/currency";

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

/** Under a big local amount: "$72 · EBAN charges in US dollars". Shows nothing when the choice is USD. */
export const UsdNote = ({ usd, className = "", label = "EBAN charges in US dollars" }: { usd: number | null | undefined; className?: string; label?: string }) => {
  const { isLocal, usd: fmtUsd } = useCurrency();
  if (!isLocal || usd == null) return null;
  return <p className={`font-body text-[13px] ${className}`}>{fmtUsd(usd)} · {label}</p>;
};
