import { Camera } from "lucide-react";

/**
 * Real photos live in src/assets/photos/<name>.jpg (see the README there). Drop a file in with the
 * right name and it shows up everywhere that name is used. Until then a bold block stands in.
 */
const FILES = import.meta.glob("/src/assets/photos/*.{jpg,jpeg,png,webp}", { eager: true, import: "default" }) as Record<string, string>;

export type PhotoName =
  | "parcel-contents"
  | "sealed-parcel-scale"
  | "departures"
  | "arrivals-mountains"
  | "accra-street"
  | "port-louis"
  | "suitcase";

const ALT: Record<PhotoName, string> = {
  "parcel-contents": "An open parcel with shito, sneakers and kente",
  "sealed-parcel-scale": "A sealed EBAN parcel on a scale",
  departures: "The departures entrance at the airport",
  "arrivals-mountains": "The arrivals hall with mountains outside",
  "accra-street": "A busy street in Accra",
  "port-louis": "The Port Louis waterfront",
  suitcase: "A packed suitcase",
};

const LABEL: Record<PhotoName, string> = {
  "parcel-contents": "SHITO · SNEAKERS · KENTE",
  "sealed-parcel-scale": "CHECKED · WEIGHED · SEALED",
  departures: "ACC · DEPARTURES",
  "arrivals-mountains": "MRU · ARRIVALS",
  "accra-street": "ACCRA",
  "port-louis": "PORT LOUIS",
  suitcase: "YOUR SPARE KG",
};

export const photoUrl = (name: PhotoName): string | undefined => {
  const hit = Object.entries(FILES).find(([path]) => path.split("/").pop()?.replace(/\.\w+$/, "") === name);
  return hit?.[1];
};

const STRIPE = { background: "repeating-linear-gradient(90deg, #0E1116 0 18px, #D4A017 18px 30px, #1F7A4D 30px 44px, #B3261E 44px 52px)" };

export const Photo = ({
  name,
  className = "",
  rounded = "rounded-3xl",
  fallbackSrc,
  alt,
  priority = false,
}: {
  name: PhotoName;
  /** Size it here: an aspect ratio or a height, e.g. "aspect-[16/7]" or "h-40". */
  className?: string;
  rounded?: string;
  /** An existing image to use until the real photo is added. */
  fallbackSrc?: string;
  alt?: string;
  priority?: boolean;
}) => {
  const src = photoUrl(name) ?? fallbackSrc;
  if (src) {
    return (
      <div className={`relative overflow-hidden bg-[#0E1116] ${rounded} ${className}`}>
        <img src={src} alt={alt ?? ALT[name]} loading={priority ? "eager" : "lazy"} className="absolute inset-0 w-full h-full object-cover" />
      </div>
    );
  }
  return (
    <div role="img" aria-label={alt ?? ALT[name]} className={`relative overflow-hidden bg-[#0E1116] text-[#FAF6EE] ${rounded} ${className}`}>
      <div className="absolute inset-x-0 bottom-0 h-1.5" style={STRIPE} />
      <div className="absolute -right-6 -top-6 w-28 h-28 rounded-full bg-gold/15" />
      <div className="absolute inset-0 p-4 flex flex-col justify-end gap-1">
        <Camera className="w-5 h-5 text-gold" aria-hidden />
        <p className="font-display text-[22px] leading-none tracking-wide">{LABEL[name]}</p>
      </div>
    </div>
  );
};
