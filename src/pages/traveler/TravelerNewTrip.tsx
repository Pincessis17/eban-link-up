import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Send, Lock, Plane, PackageCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useTravellerProfile } from "@/hooks/useTravellerProfile";
import { toast } from "@/hooks/use-toast";
import { TravelerNav } from "@/components/TravelerNav";
import { PRICE_SUGGESTIONS } from "@/lib/pricingGuide";
import { allInRate } from "@/lib/fees";
import { travelerPay, usePricing } from "@/lib/pricing";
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
  const pricing = usePricing();
  const fee = pricing.fee;
  const [checkedOnly, setCheckedOnly] = useState(true);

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
      setCheckedOnly((t as any).eban_checked_only ?? true);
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
    const r = pricing.route;
    setLoading(true);

    const capacity = parseFloat(form.capacityKg) || 0;

    const price = pricing.allowPriceChanges ? parseFloat(form.pricePerKg) || null : null;
    if (editId) {
      const { error } = await (supabase as any).from("trips").update({
        ...(booked ? {} : { departure_date: form.departureDate }),
        arrival_date: form.arrivalDate || form.departureDate,
        capacity_kg: capacity,
        price_per_kg: price,
        eban_checked_only: checkedOnly,
        restricted_item_preferences: form.restrictions || null,
      }).eq("id", editId);
      setLoading(false);
      if (error) return toast({ title: "Couldn't save your trip", description: errMsg(error), variant: "destructive" });
      toast({ title: "Trip updated" });
      navigate("/traveler");
      return;
    }

    const { error } = await (supabase as any).from("trips").insert({
      traveller_id: travellerProfile.id,
      origin_country: r.origin_country,
      origin_city: r.origin_city,
      destination_country: r.destination_country,
      destination_city: r.destination_city,
      eban_checked_only: checkedOnly,
      departure_date: form.departureDate,
      arrival_date: form.arrivalDate || form.departureDate,
      capacity_kg: capacity,
      available_kg: capacity,
      price_per_kg: price,
      restricted_item_preferences: form.restrictions || null,
      status: "open",
    });

    setLoading(false);

    if (error) {
      toast({ title: "Couldn't post your trip", description: errMsg(error), variant: "destructive" });
      return;
    }

    toast({ title: "Your trip is live" });
    navigate("/traveler?posted=1");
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
              Booked trips keep their date. You can still change the space and arrival.
            </p>
          )}
          <div className="rounded-2xl bg-ink text-paper p-5 mb-5 flex items-center justify-between gap-3">
            <div>
              <p className="font-body text-[11px] font-bold tracking-[0.14em] text-brass">FROM</p>
              <p className="font-display text-2xl">{pricing.route.origin_city}</p>
            </div>
            <Plane className="w-7 h-7 text-brass shrink-0" aria-hidden />
            <div className="text-right">
              <p className="font-body text-[11px] font-bold tracking-[0.14em] text-brass">TO</p>
              <p className="font-display text-2xl">{pricing.route.destination_country}</p>
            </div>
          </div>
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
            {pricing.allowPriceChanges && <div>
              <label htmlFor="tr-price" className="font-display text-sm font-semibold text-foreground mb-1.5 block">Your price per kg (USD)</label>
              <input id="tr-price" type="number" inputMode="decimal" step="0.5" min="0.5" required className={inputClasses} placeholder="8" value={form.pricePerKg} onChange={(e) => setForm({ ...form, pricePerKg: e.target.value })} />
            </div>}
          </div>
          {pricing.allowPriceChanges ? (
            senderRate != null && (
              <p className="rounded-xl bg-gold/10 border border-gold/30 px-4 py-3 mb-5 font-body text-sm text-foreground">
                Senders see <strong>{money(senderRate)} / kg</strong>. You keep all of your {money(parseFloat(form.pricePerKg))}.
              </p>
            )
          ) : (
            <div className="rounded-2xl bg-ink text-paper p-5 mb-5">
              <p className="font-body text-[11px] font-bold tracking-[0.14em] text-brass">YOU GET, PER PARCEL</p>
              <div className="grid grid-cols-4 gap-2 mt-3 text-center">
                {[1, 5, 10, 23].map((kg) => (
                  <div key={kg} className="rounded-xl bg-white/5 py-2.5">
                    <p className="font-display text-xl text-brass leading-none">{money(travelerPay(kg, pricing)).replace(".00", "")}</p>
                    <p className="font-body text-[11px] text-paper/60 mt-1">{kg} kg</p>
                  </div>
                ))}
              </div>
              <p className="font-body text-[12px] text-paper/60 mt-3">Set by EBAN. You keep all of it.</p>
            </div>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={checkedOnly}
            onClick={() => setCheckedOnly((v) => !v)}
            className={`w-full text-left rounded-2xl p-4 mb-5 border-2 flex items-start gap-3 ${checkedOnly ? "bg-ink text-paper border-emerald-500" : "bg-card border-border text-foreground"}`}
          >
            <PackageCheck className={`w-6 h-6 shrink-0 mt-0.5 ${checkedOnly ? "text-emerald-400" : "text-muted-foreground"}`} aria-hidden />
            <span className="flex-1 min-w-0">
              <span className="block font-body font-bold text-[15px]">Only carry EBAN-checked parcels</span>
              <span className={`block font-body text-[13px] mt-0.5 ${checkedOnly ? "text-paper/70" : "text-muted-foreground"}`}>EBAN checks and seals each parcel and hands it to you at the airport.</span>
            </span>
            <span aria-hidden className={`shrink-0 w-12 h-7 rounded-full relative ${checkedOnly ? "bg-emerald-500" : "bg-border"}`}>
              <span className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-all ${checkedOnly ? "right-1" : "left-1"}`} />
            </span>
          </button>
          {pricing.allowPriceChanges && <div className="rounded-2xl border border-gold/30 bg-gold/5 p-4 mb-5">
            <p className="font-display text-sm font-semibold text-foreground">Suggested prices per kg</p>
            <div className="grid sm:grid-cols-2 gap-2 mt-3">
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
          </div>}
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
