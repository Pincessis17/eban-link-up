import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Calendar, Check, Lock, Minus, Plus, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useVerification } from "@/hooks/useVerification";
import { sameCity } from "@/lib/cities";
import { directOk, quote, usePricing, type HandoverMode } from "@/lib/pricing";
import { errMsg } from "@/lib/marketplace";
import { formatMoney, useCurrency } from "@/lib/currency";
import { ItemListPicker, ItemPhotoPicker, itemListProblem, listedItems, uploadItemPhotos, type ListedItem } from "@/components/ItemPhotos";
import { PriceList, SenderHandoverChoice } from "@/components/HandoverChoice";
import { toast } from "@/hooks/use-toast";

const ITEM_TYPES = ["Clothing", "Cosmetics", "Documents", "Electronics", "Food (packaged)", "Gifts", "Other"];
const FLAGS = [
  { key: "fragile", label: "Fragile" },
  { key: "high_value", label: "High value" },
] as const;
const STEPS = ["What", "Where", "Who", "Check"] as const;

type Trip = {
  id: string; origin_city: string; destination_city: string; departure_date: string; available_kg: number;
  traveller_first_name: string | null; traveller_last_initial?: string | null; traveller_verified: boolean | null; is_mine: boolean | null; eban_checked_only?: boolean | null;
};
type Who = "me" | "other";

const field =
  "w-full h-12 bg-white border border-line rounded-xl px-4 font-body text-[15px] text-ink placeholder:text-slate/60 focus:outline-none focus:border-brass focus:ring-2 focus:ring-brass/25";
const smallCaps = "font-body text-[12px] font-bold tracking-[0.12em] uppercase text-slate";
const code = (city: string) => ({ Accra: "ACC", "Port Louis": "MRU" } as Record<string, string>)[city] ?? city.slice(0, 3).toUpperCase();
const shortDate = (d: string) => new Date(d + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const phoneOk = (p: string) => p.replace(/\D/g, "").length >= 7;

const Toggle = ({ options, value, onChange }: { options: readonly (readonly [Who, string])[]; value: Who; onChange: (w: Who) => void }) => (
  <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-paper-2 p-1">
    {options.map(([k, l]) => (
      <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
        className={`min-h-11 rounded-lg font-body text-[14px] font-bold ${value === k ? "bg-ink text-paper" : "text-ink"}`}>{l}</button>
    ))}
  </div>
);

const PersonFields = ({ idp, person, setPerson }: { idp: string; person: { name: string; phone: string }; setPerson: (p: { name: string; phone: string }) => void }) => (
  <div className="mt-3 space-y-3">
    <div>
      <label htmlFor={`${idp}-name`} className={smallCaps}>Their full name</label>
      <input id={`${idp}-name`} className={`${field} mt-1`} value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
    </div>
    <div>
      <label htmlFor={`${idp}-phone`} className={smallCaps}>Their phone (with country code)</label>
      <input id={`${idp}-phone`} type="tel" inputMode="tel" className={`${field} mt-1`} placeholder="+230 5xxx xxxx" value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} />
    </div>
  </div>
);

