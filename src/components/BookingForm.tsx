import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, PackageCheck, Plane, ShieldCheck, Star, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { type Place } from "@/components/CityPicker";
import { VerificationNudge } from "@/components/VerificationNudge";
import { sameCity } from "@/lib/cities";
import { quote, usePricing, type HandoverMode } from "@/lib/pricing";
import { errMsg, formatDate, money } from "@/lib/marketplace";
import { useCurrency } from "@/lib/currency";
import { CurrencySwitch, UsdNote } from "@/components/CurrencySwitch";

const ITEM_TYPES = ["Documents", "Clothing", "Gifts", "Food (packaged)", "Electronics", "Cosmetics", "Other"];
const FLAGS = [
  { key: "fragile", label: "Fragile" },
  { key: "high_value", label: "High value" },
] as const;

type Trip = {
  id: string;
  origin_city: string;
  destination_city: string;
  departure_date: string;
  available_kg: number;
  price_per_kg: number | null;
  traveller_first_name: string | null;
  traveller_rating: number | null;
  traveller_verified: boolean | null;
  is_mine: boolean | null;
};

const field =
  "w-full h-12 bg-white border border-line rounded-xl px-4 font-body text-[15px] text-ink placeholder:text-slate/60 focus:outline-none focus:border-brass focus:ring-2 focus:ring-brass/25";
const labelCls = "block font-body text-[13px] font-semibold text-ink mb-1.5";
const STEPS = ["Route", "Parcel", "Recipient", "Review"] as const;

