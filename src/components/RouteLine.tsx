import { Package, Plane } from "lucide-react";

const CODES: Record<string, string> = { accra: "ACC", kumasi: "KMS", tamale: "TML", "port louis": "MRU", mauritius: "MRU", london: "LHR" };

/** Airport-style code for a city: Accra → ACC, Port Louis → MRU. */
export const cityCode = (city?: string | null) => {
  const c = (city ?? "").trim().toLowerCase();
  if (!c) return "···";
  for (const [k, v] of Object.entries(CODES)) if (c.startsWith(k)) return v;
  return c.replace(/[^a-z]/g, "").slice(0, 3).toUpperCase();
};

/** ACC ····· (box) ····· MRU, as on the redesign tickets. */
export const RouteLine = ({
  from,
  to,
  size = "md",
  dark = false,
  icon = "box",
  fromSub,
  toSub,
}: {
  from?: string | null;
  to?: string | null;
  size?: "md" | "lg";
  dark?: boolean;
  icon?: "box" | "plane";
  fromSub?: string;
  toSub?: string;
}) => {
  const big = size === "lg" ? "text-[28px]" : "text-[22px]";
  const Icon = icon === "plane" ? Plane : Package;
  const sub = dark ? "text-white/70" : "text-slate";
  return (
    <div className="flex items-center gap-2.5" aria-label={`${from ?? ""} to ${to ?? ""}`}>
      <div className="min-w-0">
        <p className={`font-body font-extrabold leading-none ${big} ${dark ? "text-white" : "text-ink"}`}>{cityCode(from)}</p>
        <p className={`mt-1 font-body text-[12px] truncate ${sub}`}>{fromSub ?? from}</p>
      </div>
      <div className="flex flex-1 items-center gap-1.5" aria-hidden>
        <span className={`flex-1 border-t-2 border-dotted ${dark ? "border-white/30" : "border-[#C9D3D6]"}`} />
        <span className={`flex h-9 w-9 items-center justify-center rounded-full ${dark ? "bg-brass text-ink" : "border-[1.5px] border-line bg-white text-ink"}`}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <span className={`flex-1 border-t-2 border-dotted ${dark ? "border-white/30" : "border-[#C9D3D6]"}`} />
      </div>
      <div className="min-w-0 text-right">
        <p className={`font-body font-extrabold leading-none ${big} ${dark ? "text-white" : "text-ink"}`}>{cityCode(to)}</p>
        <p className={`mt-1 font-body text-[12px] truncate ${sub}`}>{toSub ?? to}</p>
      </div>
    </div>
  );
};
