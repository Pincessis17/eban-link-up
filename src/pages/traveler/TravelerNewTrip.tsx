// Post a trip (mockups T2 and T2b): step 1 the flight, step 2 how EBAN pays you (bank only, can be skipped).
// Editing a trip uses step 1 only.
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Landmark, Lock, Minus, Plus, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useTravellerProfile } from "@/hooks/useTravellerProfile";
import { toast } from "@/hooks/use-toast";
import { TravelerNav } from "@/components/TravelerNav";
import { directLimit, travelerPay, usePricing } from "@/lib/pricing";
import { PriceList, TravelerParcelChoice } from "@/components/HandoverChoice";
import { errMsg } from "@/lib/marketplace";
import { code3, smallCaps, usd0 } from "@/components/MockupUI";

const BOOKED = ["matched", "accepted_by_traveller", "paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered", "disputed"];
// Phones give date boxes a minimum width of their own; this keeps them inside their column.
const dateField = "min-w-0 max-w-full appearance-none text-left [&::-webkit-date-and-time-value]:text-left";
const field = "h-12 w-full rounded-xl border border-line bg-white px-4 font-body text-[15px] text-ink placeholder:text-slate/60 focus:outline-none focus:border-brass focus:ring-2 focus:ring-brass/25";

const TravelerNewTrip = () => {
  const { travellerProfile } = useTravellerProfile();
  const navigate = useNavigate();
  const pricing = usePricing();
  const r = pricing.route;
  const { id: editId } = useParams();
  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(!editId);
  const [booked, setBooked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ departure: "", arrival: "", airline: "", flight: "", restrictions: "" });
  const [kg, setKg] = useState(12);
  // Off: only parcels an EBAN agent has checked and sealed. The safer choice is the starting one.
  const [any, setAny] = useState(false);
  const [bank, setBank] = useState({ name: "", holder: "", number: "" });

  const hasPayout = !!(travellerProfile?.payout_method && travellerProfile?.payout_account_number);

  useEffect(() => {
    if (!editId) return;
    (async () => {
      const { data: t } = await (supabase as any).from("trips").select("*").eq("id", editId).maybeSingle();
      if (!t) { toast({ title: "Trip not found", variant: "destructive" }); navigate("/traveler", { replace: true }); return; }
      setF({ departure: t.departure_date?.slice(0, 10) ?? "", arrival: t.arrival_date?.slice(0, 10) ?? "", airline: t.airline ?? "", flight: t.flight_number ?? "", restrictions: t.restricted_item_preferences ?? "" });
      setKg(Number(t.capacity_kg) || 12);
      setAny(t.eban_checked_only === false);
      const { count } = await supabase.from("delivery_requests").select("id", { count: "exact", head: true }).eq("trip_id", editId).in("status", BOOKED);
      setBooked((count ?? 0) > 0);
      setReady(true);
    })();
  }, [editId, navigate]);

  const today = new Date().toISOString().slice(0, 10);
  const flightOk = !!f.departure && (!f.arrival || f.arrival >= f.departure) && kg > 0;
  const couldEarn = travelerPay(Math.min(kg, pricing.maxKg), pricing);

  const save = async (withBank: boolean) => {
    if (!travellerProfile) return setError("Your traveler profile isn't ready. Refresh and try again.");
    setError(null);
    if (withBank && (bank.name.trim().length < 2 || bank.holder.trim().length < 2 || bank.number.replace(/\D/g, "").length < 6)) {
      return setError("Add the bank name, the name on the account and the account number. Or skip for now.");
    }
    setSaving(true);
    const trip = {
      arrival_date: f.arrival || f.departure,
      capacity_kg: kg,
      airline: f.airline.trim() || null,
      flight_number: f.flight.trim().toUpperCase() || null,
      eban_checked_only: !(any && pricing.direct.on),
      restricted_item_preferences: f.restrictions.trim() || null,
    };
    if (editId) {
      const { error: e } = await (supabase as any).from("trips").update({ ...trip, ...(booked ? {} : { departure_date: f.departure }) }).eq("id", editId);
      setSaving(false);
      if (e) return setError(errMsg(e, "Couldn't save your trip."));
      toast({ title: "Trip updated" });
      return navigate("/traveler");
    }
    if (withBank) {
      const { error: be } = await supabase.from("traveller_profiles").update({
        payout_method: "bank", payout_provider: bank.name.trim(), payout_account_name: bank.holder.trim(), payout_account_number: bank.number.trim(),
      }).eq("id", travellerProfile.id);
      if (be) { setSaving(false); return setError("Your bank details didn't save. Try again, or skip for now."); }
    }
    const { error: e } = await (supabase as any).from("trips").insert({
      ...trip, traveller_id: travellerProfile.id,
      origin_country: r.origin_country, origin_city: r.origin_city, destination_country: r.destination_country, destination_city: r.destination_city,
      departure_date: f.departure, available_kg: kg, price_per_kg: null, status: "open",
    });
    setSaving(false);
    if (e) return setError(errMsg(e, "Couldn't post your trip."));
    navigate("/traveler?posted=1");
  };

  const next = () => {
    setError(null);
    if (!flightOk) return setError(!f.departure ? "Add your departure date." : "The arrival date can't be before departure.");
    if (editId || hasPayout) return save(false);
    setStep(1);
    window.scrollTo(0, 0);
  };

  return (
    <div className="min-h-screen bg-[#FBF7EF]">
      <TravelerNav />
      <main className="mx-auto max-w-md px-5 pb-48 pt-4">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => (step ? setStep(0) : navigate(-1))} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center text-ink"><ArrowLeft className="h-6 w-6" /></button>
          {!editId && !hasPayout && <span className="font-body text-[13px] font-bold text-slate">Step {step + 1} of 2</span>}
        </div>

        {!ready ? <p role="status" className="font-body text-slate">Loading your trip…</p> : step === 0 ? (
          <section className="space-y-5">
            <h1 className="font-display text-[34px] leading-tight text-ink">{editId ? "Edit your trip" : "Post a trip"}</h1>
            {booked && <p className="flex gap-2 rounded-xl bg-paper-2 px-4 py-3 font-body text-[14px] text-ink"><Lock className="mt-0.5 h-4 w-4 shrink-0 text-brass-deep" aria-hidden /> Booked trips keep their date. You can still change the space and arrival.</p>}
            <div className="rounded-2xl border border-line bg-white p-3.5 shadow-[0_1px_0_#E4DCCB,0_12px_28px_-18px_rgba(12,17,25,.35)]">
              <div className="flex items-center gap-2.5">
                <div className="flex-1 rounded-xl bg-paper-2 p-3"><p className={smallCaps}>From</p><p className="font-body text-[24px] font-extrabold text-ink">{code3(r.origin_city)}</p><p className="font-body text-[12px] text-slate">{r.origin_city}</p></div>
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-brass" aria-hidden>⇄</span>
                <div className="flex-1 rounded-xl bg-paper-2 p-3 text-right"><p className={smallCaps}>To</p><p className="font-body text-[24px] font-extrabold text-ink">{code3(r.destination_city)}</p><p className="font-body text-[12px] text-slate">{r.destination_city}</p></div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 [&>div]:min-w-0">
              <div><label htmlFor="nt-dep" className={smallCaps}>Departure</label><input id="nt-dep" type="date" min={today} disabled={booked} value={f.departure} onChange={(e) => setF({ ...f, departure: e.target.value })} className={`${field} ${dateField} mt-1 px-3`} /></div>
              <div><label htmlFor="nt-arr" className={smallCaps}>Arrival</label><input id="nt-arr" type="date" min={f.departure || today} value={f.arrival} onChange={(e) => setF({ ...f, arrival: e.target.value })} className={`${field} ${dateField} mt-1 px-3`} /></div>
              <div><label htmlFor="nt-air" className={smallCaps}>Airline</label><input id="nt-air" maxLength={60} placeholder="e.g. Kenya Airways" value={f.airline} onChange={(e) => setF({ ...f, airline: e.target.value })} className={`${field} mt-1`} /></div>
              <div><label htmlFor="nt-fl" className={smallCaps}>Flight number (optional)</label><input id="nt-fl" maxLength={12} placeholder="e.g. KQ 515" value={f.flight} onChange={(e) => setF({ ...f, flight: e.target.value })} className={`${field} mt-1`} /></div>
            </div>
            <div>
              <p className={smallCaps} id="nt-kg-l">Space you can spare</p>
              <div className="mt-1 flex gap-2" role="group" aria-labelledby="nt-kg-l">
                <button type="button" aria-label="Less" onClick={() => setKg((k) => Math.max(1, k - 1))} className="flex h-14 w-[52px] items-center justify-center rounded-xl bg-paper-2 text-ink"><Minus className="h-5 w-5" /></button>
                <span className="flex h-14 flex-1 items-center justify-center rounded-xl border-2 border-ink bg-white font-body text-[24px] font-extrabold text-ink" aria-live="polite">{kg} <span className="ml-1 text-[16px]">kg</span></span>
                <button type="button" aria-label="More" onClick={() => setKg((k) => Math.min(pricing.maxKg * 2, k + 1))} className="flex h-14 w-[52px] items-center justify-center rounded-xl bg-paper-2 text-ink"><Plus className="h-5 w-5" /></button>
              </div>
              <p className="mt-1 font-body text-[13px] text-slate">From your luggage allowance. Up to {pricing.maxKg} kg a parcel.</p>
            </div>
            <div><label htmlFor="nt-res" className={smallCaps}>Anything you'd rather not carry? (optional)</label><input id="nt-res" maxLength={200} placeholder="e.g. no electronics" value={f.restrictions} onChange={(e) => setF({ ...f, restrictions: e.target.value })} className={`${field} mt-1`} /></div>
            {pricing.direct.on && <TravelerParcelChoice any={any} setAny={setAny} pricing={pricing} />}
            {pricing.direct.on && (any ? (
              <PriceList key="any" title="What you earn, no agent" mode="direct" side="traveler" pricing={pricing} startOpen note={`For each parcel you check yourself${directLimit(pricing)}. If the sender uses our agent, you collect it at the airport and earn $${pricing.direct.bonus} less.`} />
            ) : (
              <PriceList key="checked" title="What you earn" mode="eban_checked" side="traveler" pricing={pricing} startOpen note="The amount is for each parcel." />
            ))}
            {!(any && pricing.direct.on) && <div className="flex gap-3 rounded-2xl bg-paper-2 p-4"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brass-deep" aria-hidden /><p className="font-body text-[14px] text-ink"><b>You never carry something nobody checked.</b> <span className="text-slate">EBAN checks and seals each parcel and hands it to you at the airport. You never meet the sender.</span></p></div>}
          </section>
        ) : (
          <section className="space-y-5">
            <h1 className="font-display text-[32px] leading-tight text-ink">How should we pay you?</h1>
            <ol className="grid grid-cols-2 gap-2" aria-label="Steps"><li><span className="block h-1.5 rounded-full bg-ink" /><span className="mt-1 block font-body text-[12px] font-bold text-ink">1 · Your flight</span></li><li aria-current="step"><span className="block h-1.5 rounded-full bg-ink" /><span className="mt-1 block font-body text-[12px] font-bold text-ink">2 · Your payout</span></li></ol>
            <p className="font-body text-[15px] text-slate">Where EBAN sends what you earn, after each parcel reaches EBAN in Mauritius. You only do this once.</p>
            <div className="flex items-center gap-3 rounded-2xl bg-ink p-4 text-paper"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10" aria-hidden><Landmark className="h-5 w-5" /></span><span className="font-body"><b className="block text-[15px]">Bank transfer</b><span className="text-[13px] text-paper/75">EBAN pays travelers by bank for now.</span></span></div>
            <div><label htmlFor="pb-name" className={smallCaps}>Bank name</label><input id="pb-name" maxLength={60} placeholder="e.g. GCB Bank" value={bank.name} onChange={(e) => setBank({ ...bank, name: e.target.value })} className={`${field} mt-1`} /></div>
            <div><label htmlFor="pb-holder" className={smallCaps}>Name on the account</label><input id="pb-holder" maxLength={80} autoComplete="name" value={bank.holder} onChange={(e) => setBank({ ...bank, holder: e.target.value })} className={`${field} mt-1`} /><p className="mt-1 font-body text-[12px] text-slate">Must match your ID.</p></div>
            <div><label htmlFor="pb-num" className={smallCaps}>Account number</label><input id="pb-num" inputMode="numeric" maxLength={34} autoComplete="off" value={bank.number} onChange={(e) => setBank({ ...bank, number: e.target.value })} className={`${field} mt-1`} /></div>
            <p className="flex gap-2 rounded-xl bg-paper-2 p-3 font-body text-[13px] text-ink"><Lock className="mt-0.5 h-4 w-4 shrink-0 text-brass-deep" aria-hidden /> Only EBAN sees this. It is never shown to senders. You can change it any time in Earnings.</p>
          </section>
        )}

        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 font-body text-[14px] text-red-800">{error}</p>}
      </main>

      {ready && (
        <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-line bg-[#FBF7EF]/95 backdrop-blur lg:bottom-0">
          <div className="mx-auto max-w-md px-5 py-3">
            {step === 0 ? (
              <>
                {!editId && (
                  <div className="mb-2 flex items-end justify-between">
                    <div><p className={smallCaps}>You could earn</p><p className="font-display text-[26px] leading-none text-forest">{usd0(couldEarn)}+</p></div>
                    <p className="text-right font-body text-[12px] text-slate">If {Math.min(kg, pricing.maxKg)} kg fills.<br />Prices set by EBAN.</p>
                  </div>
                )}
                <button type="button" disabled={saving} onClick={next} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink disabled:opacity-60">
                  {saving ? "Saving…" : editId ? "Save changes" : hasPayout ? <>Post trip <ArrowRight className="h-4 w-4" aria-hidden /></> : <>Next: how we pay you <ArrowRight className="h-4 w-4" aria-hidden /></>}
                </button>
              </>
            ) : (
              <>
                <button type="button" disabled={saving} onClick={() => save(true)} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink disabled:opacity-60">
                  {saving ? "Posting…" : <>Save and post trip <ArrowRight className="h-4 w-4" aria-hidden /></>}
                </button>
                <button type="button" disabled={saving} onClick={() => save(false)} className="mt-1 h-11 w-full font-body text-[15px] font-bold text-ink">Skip, add it later in Earnings</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TravelerNewTrip;
