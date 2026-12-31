import { useEffect, useState } from "react";
import { EmptyIllustration } from "@/components/EmptyIllustration";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, Minus, Plus, Pencil, Package } from "lucide-react";
import { card, code3, shortDay, smallCaps, usd0 } from "@/components/MockupUI";
import { useVerification } from "@/hooks/useVerification";
import { formatMoney, useCurrency } from "@/lib/currency";
import { supabase } from "@/integrations/supabase/client";
import { useTravellerProfile } from "@/hooks/useTravellerProfile";
import { VerificationNudge } from "@/components/VerificationNudge";
import { TravelerNav } from "@/components/TravelerNav";
import { DeleteButton } from "@/components/AdminDeleteButton";
import { errMsg, money } from "@/lib/marketplace";
import { useLiveTick } from "@/lib/liveRefresh";
import { travelerPay, usePricing, routeLabel } from "@/lib/pricing";
import { PayoutReminder, TripLiveScreen } from "@/components/PayoutPrompt";
import { YourTurn, type TurnItem } from "@/components/YourTurn";
import { Photo } from "@/components/Photo";

/** A parcel booked on one of the traveler's trips. */
interface Booking {
  id: string;
  trip_id: string;
  item_type: string | null;
  weight_kg: number;
  agreed_price: number | null;
  status: string;
  handover_mode?: string | null;
  link: string;
}

const BOOKED = ["matched", "accepted_by_traveller", "paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered", "disputed"];
const bookingLabel: Record<string, string> = {
  matched: "Waiting for you to accept",
  accepted_by_traveller: "Waiting for the sender to pay",
  paid: "Paid, ready to collect",
  dropped_off: "Paid, ready to collect",
  handed_to_traveller: "With you",
  in_transit: "In transit",
  delivered: "Delivered",
  disputed: "Problem reported",
};

interface Trip {
  id: string;
  origin_country: string;
  origin_city: string;
  destination_country: string;
  destination_city: string;
  departure_date: string;
  capacity_kg: number;
  available_kg: number;
  price_per_kg: number | null;
  status: string;
  flight_number?: string | null;
}

const tripStatusLabel: Record<string, string> = {
  open: "Open to bookings",
  full: "Full",
  completed: "Completed",
  cancelled: "Cancelled",
};

