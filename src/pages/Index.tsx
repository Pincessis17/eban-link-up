// Public homepage, direction B from the mockups: photo hero with a booking card, open trips,
// how it works, "Safe by design" photo section, price converter, FAQ with WhatsApp support.
import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, ArrowLeftRight, Check, Minus, Plus } from "lucide-react";
import ebanSymbol from "@/assets/eban-symbol.png";
import heroArt from "@/assets/landing-hero.jpg";
import safePhoto from "@/assets/landing-safe.jpg";
import { supabase } from "@/integrations/supabase/client";
import { SUPPORT_WHATSAPP_URL } from "@/lib/siteConfig";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { useAuth } from "@/hooks/useAuth";
import { RupeesOnly } from "@/components/CurrencySwitch";
import { quote, usePricing, type HandoverMode, type Pricing } from "@/lib/pricing";
import { formatMoney, useCurrency } from "@/lib/currency";
import { EbanWordmark } from "@/components/Brand";
import { RouteWaitlist, WaitlistLink } from "@/components/RouteWaitlist";

const KENTE = { background: "repeating-linear-gradient(90deg,#A33327 0 18px,#D9A62A 18px 30px,#1F5B40 30px 44px,#0C1119 44px 50px)" };
const card = "rounded-2xl border border-line bg-white shadow-[0_1px_0_#E4DCCB,0_12px_28px_-18px_rgba(12,17,25,.35)]";
const eyebrow = "font-body text-[11px] font-extrabold uppercase tracking-[0.16em] text-brass-deep";
const code3 = (city: string) => ({ Accra: "ACC", "Port Louis": "MRU" } as Record<string, string>)[city] ?? city.slice(0, 3).toUpperCase();

/** Price for any weight. Over the one-parcel limit it goes as several parcels, one checked bag each. */
function usePriceFor(kgText: string, mode: HandoverMode) {
  const pricing = usePricing();
  const kg = Math.max(0, parseFloat(kgText) || 0);
  const max = pricing.maxKg;
  const n = kg > max ? Math.ceil(kg / max) : 1;
  const parts = n > 1 ? [...Array(n - 1).fill(max), Math.round((kg - max * (n - 1)) * 100) / 100] : [kg];
  const sum = parts.reduce((a, k) => {
    if (!(k > 0)) return a;
    const q = quote(k, mode, pricing);
    return { total: a.total + Math.round(q.total), traveler: a.traveler + q.traveler };
  }, { total: 0, traveler: 0 });
  return { kg, n, max, ...sum, pricing };
}

/** With an agent, or without: one price shows at a time. Gone when no-agent parcels are turned off. */
const AgentSwitch = ({ mode, setMode, pricing }: { mode: HandoverMode; setMode: (m: HandoverMode) => void; pricing: Pricing }) =>
  pricing.direct.on ? (
    <div role="radiogroup" aria-label="With an EBAN agent or without" className="grid grid-cols-2 gap-1 rounded-xl bg-[#F5EFE3] p-1">
      {([["direct", "No agent"], ["eban_checked", "With an agent"]] as const).map(([k, t]) => (
        <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)}
          className={`min-h-12 rounded-lg font-body text-[15px] font-extrabold ${mode === k ? "bg-brass text-ink shadow-sm" : "text-slate hover:text-ink"}`}>{t}</button>
      ))}
    </div>
  ) : null;
/** Opens on the lower price, unless no-agent parcels are turned off. */
const useAgentMode = () => {
  const pricing = usePricing();
  const [picked, setMode] = useState<HandoverMode>("direct");
  return [pricing.direct.on ? picked : "eban_checked", setMode] as const;
};

const startLink = (signedIn: boolean, to: string) => (signedIn ? to : `/signup?next=${encodeURIComponent(to)}`);

type Trip = { origin_city: string; destination_city: string; departure_date: string; available_kg: number };

const useOpenTrips = () => {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  useEffect(() => {
    supabase.from("trips").select("origin_city, destination_city, departure_date, available_kg")
      .eq("status", "open").gte("departure_date", new Date().toISOString().slice(0, 10)).gt("available_kg", 0)
      .order("departure_date").limit(50)
      .then(({ data }) => setTrips((data as Trip[]) ?? []));
  }, []);
  return trips;
};

