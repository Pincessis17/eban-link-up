/** The exact pin when EBAN saved a Google Maps link, otherwise a search for the place. */
export const mapsHref = (place: string, url?: string | null) =>
  url && /^https:\/\//.test(url) ? url : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;

/** WhatsApp chat with a phone number, optionally with a message typed in. */
export const waHref = (phone?: string | null, text?: string) =>
  `https://wa.me/${(phone ?? "").replace(/\D/g, "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
