import { useEffect, useState } from "react";
import { EmptyIllustration } from "@/components/EmptyIllustration";
import { Link, useSearchParams } from "react-router-dom";
import { Plane, Plus, Calendar, Weight, Pencil, ChevronRight, Package } from "lucide-react";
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
    if (b.status === "matched") return [{ to: go("chat"), title: `Accept the ${item}`, sub: `${b.weight_kg} kg · you get ${you}` }];
    if (b.status === "dropped_off" && checked) return [{ to: go("airport"), title: `Collect the ${item} at the airport`, sub: "Sealed by EBAN" }];
    if (b.status === "paid" && !checked) return [{ to: go("collect"), title: `Collect the ${item}`, sub: "Check it, take a photo" }];
    if (b.status === "handed_to_traveller") return [{ to: go(checked ? "fly" : "deliver"), title: "Tap when you set off", sub: `${b.weight_kg} kg ${item}` }];
    if (b.status === "in_transit") return [{ to: go(checked ? "arrivals" : "deliver"), title: checked ? "Hand it to EBAN at arrivals" : `Deliver the ${item}`, sub: `Then you get ${you}` }];
    return [];
  });

  return (
    <div className="min-h-screen bg-background">
      <TravelerNav />
      {justPosted && <TripLiveScreen route={routeLabel(pricing.route)} onDone={() => setParams({}, { replace: true })} />}

      <div className="container mx-auto px-4 sm:px-6 py-8 sm:py-10 max-w-4xl">
        {trips.length > 0 && <YourTurn items={turns} loading={loading} />}
        <VerificationNudge why="so senders can book you and you can claim requests" />
        {trips.length > 0 && <PayoutReminder className="mb-6" />}

        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="font-display text-[36px] md:text-[40px] leading-tight text-ink">Your trips</h1>
          </div>

          <Link
            to="/traveler/new-trip"
            className="inline-flex items-center gap-2 bg-gradient-gold text-accent-foreground font-body font-semibold text-xs px-6 py-3.5 rounded-xl hover:opacity-90 transition-all"
          >
            <Plus className="w-4 h-4" /> Post a trip
          </Link>
        </div>

        {loading && (
          <div className="text-center py-16 font-body text-muted-foreground">
            <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Loading your flight schedule...
          </div>
        )}

        {!loading && trips.length === 0 && (
          <div className="text-center py-20 bg-card rounded-2xl border border-border/80 p-10 max-w-lg mx-auto">
            <Photo name="suitcase" className="aspect-[16/9] mb-5" rounded="rounded-2xl" />
            <h3 className="font-display text-2xl font-semibold text-foreground mb-2">No trips yet</h3>
            <p className="font-body text-sm text-muted-foreground mb-6">
              Post your flight. Senders book your spare kg.
            </p>
            <Link
              to="/traveler/new-trip"
              className="inline-flex items-center gap-2 bg-gradient-gold text-accent-foreground font-body font-semibold text-xs px-8 py-3.5 rounded-xl hover:opacity-90 transition-all"
            >
              Post a trip
            </Link>
          </div>
        )}

        <div className="grid gap-6">
          {trips.map((trip) => {
            const usedKg = trip.capacity_kg - trip.available_kg;
            const fillPct = Math.round((usedKg / (trip.capacity_kg || 1)) * 100);
            const tripBookings = bookings.filter((b) => b.trip_id === trip.id);

            return (
              <div
                key={trip.id}
                className="bg-card rounded-2xl border border-border/80 p-6 md:p-8 hover:border-gold/50 hover:shadow-gold-glow transition-all duration-300 flex flex-col md:flex-row md:items-center justify-between gap-6"
              >
                <div className="space-y-4 flex-1">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-body text-muted-foreground">
                      <Calendar className="w-3.5 h-3.5 text-gold-dark" />
                      {new Date(trip.departure_date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                    </div>
                    {tripBookings.length > 0 ? (
                      <span className="px-3 py-1 rounded-full text-xs font-body font-bold bg-ink text-gold">
                        Booked{tripBookings.length > 1 ? ` · ${tripBookings.length}` : ""}
                      </span>
                    ) : (
                      <span className="px-3 py-1 rounded-full text-xs font-body font-semibold bg-secondary text-secondary-foreground">
                        {tripStatusLabel[trip.status] ?? trip.status.replace(/_/g, " ")}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xl sm:text-2xl font-bold text-foreground break-words min-w-0">{trip.origin_city}</span>
                    <div className="flex-1 flex items-center gap-1 max-w-[120px] min-w-[40px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-gold" />
                      <div className="h-px bg-border flex-1 relative flex items-center justify-center">
                        <Plane className="w-3.5 h-3.5 text-gold absolute -top-1.5" />
                      </div>
                      <span className="w-1.5 h-1.5 rounded-full bg-gold" />
                    </div>
                    <span className="font-mono text-xl sm:text-2xl font-bold text-foreground break-words min-w-0">{trip.destination_city}</span>
                  </div>

                  <div className="bg-secondary/40 rounded-xl p-3.5 border border-border/60 max-w-md">
                    <div className="flex flex-wrap justify-between items-center gap-1 text-xs mb-1 font-body">
                      <span className="text-muted-foreground flex items-center gap-1.5">
                        <Weight className="w-3.5 h-3.5 text-gold-dark" /> Luggage space
                      </span>
                      <span className="font-semibold text-foreground">{trip.available_kg} kg available / {trip.capacity_kg} kg total</span>
                    </div>
                    <p className="font-body text-xs text-muted-foreground mt-2 mb-2">
                      {(trip as any).eban_checked_only !== false ? "EBAN-checked parcels only · " : ""}You get from <strong className="text-foreground">{money(travelerPay(1, pricing))}</strong> a parcel
                    </p>
                    <div className="w-full h-2 bg-border/60 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-gold rounded-full transition-all duration-500" style={{ width: `${100 - fillPct}%` }} />
                    </div>
                  </div>

                  {tripBookings.length > 0 && (
                    <div className="space-y-2 max-w-md">
                      {tripBookings.map((b) => {
                        const price = Number(b.agreed_price ?? 0);
                        return (
                          <Link key={b.id} to={b.link} className="flex items-center gap-3 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 min-h-[56px] hover:bg-gold/20 transition-colors">
                            <Package className="w-5 h-5 text-gold-dark shrink-0" aria-hidden />
                            <span className="flex-1 min-w-0 font-body text-sm">
                              <span className="block font-semibold text-foreground capitalize truncate">{b.item_type ?? "Parcel"} · {b.weight_kg} kg</span>
                              <span className="block text-xs text-muted-foreground">
                                {bookingLabel[b.status] ?? b.status} · you get {money(price)}
                              </span>
                            </span>
                            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden />
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex md:flex-col items-center md:items-end gap-2">
                  <Link to={`/traveler/trips/${trip.id}/edit`} className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-border font-body text-xs font-semibold text-foreground hover:bg-secondary transition-colors">
                    <Pencil className="w-3.5 h-3.5" aria-hidden /> Edit trip
                  </Link>
                  <DeleteButton
                    label="Delete trip"
                    title="Delete this trip?"
                    description={`${trip.origin_city} to ${trip.destination_city} will be removed. Bookings that haven't been paid yet go back to the open board. A trip with a paid delivery in progress can't be deleted.`}
                    onConfirm={() => deleteTrip(trip.id)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default TravelerHome;

