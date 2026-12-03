/**
 * Cities people pick for routes. Picking from one list means the same city is always spelled the
 * same way, which matters: requests and trips match only when their city names are identical.
 * Anyone can still type a city that isn't listed; it then needs a country.
 */
export type City = { city: string; country: string };

const RAW: Record<string, string[]> = {
  Mauritius: ["Port Louis", "Curepipe", "Quatre Bornes", "Rose Hill", "Vacoas", "Grand Baie", "Mahébourg", "Pamplemousses"],
  Ghana: ["Accra", "Kumasi", "Tamale", "Takoradi", "Cape Coast", "Tema", "Ho", "Koforidua", "Sunyani"],
  Nigeria: ["Lagos", "Abuja", "Port Harcourt", "Ibadan", "Kano", "Enugu", "Benin City", "Owerri", "Calabar", "Uyo", "Abeokuta"],
  Kenya: ["Nairobi", "Mombasa", "Kisumu", "Nakuru", "Eldoret"],
  "South Africa": ["Johannesburg", "Cape Town", "Durban", "Pretoria", "Port Elizabeth"],
  Zimbabwe: ["Harare", "Bulawayo", "Mutare", "Gweru"],
  Zambia: ["Lusaka", "Ndola", "Kitwe", "Livingstone"],
  Uganda: ["Kampala", "Entebbe"],
  Tanzania: ["Dar es Salaam", "Arusha", "Zanzibar", "Dodoma"],
  Rwanda: ["Kigali"],
  Ethiopia: ["Addis Ababa"],
  Cameroon: ["Douala", "Yaoundé"],
  "Côte d’Ivoire": ["Abidjan", "Yamoussoukro"],
  Senegal: ["Dakar"],
  Togo: ["Lomé"],
  Benin: ["Cotonou", "Porto-Novo"],
  "Sierra Leone": ["Freetown"],
  Liberia: ["Monrovia"],
  Gambia: ["Banjul"],
  Malawi: ["Lilongwe", "Blantyre"],
  Botswana: ["Gaborone"],
  Namibia: ["Windhoek"],
  Mozambique: ["Maputo"],
  Madagascar: ["Antananarivo"],
  Réunion: ["Saint-Denis"],
  Seychelles: ["Victoria"],
  Egypt: ["Cairo"],
  Morocco: ["Casablanca", "Marrakesh", "Rabat"],
  "United Kingdom": ["London", "Manchester", "Birmingham", "Leeds", "Glasgow", "Edinburgh", "Liverpool", "Leicester", "Nottingham", "Bristol", "Cardiff"],
  Ireland: ["Dublin"],
  France: ["Paris", "Lyon", "Marseille", "Toulouse", "Lille"],
  Belgium: ["Brussels", "Antwerp"],
  Netherlands: ["Amsterdam", "Rotterdam", "The Hague"],
  Germany: ["Berlin", "Frankfurt", "Hamburg", "Munich", "Cologne", "Düsseldorf"],
  Italy: ["Rome", "Milan"],
  Spain: ["Madrid", "Barcelona"],
  Portugal: ["Lisbon"],
  Switzerland: ["Zurich", "Geneva"],
  Sweden: ["Stockholm"],
  Norway: ["Oslo"],
  Denmark: ["Copenhagen"],
  "United States": ["New York", "Washington", "Atlanta", "Houston", "Dallas", "Chicago", "Los Angeles", "Boston", "Miami", "Philadelphia", "Minneapolis", "Seattle", "San Francisco"],
  Canada: ["Toronto", "Montreal", "Calgary", "Vancouver", "Ottawa", "Edmonton", "Winnipeg"],
  "United Arab Emirates": ["Dubai", "Abu Dhabi", "Sharjah"],
  Qatar: ["Doha"],
  "Saudi Arabia": ["Riyadh", "Jeddah"],
  Türkiye: ["Istanbul"],
  India: ["Mumbai", "Delhi", "Chennai", "Bengaluru"],
  China: ["Guangzhou", "Shanghai", "Beijing", "Shenzhen", "Hong Kong"],
  Malaysia: ["Kuala Lumpur"],
  Singapore: ["Singapore"],
  Australia: ["Sydney", "Melbourne", "Perth", "Brisbane"],
};

export const CITIES: City[] = Object.entries(RAW).flatMap(([country, list]) => list.map((city) => ({ city, country })));

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Up to `limit` cities matching what was typed: city names first, then countries. */
export const searchCities = (q: string, limit = 8): City[] => {
  const f = fold(q);
  if (!f) return [];
  const starts = CITIES.filter((c) => fold(c.city).startsWith(f));
  const inside = CITIES.filter((c) => !starts.includes(c) && fold(c.city).includes(f));
  const byCountry = CITIES.filter((c) => !starts.includes(c) && !inside.includes(c) && fold(c.country).startsWith(f));
  return [...starts, ...inside, ...byCountry].slice(0, limit);
};

/** The listed spelling of a city, if what was typed is one of ours (ignoring case and accents). */
export const canonicalCity = (q: string): City | null => CITIES.find((c) => fold(c.city) === fold(q)) ?? null;

export const sameCity = (a?: string | null, b?: string | null) => !!a && !!b && fold(a) === fold(b);