const BookingForm = () => {
  const { user, profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const pricing = usePricing();
  const { rates, usd } = useCurrency();
  const verification = useVerification();

  const [step, setStep] = useState(0);
  const from = { city: pricing.route.origin_city, country: pricing.route.origin_country };
  const to = { city: pricing.route.destination_city, country: pricing.route.destination_country };
  const [itemType, setItemType] = useState("Clothing");
  const [description, setDescription] = useState("");
  const [kg, setKg] = useState(1);
  const [value, setValue] = useState("");
  const [flags, setFlags] = useState<string[]>([]);
  const [boxPhotos, setPhotos] = useState<File[]>([]);
  const [want, setMode] = useState<HandoverMode>("eban_checked");
  const [items, setItems] = useState<ListedItem[]>([{ name: "", file: null }]);
  const mode: HandoverMode = want === "direct" && directOk(kg, pricing) ? "direct" : "eban_checked";
  const direct = mode === "direct";
  const photos = useMemo(() => (direct ? listedItems(items).files : boxPhotos), [direct, items, boxPhotos]);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  useEffect(() => {
    const u = photos.map((f) => URL.createObjectURL(f));
    setPhotoUrls(u);
    return () => u.forEach((x) => URL.revokeObjectURL(x));
  }, [photos]);
  const [anyDate, setAnyDate] = useState(true);
  const [date, setDate] = useState("");
  const [dropWho, setDropWho] = useState<Who>("me");
  const [dropPerson, setDropPerson] = useState({ name: "", phone: "" });
  const [pickWho, setPickWho] = useState<Who>("other");
  const [pickPerson, setPickPerson] = useState({ name: "", phone: "" });
  const [note, setNote] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    supabase.rpc("browse_open_trips").then(({ data }) => setTrips((data as Trip[]) ?? []));
  }, [user]);

  const matching = useMemo(
    () => trips.filter((t) => !t.is_mine && t.traveller_verified && (!direct || t.eban_checked_only === false) && sameCity(t.origin_city, from.city) && Number(t.available_kg) >= kg),
    [trips, from.city, kg, direct],
  );

  const q = quote(kg, mode, pricing);
  const inside = direct ? listedItems(items).description : description.trim();
  const itemProblem = direct ? itemListProblem(items) : null;
  const maxKg = pricing.maxKg;
  const myName = profile?.full_name || "you";

  const whatOk = inside.length >= 3 && !itemProblem && kg > 0 && kg <= maxKg && value !== "" && Number(value) >= 0 && photos.length > 0;
  const whereOk = anyDate || !!date;
  const whoOk = (direct || dropWho === "me" || (dropPerson.name.trim().length >= 2 && phoneOk(dropPerson.phone)))
    && (pickWho === "me" || (pickPerson.name.trim().length >= 2 && phoneOk(pickPerson.phone)));

  const go = (n: number) => {
    setError(null);
    if (n > 0 && !whatOk) return setError(kg > maxKg ? `EBAN takes parcels up to ${maxKg} kg. Split it into two requests.` : itemProblem ? itemProblem : !photos.length && inside.length >= 3 && value !== "" ? "Add at least one photo of the items." : "Say what's inside, and add its value.");
    if (n > 1 && !whereOk) return setError("Pick a date, or choose Any date.");
    if (n > 2 && !whoOk) return setError("Add the name and phone of each person who isn't you.");
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async () => {
    if (!user) return;
    if (!agreed) return setError("Tick the box to confirm it follows what's allowed.");
    setSaving(true);
    setError(null);
    const { data, error: e } = await supabase
      .from("delivery_requests")
      .insert({
        sender_id: user.id,
        origin_country: from.country, origin_city: from.city,
        destination_country: to.country, destination_city: to.city,
        item_type: itemType, item_description: inside,
        weight_kg: kg, item_value: Number(value) || 0,
        urgency_level: "standard",
        preferred_date: anyDate ? null : date,
        handover_mode: mode,
        special_handling_flags: flags,
        status: "submitted",
      } as any)
      .select("id")
      .single();
    if (e || !data) {
      setSaving(false);
      return setError(errMsg(e, "We couldn't post your request. Please try again."));
    }
    const { error: he } = await (supabase as any).rpc("save_handover_people", {
      p_request_id: data.id,
      p_dropoff_by: direct ? "me" : dropWho, p_dropoff_name: dropPerson.name, p_dropoff_phone: dropPerson.phone,
      p_pickup_by: pickWho, p_recipient_name: pickPerson.name, p_recipient_phone: pickPerson.phone,
      p_pickup_note: note,
    });
    if (he) console.warn("Hand-over details not saved yet", he);
    const failed = await uploadItemPhotos(user.id, data.id, photos, direct ? listedItems(items).names : []);
    if (failed) toast({ title: `${failed} photo${failed > 1 ? "s" : ""} didn't upload`, description: "Add them again on your parcel page. Travelers see your parcel once it has a photo.", variant: "destructive" });
    setSaving(false);
    setDoneId(data.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!authLoading && !user) return null;

  // 9a · checks needed before posting
  if (verification.loaded && !verification.submitted) {
    return (
      <main className="mx-auto max-w-md px-5 py-10">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brass/20"><Lock className="h-6 w-6 text-brass-deep" aria-hidden /></span>
        <h1 className="mt-4 font-display text-[30px] leading-tight text-ink">One quick check first</h1>
        <p className="mt-2 font-body text-[15px] text-slate">Before you post a parcel, send in your passport or ID and a short face check. It takes about 2 minutes, and you can post while we review it.</p>
        <Link to="/verify" className="mt-6 flex h-14 items-center justify-center rounded-xl bg-ink font-body text-[16px] font-bold text-paper">Verify my ID</Link>
        <Link to="/sender/trips" className="mt-2 flex h-12 items-center justify-center font-body text-[14px] font-bold text-slate">See who's flying</Link>
      </main>
    );
  }

  // 9f · Posted
  if (doneId) {
    return (
      <main className="mx-auto max-w-md px-5 py-8">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-forest"><Check className="h-9 w-9 text-paper" aria-hidden /></span>
        <h1 className="mt-5 font-display text-[30px] leading-tight text-ink">Your request is on the board.</h1>
        <p className="mt-2 font-body text-[15px] text-slate">Travelers on {code(from.city)} → {code(to.city)} can see it now. We'll tell you when one accepts. Nothing is charged until then.</p>
        <div className="mt-6 flex items-start justify-between gap-3 rounded-2xl border border-line bg-white p-4">
          <div>
            <p className="font-body text-[16px] font-bold text-ink">{itemType} · {kg} kg</p>
            <p className="font-body text-[12px] text-slate">{code(from.city)} → {code(to.city)} · {anyDate ? "Any date" : shortDate(date)} · {direct ? "No agent" : "EBAN-checked"}</p>
          </div>
          <span className="font-display text-[28px] leading-none text-ink">{usd(q.total)}</span>
        </div>
        {matching.length > 0 && (
          <>
            <p className={`${smallCaps} mt-7`}>Book one directly</p>
            <p className="font-body text-[14px] text-slate">These travelers are already flying your way.</p>
            <ul className="mt-3 space-y-3">
              {matching.slice(0, 3).map((t) => (
                <li key={t.id} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brass font-body text-[14px] font-bold text-ink" aria-hidden>{(t.traveller_first_name?.[0] ?? "T") + (t.traveller_last_initial ?? "")}</span>
                  <span className="flex-1">
                    <span className="block font-body text-[15px] font-bold text-ink">{t.traveller_first_name}{t.traveller_last_initial ? ` ${t.traveller_last_initial}.` : ""}</span>
                    <span className="font-body text-[13px] text-slate">{shortDate(t.departure_date)} · {Number(t.available_kg)} kg left</span>
                  </span>
                  <Link to="/sender/trips" className="flex h-10 items-center rounded-xl bg-brass px-4 font-body text-[14px] font-bold text-ink">Book</Link>
                </li>
              ))}
            </ul>
          </>
        )}
        <button onClick={() => navigate(`/sender/requests/${doneId}`)} className="mt-6 h-14 w-full rounded-xl border-2 border-ink font-body text-[16px] font-bold text-ink">See my parcel</button>
      </main>
    );
  }

  const nextLabel = ["Next: where is it going", "Next: who hands it over", "Next: check and post"][step];

  return (
    <main className="mx-auto max-w-md px-5 pb-48 pt-5 lg:grid lg:max-w-7xl lg:grid-cols-[minmax(0,1fr)_480px] lg:items-start lg:gap-12 xl:grid-cols-[minmax(0,1fr)_520px] lg:px-8 lg:pb-16 lg:pt-10">
      <div className="min-w-0">
      <div className="flex items-center justify-between">
        {step > 0 ? (
          <button type="button" onClick={() => go(step - 1)} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center text-ink"><ArrowLeft className="h-5 w-5" /></button>
        ) : <span />}
        <span className="font-body text-[13px] font-bold text-slate">Step {step + 1} of 4</span>
      </div>
      <h1 className="font-display text-[34px] leading-tight text-ink">Send a parcel</h1>
      <ol className="mt-2 grid grid-cols-4 gap-2" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined}>
            <span className={`block h-1.5 rounded-full ${i <= step ? "bg-ink" : "bg-line"}`} />
            <span className={`mt-1 block font-body text-[12px] font-bold ${i <= step ? "text-ink" : "text-slate"}`}>{i + 1} · {s}</span>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="mt-6 space-y-5">
          <h2 className="font-display text-[22px] text-ink">What are you sending?</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Type of item">
            {ITEM_TYPES.map((t) => (
              <button key={t} type="button" aria-pressed={itemType === t} onClick={() => setItemType(t)}
                className={`min-h-11 rounded-full px-4 font-body text-[14px] font-semibold ${itemType === t ? "bg-ink text-paper" : "bg-paper-2 text-ink"}`}>{t}</button>
            ))}
          </div>
          <div className="flex gap-3">
            <div>
              <p className={smallCaps} id="bf-kg-l">Weight</p>
              <div className="mt-1 flex items-center gap-2" role="group" aria-labelledby="bf-kg-l">
                <button type="button" aria-label="Less" onClick={() => setKg((k) => Math.max(0.5, k - 0.5))} className="flex h-12 w-12 items-center justify-center rounded-xl bg-paper-2 text-ink"><Minus className="h-4 w-4" /></button>
                <span className="flex h-12 min-w-[64px] items-center justify-center rounded-xl border-2 border-ink bg-white px-2 font-body text-[18px] font-bold text-ink" aria-live="polite">{kg} kg</span>
                <button type="button" aria-label="More" onClick={() => setKg((k) => Math.min(maxKg, k + 0.5))} className="flex h-12 w-12 items-center justify-center rounded-xl bg-paper-2 text-ink"><Plus className="h-4 w-4" /></button>
              </div>
            </div>
            <div className="flex-1">
              <label htmlFor="bf-val" className={smallCaps}>Value (USD)</label>
              <input id="bf-val" type="number" inputMode="decimal" min="0" step="1" className={`${field} mt-1`} placeholder="350" value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
          </div>
          {pricing.direct.on ? (
            <SenderHandoverChoice kg={kg} mode={mode} setMode={setMode} pricing={pricing} />
          ) : (
            <div className="flex gap-3 rounded-2xl bg-paper-2 p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brass-deep" aria-hidden />
              <p className="font-body text-[14px] text-ink"><b>EBAN checks and seals it.</b> <span className="text-slate">Drop it at EBAN. We check it, seal it and hand it to the traveler.</span></p>
            </div>
          )}
          <PriceList key={mode} title={direct ? "Prices with no agent" : "Prices with an agent"} mode={mode} side="sender" pricing={pricing} kg={kg} onPick={setKg} note="Airport pick-up in Mauritius is included." />
          {direct ? <ItemListPicker items={items} onChange={setItems} id="bf-item" /> : <>
          <div>
            <label htmlFor="bf-desc" className={smallCaps}>What's inside</label>
            <textarea id="bf-desc" rows={2} className={`${field} mt-1 h-auto resize-none py-3`} placeholder="e.g. Phone in its box, charger, 2 cables" value={description} onChange={(e) => setDescription(e.target.value)} />
            <p className="mt-1 font-body text-[13px] text-slate">Be specific. Travelers decline parcels they can't check. <Link to="/?view=site#safety" className="font-bold text-brass-deep underline">What's allowed</Link></p>
          </div>
          <ItemPhotoPicker files={boxPhotos} onChange={setPhotos} id="bf-photos" />
          </>}
          <div className="flex gap-2">
            {FLAGS.map((f) => {
              const on = flags.includes(f.key);
              return (
                <button key={f.key} type="button" aria-pressed={on} onClick={() => setFlags((x) => (on ? x.filter((k) => k !== f.key) : [...x, f.key]))}
                  className={`flex min-h-11 items-center gap-1.5 rounded-full px-4 font-body text-[14px] font-semibold ${on ? "bg-ink text-paper" : "bg-paper-2 text-ink"}`}>
                  {on && <Check className="h-3.5 w-3.5" aria-hidden />}{f.label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="mt-6 space-y-5">
          <h2 className="font-display text-[22px] text-ink">Where is it going?</h2>
          <div className="rounded-2xl border border-line bg-white p-4">
            <div className="flex items-center gap-3">
              <div className="flex-1 rounded-xl bg-paper-2 p-3">
                <p className={smallCaps}>From</p>
                <p className="font-body text-[26px] font-bold text-ink">{code(from.city)}</p>
                <p className="font-body text-[12px] text-slate">{from.city}, {from.country}</p>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-brass" aria-hidden><ArrowRight className="h-4 w-4" /></span>
              <div className="flex-1 rounded-xl bg-paper-2 p-3 text-right">
                <p className={smallCaps}>To</p>
                <p className="font-body text-[26px] font-bold text-ink">{code(to.city)}</p>
                <p className="font-body text-[12px] text-slate">{to.city}, {to.country}</p>
              </div>
            </div>
            <p className="mt-3 font-body text-[13px] text-slate">EBAN only flies this route for now.</p>
          </div>
          <div>
            <p className={smallCaps}>Needed by</p>
            <div className="mt-2 flex gap-2">
              <button type="button" aria-pressed={anyDate} onClick={() => setAnyDate(true)} className={`min-h-11 rounded-full px-4 font-body text-[14px] font-semibold ${anyDate ? "bg-ink text-paper" : "bg-paper-2 text-ink"}`}>Any date</button>
              <button type="button" aria-pressed={!anyDate} onClick={() => setAnyDate(false)} className={`flex min-h-11 items-center gap-1.5 rounded-full px-4 font-body text-[14px] font-semibold ${!anyDate ? "bg-ink text-paper" : "bg-paper-2 text-ink"}`}><Calendar className="h-4 w-4" aria-hidden /> Pick a date</button>
            </div>
            {anyDate ? (
              <p className="mt-2 font-body text-[13px] text-slate">Any date shows your parcel to every traveler on this route.</p>
            ) : (
              <div className="mt-3">
                <label htmlFor="bf-date" className="sr-only">Needed by</label>
                <input id="bf-date" type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} className={field} />
              </div>
            )}
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="mt-6 space-y-4">
          <div>
            <h2 className="font-display text-[22px] text-ink">Who hands it over?</h2>
            <p className="font-body text-[14px] text-slate">You, or someone you trust, at each end.</p>
          </div>
          {direct ? (
            <p className="rounded-2xl bg-paper-2 p-4 font-body text-[14px] text-ink"><b>You take it to the traveler yourself.</b> <span className="text-slate">After you pay, a chat opens and you both agree where and when to meet.</span></p>
          ) : <fieldset className="rounded-2xl border border-line bg-white p-4">
            <legend className="sr-only">Drop-off in Accra</legend>
            <p className={smallCaps} aria-hidden>Drop-off in {from.city}</p>
            <Toggle options={[["me", "I'll drop it off"], ["other", "Someone else"]]} value={dropWho} onChange={setDropWho} />
            {dropWho === "me" ? <p className="mt-2 font-body text-[13px] text-slate">Bring your ID. EBAN sets the time and place.</p> : <PersonFields idp="drop" person={dropPerson} setPerson={setDropPerson} />}
          </fieldset>}
          <fieldset className="rounded-2xl border border-line bg-white p-4">
            <legend className="sr-only">Pick-up in Mauritius</legend>
            <p className={smallCaps} aria-hidden>Pick-up in {to.country}</p>
            <Toggle options={[["me", "I'll collect it"], ["other", "Someone else"]]} value={pickWho} onChange={setPickWho} />
            {pickWho === "me" ? <p className="mt-2 font-body text-[13px] text-slate">{direct ? "You meet the traveler where you agreed, with your 4-digit code." : "Bring your ID. EBAN shares the pick-up point when it lands."}</p> : <PersonFields idp="pick" person={pickPerson} setPerson={setPickPerson} />}
          </fieldset>
          <div className="flex gap-3 rounded-2xl bg-paper-2 p-4">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate" aria-hidden />
            <p className="font-body text-[14px] text-ink"><b>{direct ? "The traveler sees this only on the pick-up day." : "Only EBAN sees these details."}</b> <span className="text-slate">After you pay, you get a 4-digit code for whoever picks it up.</span></p>
          </div>
          <div>
            <label htmlFor="bf-note" className={smallCaps}>Anything EBAN should know (optional)</label>
            <input id="bf-note" className={`${field} mt-1`} maxLength={300} placeholder="e.g. Handle with care: phone screen" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="mt-6 space-y-4">
          <h2 className="font-display text-[22px] text-ink">Check and post</h2>
          <dl className="divide-y divide-line rounded-2xl border border-line bg-white px-4">
            {([
              ["Parcel", `${itemType} · ${kg} kg · ${usd(Number(value) || 0)}`, [inside, ...flags.map((f) => FLAGS.find((x) => x.key === f)?.label), `${photos.length} photo${photos.length > 1 ? "s" : ""}`].filter(Boolean).join(" · "), 0],
              ["Route", `${code(from.city)} → ${code(to.city)} · ${anyDate ? "Any date" : shortDate(date)}`, "", 1],
              ["Handover", direct ? "No agent: you meet the traveler" : "At EBAN: we check it and seal it", "", 0],
              [`Drop-off in ${from.city}`, direct || dropWho === "me" ? `You (${myName})` : `${dropPerson.name} · ${dropPerson.phone}`, "", 2],
              [`Pick-up in ${to.country}`, pickWho === "me" ? `You (${myName})` : `${pickPerson.name} · ${pickPerson.phone}`, "", 2],
            ] as const).map(([k, v, sub, edit]) => (
              <div key={k} className="flex items-start justify-between gap-3 py-3">
                <div>
                  <dt className={smallCaps}>{k}</dt>
                  <dd className="font-body text-[15px] font-bold text-ink">{v}</dd>
                  {sub && <dd className="font-body text-[13px] text-slate">{sub}</dd>}
                </div>
                {edit !== null && <button type="button" onClick={() => go(edit)} className="min-h-11 font-body text-[14px] font-bold text-brass-deep">Edit</button>}
              </div>
            ))}
          </dl>
          <div className="rounded-2xl bg-ink p-4 font-body">
            <div className="flex items-end justify-between">
              <p className="text-[12px] font-bold tracking-[0.12em] text-brass">YOU PAY</p>
              <p className="font-display text-[34px] leading-none text-paper">{usd(q.total)}</p>
            </div>
            <p className="mt-2 text-[13px] text-paper/70">One price. EBAN holds it until your parcel arrives.</p>
          </div>
          <label className="flex min-h-11 items-center gap-3 font-body text-[14px] text-ink">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="h-5 w-5 accent-ink" />
            <span>It follows <Link to="/?view=site#safety" className="underline">what's allowed</Link> and EBAN's <Link to="/terms" className="underline">Terms</Link>.</span>
          </label>
        </section>
      )}

      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 font-body text-[14px] text-red-800">{error}</p>}
      </div>

      {/* Desktop: the parcel and the price stay in view on the right. */}
      <aside className="sticky top-24 hidden lg:block" aria-label="Your parcel">
        <div className="overflow-hidden rounded-3xl border border-line bg-white shadow-[0_1px_0_#E4DCCB,0_24px_48px_-28px_rgba(12,17,25,.45)]">
          <div className="flex items-start justify-between gap-4 bg-[#F5EFE3] px-7 pb-5 pt-6">
            <div>
              <p className={smallCaps}>Your parcel</p>
              <p className="mt-1 font-display text-[30px] leading-tight text-ink">{itemType} · {kg} kg</p>
              <p className="mt-0.5 font-body text-[15px] text-slate">{anyDate ? "Any date" : date ? shortDate(date) : "Date not picked"}</p>
            </div>
            <div className="flex items-center gap-2 rounded-2xl bg-white px-4 py-3 font-body text-[18px] font-extrabold text-ink shadow-sm">{code(from.city)} <span className="text-brass">→</span> {code(to.city)}</div>
          </div>
          <div className="px-7 py-5">
            <p className={smallCaps}>Photos of the items</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {[0, 1, 2].map((k) => (
                <div key={k} className={`flex aspect-[4/3] items-center justify-center rounded-xl ${photos[k] ? "overflow-hidden" : "border-2 border-dashed border-line bg-paper"}`}>
                  {photos[k] ? <img src={photoUrls[k]} alt="" className="h-full w-full object-cover" /> : <span className="font-body text-[12px] text-slate">{k === 0 ? "Needed" : "Optional"}</span>}
                </div>
              ))}
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-3">
              {[["What's inside", inside || "Not filled in yet"], ["Value", value !== "" ? usd(Number(value) || 0) : "Not filled in yet"], ["Drop-off", direct ? "You agree in the chat" : `At EBAN, ${from.city}`], ["Handover", direct ? "No agent" : "Checked and sealed"]].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-paper p-3.5">
                  <dt className="font-body text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate">{k}</dt>
                  <dd className={`mt-1 font-body text-[15px] font-bold ${v === "Not filled in yet" ? "text-[#A33327]" : "text-ink"}`}>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 rounded-2xl bg-ink p-5 text-paper">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="font-body text-[11px] font-extrabold tracking-[0.12em] text-brass">YOU PAY · ALL IN</p>
                  <p className="mt-1 font-display text-[52px] leading-none">{usd(q.total)}</p>
                </div>
                <p className="text-right font-body text-[14px] text-paper/70">≈ {formatMoney(q.total, "MUR", rates)}<br />held by EBAN<br />until it arrives</p>
              </div>
            </div>
            {step < 3 ? (
              <button type="button" onClick={() => go(step + 1)} className="mt-5 flex h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-ink font-body text-[17px] font-bold text-paper">
                {nextLabel} <ArrowRight className="h-5 w-5" aria-hidden />
              </button>
            ) : (
              <button type="button" disabled={saving} onClick={submit} className="mt-5 flex h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-brass font-body text-[17px] font-bold text-ink disabled:opacity-60">
                {saving ? "Posting…" : <>Post my request <ArrowRight className="h-5 w-5" aria-hidden /></>}
              </button>
            )}
            <ol className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4">
              {[["1", "A traveler accepts", "Nothing is charged until then"], ["2", "You pay EBAN", "Held until it lands"], direct ? ["3", "Meet the traveler", "You agree where in the chat"] : ["3", "Drop it at EBAN", "We check and seal it"]].map(([n, t, sub]) => (
                <li key={n}>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brass font-body text-[13px] font-extrabold text-ink">{n}</span>
                  <p className="mt-2 font-body text-[14px] font-bold text-ink">{t}</p>
                  <p className="font-body text-[12px] text-slate">{sub}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </aside>

      <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-line bg-paper/95 backdrop-blur lg:hidden">
        <div className="mx-auto max-w-md px-5 py-3">
          {step < 3 && (
            <div className="mb-2 flex items-end justify-between">
              <div>
                <p className={smallCaps}>You pay</p>
                <p className="font-display text-[26px] leading-none text-ink">{usd(q.total)} <span className="font-body text-[13px] text-slate">≈ {formatMoney(q.total, "MUR", rates)}</span></p>
              </div>
              <p className="text-right font-body text-[12px] text-slate">One price, held by EBAN<br />until it arrives.</p>
            </div>
          )}
          {step < 3 ? (
            <button type="button" onClick={() => go(step + 1)} className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-ink font-body text-[16px] font-bold text-paper">
              {nextLabel} <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          ) : (
            <>
              <button type="button" disabled={saving} onClick={submit} className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-bold text-ink disabled:opacity-60">
                {saving ? "Posting…" : <>Post my request <ArrowRight className="h-4 w-4" aria-hidden /></>}
              </button>
              <p className="mt-1.5 text-center font-body text-[12px] text-slate">Nothing is charged until a traveler accepts.</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
};

export default BookingForm;
