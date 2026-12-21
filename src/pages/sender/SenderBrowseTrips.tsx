import { useEffect, useMemo, useState } from "react";
import { EmptyIllustration } from "@/components/EmptyIllustration";
import { Photo } from "@/components/Photo";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Calendar, Weight, ShieldCheck, ShieldAlert, Star, Search, PackageCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { toast } from "@/hooks/use-toast";
import { SenderNav } from "@/components/SenderNav";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg, formatDate, money } from "@/lib/marketplace";
import { quote as priceQuote, usePricing, type HandoverMode } from "@/lib/pricing";
import { useLiveTick } from "@/lib/liveRefresh";

type OpenTrip = Database["public"]["Functions"]["browse_open_trips"]["Returns"][number] & { eban_checked_only?: boolean };

const ITEM_TYPES = ["Documents", "Clothing", "Gifts", "Food (packaged)", "Electronics", "Cosmetics", "Other"];
const HANDLING_FLAGS = ["fragile", "high_value"] as const;

const fieldClasses =
  "w-full bg-card border border-border/80 rounded-xl px-4 py-3 font-body text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-all";

const SenderBrowseTrips = () => {
  const navigate = useNavigate();
  const [trips, setTrips] = useState<OpenTrip[]>([]);
  const [loading, setLoading] = useState(true);
  const [params] = useSearchParams();
  void params;
  const pricing = usePricing();
  const [mode, setMode] = useState<HandoverMode>("eban_checked");
  const [booking, setBooking] = useState<OpenTrip | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ itemType: "Gifts", description: "", weight: "1", value: "50", flags: [] as string[] });

  const live = useLiveTick();
  useEffect(() => {
    const load = async () => {
      const { data, error } = await supabase.rpc("browse_open_trips");
      if (error) toast({ title: "Couldn't load trips", description: errMsg(error), variant: "destructive" });
      setTrips(data ?? []);
      setLoading(false);
    };
    load();
  }, [live]);

  const visible = useMemo(() => trips, [trips]);

  const weight = parseFloat(form.weight) || 0;
  const onlyChecked = !!booking?.eban_checked_only;
  const bookMode: HandoverMode = onlyChecked ? "eban_checked" : mode;
  const quote = weight > 0 ? priceQuote(weight, bookMode, pricing) : null;
  const total = quote?.total ?? null;
  const fromPrice = priceQuote(1, "eban_checked", pricing).total;

  const blockedReason = (t: OpenTrip) => {
    if (t.is_mine) return "This is your own trip";
    if (!t.traveller_verified) return "Traveler not ID-verified yet";
    if (pricing.allowPriceChanges && t.price_per_kg == null) return "Traveler hasn't set a price yet";
    return null;
  };

  const submitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    if (weight > pricing.maxKg) {
      toast({ title: "Too heavy", description: `EBAN takes parcels up to ${pricing.maxKg} kg.`, variant: "destructive" });
      return;
    }
    if (weight <= 0 || weight > Number(booking.available_kg)) {
      toast({ title: "Check the weight", description: `This trip has ${booking.available_kg} kg left.`, variant: "destructive" });
      return;
    }
    setSaving(true);
    const { data, error } = await (supabase as any).rpc("book_trip", {
      p_trip_id: booking.id,
      p_item_type: form.itemType,
      p_item_description: form.description,
      p_weight_kg: weight,
      p_item_value: parseFloat(form.value) || 0,
      p_flags: form.flags,
      p_handover_mode: bookMode,
    });
    setSaving(false);
    if (error) {
      toast({ title: "Couldn't book this trip", description: errMsg(error), variant: "destructive" });
      return;
    }
    toast({ title: "Request sent", description: "The traveler will confirm. You pay once they accept." });
    setBooking(null);
    navigate(`/sender/requests/${data}`);
  };

  return (
    <div className="min-h-screen bg-background">
      <SenderNav />
      <div className="container mx-auto px-6 py-10 max-w-5xl">
        <div className="mb-8">
          <p className="font-body text-[12px] font-bold tracking-[0.14em] text-brass-deep">{pricing.route.origin_city.toUpperCase()} → {pricing.route.destination_country.toUpperCase()}</p>
          <h1 className="font-display text-[36px] md:text-[44px] leading-tight text-ink mt-1">Who's flying?</h1>
          <p className="font-body text-sm text-slate mt-1">Parcels from {money(fromPrice)}, all in.</p>
          <Photo name="accra-street" className="mt-5 aspect-[16/6]" />
        </div>

        <div className="mb-6">
          <Link
            to="/sender/new-request"
            className="inline-flex min-h-11 items-center justify-center gap-2 border border-border text-foreground font-body font-semibold text-sm px-5 rounded-xl hover:bg-secondary transition-colors"
          >
            <Search className="w-4 h-4" aria-hidden /> No date that suits? Post your parcel
          </Link>
        </div>

        {loading && <div className="text-center py-16 font-body text-muted-foreground">Loading trips...</div>}

        {!loading && visible.length === 0 && (
          <div className="text-center py-16 bg-card rounded-2xl border border-border/80">
            <EmptyIllustration kind="plane" />
            <p className="font-display text-xl font-semibold text-foreground mb-1">No trips yet</p>
            <p className="font-body text-sm text-muted-foreground mb-5">Post your parcel. The next traveler can take it.</p>
            <Link
              to="/sender/new-request"
              className="inline-flex bg-gradient-gold text-accent-foreground font-body font-semibold text-xs px-6 py-3 rounded-xl hover:opacity-90"
            >
              Send a parcel
            </Link>
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-5">
          {visible.map((t) => {
            const blocked = blockedReason(t);
            return (
              <div key={t.id} className="bg-card rounded-2xl border border-border/80 overflow-hidden flex flex-col">
                <div className="bg-charcoal px-5 py-3 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-gold-light uppercase tracking-widest font-medium">
                    <Calendar className="w-3.5 h-3.5 text-gold" /> {formatDate(t.departure_date)}
                  </span>
                  {t.traveller_verified ? (
                    <span className="flex items-center gap-1 text-[10px] uppercase font-semibold text-emerald-400">
                      <ShieldCheck className="w-3 h-3" /> ID verified
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-[10px] uppercase font-semibold text-amber-400">
                      <ShieldAlert className="w-3 h-3" /> Not verified
                    </span>
                  )}
                </div>
                <div className="p-5 flex-1">
                  <div className="flex items-center gap-2 font-display text-xl font-bold text-foreground mb-1">
                    {t.origin_city} <ArrowRight className="w-4 h-4 text-gold-dark" /> {t.destination_city}
                  </div>
                  <p className="font-body text-xs text-muted-foreground mb-3">
                    {t.origin_country} to {t.destination_country}
                  </p>
                  {t.eban_checked_only && (
                    <span className="inline-flex items-center gap-1.5 mb-4 rounded-full bg-emerald-600 text-white font-body text-[12px] font-bold px-3 py-1">
                      <PackageCheck className="w-3.5 h-3.5" aria-hidden /> EBAN-checked only
                    </span>
                  )}
                  <div className="grid grid-cols-2 gap-3 mb-4 font-body text-xs">
                    <div className="bg-secondary/60 rounded-xl p-3">
                      <span className="text-muted-foreground flex items-center gap-1 mb-0.5"><Weight className="w-3.5 h-3.5" /> Space left</span>
                      <strong className="text-foreground text-sm">{Number(t.available_kg)} kg</strong>
                    </div>
                    <div className="bg-secondary/60 rounded-xl p-3">
                      <span className="text-muted-foreground block mb-0.5">1 kg parcel</span>
                      <strong className="text-foreground text-sm">{money(fromPrice)} all in</strong>
                    </div>
                  </div>
                  <p className="font-body text-xs text-muted-foreground flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 text-gold" />
                    {t.traveller_first_name} &middot; {Number(t.traveller_rating).toFixed(1)} rating &middot; {t.traveller_deliveries}{" "}
                    {t.traveller_deliveries === 1 ? "delivery" : "deliveries"}
                  </p>
                  {t.restricted_item_preferences && (
                    <p className="font-body text-xs text-muted-foreground mt-2">Won't carry: {t.restricted_item_preferences}</p>
                  )}
                </div>
                <div className="px-5 pb-5">
                  <button
                    disabled={!!blocked}
                    onClick={() => setBooking(t)}
                    className="w-full bg-gradient-gold text-accent-foreground font-body text-xs font-semibold py-3 rounded-xl hover:opacity-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {blocked ?? "Book space"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Dialog open={!!booking} onOpenChange={(o) => !o && setBooking(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display">
              {booking?.origin_city} to {booking?.destination_city}
            </DialogTitle>
            <DialogDescription>Tell {booking?.traveller_first_name} what's inside. You're responsible for it.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitBooking} className="space-y-4">
            <fieldset>
            <legend className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">What is it?</legend>
            <div className="flex flex-wrap gap-2">
              {ITEM_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={form.itemType === type}
                  onClick={() => setForm({ ...form, itemType: type })}
                  className={`min-h-11 px-3.5 rounded-xl font-body text-xs font-semibold border transition-all ${
                    form.itemType === type ? "bg-gradient-gold text-accent-foreground border-transparent" : "bg-card border-border text-muted-foreground"
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
            </fieldset>
            <div>
            <label htmlFor="bk-desc" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">What's inside</label>
            <textarea
              id="bk-desc"
              required
              rows={3}
              className={`${fieldClasses} resize-none`}
              placeholder="e.g. Three dresses and sealed packets of biscuits, packed in one box"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="bk-kg" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Weight (kg)</label>
                <input id="bk-kg" inputMode="decimal" type="number" step="0.1" min="0.1" max={Number(booking?.available_kg ?? 0)} required className={fieldClasses} value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} />
              </div>
              <div>
                <label htmlFor="bk-val" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Item value (USD)</label>
                <input id="bk-val" inputMode="decimal" type="number" step="1" min="0" required className={fieldClasses} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {HANDLING_FLAGS.map((flag) => (
                <button
                  key={flag}
                  type="button"
                  aria-pressed={form.flags.includes(flag)}
                  onClick={() =>
                    setForm((f) => ({ ...f, flags: f.flags.includes(flag) ? f.flags.filter((x) => x !== flag) : [...f.flags, flag] }))
                  }
                  className={`min-h-11 px-3.5 rounded-xl font-body text-xs font-semibold capitalize border transition-all ${
                    form.flags.includes(flag) ? "bg-earth text-gold-light border-gold/40" : "bg-card border-border text-muted-foreground"
                  }`}
                >
                  + {flag.replace("_", " ")}
                </button>
              ))}
            </div>
            {onlyChecked ? (
              <p className="flex items-center gap-2 rounded-xl bg-emerald-600/10 border border-emerald-600/30 px-3 py-2.5 font-body text-sm text-emerald-800">
                <PackageCheck className="w-4 h-4 shrink-0" aria-hidden /> EBAN checks and seals it, then hands it to {booking?.traveller_first_name}.
              </p>
            ) : (
              <fieldset>
                <legend className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">How should it travel?</legend>
                <div className="grid grid-cols-2 gap-2">
                  {([["eban_checked", "EBAN-checked", "We check and seal it"], ["direct", "Direct", "You meet the traveler"]] as const).map(([k, t, l]) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={mode === k}
                      onClick={() => setMode(k)}
                      className={`min-h-14 rounded-xl border-2 px-3 py-2 text-left font-body ${mode === k ? "bg-ink text-paper border-brass" : "bg-card border-border text-foreground"}`}
                    >
                      <span className="block text-sm font-bold">{t}</span>
                      <span className={`block text-[11px] ${mode === k ? "text-paper/70" : "text-muted-foreground"}`}>{l}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="rounded-2xl bg-ink text-paper p-4 font-body">
              <div className="flex items-end justify-between gap-3">
                <span className="text-[12px] font-bold tracking-[0.12em] text-brass">YOU PAY</span>
                <span className="font-display text-4xl text-brass leading-none">{money(total)}</span>
              </div>
              {quote && (
                <p className="text-[12px] text-paper/70 mt-2">
                  {booking?.traveller_first_name} {money(quote.traveler)} · EBAN fee {money(quote.fee)}{quote.handling ? ` · Handling ${money(quote.handling)}` : ""}
                </p>
              )}
            </div>
            <p className="font-body text-xs text-muted-foreground">Nothing is charged yet. You pay once {booking?.traveller_first_name} accepts.</p>
            <button
              type="submit"
              disabled={saving}
              className="w-full bg-gradient-gold text-accent-foreground font-body font-semibold text-xs py-3.5 rounded-xl hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "Sending..." : "Send booking request"}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default SenderBrowseTrips;