const BookingForm = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const pricing = usePricing();
  const { fmt } = useCurrency();
  void params;

  const [step, setStep] = useState(0);
  // EBAN runs one route for now, so it's fixed.
  const from: Place = { city: pricing.route.origin_city, country: pricing.route.origin_country };
  const to: Place = { city: pricing.route.destination_city, country: pricing.route.destination_country };
  const [mode, setMode] = useState<HandoverMode>("eban_checked");
  const [date, setDate] = useState("");
  const [itemType, setItemType] = useState("Gifts");
  const [description, setDescription] = useState("");
  const [weight, setWeight] = useState("");
  const [value, setValue] = useState("");
  const [flags, setFlags] = useState<string[]>([]);
  const [offer, setOffer] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [recipient, setRecipient] = useState({ name: "", phone: "", pickup: "" });
  const [trips, setTrips] = useState<Trip[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const [recipientSaved, setRecipientSaved] = useState(true);

  useEffect(() => {
    if (!user) return;
    supabase.rpc("browse_open_trips").then(({ data }) => setTrips((data as Trip[]) ?? []));
  }, [user]);

  const matching = useMemo(
    () =>
      trips.filter((t) => !t.is_mine && sameCity(t.origin_city, from.city) && Number(t.available_kg) > 0),
    [trips, from.city],
  );

  const kg = parseFloat(weight) || 0;
  const q = kg > 0 ? quote(kg, mode, pricing) : null;
  const maxKg = pricing.maxKg;

  const routeOk = true;
  const parcelOk = description.trim().length >= 3 && kg > 0 && kg <= maxKg && parseFloat(value) >= 0 && value !== "";
  const recipientOk = recipient.name.trim().length >= 2 && recipient.phone.replace(/\D/g, "").length >= 7;

  const go = (n: number) => {
    setError(null);
    if (n > 1 && !parcelOk) return setError(kg > maxKg ? `EBAN takes parcels up to ${maxKg} kg. Split it into two requests.` : "Describe the parcel and add its weight and value.");
    if (n > 2 && !recipientOk) return setError("Add the name and phone number of the person receiving it.");
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async () => {
    if (!user) return;
    setSaving(true);
    setError(null);
    const { data, error: e } = await supabase
      .from("delivery_requests")
      .insert({
        sender_id: user.id,
        origin_country: from.country,
        origin_city: from.city,
        destination_country: to.country,
        destination_city: to.city,
        item_type: itemType,
        item_description: description.trim(),
        weight_kg: kg,
        item_value: parseFloat(value) || 0,
        urgency_level: "standard",
        preferred_date: date || null,
        offered_price: pricing.allowPriceChanges && offer ? parseFloat(offer) : null,
        handover_mode: mode,
        special_handling_flags: flags,
        status: "submitted",
      } as any)
      .select("id")
      .single();
    if (e || !data) {
      setSaving(false);
      setError(errMsg(e, "We couldn't post your request. Please try again."));
      return;
    }
    const { error: he } = await (supabase as any).rpc("save_handover_details", {
      p_request_id: data.id,
      p_recipient_name: recipient.name,
      p_recipient_phone: recipient.phone,
      p_pickup_note: recipient.pickup,
    });
    if (he) console.warn("Recipient details not saved yet", he);
    setRecipientSaved(!he);
    setSaving(false);
    setDoneId(data.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!authLoading && !user) return null;

  if (doneId) {
    return (
      <section className="container mx-auto px-4 sm:px-6 py-12 max-w-2xl">
        <div className="bg-card rounded-2xl border border-line p-8 md:p-10 text-center">
          <div className="w-16 h-16 rounded-full bg-forest/10 flex items-center justify-center mx-auto mb-5">
            <CheckCircle2 className="w-8 h-8 text-forest" aria-hidden />
          </div>
          <h2 className="font-display text-3xl text-ink">Your request is on the board</h2>
          <p className="font-body text-slate mt-3 max-w-md mx-auto">
            Travelers flying {from.city} → {to.country} can take it now. You pay {q ? fmt(q.total) : ""} only once one accepts.
          </p>
          {!recipientSaved && (
            <p role="alert" className="mt-4 max-w-md mx-auto rounded-lg bg-kente/10 border border-kente/30 px-4 py-3 font-body text-sm text-kente">
              Your request is posted, but we couldn't save the recipient's details. Open your request and add them under "Who receives it".
            </p>
          )}
          <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
            <button onClick={() => navigate(`/sender/requests/${doneId}`)} className="h-12 px-6 rounded-xl bg-ink text-paper font-body font-semibold text-sm hover:bg-ink-2">
              View my request
            </button>
            {matching.length > 0 && (
              <Link
                to="/sender/trips"
                className="h-12 px-6 rounded-xl border border-line inline-flex items-center justify-center font-body font-semibold text-sm text-ink hover:bg-paper-2"
              >
                Book one of the {matching.length} trip{matching.length === 1 ? "" : "s"} now
              </Link>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="container mx-auto px-4 sm:px-6 py-8 md:py-12 max-w-2xl">
      <h1 className="font-display text-[36px] md:text-[44px] leading-tight text-ink">Send a parcel</h1>
      <p className="font-body text-slate mt-2 mb-6">One price, held by EBAN until it arrives.</p>

      <ol className="flex items-center gap-2 mb-6" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1" aria-current={i === step ? "step" : undefined}>
            <div className={`h-1.5 rounded-full ${i <= step ? "bg-brass" : "bg-line"}`} />
            <span className={`mt-1.5 block font-body text-[12px] ${i === step ? "text-ink font-semibold" : "text-slate"}`}>
              {i + 1}. {s}
            </span>
          </li>
        ))}
      </ol>

      <div className="bg-card rounded-2xl border border-line p-5 sm:p-7">
        {step === 0 && (
          <div className="space-y-5">
            <h2 className="font-display text-2xl text-ink">Where is it going?</h2>
            <div className="rounded-2xl bg-ink text-paper p-5 flex items-center justify-between gap-3">
              <div>
                <p className="font-body text-[11px] font-bold tracking-[0.14em] text-brass">FROM</p>
                <p className="font-display text-2xl">{from.city}</p>
                <p className="font-body text-[12px] text-paper/60">{from.country}</p>
              </div>
              <Plane className="w-7 h-7 text-brass shrink-0" aria-hidden />
              <div className="text-right">
                <p className="font-body text-[11px] font-bold tracking-[0.14em] text-brass">TO</p>
                <p className="font-display text-2xl">{to.country}</p>
                <p className="font-body text-[12px] text-paper/60">Arrives at SSR Airport</p>
              </div>
            </div>
            <p className="font-body text-[13px] text-slate -mt-2">EBAN only flies this route for now.</p>
            <div>
              <label htmlFor="bf-date" className={labelCls}>Needed by <span className="font-normal text-slate">(optional)</span></label>
              <input id="bf-date" type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} className={field} />
            </div>

            {routeOk && (
              <div className="rounded-xl border border-line bg-paper p-4" aria-live="polite">
                {matching.length > 0 ? (
                  <>
                    <p className="font-body text-sm font-semibold text-ink">
                      {matching.length} traveler{matching.length === 1 ? " is" : "s are"} flying {from.city} → {to.country}
                    </p>
                    <ul className="mt-3 space-y-2">
                      {matching.slice(0, 3).map((t) => (
                        <li key={t.id} className="flex items-center justify-between gap-3 rounded-lg bg-white border border-line px-3 py-2.5">
                          <span className="flex items-center gap-2 min-w-0 font-body text-sm text-ink">
                            <Plane className="w-4 h-4 text-brass-deep shrink-0" aria-hidden />
                            <span className="truncate">
                              {t.traveller_first_name ?? "Traveler"} · {formatDate(t.departure_date)} · {Number(t.available_kg)} kg free
                            </span>
                            {t.traveller_verified && <ShieldCheck className="w-4 h-4 text-forest shrink-0" aria-label="ID checked" />}
                            {Number(t.traveller_rating) > 0 && (
                              <span className="hidden sm:inline-flex items-center gap-0.5 text-[12px] text-slate">
                                <Star className="w-3 h-3 fill-brass text-brass" aria-hidden />{Number(t.traveller_rating).toFixed(1)}
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 flex flex-col sm:flex-row gap-2">
                      <Link
                        to="/sender/trips"
                        className="h-11 px-4 rounded-xl bg-ink text-paper inline-flex items-center justify-center gap-2 font-body text-sm font-semibold hover:bg-ink-2"
                      >
                        Book one of these <ArrowRight className="w-4 h-4" aria-hidden />
                      </Link>
                      <span className="self-center font-body text-[13px] text-slate">or keep going to post it for anyone on this route.</span>
                    </div>
                  </>
                ) : (
                  <p className="font-body text-sm text-slate">
                    No trips posted yet. Post your parcel and the first traveler can take it.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <h2 className="font-display text-2xl text-ink">What are you sending?</h2>
            <div>
              <label htmlFor="bf-type" className={labelCls}>Type</label>
              <select id="bf-type" value={itemType} onChange={(e) => setItemType(e.target.value)} className={field}>
                {ITEM_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="bf-desc" className={labelCls}>What's inside</label>
              <textarea
                id="bf-desc"
                rows={3}
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Two dresses and a pair of shoes, packed in a small box"
                className={`${field} h-auto py-3 resize-none`}
              />
              <p className="font-body text-[12px] text-slate mt-1">Be specific. Travelers decline parcels they can't check. <Link to="/?view=site#safety" className="underline">What's allowed</Link></p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="bf-kg" className={labelCls}>Weight (kg)</label>
                <input id="bf-kg" type="number" inputMode="decimal" step="0.1" min="0.1" max={maxKg} value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="e.g. 2" className={field} />
              </div>
              <div>
                <label htmlFor="bf-val" className={labelCls}>Value (USD)</label>
                <input id="bf-val" type="number" inputMode="decimal" step="1" min="0" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 80" className={field} />
              </div>
            </div>

            <fieldset>
              <legend className={labelCls}>How should it travel?</legend>
              <div className="grid gap-3">
                {([
                  ["eban_checked", "EBAN-checked", "Drop it at EBAN. We check it, seal it and hand it to the traveler.", PackageCheck],
                  ["direct", "Direct handover", "You meet the traveler yourself.", Users],
                ] as const).map(([key, title, line, Icon]) => {
                  const on = mode === key;
                  const h = quote(kg || 1, key, pricing).handling;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setMode(key)}
                      className={`relative text-left rounded-2xl p-4 border-2 flex gap-3 items-start ${on ? (key === "eban_checked" ? "bg-ink text-paper border-brass" : "bg-white border-ink") : "bg-white border-line text-ink"}`}
                    >
                      {key === "eban_checked" && <span className="absolute -top-2.5 right-4 bg-brass text-ink font-body text-[11px] font-bold px-2.5 py-0.5 rounded-full">SAFEST</span>}
                      <Icon className={`w-6 h-6 shrink-0 mt-0.5 ${on && key === "eban_checked" ? "text-brass" : "text-brass-deep"}`} aria-hidden />
                      <span className="min-w-0">
                        <span className="block font-body font-bold text-[15px]">{title}</span>
                        <span className={`block font-body text-[13px] mt-0.5 ${on && key === "eban_checked" ? "text-paper/70" : "text-slate"}`}>{line}</span>
                        {key === "eban_checked" && <span className={`block font-body text-[12px] mt-1 ${on ? "text-brass" : "text-brass-deep"}`}>+ {fmt(h)} handling</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {q && (
              <div className="rounded-2xl bg-brass/15 border-2 border-brass p-4" aria-live="polite">
              <div className="flex items-center justify-between gap-3 mb-2">
                <p className="font-body text-[12px] font-bold tracking-[0.12em] text-brass-deep">YOU PAY</p>
                <CurrencySwitch />
              </div>
              <div className="flex items-end justify-between gap-3">
                <p className="min-w-0 font-body text-[12px] text-slate">
                  Traveler {fmt(q.traveler)} · EBAN fee {fmt(q.fee)}{q.handling ? ` · Handling ${fmt(q.handling)}` : ""}
                </p>
                <p className="font-display text-4xl text-ink leading-none shrink-0">{fmt(q.total)}</p>
              </div>
              <UsdNote usd={q.total} className="text-slate mt-2 text-right" />
              </div>
            )}

            <button type="button" onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen} className="flex items-center gap-1.5 font-body text-sm font-semibold text-brass-deep">
              <ChevronDown className={`w-4 h-4 transition-transform ${moreOpen ? "rotate-180" : ""}`} aria-hidden /> More details (optional)
            </button>
            {moreOpen && (
              <div className="space-y-4 rounded-xl bg-paper p-4 border border-line">
                <fieldset>
                  <legend className={labelCls}>Handle with care</legend>
                  <div className="flex flex-wrap gap-2">
                    {FLAGS.map((f) => {
                      const on = flags.includes(f.key);
                      return (
                        <button
                          key={f.key}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setFlags((x) => (on ? x.filter((y) => y !== f.key) : [...x, f.key]))}
                          className={`h-10 px-4 rounded-full border font-body text-sm ${on ? "bg-ink text-paper border-ink" : "bg-white border-line text-ink"}`}
                        >
                          {on && <Check className="inline w-3.5 h-3.5 mr-1" aria-hidden />}{f.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                {pricing.allowPriceChanges && <div>
                  <label htmlFor="bf-offer" className={labelCls}>Your offer to the traveler (USD)</label>
                  <input id="bf-offer" type="number" inputMode="decimal" min="0" step="0.5" value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="Leave empty to accept the traveler's price" className={field} />
                  <p className="font-body text-[12px] text-slate mt-1">Only if you want to suggest a price.</p>
                </div>}
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <h2 className="font-display text-2xl text-ink">Who receives it?</h2>
            <p className="font-body text-sm text-slate -mt-3">Shown to the traveler only after you pay.</p>
            <div>
              <label htmlFor="bf-rname" className={labelCls}>Recipient's full name</label>
              <input id="bf-rname" autoComplete="off" maxLength={80} value={recipient.name} onChange={(e) => setRecipient({ ...recipient, name: e.target.value })} placeholder="e.g. Ama Mensah" className={field} />
            </div>
            <div>
              <label htmlFor="bf-rphone" className={labelCls}>Recipient's phone (with country code)</label>
              <input id="bf-rphone" type="tel" inputMode="tel" maxLength={30} value={recipient.phone} onChange={(e) => setRecipient({ ...recipient, phone: e.target.value })} placeholder="e.g. +233 20 000 0000" className={field} />
            </div>
            <div>
              <label htmlFor="bf-pickup" className={labelCls}>{mode === "eban_checked" ? "Anything EBAN should know" : "Where you'll hand it to the traveler"} <span className="font-normal text-slate">(optional)</span></label>
              <input id="bf-pickup" maxLength={300} value={recipient.pickup} onChange={(e) => setRecipient({ ...recipient, pickup: e.target.value })} placeholder={`e.g. East Legon, ${from.city || "Accra"}, or at the airport`} className={field} />
            </div>
            <p className="font-body text-[13px] text-slate">After you pay, you get a 4-digit code for the recipient.</p>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <h2 className="font-display text-2xl text-ink">Check and post</h2>
            <dl className="divide-y divide-line rounded-xl border border-line bg-white">
              {[
                ["Route", `${from.city}, ${from.country} → ${to.country}`, 0],
                ["How it travels", mode === "eban_checked" ? "EBAN-checked" : "Direct handover", 1],
                ["Needed by", date ? formatDate(date) : "Any date", 0],
                ["Parcel", `${itemType} · ${kg} kg · ${money(parseFloat(value) || 0)} value`, 1],
                ["What's inside", description.trim(), 1],
                ["Recipient", `${recipient.name.trim()} · ${recipient.phone.trim()}`, 2],
                ...(flags.length || (pricing.allowPriceChanges && offer)
                  ? [["Extras", [flags.map((f) => FLAGS.find((x) => x.key === f)?.label).join(", "), offer ? `your offer ${money(parseFloat(offer) || 0)}` : ""].filter(Boolean).join(" · "), 1]]
                  : []),
              ].map(([k, v, s]) => (
                <div key={k as string} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <dt className="font-body text-[12px] text-slate">{k}</dt>
                    <dd className="font-body text-sm text-ink break-words">{v}</dd>
                  </div>
                  <button type="button" onClick={() => setStep(s as number)} aria-label={`Edit ${String(k).toLowerCase()}`} className="min-h-11 -my-2 -mr-2 px-2 font-body text-[13px] font-semibold text-brass-deep shrink-0">Edit</button>
                </div>
              ))}
            </dl>

            {q && (
              <div className="rounded-2xl bg-ink text-paper p-5">
                <p className="font-body text-[12px] font-bold tracking-[0.14em] text-brass">YOU PAY</p>
                <p className="font-display text-5xl mt-1 text-brass">{fmt(q.total)}</p>
                <UsdNote usd={q.total} className="text-paper/70 mt-1" />
                <p className="font-body text-[13px] text-paper/70 mt-2">
                  Traveler {fmt(q.traveler)} · EBAN fee {fmt(q.fee)}{q.handling ? ` · Handling ${fmt(q.handling)}` : ""}
                </p>
              </div>
            )}

            <VerificationNudge compact why="now, so you can pay as soon as a traveler accepts" />
          </div>
        )}

        {error && <p role="alert" className="mt-5 rounded-lg bg-kente/10 border border-kente/30 px-4 py-3 font-body text-sm text-kente">{error}</p>}

        <div className="mt-7 flex items-center justify-between gap-3">
          {step > 0 ? (
            <button type="button" onClick={() => go(step - 1)} className="h-12 px-5 rounded-xl border border-line font-body text-sm font-semibold text-ink inline-flex items-center gap-2 hover:bg-paper-2">
              <ArrowLeft className="w-4 h-4" aria-hidden /> Back
            </button>
          ) : <span />}
          {step < 3 ? (
            <button type="button" onClick={() => go(step + 1)} className="h-12 px-6 rounded-xl bg-brass font-body text-sm font-semibold text-ink inline-flex items-center gap-2 hover:bg-[#CB9A22]">
              Continue <ArrowRight className="w-4 h-4" aria-hidden />
            </button>
          ) : (
            <button type="button" onClick={submit} disabled={saving} className="h-12 px-6 rounded-xl bg-brass font-body text-sm font-semibold text-ink inline-flex items-center gap-2 hover:bg-[#CB9A22] disabled:opacity-60">
              {saving ? "Posting…" : "Post my request"}
            </button>
          )}
        </div>
      </div>
      <p className="font-body text-[12px] text-slate mt-4 text-center">
        You're responsible for what you send and for following customs rules. <Link to="/terms" className="underline">Terms</Link>
      </p>
    </section>
  );
};

export default BookingForm;