const Header = () => {
  const { user, profile } = useAuth();
  const home = profile?.role === "Admin" ? "/admin" : profile?.role === "Traveller" ? "/traveler" : "/sender/requests";
  return (
    <div className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-3.5">
      <Link to="/?view=site" className="flex min-h-11 items-center" aria-label="EBAN homepage">
        <EbanWordmark className="h-10 md:h-11" />
      </Link>
      <nav className="flex items-center gap-2" aria-label="Main">
        <a href="#how" className="hidden min-h-11 items-center px-3 font-body text-[14px] font-bold text-ink md:inline-flex">How it works</a>
        <a href="#prices" className="hidden min-h-11 items-center px-3 font-body text-[14px] font-bold text-ink md:inline-flex">Prices</a>
        {user ? (
          <Link to={home} className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink px-4 font-body text-[13px] font-bold text-ink">My account</Link>
        ) : (
          <>
            <Link to="/login" className="hidden min-h-11 items-center px-3 font-body text-[14px] font-bold text-ink sm:inline-flex">Log in</Link>
            <Link to="/signup" className="inline-flex min-h-11 items-center rounded-full bg-ink px-5 font-body text-[13px] font-extrabold text-paper">Get started</Link>
          </>
        )}
      </nav>
    </div>
  );
};

const BookingCard = ({ tripsThisMonth }: { tripsThisMonth: number | null }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const r = usePricing().route;
  return (
    <div className={`${card} p-[18px] md:p-6`}>
      <div className="flex items-center gap-2.5 md:gap-4">
        <div className="flex-1 rounded-xl bg-[#F5EFE3] px-3 py-2.5 md:px-4 md:py-3.5">
          <p className="font-body text-[11px] font-extrabold tracking-[0.1em] text-slate md:text-[13px]">FROM</p>
          <p className="font-body text-[26px] font-extrabold leading-tight text-ink md:text-[34px]">{code3(r.origin_city)}</p>
          <p className="font-body text-[12px] text-slate md:text-[14px]">{r.origin_city}</p>
        </div>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-brass md:h-11 md:w-11" aria-hidden><ArrowLeftRight className="h-4 w-4 md:h-5 md:w-5" /></span>
        <div className="flex-1 rounded-xl bg-[#F5EFE3] px-3 py-2.5 text-right md:px-4 md:py-3.5">
          <p className="font-body text-[11px] font-extrabold tracking-[0.1em] text-slate md:text-[13px]">TO</p>
          <p className="font-body text-[26px] font-extrabold leading-tight text-ink md:text-[34px]">{code3(r.destination_city)}</p>
          <p className="font-body text-[12px] text-slate md:text-[14px]">{r.destination_city}</p>
        </div>
      </div>
      <button type="button" onClick={() => navigate(startLink(!!user, "/sender/trips"))}
        className="mt-3.5 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink md:mt-5 md:h-[60px] md:text-[18px]">
        Find a traveler <ArrowRight className="h-4 w-4" aria-hidden />
      </button>
      {tripsThisMonth != null && tripsThisMonth > 0 && (
        <p className="mt-2.5 text-center font-body text-[13px] text-slate md:text-[15px]">{tripsThisMonth} {tripsThisMonth === 1 ? "trip" : "trips"} leaving this month</p>
      )}
    </div>
  );
};

