import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Calendar, Check, Minus, Plane, Plus, ShieldCheck, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { toast } from "@/hooks/use-toast";
import { SenderNav } from "@/components/SenderNav";
import { EmptyIllustration } from "@/components/EmptyIllustration";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { errMsg } from "@/lib/marketplace";
import { directOk, quote as priceQuote, usePricing, type HandoverMode } from "@/lib/pricing";
import { formatMoney, useCurrency } from "@/lib/currency";
import { useLiveTick } from "@/lib/liveRefresh";
import { useVerification } from "@/hooks/useVerification";
import { useAuth } from "@/hooks/useAuth";
import { ItemListPicker, ItemPhotoPicker, itemListProblem, listedItems, uploadItemPhotos, type ListedItem } from "@/components/ItemPhotos";
import { PriceList, SenderHandoverChoice } from "@/components/HandoverChoice";

type OpenTrip = Database["public"]["Functions"]["browse_open_trips"]["Returns"][number];
type Who = "me" | "other";

const ITEM_TYPES = ["Clothing", "Cosmetics", "Documents", "Electronics", "Food (packaged)", "Gifts", "Other"];
const field =
  "w-full h-12 bg-white border border-line rounded-xl px-4 font-body text-[15px] text-ink placeholder:text-slate/60 focus:outline-none focus:border-brass focus:ring-2 focus:ring-brass/25";
const smallCaps = "font-body text-[12px] font-bold tracking-[0.12em] uppercase text-slate";

const shortDate = (d: string) => new Date(d + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const travelerName = (t: OpenTrip) => `${t.traveller_first_name}${t.traveller_last_initial ? ` ${t.traveller_last_initial}.` : ""}`;
const initials = (t: OpenTrip) => `${t.traveller_first_name?.[0] ?? "T"}${t.traveller_last_initial ?? ""}`.toUpperCase();
const code = (city: string) => ({ Accra: "ACC", "Port Louis": "MRU" } as Record<string, string>)[city] ?? city.slice(0, 3).toUpperCase();
const phoneOk = (p: string) => p.replace(/\D/g, "").length >= 7;

/** "Me / someone else" for one end of the trip, with name and phone when it's someone else. */
const PersonPicker = ({ title, meLabel, help, who, setWho, person, setPerson, idp }: {
  title: string; meLabel: string; help: string; who: Who; setWho: (w: Who) => void;
  person: { name: string; phone: string }; setPerson: (p: { name: string; phone: string }) => void; idp: string;
}) => (
  <fieldset className="rounded-2xl border border-line bg-white p-4">
    <legend className="sr-only">{title}</legend>
    <p className={smallCaps} aria-hidden>{title}</p>
    <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-paper-2 p-1">
      {([["me", meLabel], ["other", "Someone else"]] as const).map(([k, l]) => (
        <button key={k} type="button" aria-pressed={who === k} onClick={() => setWho(k)}
          className={`min-h-11 rounded-lg font-body text-[14px] font-bold ${who === k ? "bg-ink text-paper" : "text-ink"}`}>{l}</button>
      ))}
    </div>
    {who === "me" ? (
      <p className="mt-2 font-body text-[13px] text-slate">{help}</p>
    ) : (
      <div className="mt-3 space-y-3">
        <div>
          <label htmlFor={`${idp}-name`} className={smallCaps}>Their full name</label>
          <input id={`${idp}-name`} className={`${field} mt-1`} autoComplete="off" value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
        </div>
        <div>
          <label htmlFor={`${idp}-phone`} className={smallCaps}>Their phone (with country code)</label>
          <input id={`${idp}-phone`} type="tel" inputMode="tel" className={`${field} mt-1`} placeholder="+230 5xxx xxxx" value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} />
        </div>
      </div>
    )}
  </fieldset>
);

