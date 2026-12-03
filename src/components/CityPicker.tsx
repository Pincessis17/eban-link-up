import { useId, useMemo, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { searchCities, canonicalCity, type City } from "@/lib/cities";
import { COUNTRIES_FIRST, COUNTRIES_REST } from "@/lib/countries";

export type Place = { city: string; country: string };

const fieldCls =
  "w-full h-12 bg-white border border-line rounded-xl px-4 font-body text-[15px] text-ink placeholder:text-slate/60 focus:outline-none focus:border-brass focus:ring-2 focus:ring-brass/25";

/**
 * Pick a city from the list (the country fills itself in), or use a city that isn't listed and
 * choose its country. Keyboard: arrows move, Enter picks, Escape closes.
 */
export const CityPicker = ({
  label,
  value,
  onChange,
  placeholder = "Start typing a city",
  required = false,
}: {
  label: string;
  value: Place;
  onChange: (p: Place) => void;
  placeholder?: string;
  required?: boolean;
}) => {
  const id = useId();
  const listId = `${id}-list`;
  const [text, setText] = useState(value.city);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const blurTimer = useRef<number>();

  const results = useMemo(() => searchCities(text), [text]);
  const exact = canonicalCity(text);
  const showOther = text.trim().length >= 2 && !exact;
  const options: (City | "other")[] = [...results, ...(showOther ? (["other"] as const) : [])];
  const custom = !!value.city && !canonicalCity(value.city);

  const pick = (o: City | "other") => {
    if (o === "other") onChange({ city: text.trim(), country: "" });
    else {
      setText(o.city);
      onChange({ city: o.city, country: o.country });
    }
    setOpen(false);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { setOpen(true); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, options.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter" && open && options[hi]) { e.preventDefault(); pick(options[hi]); }
    else if (e.key === "Escape") setOpen(false);
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="block font-body text-[13px] font-semibold text-ink mb-1.5">{label}</label>
      <div className="relative">
        <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-brass-deep" aria-hidden />
        <input
          id={id}
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && options[hi] ? `${id}-o${hi}` : undefined}
          autoComplete="off"
          required={required}
          value={text}
          placeholder={placeholder}
          className={`${fieldCls} pl-10`}
          onChange={(e) => {
            setText(e.target.value);
            setHi(0);
            setOpen(true);
            const c = canonicalCity(e.target.value);
            onChange(c ? { city: c.city, country: c.country } : { city: e.target.value.trim(), country: custom ? value.country : "" });
          }}
          onFocus={() => text && setOpen(true)}
          onBlur={() => { blurTimer.current = window.setTimeout(() => setOpen(false), 120); }}
          onKeyDown={onKey}
        />
        {value.city && value.country && !custom && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 font-body text-[13px] text-slate pointer-events-none">{value.country}</span>
        )}
      </div>
      {open && options.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 w-full max-h-72 overflow-auto rounded-xl border border-line bg-white py-1 shadow-[0_18px_40px_-18px_rgba(12,17,25,0.35)]"
          onMouseDown={() => window.clearTimeout(blurTimer.current)}
        >
          {options.map((o, i) => (
            <li
              key={o === "other" ? "other" : `${o.city}-${o.country}`}
              id={`${id}-o${i}`}
              role="option"
              aria-selected={i === hi}
              onMouseEnter={() => setHi(i)}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}
              className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 font-body text-[15px] ${i === hi ? "bg-paper-2" : ""}`}
            >
              {o === "other" ? (
                <span className="text-slate">Use “<span className="text-ink font-semibold">{text.trim()}</span>” (not in our list)</span>
              ) : (
                <>
                  <span className="text-ink font-semibold">{o.city}</span>
                  <span className="text-[13px] text-slate">{o.country}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {custom && (
        <div className="mt-2">
          <label htmlFor={`${id}-country`} className="block font-body text-[13px] font-semibold text-ink mb-1.5">Country for {value.city}</label>
          <select
            id={`${id}-country`}
            required
            value={value.country}
            onChange={(e) => onChange({ city: value.city, country: e.target.value })}
            className={fieldCls}
          >
            <option value="" disabled>Choose the country</option>
            <optgroup label="Most used">{COUNTRIES_FIRST.map((c) => <option key={c.code} value={c.name}>{c.name}</option>)}</optgroup>
            <optgroup label="All countries">{COUNTRIES_REST.map((c) => <option key={c.code} value={c.name}>{c.name}</option>)}</optgroup>
          </select>
        </div>
      )}
    </div>
  );
};
