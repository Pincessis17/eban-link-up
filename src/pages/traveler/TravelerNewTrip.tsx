import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Send, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useTravellerProfile } from "@/hooks/useTravellerProfile";
import { toast } from "@/hooks/use-toast";
import { TravelerNav } from "@/components/TravelerNav";
import { CityPicker } from "@/components/CityPicker";
import { PRICE_SUGGESTIONS } from "@/lib/pricingGuide";
import { allInRate, usePlatformFee } from "@/lib/fees";
import { errMsg, money } from "@/lib/marketplace";

/** Bookings in these states tie a trip to its route and date. */
const BOOKED = ["matched", "accepted_by_traveller", "paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered", "disputed"];

const inputClasses =
  "w-full bg-background border border-border rounded-lg px-4 py-3 font-body text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-shadow";

const TravelerNewTrip = () => {
  const { travellerProfile } = useTravellerProfile();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [form, setForm] = useState({
    originCountry: searchParams.get("originCountry") ?? "",
    originCity: searchParams.get("originCity") ?? "",
    destinationCountry: searchParams.get("destinationCountry") ?? "",
    destinationCity: searchParams.get("destinationCity") ?? "",
    departureDate: "",
    arrivalDate: "",
    capacityKg: "",
    pricePerKg: "",
    restrictions: "",
  });
  const [loading, setLoading] = useState(false);
  // Editing an existing trip: /traveler/trips/:id/edit
  const { id: editId } = useParams();
  const [booked, setBooked] = useState(false);
  const [ready, setReady] = useState(!editId);
  const fee = usePlatformFee();

  useEffect(() => {
    if (!editId) return;
    (async () => {
      const { data: t } = await supabase.from("trips").select("*").eq("id", editId).maybeSingle();
      if (!t) {
        toast({ title: "Trip not found", variant: "destructive" });
        navigate("/traveler", { replace: true });
        return;
      }
      setForm({
        originCountry: t.origin_country, originCity: t.origin_city,
        destinationCountry: t.destination_country, destinationCity: t.destination_city,
        departureDate: t.departure_date?.slice(0, 10) ?? "", arrivalDate: t.arrival_date?.slice(0, 10) ?? "",
        capacityKg: String(t.capacity_kg ?? ""), pricePerKg: t.price_per_kg != null ? String(t.price_per_kg) : "",
        restrictions: t.restricted_item_preferences ?? "",
      });
      const { count } = await supabase.from("delivery_requests").select("id", { count: "exact", head: true }).eq("trip_id", editId).in("status", BOOKED);
      setBooked((count ?? 0) > 0);
      setReady(true);
    })();
  }, [editId, navigate]);

  const senderRate = parseFloat(form.pricePerKg) > 0 ? allInRate(parseFloat(form.pricePerKg), fee) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!travellerProfile) {
      toast({ title: "Your traveler profile isn't ready", description: "Refresh the page and try again. If it keeps happening, sign out and back in.", variant: "destructive" });
      return;
    }
    if (!form.originCountry || !form.destinationCountry) {
      toast({ title: "Choose the countries", description: "Pick both cities from the list, or choose the country for a city that isn't listed.", variant: "destructive" });
      return;
    }
    setLoading(true);

    const capacity = parseFloat(form.capacityKg) || 0;

    if (editId) {
      const { error } = await supabase.from("trips").update({
        ...(booked ? {} : {
          origin_country: form.originCountry, origin_city: form.originCity,
          destination_country: form.destinationCountry, destination_city: form.destinationCity,
          departure_date: form.departureDate,
        }),
        arrival_date: form.arrivalDate || form.departureDate,
        capacity_kg: capacity,
        price_per_kg: parseFloat(form.pricePerKg) || null,
        restricted_item_preferences: form.restrictions || null,
      }).eq("id", editId);
      setLoading(false);
      if (error) return toast({ title: "Couldn't save your trip", description: errMsg(error), variant: "destructive" });
      toast({ title: "Trip updated", description: booked ? "Parcels already booked keep the price agreed for them." : "Senders see the new details now." });
      navigate("/traveler");
      return;
    }

    const { error } = await supabase.from("trips").insert({
      traveller_id: travellerProfile.id,
      origin_country: form.originCountry,
      origin_city: form.originCity,
      destination_country: form.destinationCountry,
      destination_city: form.destinationCity,
      departure_date: form.departureDate,
      arrival_date: form.arrivalDate || form.departureDate,
      capacity_kg: capacity,
      available_kg: capacity,
      price_per_kg: parseFloat(form.pricePerKg) || null,
      restricted_item_preferences: form.restrictions || null,
      status: "open",
    });

    setLoading(false);

    if (error) {
      toast({ title: "Error", description: "Failed to post your trip. Please try again.", variant: "destructive" });
      return;
    }

    toast({ title: "Trip posted", description: "Senders can now book space on it. Here are open requests on your route." });
    navigate(`/traveler/browse?from=${encodeURIComponent(form.originCity)}&to=${encodeURIComponent(form.destinationCity)}`);
  };

  return (
    <div className="min-h-screen bg-background">
      <TravelerNav />
      <div className="container mx-auto px-4 sm:px-6 py-8 sm:py-10 max-w-xl">
        <h1 className="font-display text-3xl md:text-[34px] leading-tight text-ink mb-6">{editId ? "Edit your trip" : "Post a trip"}</h1>
        {!ready ? (
          <p className="font-body text-sm text-muted-foreground">Loading your trip...</p>
        ) : (
        <form onSubmit={handleSubmit} className="bg-card rounded-2xl p-5 sm:p-8 border border-border">
          {booked && (
            <p className="flex gap-2 rounded-xl bg-secondary px-4 py-3 mb-5 font-body text-sm text-foreground">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-gold-dark" aria-hidden />
              This trip has bookings, so the route and departure date are locked. You can still change the space, price, arrival date and what you won't carry.
            </p>
          )}
          <fieldset disabled={booked} className="space-y-5 mb-5 disabled:opacity-60">
            <CityPicker label="Flying from" value={{ city: form.originCity, country: form.originCountry }} onChange={(p) => setForm((f) => ({ ...f, originCity: p.city, originCountry: p.country }))} placeholder="e.g. London" required />
            <CityPicker label="Flying to" value={{ city: form.destinationCity, country: form.destinationCountry }} onChange={(p) => setForm((f) => ({ ...f, destinationCity: p.city, destinationCountry: p.country }))} placeholder="e.g. Accra" required />
          </fieldset>
          <div className="grid sm:grid-cols-2 gap-5 mb-5">
            <div>
              <label htmlFor="tr-dep" className="font-display text-sm font-semibold text-foreground mb-1.5 block">Departure date</label>
              <input id="tr-dep" type="date" required disabled={booked} min={editId ? undefined : new Date().toISOString().slice(0, 10)} className={inputClasses} value={form.departureDate} onChange={(e) => setForm({ ...form, departureDate: e.target.value })} />
            </div>
            <div>
              <label htmlFor="tr-arr" className="font-display text-sm font-semibold text-foreground mb-1.5 block">Arrival date</label>
              <input id="tr-arr" type="date" min={form.departureDate || undefined} className={inputClasses} value={form.arrivalDate} onChange={(e) => setForm({ ...form, arrivalDate: e.target.value })} />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-5 mb-5">
            <div>
              <label htmlFor="tr-kg" className="font-display text-sm font-semibold text-foreground mb-1.5 block">Available capacity (kg)</label>
              <input id="tr-kg" type="number" inputMode="decimal" step="0.5" min="0.5" max="64" required className={inputClasses} placeholder="5" value={form.capacityKg} onChange={(e) => setForm({ ...form, capacityKg: e.target.value })} />
            </div>
            <div>
              <label htmlFor="tr-price" className="font-display text-sm font-semibold text-foreground mb-1.5 block">Your price per kg (USD)</label>
              <input id="tr-price" type="number" inputMode="decimal" step="0.5" min="0.5" required className={inputClasses} placeholder="8" value={form.pricePerKg} onChange={(e) => setForm({ ...form, pricePerKg: e.target.value })} />
            </div>
          </div>
          {senderRate != null && (
            <p className="rounded-xl bg-gold/10 border border-gold/30 px-4 py-3 mb-4 -mt-2 font-body text-sm text-foreground">
              Senders will see <strong>{money(senderRate)} / kg</strong>: your {money(parseFloat(form.pricePerKg))} plus EBAN's {fee.percent}% fee (at least {money(fee.minimum)} a parcel). You keep all of your {money(parseFloat(form.pricePerKg))}.
            </p>
          )}
          <p className="font-body text-xs text-muted-foreground mb-4">
            You set the price. Senders see it before booking, and EBAN holds their payment until they confirm delivery. You can always decline a booking, and you only carry what you've checked.
          </p>
          <div className="rounded-2xl border border-gold/30 bg-gold/5 p-4 mb-5">
            <p className="font-display text-sm font-semibold text-foreground">Suggested prices per kg</p>
            <p className="font-body text-xs text-muted-foreground mt-0.5 mb-3">
              Just a guide to get you started. You can charge whatever you like, higher or lower. Tap one to use it.
            </p>
            <div className="grid sm:grid-cols-2 gap-2">
              {PRICE_SUGGESTIONS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => setForm({ ...form, pricePerKg: String(s.perKg) })}
                  className={`flex items-center justify-between min-h-[44px] rounded-xl border px-3.5 py-2.5 text-left font-body text-xs transition-colors ${
                    form.pricePerKg === String(s.perKg) ? "border-gold bg-gold/15" : "border-border bg-card hover:border-gold/50"
                  }`}
                >
                  <span className="text-muted-foreground">{s.label}</span>
                  <span className="font-semibold text-foreground">${s.perKg}/kg</span>
                </button>
              ))}
            </div>
          </div>
          <div className="mb-8">
            <label htmlFor="tr-restrict" className="font-display text-sm font-semibold text-foreground mb-1.5 block">Anything you'd rather not carry? (optional)</label>
            <textarea id="tr-restrict" className={`${inputClasses} resize-none`} rows={2} placeholder="e.g. no electronics or liquids" value={form.restrictions} onChange={(e) => setForm({ ...form, restrictions: e.target.value })} />
          </div>
          <button type="submit" disabled={loading} className="w-full bg-gradient-gold text-accent-foreground font-display font-semibold py-4 rounded-lg text-base hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-50">
            {loading ? (editId ? "Saving..." : "Posting...") : editId ? "Save changes" : "Post trip"} <Send className="w-5 h-5" />
          </button>
        </form>
        )}
      </div>
    </div>
  );
};

export default TravelerNewTrip;