const SenderBrowseTrips = () => {
  const navigate = useNavigate();
  const pricing = usePricing();
  const { rates, usd } = useCurrency();
  const verification = useVerification();
  const [trips, setTrips] = useState<OpenTrip[]>([]);
  const [loading, setLoading] = useState(true);
  const [booking, setBooking] = useState<OpenTrip | null>(null);
  const [saving, setSaving] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const { user } = useAuth();
  const [sent, setSent] = useState<{ id: string; trip: OpenTrip; kg: number; type: string; total: number; mode: HandoverMode } | null>(null);
  const [want, setMode] = useState<HandoverMode>("eban_checked");
  const [items, setItems] = useState<ListedItem[]>([{ name: "", file: null }]);
  const [form, setForm] = useState({ itemType: "Clothing", description: "", weight: 1, value: "" });
  const [dropWho, setDropWho] = useState<Who>("me");
  const [dropPerson, setDropPerson] = useState({ name: "", phone: "" });
  const [pickWho, setPickWho] = useState<Who>("other");
  const [pickPerson, setPickPerson] = useState({ name: "", phone: "" });
  const [error, setError] = useState<string | null>(null);

  const live = useLiveTick();
  useEffect(() => {
    supabase.rpc("browse_open_trips").then(({ data, error }) => {
      if (error) toast({ title: "Couldn't load trips", description: errMsg(error), variant: "destructive" });
      setTrips(data ?? []);
      setLoading(false);
    });
  }, [live]);

  const fromPrice = priceQuote(1, "eban_checked", pricing).total;
  const kg = form.weight;
  const closed = booking?.eban_checked_only !== false ? `${booking?.traveller_first_name ?? "This traveler"} only takes parcels checked by EBAN` : null;
  // "No agent" only counts when this traveler and this weight allow it.
  const mode: HandoverMode = want === "direct" && !closed && directOk(kg, pricing) ? "direct" : "eban_checked";
  const direct = mode === "direct";
  const total = kg > 0 ? priceQuote(kg, mode, pricing).total : 0;
  const maxForTrip = booking ? Math.min(Number(booking.available_kg), pricing.maxKg) : pricing.maxKg;

  const blockedReason = (t: OpenTrip) => {
    if (t.is_mine) return "Your own trip";
    if (!t.traveller_verified) return "Can't book yet";
    return null;
  };

  const open = (t: OpenTrip) => {
    setError(null);
    setForm((f) => ({ ...f, weight: Math.min(f.weight || 1, Number(t.available_kg)) }));
    setBooking(t);
  };

  const step = (d: number) => setForm((f) => ({ ...f, weight: Math.max(0.5, Math.min(maxForTrip, Math.round((f.weight + d) * 2) / 2)) }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    setError(null);
    const list = listedItems(items);
    if (direct) {
      const problem = itemListProblem(items);
      if (problem) return setError(problem);
    } else {
      if (form.description.trim().length < 3) return setError("Say what's inside the parcel.");
      if (!photos.length) return setError("Add at least one photo of the items.");
    }
    if (form.value === "" || Number(form.value) < 0) return setError("Add what the parcel is worth in dollars.");
    if (kg <= 0 || kg > maxForTrip) return setError(`This trip has ${booking.available_kg} kg left.`);
    if (!direct && dropWho === "other" && (dropPerson.name.trim().length < 2 || !phoneOk(dropPerson.phone))) return setError("Add the name and phone of the person dropping it off.");
    if (pickWho === "other" && (pickPerson.name.trim().length < 2 || !phoneOk(pickPerson.phone))) return setError("Add the name and phone of the person collecting it.");
    setSaving(true);
    const { data, error: be } = await (supabase as any).rpc("book_trip", {
      p_trip_id: booking.id,
      p_item_type: form.itemType,
      p_item_description: direct ? list.description : form.description.trim(),
      p_weight_kg: kg,
      p_item_value: Number(form.value) || 0,
      p_flags: [],
      p_handover_mode: mode,
    });
    if (be || !data) {
      setSaving(false);
      return setError(errMsg(be, "We couldn't send the booking. Please try again."));
    }
    const { error: he } = await (supabase as any).rpc("save_handover_people", {
      p_request_id: data,
      p_dropoff_by: direct ? "me" : dropWho, p_dropoff_name: dropPerson.name, p_dropoff_phone: dropPerson.phone,
      p_pickup_by: pickWho, p_recipient_name: pickPerson.name, p_recipient_phone: pickPerson.phone,
      p_pickup_note: null,
    });
    const failed = !user ? 1 : direct ? await uploadItemPhotos(user.id, data, list.files, list.names) : await uploadItemPhotos(user.id, data, photos);
    setSaving(false);
    if (he) toast({ title: "Booking sent, but the hand-over details didn't save", description: "Add them on the parcel page.", variant: "destructive" });
    if (failed) toast({ title: "Some photos didn't upload", description: "Add them on your parcel page. The traveler can accept once there's a photo.", variant: "destructive" });
    setPhotos([]);
    setItems([{ name: "", file: null }]);
    setSent({ id: data, trip: booking, kg, type: form.itemType, total, mode });
    setBooking(null);
    window.scrollTo({ top: 0 });
  };

  // 8b · Request sent
  if (sent) {
    const name = sent.trip.traveller_first_name;
    return (
      <div className="min-h-screen bg-paper">
        <SenderNav />
        <main className="mx-auto max-w-md px-5 py-8">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-brass"><Plane className="h-9 w-9 text-ink" aria-hidden /></div>
          <h1 className="mt-5 font-display text-[30px] leading-tight text-ink">Request sent to {name}.</h1>
          <p className="mt-2 font-body text-[15px] text-slate">{name} will confirm if they can carry it. You pay once they accept, and EBAN holds the money until it lands.</p>
          <div className="mt-6 rounded-2xl border border-line bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-body text-[16px] font-bold text-ink">{sent.type} · {sent.kg} kg</p>
                <p className="font-body text-[12px] text-slate">{code(sent.trip.origin_city)} → {code(sent.trip.destination_city)} · {shortDate(sent.trip.departure_date)} · {sent.mode === "direct" ? "No agent" : "EBAN-checked"}</p>
              </div>
              <span className="font-display text-[30px] leading-none text-ink">{usd(sent.total)}</span>
            </div>
            <p className="mt-3 flex items-center gap-2 border-t border-line pt-3 font-body text-[14px] font-bold text-ink">
              <span className="h-2.5 w-2.5 rounded-full bg-brass ring-4 ring-brass/25" aria-hidden /> Waiting for {name} to accept
            </p>
          </div>
          <p className={`${smallCaps} mt-7`}>What happens next</p>
          <ol className="mt-2">
            {[[`${name} accepts`, "We'll send you a notification."], ["You pay EBAN", `${usd(sent.total)}, held until it lands.`], sent.mode === "direct" ? ["Agree where to meet", `The chat with ${name} opens once your payment is confirmed.`] : ["Drop it at EBAN", "We check it, seal it and hand it over."]].map(([t, s], i) => (
              <li key={t} className="flex gap-3 border-b border-line py-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink font-body text-[12px] font-bold text-brass">{i + 1}</span>
                <span><span className="block font-body text-[16px] font-bold text-ink">{t}</span><span className="font-body text-[14px] text-slate">{s}</span></span>
              </li>
            ))}
          </ol>
          <button onClick={() => navigate(`/sender/requests/${sent.id}`)} className="mt-6 h-14 w-full rounded-xl bg-ink font-body text-[16px] font-bold text-paper">See my parcel</button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper">
      <SenderNav />
      <main className="mx-auto max-w-5xl px-5 py-8 lg:max-w-6xl lg:px-8">
        <h1 className="font-display text-[42px] leading-tight text-ink">Who's flying?</h1>
        <p className="font-body text-[15px] text-slate">Book space on a trip that's already going. Parcels from {usd(fromPrice)}, all in.</p>

        {loading && <p className="py-16 text-center font-body text-slate">Loading trips…</p>}

        {!loading && trips.length === 0 && (
          <div className="mt-6 rounded-2xl border border-line bg-white py-12 text-center">
            <EmptyIllustration kind="plane" />
            <p className="font-display text-[20px] text-ink">No trips yet</p>
            <p className="mb-5 font-body text-[14px] text-slate">Post your parcel. The next traveler can take it.</p>
          </div>
        )}

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {trips.map((t) => {
            const blocked = blockedReason(t);
            const cap = Number(t.capacity_kg) || Number(t.available_kg);
            const left = Number(t.available_kg);
            return (
              <article key={t.id} className="rounded-2xl border border-line bg-white p-4 shadow-[0_1px_0_rgba(0,0,0,0.04)]">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brass font-body text-[15px] font-bold text-ink" aria-hidden>{initials(t)}</span>
                  <div>
                    <p className="font-body text-[16px] font-bold text-ink">{travelerName(t)}</p>
                    {t.traveller_verified ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-forest/10 px-2 py-0.5 font-body text-[12px] font-bold text-forest"><Check className="h-3 w-3" aria-hidden /> ID verified</span>
                    ) : (
                      <span className="inline-flex rounded-full bg-red-100 px-2 py-0.5 font-body text-[12px] font-bold text-red-800">ID not verified yet</span>
                    )}
                  </div>
                </div>
                <div className="mt-4 flex items-end justify-between">
                  <p className="font-body text-[20px] font-bold text-ink">{code(t.origin_city)} <span className="text-brass">→</span> {code(t.destination_city)}</p>
                  <p className="flex items-center gap-1 font-body text-[14px] text-slate"><Calendar className="h-3.5 w-3.5" aria-hidden />{shortDate(t.departure_date)}</p>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-paper-2" role="img" aria-label={`${left} kg of ${cap} kg left`}>
                  <div className="h-full rounded-full bg-forest" style={{ width: `${Math.max(4, Math.min(100, (left / cap) * 100))}%` }} />
                </div>
                <div className="mt-1.5 flex justify-between font-body text-[13px] text-slate">
                  <span>{left} kg of {cap} kg left</span><span>1 kg from {usd(fromPrice)}</span>
                </div>
                {t.restricted_item_preferences && <p className="mt-2 font-body text-[13px] text-slate">Won't carry: {t.restricted_item_preferences}</p>}
                <div className="mt-3 flex justify-end">
                  <button disabled={!!blocked} onClick={() => open(t)}
                    className="h-11 rounded-xl bg-brass px-5 font-body text-[15px] font-bold text-ink disabled:bg-paper-2 disabled:text-slate">
                    {blocked ?? "Book space"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        <div className="mt-5 rounded-2xl border-2 border-dashed border-brass bg-brass/5 p-4">
          <p className="font-body text-[16px] font-bold text-ink">No trip that fits?</p>
          <p className="font-body text-[14px] text-slate">Post your parcel. The next traveler can take it.</p>
          <Link to="/sender/new-request" className="mt-3 flex h-12 items-center justify-center gap-2 rounded-xl bg-ink font-body text-[15px] font-bold text-paper">
            Post a parcel request <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      </main>

      <Sheet open={!!booking} onOpenChange={(o) => !o && setBooking(null)}>
        <SheetContent side="bottom" className="mx-auto max-h-[92vh] max-w-lg overflow-y-auto rounded-t-3xl bg-paper px-5 pb-8">
          {booking && !verification.submitted && verification.loaded ? (
            // 9a · checks needed before booking
            <div className="pt-4">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brass/20"><Lock className="h-6 w-6 text-brass-deep" aria-hidden /></span>
              <SheetTitle className="mt-4 font-display text-[26px] text-ink">One quick check first</SheetTitle>
              <SheetDescription className="mt-1 font-body text-[15px] text-slate">
                Before you book, send in your passport or ID and a short face check. It takes about 2 minutes, and you can book while we review it.
              </SheetDescription>
              <Link to="/verify" className="mt-6 flex h-14 items-center justify-center rounded-xl bg-ink font-body text-[16px] font-bold text-paper">Verify my ID</Link>
              <button type="button" onClick={() => setBooking(null)} className="mt-2 h-12 w-full font-body text-[14px] font-bold text-slate">Not now</button>
            </div>
          ) : booking && (
            // 8a · Book space
            <form onSubmit={submit} className="space-y-5 pt-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brass font-body text-[15px] font-bold text-ink" aria-hidden>{initials(booking)}</span>
                <div>
                  <p className={smallCaps}>Book space with</p>
                  <SheetTitle className="font-body text-[17px] font-bold text-ink">{travelerName(booking)} · {shortDate(booking.departure_date)}</SheetTitle>
                  <SheetDescription className="font-body text-[13px] text-slate">{code(booking.origin_city)} → {code(booking.destination_city)} · {booking.available_kg} kg left</SheetDescription>
                </div>
              </div>

              <fieldset>
                <legend className={smallCaps}>What is it?</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {ITEM_TYPES.map((type) => (
                    <button key={type} type="button" aria-pressed={form.itemType === type} onClick={() => setForm({ ...form, itemType: type })}
                      className={`min-h-11 rounded-full px-4 font-body text-[14px] font-semibold ${form.itemType === type ? "bg-ink text-paper" : "bg-paper-2 text-ink"}`}>{type}</button>
                  ))}
                </div>
              </fieldset>

              <div className="flex gap-3">
                <div>
                  <p className={smallCaps} id="bk-kg-l">Weight</p>
                  <div className="mt-1 flex items-center gap-2" role="group" aria-labelledby="bk-kg-l">
                    <button type="button" aria-label="Less" onClick={() => step(-0.5)} className="flex h-12 w-12 items-center justify-center rounded-xl bg-paper-2 text-ink"><Minus className="h-4 w-4" /></button>
                    <span className="flex h-12 min-w-[64px] items-center justify-center rounded-xl border-2 border-ink bg-white px-2 font-body text-[18px] font-bold text-ink" aria-live="polite">{kg} kg</span>
                    <button type="button" aria-label="More" onClick={() => step(0.5)} className="flex h-12 w-12 items-center justify-center rounded-xl bg-paper-2 text-ink"><Plus className="h-4 w-4" /></button>
                  </div>
                </div>
                <div className="flex-1">
                  <label htmlFor="bk-val" className={smallCaps}>Value (USD)</label>
                  <input id="bk-val" inputMode="decimal" type="number" min="0" step="1" className={`${field} mt-1`} placeholder="60" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
                </div>
              </div>

              {pricing.direct.on ? (
                <SenderHandoverChoice kg={kg} mode={mode} setMode={setMode} pricing={pricing} travelerName={booking.traveller_first_name} closed={closed} />
              ) : (
                <div className="flex gap-3 rounded-2xl bg-paper-2 p-4">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brass-deep" aria-hidden />
                  <p className="font-body text-[14px] text-ink"><b>EBAN checks and seals it.</b> <span className="text-slate">Drop it at EBAN. We check it, seal it and hand it to the traveler.</span></p>
                </div>
              )}
              <PriceList key={mode} title={direct ? "Prices with no agent" : "Prices with an agent"} mode={mode} side="sender" pricing={pricing} kg={kg} note="Airport pick-up in Mauritius is included."
                onPick={(k) => setForm((f) => ({ ...f, weight: Math.min(k, maxForTrip) }))} />

              {direct ? <ItemListPicker items={items} onChange={setItems} id="bk-item" /> : (
                <>
                  <div>
                    <label htmlFor="bk-desc" className={smallCaps}>What's inside</label>
                    <input id="bk-desc" className={`${field} mt-1`} placeholder="e.g. 2 dresses, 1 pair of shoes" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>
                  <ItemPhotoPicker files={photos} onChange={setPhotos} id="bk-photos" />
                </>
              )}

              {direct ? (
                <p className="rounded-2xl bg-paper-2 p-4 font-body text-[14px] text-ink">You take the parcel to {booking.traveller_first_name} yourself. After you pay, a chat opens and you both agree where and when to meet.</p>
              ) : <PersonPicker idp="drop" title="Drop-off in Accra" meLabel="I'll drop it off" help="Bring your ID. EBAN sets the time and place."
                who={dropWho} setWho={setDropWho} person={dropPerson} setPerson={setDropPerson} />}
              <PersonPicker idp="pick" title="Pick-up in Mauritius" meLabel="I'll collect it" help={direct ? "You meet the traveler where you agreed, with your 4-digit code." : "Bring your ID. EBAN shares the pick-up point when it lands."}
                who={pickWho} setWho={setPickWho} person={pickPerson} setPerson={setPickPerson} />
              <p className="-mt-2 flex items-center gap-2 font-body text-[13px] text-slate"><Lock className="h-3.5 w-3.5" aria-hidden /> {direct ? "The traveler sees this name and number only on the pick-up day." : "Only EBAN sees these details, never the traveler."}</p>

              <div className="flex items-end justify-between rounded-2xl bg-ink p-4">
                <div>
                  <p className="font-body text-[12px] font-bold tracking-[0.12em] text-brass">YOU PAY</p>
                  <p className="font-display text-[34px] leading-none text-paper">{usd(total)}</p>
                </div>
                <p className="text-right font-body text-[13px] text-paper/80">≈ {formatMoney(total, "MUR", rates)}<br />all in, held by EBAN</p>
              </div>

              {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 font-body text-[14px] text-red-800">{error}</p>}

              <button type="submit" disabled={saving} className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-bold text-ink disabled:opacity-60">
                {saving ? "Sending…" : <>Send booking request <ArrowRight className="h-4 w-4" aria-hidden /></>}
              </button>
              <p className="text-center font-body text-[13px] text-slate">The traveler will confirm. You pay once they accept.</p>
            </form>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default SenderBrowseTrips;
