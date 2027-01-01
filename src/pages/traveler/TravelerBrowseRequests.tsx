import { ItemPhotosStrip } from "@/components/ItemPhotos";
import { useEffect, useMemo, useState } from "react";
import { EmptyIllustration } from "@/components/EmptyIllustration";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Package, ArrowRight, Calendar, Weight, ShieldAlert, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useTravellerProfile } from "@/hooks/useTravellerProfile";
import { toast } from "@/hooks/use-toast";
import { TravelerNav } from "@/components/TravelerNav";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg, formatDate, money } from "@/lib/marketplace";
import { useLiveTick } from "@/lib/liveRefresh";
import { quote, usePricing } from "@/lib/pricing";

type OpenRequest = Database["public"]["Functions"]["browse_open_requests"]["Returns"][number];
type MyTrip = Pick<
  Database["public"]["Tables"]["trips"]["Row"],
  "id" | "origin_city" | "destination_city" | "departure_date" | "available_kg" | "price_per_kg"
> & { eban_checked_only?: boolean | null };
const noAgent = (r: OpenRequest | null) => (r as { handover_mode?: string | null } | null)?.handover_mode === "direct";

const norm = (s: string) => s.trim().toLowerCase();

const TravelerBrowseRequests = () => {
  const navigate = useNavigate();
  const { travellerProfile, loading: profileLoading } = useTravellerProfile();
  const pricing = usePricing();
  const [requests, setRequests] = useState<OpenRequest[]>([]);
  const [trips, setTrips] = useState<MyTrip[]>([]);
  const [loading, setLoading] = useState(true);
  const [params] = useSearchParams();
  // Arriving from "Post a trip": show requests on that route straight away.
  const [from, setFrom] = useState(params.get("from") ?? "");
  const [to, setTo] = useState(params.get("to") ?? "");
  const [claiming, setClaiming] = useState<OpenRequest | null>(null);
  const [tripId, setTripId] = useState("");
  const [busy, setBusy] = useState(false);

  const verified = travellerProfile?.verification_status === "approved";

  const live = useLiveTick();
  useEffect(() => {
    if (!travellerProfile) {
      if (!profileLoading) setLoading(false);
      return;
    }
    const load = async () => {
      const [{ data: reqs, error }, { data: myTrips }] = await Promise.all([
        supabase.rpc("browse_open_requests"),
        supabase
          .from("trips")
          .select("id, origin_city, destination_city, departure_date, available_kg, price_per_kg, eban_checked_only" as "*")
          .eq("traveller_id", travellerProfile.id)
          .eq("status", "open")
          .gte("departure_date", new Date().toISOString().slice(0, 10)),
      ]);
      if (error) toast({ title: "Couldn't load requests", description: errMsg(error), variant: "destructive" });
      setRequests(reqs ?? []);
      setTrips((myTrips as unknown as MyTrip[]) ?? []);
      setLoading(false);
    };
    load();
  }, [travellerProfile, profileLoading, live]);

  const tripsFor = (r: OpenRequest) =>
    trips.filter(
      (t) =>
        norm(t.origin_city) === norm(r.origin_city) &&
        norm(t.destination_city) === norm(r.destination_city) &&
        Number(t.available_kg) >= Number(r.weight_kg) &&
        (!noAgent(r) || t.eban_checked_only === false)
    );

  const visible = useMemo(() => {
    const f = norm(from);
    const t = norm(to);
    return requests.filter(
      (r) =>
        (!f || norm(r.origin_city).includes(f) || norm(r.origin_country).includes(f)) &&
        (!t || norm(r.destination_city).includes(t) || norm(r.destination_country).includes(t))
    );
  }, [requests, from, to]);

  const openClaim = (r: OpenRequest) => {
    const options = tripsFor(r);
    setClaiming(r);
    setTripId(options[0]?.id ?? "");
  };

  const chosenTrip = trips.find((t) => t.id === tripId);
  const earning =
    claiming == null
      ? null
      : (claiming as any).agreed_price != null && !pricing.allowPriceChanges
        ? Number((claiming as any).agreed_price)
        : claiming.offered_price != null
        ? Number(claiming.offered_price)
        : !pricing.allowPriceChanges
        ? quote(Number(claiming.weight_kg), noAgent(claiming) ? "direct" : "eban_checked", pricing).traveler
        : chosenTrip?.price_per_kg != null
          ? Number(claiming.weight_kg) * Number(chosenTrip.price_per_kg)
          : null;

  const confirmClaim = async (askPhotos = false) => {
    if (!claiming || !tripId) return;
    setBusy(true);
    const { error } = await (supabase as any).rpc("claim_request", { p_request_id: claiming.id, p_trip_id: tripId, ...(askPhotos ? { p_ask_photos: true } : {}) });
    setBusy(false);
    if (error) {
      toast({ title: "Couldn't claim this request", description: errMsg(error), variant: "destructive" });
      return;
    }
    toast(askPhotos
      ? { title: "We asked the sender for photos", description: "It's held for you. We'll tell you when they're here, then you accept or decline." }
      : { title: "It is on your trip", description: "The sender pays EBAN next. We will tell you when it is ready to collect." });
    setClaiming(null);
    navigate("/traveler/requests");
  };

  const newTripLink = (r: OpenRequest) => {
    const p = new URLSearchParams({
      originCountry: r.origin_country,
      originCity: r.origin_city,
      destinationCountry: r.destination_country,
      destinationCity: r.destination_city,
    });
    return `/traveler/new-trip?${p.toString()}`;
  };

  const [fitsOnly, setFitsOnly] = useState(false);
  const nextTrip = trips.slice().sort((a, b) => a.departure_date.localeCompare(b.departure_date))[0];
  const earnFor = (r: OpenRequest) =>
    (r as any).agreed_price != null && !pricing.allowPriceChanges ? Number((r as any).agreed_price)
    : r.offered_price != null ? Number(r.offered_price) : quote(Number(r.weight_kg), noAgent(r) ? "direct" : "eban_checked", pricing).traveler;
  const shown = visible.filter((r) => !fitsOnly || tripsFor(r).length > 0);
  const card = "rounded-2xl border border-line bg-white shadow-[0_1px_0_#E4DCCB,0_12px_28px_-18px_rgba(12,17,25,.35)]";
  const code3 = (c: string) => ({ Accra: "ACC", "Port Louis": "MRU" } as Record<string, string>)[c] ?? c.slice(0, 3).toUpperCase();
  const day = (d: string) => new Date(d + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });

  return (
    <div className="min-h-screen bg-[#FBF7EF]">
      <TravelerNav />
      <main className="mx-auto max-w-2xl px-5 pb-10 pt-6 lg:max-w-5xl lg:px-8">
        <h1 className="font-display text-[34px] leading-tight text-ink">Find parcels</h1>
        <p className="mt-1 font-body text-[15px] text-slate">Waiting for a traveler on {code3(pricing.route.origin_city)} → {code3(pricing.route.destination_city)}.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="inline-flex min-h-11 items-center rounded-full bg-ink px-4 font-body text-[14px] font-bold text-paper">{code3(pricing.route.origin_city)} → {code3(pricing.route.destination_city)}</span>
          {nextTrip && (
            <button type="button" aria-pressed={fitsOnly} onClick={() => setFitsOnly((v) => !v)} className={`min-h-11 rounded-full px-4 font-body text-[14px] font-bold ${fitsOnly ? "bg-ink text-paper" : "bg-paper-2 text-ink"}`}>Fits my {Number(nextTrip.available_kg)} kg</button>
          )}
        </div>

        {!verified && !loading && <p className="mt-4 rounded-2xl bg-[#FFF3D6] p-3 font-body text-[14px] text-ink">Finish your ID check to take parcels. <Link to="/verify" className="font-bold underline">Verify my ID</Link></p>}

        {loading ? <p role="status" className="py-16 text-center font-body text-slate">Loading parcels…</p> : shown.length === 0 ? (
          <div className={`${card} mt-5 p-6 text-center`}>
            <p className="font-display text-[20px] text-ink">No parcels waiting right now</p>
            <p className="mt-1 font-body text-[14px] text-slate">Post your trip and senders can book your space directly.</p>
            <Link to="/traveler/new-trip" className="mt-4 inline-flex h-12 items-center rounded-xl bg-brass px-5 font-body text-[15px] font-bold text-ink">Post a trip</Link>
          </div>
        ) : (
          <ul className="mt-5 space-y-3 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0">
            {shown.map((r) => {
              const fits = tripsFor(r).length > 0;
              return (
                <li key={r.id} className={`${card} p-4`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-body text-[17px] font-bold text-ink">{r.item_type} · {Number(r.weight_kg)} kg</p>
                      {r.item_description && <p className="font-body text-[13px] text-slate">{r.item_description}</p>}
                      <p className="mt-1 font-body text-[13px] font-bold text-ink">{noAgent(r) ? "No agent: you meet the sender and check it" : "Checked and sealed by EBAN"}</p>
                    </div>
                    <div className="text-right"><p className="font-body text-[11px] font-extrabold tracking-[0.12em] text-slate">YOU EARN</p><p className="font-display text-[26px] leading-none text-forest">{money(earnFor(r)).replace(".00", "")}</p></div>
                  </div>
                  <div className="mt-3"><ItemPhotosStrip requestId={r.id} label="Sender's photos" empty="No photos yet. You can ask for them before you accept." /></div>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-paper-2 px-3 py-1.5 font-body text-[13px] font-bold text-ink"><Calendar className="h-3.5 w-3.5" aria-hidden /> {r.preferred_date ? `By ${day(r.preferred_date)}` : "Any date"}</span>
                    {fits ? (
                      <button type="button" disabled={!verified} onClick={() => openClaim(r)} className="h-11 rounded-xl bg-brass px-4 font-body text-[15px] font-bold text-ink disabled:opacity-50">Take it on my trip</button>
                    ) : (
                      <Link to={noAgent(r) && trips.length ? "/traveler" : newTripLink(r)} className="inline-flex h-11 items-center rounded-xl border-[1.5px] border-ink px-4 font-body text-[14px] font-bold text-ink">{noAgent(r) && trips.length ? "Edit my trip to take it" : "Post a trip for it"}</Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {nextTrip && shown.length > 0 && <p className="mt-4 text-center font-body text-[13px] text-slate">Taking one adds it to your {new Date(nextTrip.departure_date + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} trip.</p>}
      </main>

      <Dialog open={!!claiming} onOpenChange={(o) => !o && setClaiming(null)}>
        <DialogContent className="max-w-md bg-[#FBF7EF]">
          <DialogHeader>
            <DialogTitle className="font-display text-[24px] text-ink">Take this parcel?</DialogTitle>
            <DialogDescription className="font-body text-[14px] text-slate">{claiming?.item_type} · {claiming ? Number(claiming.weight_kg) : ""} kg. {noAgent(claiming) ? "There is no EBAN agent: you meet the sender and check everything yourself." : "EBAN checks and seals it before it reaches you."}</DialogDescription>
          </DialogHeader>
          {claiming && tripsFor(claiming).length > 1 && (
            <div>
              <label htmlFor="claim-trip" className="font-body text-[12px] font-extrabold tracking-[0.12em] text-slate">ON WHICH TRIP</label>
              <select id="claim-trip" value={tripId} onChange={(e) => setTripId(e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-line bg-white px-3 font-body text-[15px]">
                {tripsFor(claiming).map((t) => <option key={t.id} value={t.id}>{formatDate(t.departure_date)} · {Number(t.available_kg)} kg free</option>)}
              </select>
            </div>
          )}
          <div className="flex items-end justify-between rounded-2xl bg-ink p-4 text-paper">
            <div><p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass">YOU EARN</p><p className="font-display text-[34px] leading-none">{money(earning)}</p></div>
            <p className="text-right font-body text-[13px] text-paper/80">{noAgent(claiming) ? <>Paid after you<br />hand it over</> : <>Paid when EBAN<br />receives it in Mauritius</>}</p>
          </div>
          <div className="rounded-2xl bg-[#F5E3B5] p-3.5 font-body text-[15px] font-bold leading-snug text-ink">
            <p><span className="text-[#A33327]">IF you want to see the items first:</span> ask for photos. We hold it for you while you wait.</p>
            <p className="mt-1.5"><span className="text-[#A33327]">IF the list is enough for you:</span> take it now.</p>
          </div>
          <button type="button" disabled={busy || !tripId} onClick={() => confirmClaim(true)} className="h-[52px] w-full rounded-xl bg-ink font-body text-[16px] font-extrabold text-paper disabled:opacity-60">Ask for photos first</button>
          <button type="button" disabled={busy || !tripId} onClick={() => confirmClaim()} className="h-[52px] w-full rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink disabled:opacity-60">{busy ? "One moment…" : "Take it on my trip"}</button>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default TravelerBrowseRequests;