const TravelerHome = () => {
  const { travellerProfile, loading: profileLoading } = useTravellerProfile();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const pricing = usePricing();
  const [params, setParams] = useSearchParams();
  const justPosted = params.get("posted") === "1";
  const verification = useVerification();

  const live = useLiveTick();
  useEffect(() => {
    if (!travellerProfile) {
      if (!profileLoading) setLoading(false);
      return;
    }

    const load = async () => {
      const { data: tripRows } = await supabase
        .from("trips")
        .select("*")
        .eq("traveller_id", travellerProfile.id)
        .order("departure_date", { ascending: true });

      setTrips(tripRows || []);

      // Parcels booked on these trips, each linked to its page.
      const ids = (tripRows || []).map((t) => t.id);
      if (ids.length) {
        const { data: reqs } = await supabase
          .from("delivery_requests")
          .select("*")
          .in("trip_id", ids)
          .in("status", BOOKED)
          .order("created_at", { ascending: true });
        const reqIds = (reqs || []).map((r) => r.id);
        const { data: ms } = reqIds.length
          ? await supabase.from("matches").select("id, request_id, status, created_at").eq("traveller_id", travellerProfile.id).in("request_id", reqIds)
          : { data: [] as { id: string; request_id: string; status: string; created_at: string }[] };
        setBookings(
          (reqs || []).map((r) => {
            const m = (ms || [])
              .filter((x) => x.request_id === r.id)
              .sort((a, b) => Number(b.status === "accepted") - Number(a.status === "accepted") || b.created_at.localeCompare(a.created_at))[0];
            return { ...(r as Omit<Booking, "link">), link: m ? `/traveler/requests/${m.id}` : "/traveler/requests" };
          }),
        );
      } else {
        setBookings([]);
      }
      setLoading(false);
    };

    load();
  }, [travellerProfile, profileLoading, live]);

  const deleteTrip = async (tripId: string): Promise<string | null> => {
    const { data, error } = await supabase.from("trips").delete().eq("id", tripId).select("id");
    if (error) return errMsg(error);
    if (!data || data.length === 0) return "Nothing was deleted. You may not have permission.";
    setTrips((prev) => prev.filter((t) => t.id !== tripId));
    return null;
  };

  const turns: TurnItem[] = bookings.flatMap((b): TurnItem[] => {
    const item = (b.item_type ?? "parcel").toLowerCase();
    const checked = b.handover_mode === "eban_checked";
    const go = (step: string) => (b.link.includes("/requests/") ? `${b.link}?step=${step}` : b.link);
    const you = money(b.agreed_price ?? travelerPay(b.weight_kg, pricing));
    if (b.status === "matched") return [{ to: go("accept"), title: `Accept the ${item}`, sub: `${b.weight_kg} kg · you get ${you}` }];
    if (b.status === "dropped_off" && checked) return [{ to: go("airport"), title: `Collect the ${item} at the airport`, sub: "Sealed by EBAN" }];
    if (b.status === "paid" && !checked) return [{ to: go("collect"), title: `Collect the ${item}`, sub: "Check it, take a photo" }];
    if (b.status === "handed_to_traveller") return [{ to: go(checked ? "fly" : "deliver"), title: "Tap when you set off", sub: `${b.weight_kg} kg ${item}` }];
    if (b.status === "in_transit") return [{ to: go(checked ? "arrivals" : "deliver"), title: checked ? "Hand it to EBAN at arrivals" : `Deliver the ${item}`, sub: `Then you get ${you}` }];
    return [];
  });

  const pastTrips = trips.filter((t) => t.status === "completed" || t.status === "cancelled" || new Date(t.departure_date + "T23:59:59") < new Date());
  const upcoming = trips.filter((t) => !pastTrips.includes(t));
  const daysTo = (d: string) => Math.ceil((new Date(d + "T00:00:00").getTime() - Date.now()) / 86400000);

  return (
    <div className="min-h-screen bg-[#FBF7EF]">
      <TravelerNav />
      {justPosted && <TripLiveScreen route={routeLabel(pricing.route)} onDone={() => setParams({}, { replace: true })} />}

      <main className="mx-auto max-w-2xl px-5 pb-10 pt-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display text-[34px] leading-tight text-ink">Your trips</h1>
          {verification.verified ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-forest/10 px-2.5 py-1 font-body text-[12px] font-bold text-forest"><Check className="h-3.5 w-3.5" aria-hidden /> ID verified</span>
          ) : trips.length > 0 ? (
            <Link to="/traveler/new-trip" aria-label="Post a trip" className="flex h-12 w-12 items-center justify-center rounded-full bg-brass text-ink"><Plus className="h-6 w-6" /></Link>
          ) : null}
        </div>

        {loading ? (
          <p role="status" className="py-16 text-center font-body text-slate">Loading your trips…</p>
        ) : upcoming.length === 0 ? (
          <>
            <p className="mt-1 font-body text-[15px] text-slate">Flying {pricing.route.origin_city} ⇄ {pricing.route.destination_country}? Carry parcels in your spare kilos and get paid.</p>
            <VerificationNudge why="so senders can book you and you can take parcels" />
            <section className="mt-5 rounded-3xl bg-ink p-5 text-paper">
              <p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass">NO TRIPS YET</p>
              <p className="mt-1 font-display text-[26px] leading-tight">Post your next flight</p>
              <p className="mt-1 font-body text-[14px] text-paper/80">Senders book your space. Choose only parcels checked and sealed by EBAN, or any parcel.</p>
              <Link to="/traveler/new-trip" className="mt-4 flex h-[52px] items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink">Post a trip <ArrowRight className="h-4 w-4" aria-hidden /></Link>
            </section>
            <EarnCalculator />
            <section className="mt-8">
              <p className={smallCaps}>How it works</p>
              <ol className="mt-2">
                {[["Post your flight", "Date and how many kilos you can spare."], ["Accept parcels", "You see what's inside, with photos, before you say yes."], ["Collect it sealed from EBAN", `At ${pricing.route.origin_city} airport, before you check in.`], ["Hand it to EBAN at arrivals", "Then you get paid."]].map(([t, sub], k) => (
                  <li key={t} className="flex gap-3.5 border-b border-line py-3.5 last:border-0">
                    <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-ink font-body text-[14px] font-extrabold text-brass">{k + 1}</span>
                    <span><b className="block font-body text-[16px] text-ink">{t}</b><span className="font-body text-[15px] text-slate">{sub}</span></span>
                  </li>
                ))}
              </ol>
            </section>
          </>
        ) : (
          <div className="mt-4 space-y-4">
            <VerificationNudge why="so senders can book you and you can take parcels" />
            <PayoutReminder />
            {upcoming.map((t) => {
              const mine = bookings.filter((b) => b.trip_id === t.id);
              const bookedKg = Math.max(0, Number(t.capacity_kg) - Number(t.available_kg));
              const earning = mine.reduce((a, b) => a + Number(b.agreed_price ?? travelerPay(b.weight_kg, pricing)), 0);
              const dd = daysTo(t.departure_date);
              return (
                <article key={t.id} className={`${card} p-4`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-body text-[22px] font-extrabold text-ink">{code3(t.origin_city)} <span className="text-brass">→</span> {code3(t.destination_city)}</p>
                      <p className="font-body text-[13px] text-slate">{shortDay(t.departure_date)}{t.flight_number ? ` · ${t.flight_number}` : ""}</p>
                    </div>
                    <span className="rounded-full bg-[#FFF3D6] px-2.5 py-1 font-body text-[12px] font-bold text-brass-deep">{dd <= 0 ? "Today" : dd === 1 ? "Tomorrow" : `In ${dd} days`}</span>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-paper-2"><div className="h-full rounded-full bg-forest" style={{ width: `${Math.min(100, (bookedKg / Math.max(1, Number(t.capacity_kg))) * 100)}%` }} /></div>
                  <p className="mt-1.5 font-body text-[13px] text-slate">{bookedKg} of {Number(t.capacity_kg)} kg booked{earning ? ` · earning ${usd0(earning)}` : ""}</p>
                  {mine.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {mine.map((b) => {
                        const needs = b.status === "matched";
                        return (
                          <li key={b.id}>
                            <Link to={b.link} className={`flex items-center justify-between gap-3 rounded-xl p-3 ${needs ? "bg-[#FFF3D6]" : "bg-paper-2"}`}>
                              <span>
                                <span className="block font-body text-[15px] font-bold text-ink">{b.item_type ?? "Parcel"} · {b.weight_kg} kg</span>
                                <span className={`font-body text-[13px] ${needs ? "font-bold text-brass-deep" : "text-slate"}`}>{needs ? "Needs your answer" : bookingLabel[b.status] ?? b.status}</span>
                              </span>
                              {needs ? <span className="rounded-xl bg-brass px-3 py-2 font-body text-[14px] font-bold text-ink">Review</span> : <span className="font-body text-[15px] font-bold text-forest">{usd0(b.agreed_price ?? travelerPay(b.weight_kg, pricing))}</span>}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <Link to="/traveler/browse" className="inline-flex min-h-11 items-center gap-1 font-body text-[14px] font-bold text-ink"><Package className="h-4 w-4" aria-hidden /> Find parcels to carry</Link>
                    <span className="flex items-center gap-1">
                      <Link to={`/traveler/trips/${t.id}/edit`} className="inline-flex min-h-11 items-center gap-1 px-2 font-body text-[14px] font-bold text-brass-deep"><Pencil className="h-4 w-4" aria-hidden /> Edit</Link>
                      {mine.length === 0 && <DeleteButton label="Delete" title="Delete this trip?" description="Senders won't see it any more. This can't be undone." onConfirm={() => deleteTrip(t.id)} />}
                    </span>
                  </div>
                </article>
              );
            })}
            {pastTrips.slice(0, 5).map((t) => (
              <div key={t.id} className="flex items-center justify-between rounded-2xl border border-line bg-white/60 p-4">
                <div><p className="font-body text-[18px] font-bold text-slate">{code3(t.origin_city)} → {code3(t.destination_city)}</p><p className="font-body text-[13px] text-slate">{shortDay(t.departure_date)} · {t.status === "cancelled" ? "cancelled" : "completed"}</p></div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

/** What a traveler earns for any weight. Only their side: nothing about EBAN's fee or what the sender pays. */
const EarnCalculator = () => {
  const pricing = usePricing();
  const { rates } = useCurrency();
  const [kgText, setKgText] = useState("5");
  const kg = Math.max(0, parseFloat(kgText) || 0);
  const max = pricing.maxKg;
  const n = kg > max ? Math.ceil(kg / max) : 1;
  const parts = n > 1 ? [...Array(n - 1).fill(max), Math.round((kg - max * (n - 1)) * 100) / 100] : [kg];
  const earn = parts.reduce((a, k) => a + (k > 0 ? travelerPay(k, pricing) : 0), 0);
  const set = (v: number) => setKgText(String(Math.max(0.5, Math.round(v * 2) / 2)));
  return (
    <section className="mt-7">
      <p className={smallCaps}>What you earn</p>
      <div className={`${card} mt-2 p-4`}>
        <label htmlFor="earn-kg" className="block font-body text-[12px] font-extrabold tracking-[0.12em] text-slate">PARCEL WEIGHT</label>
        <div className="mt-1.5 flex gap-2">
          <button type="button" onClick={() => set((parseFloat(kgText) || 1) - 0.5)} aria-label="Less weight" className="flex h-14 w-[52px] items-center justify-center rounded-xl bg-paper-2 text-ink"><Minus className="h-5 w-5" /></button>
          <div className="flex h-14 flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-ink bg-white">
            <input id="earn-kg" type="number" min="0.5" step="0.5" inputMode="decimal" value={kgText} onChange={(e) => setKgText(e.target.value)} className="w-20 border-0 bg-transparent p-0 text-right font-body text-[24px] font-extrabold text-ink outline-none" />
            <b className="font-body text-[18px] text-ink">kg</b>
          </div>
          <button type="button" onClick={() => set((parseFloat(kgText) || 0) + 0.5)} aria-label="More weight" className="flex h-14 w-[52px] items-center justify-center rounded-xl bg-paper-2 text-ink"><Plus className="h-5 w-5" /></button>
        </div>
        <div className="mt-3 flex items-end justify-between rounded-xl bg-forest p-4 text-paper">
          <div><p className="font-body text-[11px] font-extrabold tracking-[0.12em] text-paper/80">YOU EARN</p><p className="font-display text-[40px] leading-none">{kg > 0 ? usd0(Math.round(earn * 100) / 100) : "—"}</p></div>
          <p className="text-right font-body text-[13px] text-paper/85">{kg > 0 ? `≈ ${formatMoney(earn, "MUR", rates)}` : ""}<br />Paid to your bank account</p>
        </div>
        {n > 1 && <p className="mt-2.5 rounded-xl bg-paper-2 px-3 py-2.5 font-body text-[13px] text-ink">Over {max} kg goes as {n} parcels. This is what you earn for all {n}.</p>}
      </div>
    </section>
  );
};

export default TravelerHome;