const Hero = ({ tripsThisMonth }: { tripsThisMonth: number | null }) => (
  <section>
    <div className="relative overflow-hidden" style={{ background: "linear-gradient(180deg,#FBF7EF 0%,#FDEAC5 45%,#F6D9A6 100%)" }}>
      <div aria-hidden className="h-1.5" style={KENTE} />
      <Header />
      <div className="relative mx-auto max-w-6xl lg:grid lg:grid-cols-[1.3fr_1fr] lg:items-end lg:gap-8">
        <div className="relative z-10 px-5 pt-1 md:pt-7 lg:pb-24 lg:pt-6 [@media(min-width:1024px)_and_(max-height:820px)]:pt-2 [@media(min-width:1024px)_and_(max-height:820px)]:pb-16">
          <p className={eyebrow}>Accra ⇄ Mauritius</p>
          <h1 className="mt-1.5 font-display text-[clamp(26px,8.8vw,38px)] leading-[1.08] md:mt-2.5 text-ink md:text-[56px] lg:text-[58px] xl:text-[62px] [@media(min-width:1024px)_and_(max-height:820px)]:text-[48px] [@media(min-width:1024px)_and_(max-height:820px)]:mt-1.5">Send what matters.<span className="mt-0.5 block text-[clamp(18px,5.6vw,24px)] leading-[1.2] md:mt-0 md:text-[length:inherit] md:leading-[inherit]">Without the expensive shipping.</span></h1>
          <p className="mt-2 max-w-[350px] font-body text-[14px] leading-snug text-slate md:mt-3 md:leading-normal md:max-w-[440px] md:text-[18px] lg:max-w-[560px]">Connect with trusted travelers already heading your way and get your parcels delivered across borders for less.</p>
          <div className="mt-6 hidden max-w-[520px] lg:block [@media(min-width:1024px)_and_(max-height:820px)]:mt-4"><BookingCard tripsThisMonth={tripsThisMonth} /><WaitlistLink className="mt-2" /></div>
        </div>
        <div className="relative h-[clamp(225px,calc(100svh-448px),430px)] md:h-[560px] lg:mt-0 lg:h-[600px] lg:self-start">
          <img src={heroArt} alt="A plane climbing above a stack of sealed parcels" className="hero-art absolute bottom-5 left-1/2 aspect-[390/457] h-[calc(100%+22px)] w-auto max-w-none -translate-x-1/2 object-cover md:bottom-[30px] md:aspect-auto md:h-[540px] md:w-[460px] lg:h-[570px] lg:w-[486px]" />
          <style>{`.hero-art{-webkit-mask-image:linear-gradient(180deg,transparent 0,#000 16%),linear-gradient(90deg,transparent 0,#000 18%,#000 82%,transparent 100%);-webkit-mask-composite:source-in;mask-image:linear-gradient(180deg,transparent 0,#000 16%),linear-gradient(90deg,transparent 0,#000 18%,#000 82%,transparent 100%);mask-composite:intersect}
@media (min-width:1024px){.hero-art{-webkit-mask-image:linear-gradient(180deg,transparent 0,#000 16%,#000 84%,transparent 100%),linear-gradient(90deg,transparent 0,#000 18%,#000 82%,transparent 100%);mask-image:linear-gradient(180deg,transparent 0,#000 16%,#000 84%,transparent 100%),linear-gradient(90deg,transparent 0,#000 18%,#000 82%,transparent 100%)}}`}</style>
        </div>
      </div>
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-[31px] bg-[#F6CF8B]" />
    </div>
    <div className="relative mx-auto -mt-11 max-w-md px-4 md:-mt-[90px] md:max-w-2xl md:px-5 lg:hidden"><BookingCard tripsThisMonth={tripsThisMonth} /><WaitlistLink className="mt-2" /></div>
  </section>
);

const OpenTrips = ({ trips }: { trips: Trip[] | null }) => {
  const { user, profile } = useAuth();
  if (!trips || trips.length === 0) return null;
  // Not signed in: create an account first (log in from there), then land on the trips.
  // Signed in: senders see the trips to book; travelers and admins go to their own home.
  const tripLink = !user ? startLink(false, "/sender/trips")
    : profile?.role === "Traveller" ? "/traveler" : profile?.role === "Admin" ? "/admin" : "/sender/trips";
  return (
    <section className="mx-auto max-w-6xl px-5 pb-10 pt-7">
      <div className="mb-2.5 flex items-center justify-between">
        <p className={eyebrow}>Open trips</p>
        <Link to={startLink(!!user, "/sender/trips")} className="min-h-11 inline-flex items-center font-body text-[13px] font-bold text-ink">See all →</Link>
      </div>
      <div className="grid gap-2.5 md:grid-cols-3">
        {trips.slice(0, 3).map((t, i) => (
          <Link key={i} to={tripLink} aria-label={`${code3(t.origin_city)} to ${code3(t.destination_city)}, ${Number(t.available_kg)} kg free. See this trip`} className={`${card} flex items-center justify-between p-3.5 transition-transform hover:-translate-y-0.5 hover:border-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass`}>
            <div>
              <p className="font-body text-[15px] font-extrabold text-ink">{code3(t.origin_city)} → {code3(t.destination_city)}</p>
              <p className="font-body text-[13px] text-slate">{new Date(t.departure_date + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · {Number(t.available_kg)} kg free</p>
            </div>
            <span className="rounded-full bg-forest px-2.5 py-1 font-body text-[12px] font-bold text-white">Space open</span>
          </Link>
        ))}
      </div>
    </section>
  );
};

const STEPS = {
  Sending: [
    ["Book a traveler", "Pick a flight. Fixed price, all in."],
    ["Pay EBAN", "Your money is held until the parcel lands."],
    ["Hand it over", "To EBAN, who checks and seals it. Or to the traveler, with no agent."],
    ["Collect it in Mauritius", "Give your 4-digit code, and it's yours."],
  ],
  Carrying: [
    ["Post your trip", "Your flight date and how many kg you can spare."],
    ["Accept a parcel", "See what it is before you say yes."],
    ["Collect it sealed", "EBAN hands it to you at the airport, checked and sealed."],
    ["Hand it to EBAN and get paid", "At arrivals in Mauritius. We pay you by bank transfer."],
  ],
} as const;

const StepList = ({ k, prices }: { k: keyof typeof STEPS; prices: string }) => (
  <ol>
    {STEPS[k].map(([t, s], i) => (
      <li key={t} className="flex gap-3.5 border-b border-line py-3.5 last:border-0">
        <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-ink font-body text-[14px] font-extrabold text-brass">{i + 1}</span>
        <span><b className="block font-body text-[16px] text-ink">{t}</b><span className="font-body text-[15px] text-slate">{i === 0 && k === "Sending" ? `Pick a flight. Fixed price, ${prices}.` : s}</span></span>
      </li>
    ))}
  </ol>
);

const HowItWorks = ({ prices }: { prices: string }) => {
  const [tab, setTab] = useState<keyof typeof STEPS>("Sending");
  return (
    <section id="how" className="mx-auto max-w-6xl scroll-mt-4 px-5 py-10 lg:py-16">
      <div className="max-w-3xl lg:hidden">
        <p className={eyebrow}>How it works</p>
        <div className="mb-1.5 mt-3 flex rounded-full bg-[#F5EFE3] p-1" role="tablist" aria-label="How it works">
          {(Object.keys(STEPS) as (keyof typeof STEPS)[]).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`min-h-11 flex-1 rounded-full font-body text-[14px] font-extrabold ${tab === k ? "bg-ink text-paper" : "text-ink"}`}>{k}</button>
          ))}
        </div>
        <StepList k={tab} prices={prices} />
      </div>
      <div className="hidden lg:block">
        <p className={eyebrow}>How it works</p>
        <h2 className="mb-6 mt-2 font-display text-[40px] leading-[1.1] text-ink">Four steps, either way.</h2>
        <div className="grid grid-cols-2 gap-8">
          {(Object.keys(STEPS) as (keyof typeof STEPS)[]).map((k) => (
            <div key={k} className={`${card} p-6`}>
              <p className="font-body text-[13px] font-extrabold uppercase tracking-[0.14em] text-brass-deep">{k === "Sending" ? "If you're sending" : "If you're flying"}</p>
              <StepList k={k} prices={prices} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

const SafeByDesign = () => (
  <section id="safety" className="relative flex min-h-[844px] flex-col justify-end overflow-hidden bg-ink bg-no-repeat lg:min-h-[720px]"
    style={{ backgroundImage: `url(${safePhoto})`, backgroundSize: "cover", backgroundPosition: "62% top" }}>
    <div aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(180deg,rgba(12,17,25,.15) 0%,rgba(12,17,25,.2) 40%,rgba(12,17,25,.8) 58%,rgba(12,17,25,.92) 100%)" }} />
    <div className="relative mx-auto w-full max-w-6xl px-5 pb-11 pt-14 text-paper">
      <p className="font-body text-[11px] font-extrabold uppercase tracking-[0.16em] text-brass">Safe by design</p>
      <h2 className="mb-3 mt-2 font-display text-[30px] leading-[1.1] md:text-[44px]">A fence around your parcel.</h2>
      <ul className="max-w-xl">
        {[["ID-checked travelers", "Every traveler passes an ID and face check."], ["Checked before it flies", "An EBAN agent checks and seals it, or the traveler checks it with you."], ["Money held till it lands", "EBAN pays the traveler only after the parcel lands."]].map(([t, s]) => (
          <li key={t} className="flex items-start gap-3 py-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-forest text-white"><Check className="h-3 w-3" aria-hidden /></span>
            <span><b className="block font-body text-[16px]">{t}</b><span className="font-body text-[14px] text-[#A9AFB8]">{s}</span></span>
          </li>
        ))}
      </ul>
    </div>
  </section>
);

const Prices = () => {
  const { user } = useAuth();
  const { rates } = useCurrency();
  const [kgText, setKgText] = useState("2");
  const [mode, setMode] = useAgentMode();
  const p = usePriceFor(kgText, mode);
  const r = p.pricing.route;
  const set = (v: number) => setKgText(String(Math.max(0.5, Math.round(v * 2) / 2)));
  // Beside the price on wide screens, under it on phones, so the switch and the price stay put.
  const notes = (
    <ul className="space-y-3">
      {(mode === "direct"
        ? ["You meet the traveler and hand it over yourself", "The traveler checks every item on your list with you", "You agree where to meet in the chat", "ID-checked travelers only", "Your money held until it lands"]
        : ["Checked against your list and photos at drop-off", "Weighed, photographed and sealed with a numbered EBAN seal", "Handed over by EBAN at both airports", "Your money held until it lands", "An EBAN agent to chat, call or WhatsApp"]).map((t) => (
        <li key={t} className="flex items-start gap-3 font-body text-[16px] text-ink">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-forest text-white"><Check className="h-3 w-3" aria-hidden /></span>{t}
        </li>
      ))}
    </ul>
  );
  return (
    <section id="prices" className="mx-auto max-w-6xl scroll-mt-4 px-5 py-10 lg:py-16"><div className="max-w-3xl lg:grid lg:max-w-none lg:grid-cols-[minmax(0,1fr)_480px] lg:items-start lg:gap-14">
      <div>
      <p className={eyebrow}>Prices</p>
      <h2 className="mb-3 mt-2 font-display text-[30px] leading-[1.1] text-ink md:text-[40px]">Check out our prices.</h2>
      <p className="mb-3.5 font-body text-[15px] text-slate">Type any weight. The price is fixed: no bidding, no hidden fees.</p>
      <div className="mt-6 hidden lg:block">{notes}</div>
      </div>
      <div className={`${card} p-[18px] lg:p-6`}>
        <div className="flex items-center justify-between">
          <b className="font-body text-[15px] text-ink">Price converter</b>
          <span className="rounded-full bg-[#F5EFE3] px-2.5 py-1 font-body text-[12px] font-bold text-ink">{code3(r.origin_city)} → {code3(r.destination_city)}</span>
        </div>
        <div className="mt-3.5"><AgentSwitch mode={mode} setMode={setMode} pricing={p.pricing} /></div>
        <label htmlFor="kg2" className="mb-1.5 mt-3.5 block font-body text-[13px] font-bold text-slate">Parcel weight</label>
        <div className="flex gap-2">
          <button type="button" onClick={() => set((parseFloat(kgText) || 1) - 0.5)} aria-label="Less weight" className="flex h-14 w-[52px] items-center justify-center rounded-xl bg-[#F5EFE3] text-ink"><Minus className="h-5 w-5" /></button>
          <div className="flex h-14 flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-ink bg-white">
            <input id="kg2" type="number" min="0.5" step="0.5" inputMode="decimal" value={kgText} onChange={(e) => setKgText(e.target.value)}
              className="w-20 border-0 bg-transparent p-0 text-right font-body text-[24px] font-extrabold text-ink outline-none" />
            <b className="font-body text-[18px] text-ink">kg</b>
          </div>
          <button type="button" onClick={() => set((parseFloat(kgText) || 0) + 0.5)} aria-label="More weight" className="flex h-14 w-[52px] items-center justify-center rounded-xl bg-[#F5EFE3] text-ink"><Plus className="h-5 w-5" /></button>
        </div>
        <div className="mt-3.5 rounded-xl bg-ink p-4 text-paper">
          <p className="font-body text-[11px] font-extrabold tracking-[0.12em] text-brass">ALL IN · {mode === "direct" ? "NO AGENT" : "WITH AN EBAN AGENT"}</p>
          <p className="flex items-baseline gap-2"><span className="font-display text-[44px] leading-tight">{p.kg > 0 ? `$${p.total.toLocaleString("en-US")}` : "—"}</span>{p.kg > 0 && <span className="font-body text-[14px] text-[#C9CED6]">≈ {formatMoney(p.total, "MUR", rates)}</span>}</p>
          <p className="font-body text-[13px] text-[#C9CED6]">{mode === "direct" ? "You meet the traveler, who checks it with you. EBAN holds your money until it lands." : "We check it, seal it and hand it to the traveler."}</p>
        </div>
        {p.kg > 0 && <RupeesOnly usd={p.total} className="mt-2.5" />}
        {p.n > 1 && <p className="mt-2.5 rounded-xl bg-[#F5EFE3] px-3 py-2.5 font-body text-[13px] text-ink">Over {p.max} kg goes as {p.n} parcels (one checked bag each). This is the total for all {p.n}.</p>}
        <Link to={startLink(!!user, "/sender/new-request")} className="mt-3.5 flex h-[52px] items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink">Send a parcel <ArrowRight className="h-4 w-4" aria-hidden /></Link>
      </div>
      <div className="mt-5 px-1 lg:hidden">{notes}</div>
    </div></section>
  );
};

const FAQS = [
  ["What is EBAN?", "EBAN connects people sending parcels from Accra to Mauritius with ID-checked travelers who have spare luggage space on a flight they're already taking. You can have an EBAN agent check and seal your parcel, or hand it to the traveler yourself. Either way, EBAN holds your payment until it lands."],
  ["How are travelers verified?", "Every traveler sends a photo of their passport or national ID and takes a short face check. The EBAN team reviews both, and only approved travelers can carry parcels."],
  ["What can't I send?", "No cash, gold, medicines without a prescription, batteries, or anything illegal, dangerous or restricted by the airline or customs. With an EBAN agent, we open and check your parcel at drop-off and refuse anything that isn't allowed. With no agent, the traveler checks it with you and can refuse it."],
  ["What if something goes wrong?", "Message your EBAN agent in the app or tap Report an issue. EBAN keeps holding your payment while the team looks into it, and refunds you if EBAN can't take or deliver your parcel."],
  ["What is the refund policy?", "Cancel after paying but before drop-off and you get the traveler's part plus $5 back. If what you bring doesn't match your description or photos, or isn't allowed, EBAN refuses it and refunds the traveler's part. With no agent, if you cancel on the drop-off day, or the traveler refuses a parcel that isn't what you listed, you get everything back except $8 (up to 5 kg) or $10 (heavier). If the traveler or EBAN cancels, or your parcel is lost or damaged, you get everything back."],
  ["What does the EBAN part of my price cover?", "Checking your parcel against your description and photos at drop-off, weighing and photographing it, sealing it with a numbered EBAN seal, the handovers at both airports, keeping it safe until pick-up, holding your money until it lands, and an EBAN agent you can chat with, call or WhatsApp."],
  ["How do I pay?", "Once a traveler accepts, you pay EBAN in Mauritian rupees by bank transfer, with your reference, and upload the receipt. Rupees only for now: if you have no rupee account, someone in Mauritius can pay for you. EBAN confirms it and holds the money until the parcel lands."],
] as const;

const Faq = () => (
  <section id="faq" className="mx-auto max-w-6xl scroll-mt-4 px-5 py-10 lg:py-16"><div className="max-w-3xl lg:grid lg:max-w-none lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-14">
    <div className="lg:sticky lg:top-8">
      <p className={eyebrow}>Help</p>
      <h2 className="mb-3 mt-2 font-display text-[30px] leading-[1.1] text-ink md:text-[40px]">Questions, answered.</h2>
      <p className="font-body text-[15px] text-slate">How sending works, how travelers are checked, and how payments work.</p>
      <div className="mt-6 hidden lg:block"><StillStuck /></div>
    </div>
    <div>
      <Accordion type="single" collapsible className="mt-4 lg:mt-0">
        {FAQS.map(([q, a]) => (
          <AccordionItem key={q} value={q} className="border-line">
            <AccordionTrigger className="text-left font-display text-[19px] font-normal text-ink hover:no-underline">{q}</AccordionTrigger>
            <AccordionContent className="font-body text-[15px] text-slate">{a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      <div className="mt-6 lg:hidden"><StillStuck /></div>
    </div>
  </div></section>
);

const StillStuck = () => (
  <div className="rounded-2xl bg-ink p-5 text-paper">
    <p className="font-body text-[16px] font-bold">Still stuck? Talk to a person.</p>
    <p className="font-body text-[14px] text-[#C9CED6]">Our team answers on WhatsApp.</p>
    <a href={SUPPORT_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="mt-3 flex h-[52px] items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink">Contact support on WhatsApp <ArrowRight className="h-4 w-4" aria-hidden /></a>
  </div>
);

const Cta = () => {
  const { user } = useAuth();
  return (
    <section className="bg-brass">
      <div className="mx-auto max-w-6xl px-5 py-11 lg:py-14"><div className="max-w-3xl lg:flex lg:max-w-none lg:items-center lg:justify-between lg:gap-10">
        <div>
          <h2 className="font-display text-[30px] leading-[1.1] text-ink md:text-[40px]">Closer to home.<span className="block">Further together.</span></h2>
          <p className="mt-3 font-body text-[15px] font-semibold text-ink md:text-[17px]">Send for less, or earn as you travel.</p>
        </div>
        <div className="mt-5 grid gap-2.5 sm:grid-cols-2 lg:mt-0 lg:w-[460px] lg:shrink-0">
          <Link to={startLink(!!user, "/sender/new-request")} className="flex h-[52px] items-center justify-center gap-2 rounded-xl bg-ink font-body text-[16px] font-extrabold text-paper">Send a parcel <ArrowRight className="h-4 w-4" aria-hidden /></Link>
          <Link to="/signup?as=traveler&next=/traveler/new-trip" className="flex h-[52px] items-center justify-center rounded-xl border-[1.5px] border-ink font-body text-[16px] font-extrabold text-ink">Earn as a traveler</Link>
        </div>
      </div></div>
      <div aria-hidden className="h-1.5" style={KENTE} />
    </section>
  );
};

const Footer = () => (
  <footer className="bg-[#FBF7EF]">
    <div className="mx-auto max-w-6xl px-5 pb-9 pt-7">
      <EbanWordmark className="h-10" label />
      <p className="mt-1 flex flex-wrap gap-x-1 font-body text-[13px] text-slate">
        <span>Accra ⇄ Mauritius ·</span>
        <a href="#waitlist" className="underline-offset-2 hover:underline">Other routes</a><span>·</span>
        <a href={SUPPORT_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">Support</a><span>·</span>
        <a href="#faq" className="underline-offset-2 hover:underline">Rules</a><span>·</span>
        <Link to="/terms" className="underline-offset-2 hover:underline">Terms</Link><span>·</span>
        <Link to="/privacy" className="underline-offset-2 hover:underline">Privacy</Link><span>·</span>
        <Link to="/login" className="underline-offset-2 hover:underline">Log in</Link>
      </p>
      <p className="mt-3 font-body text-[12px] text-slate/80">© {new Date().getFullYear()} EBAN.</p>
    </div>
  </footer>
);

const Index = () => {
  const { user, profile, loading } = useAuth();
  const [searchParams] = useSearchParams();
  const trips = useOpenTrips();
  const pricing = usePricing();
  const now = new Date();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
  const thisMonth = trips ? trips.filter((t) => t.departure_date <= monthEnd).length : null;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper">
        <img src={ebanSymbol} alt="Loading EBAN" className="h-10 w-10 animate-pulse" />
      </div>
    );
  }

  if (user && profile?.role && searchParams.get("view") !== "site") {
    if (profile.role === "Admin") return <Navigate to="/admin" replace />;
    if (profile.role === "Traveller") return <Navigate to="/traveler" replace />;
    if (profile.role === "Sender") return <Navigate to="/sender/requests" replace />;
  }

  return (
    <div className="min-h-screen bg-[#FBF7EF] text-ink">
      <Hero tripsThisMonth={thisMonth} />
      <OpenTrips trips={trips} />
      <HowItWorks prices={`from $${Math.round(quote(1, pricing.direct.on ? "direct" : "eban_checked", pricing).total)}${pricing.direct.on ? ` with no agent, $${Math.round(quote(1, "eban_checked", pricing).total)} with one` : " all in"}`} />
      <SafeByDesign />
      <Prices />
      <Faq />
      <RouteWaitlist />
      <Cta />
      <Footer />
    </div>
  );
};

export default Index;
