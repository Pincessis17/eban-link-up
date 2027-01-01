// With an EBAN agent, or no agent: the choice (sender when booking, traveler when posting a trip) and its price list.
import { useState } from "react";
import { directLimit, directOk, quote, type HandoverMode, type Pricing } from "@/lib/pricing";

const legend = "font-body text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate";

const Option = ({ on, title, sub, right, disabled, onPick }: { on: boolean; title: string; sub: string; right?: string; disabled?: boolean; onPick: () => void }) => (
  <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={onPick}
    className={`mt-2 flex min-h-[68px] w-full items-center gap-3 rounded-2xl border-2 p-3 text-left font-body ${disabled ? "cursor-not-allowed border-dashed border-line bg-paper-2" : on ? "border-forest bg-[#EEF5EF]" : "border-line bg-white"}`}>
    <span aria-hidden className={`h-[22px] w-[22px] shrink-0 rounded-full ${on ? "border-[7px] border-forest bg-white" : "border-2 border-slate/60"}`} />
    <span className="min-w-0 flex-1">
      <span className={`block text-[16px] font-bold ${disabled ? "text-slate" : "text-ink"}`}>{title}</span>
      <span className="block text-[14px] leading-snug text-slate">{sub}</span>
    </span>
    {right && <span className={`shrink-0 text-[16px] font-bold ${disabled ? "text-slate" : "text-forest"}`}>{right}</span>}
  </button>
);

/** Every price from 1 kg up, for one way of handing over. Weights with the same price at the start share a tile. */
export const PriceList = ({ title, mode, side, pricing, kg, onPick, note, startOpen = false }: {
  title: string; mode: HandoverMode; side: "sender" | "traveler"; pricing: Pricing; kg?: number; onPick?: (kg: number) => void; note: string; startOpen?: boolean;
}) => {
  const [open, setOpen] = useState(startOpen);
  const top = Math.floor(mode === "direct" ? Math.min(pricing.direct.maxKg, pricing.maxKg) : pricing.maxKg);
  const at = (k: number) => { const q = quote(k, mode, pricing); return side === "sender" ? q.total : q.traveler; };
  let same = 1;
  while (same < top && at(same + 1) === at(1)) same++;
  const tiles = [{ from: 1, to: same }, ...Array.from({ length: Math.max(0, top - same) }, (_, i) => ({ from: same + 1 + i, to: same + 1 + i }))];
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white font-body">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left">
        <span className="text-[16px] font-bold text-ink">{title}</span>
        <span className="shrink-0 text-[14px] font-bold text-forest underline underline-offset-4">{open ? "Hide" : "See all prices"}</span>
      </button>
      {open && (
        <div className="px-3 pb-3">
          <ul className="grid grid-cols-2 gap-1.5">
            {tiles.map((t) => {
              const on = kg != null && kg > (t.from === 1 ? 0 : t.from - 1) && kg <= t.to;
              const cls = `flex min-h-11 w-full items-center justify-between rounded-xl px-3.5 text-[15px] ${on ? "bg-brass font-bold text-ink" : "bg-paper-2 text-ink"}`;
              const body = <><span>{t.from === t.to ? t.from : `1 to ${t.to}`} kg</span><span className="font-display text-[19px]">${at(t.to)}</span></>;
              return <li key={t.from} className={t.to > t.from ? "col-span-2" : ""}>{onPick ? <button type="button" aria-pressed={on} onClick={() => onPick(on ? kg! : t.to)} className={cls}>{body}</button> : <span className={cls}>{body}</span>}</li>;
            })}
          </ul>
          <p className="px-1 pt-2.5 text-[13px] text-slate">{note}</p>
        </div>
      )}
    </section>
  );
};

/** Sender: how the parcel gets to the traveler. `closed` says why "No agent" can't be chosen. */
export const SenderHandoverChoice = ({ kg, mode, setMode, pricing, travelerName, closed }: {
  kg: number; mode: HandoverMode; setMode: (m: HandoverMode) => void; pricing: Pricing; travelerName?: string; closed?: string | null;
}) => {
  if (!pricing.direct.on) return null;
  const why = closed ?? (directOk(kg, pricing) ? null : `Only for parcels up to ${Math.min(pricing.direct.maxKg, pricing.maxKg)} kg`);
  return (
    <div>
      <p id="ho-l" className={legend}>How do you hand it over in {pricing.route.origin_city}?</p>
      <div role="radiogroup" aria-labelledby="ho-l">
        <Option on={mode === "eban_checked"} title="With an EBAN agent" sub="We check it, seal it and take it to the airport" right={`$${quote(kg, "eban_checked", pricing).total}`} onPick={() => setMode("eban_checked")} />
        <Option on={mode === "direct"} disabled={!!why} title="No agent" sub={why ?? `You meet ${travelerName ?? "the traveler"}, who checks it with you`} right={why ? "Closed" : `$${quote(kg, "direct", pricing).total}`} onPick={() => setMode("direct")} />
      </div>
    </div>
  );
};

/** Traveler: which parcels they'll take on this trip. */
export const TravelerParcelChoice = ({ any, setAny, pricing }: { any: boolean; setAny: (a: boolean) => void; pricing: Pricing }) => (
  <div>
    <p id="tp-l" className={legend}>Which parcels will you take?</p>
    <div role="radiogroup" aria-labelledby="tp-l">
      <Option on={!any} title="Only EBAN-checked" sub={`Our agent checks and seals each parcel, and hands it to you at ${pricing.route.origin_city} airport`} onPick={() => setAny(false)} />
      <Option on={any} title="Any parcel" sub={`Also parcels with no agent${directLimit(pricing)}. You meet the sender, check it yourself, and choose which to accept`} right={pricing.direct.bonus > 0 ? `+ $${pricing.direct.bonus}` : undefined} onPick={() => setAny(true)} />
    </div>
  </div>
);
