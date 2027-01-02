// The parcel page for EBAN-checked parcels, built from the mockups (screens 10a–10j):
// one screen that changes with each stage, the parcel card on top, "Your steps" underneath.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, CalendarPlus, MessageCircle, Check, Copy, Lock, MapPin, Plane, Share2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { EvidencePicker } from "@/components/EvidencePicker";
import { RateCounterparty } from "@/components/RateCounterparty";
import { ReportIssueButton } from "@/components/ReportIssueButton";
import { EbanAgentBar, MeetHere, useHandoverPeople } from "@/components/EbanContact";
import { mapsHref } from "@/lib/maps";
import { RupeesOnly } from "@/components/CurrencySwitch";
import { SenderItemPhotos } from "@/components/ItemPhotos";
import { DesktopBar, JourneyColumns, journeyMain } from "@/components/JourneyLayout";
import { supabase } from "@/integrations/supabase/client";
import { errMsg } from "@/lib/marketplace";
import { useHandover } from "@/components/HandoverCard";
import { pointsOf, type ParcelCheck } from "@/components/ParcelCheck";
import { usePaymentMethods, detailParts, paymentReference } from "@/lib/paymentConfig";
import { formatMoney, refundText, useCurrency } from "@/lib/currency";
import { loadEvidence } from "@/lib/evidence";
import { IN_FLIGHT } from "@/lib/marketplace";
import { EbanWordmark } from "@/components/Brand";

type Req = {
  id: string; item_type: string; weight_kg: number; status: string; origin_city: string; destination_city: string;
  preferred_date: string | null; created_at: string;
};
type Props = {
  request: Req;
  traveler: { first_name: string; last_initial?: string | null; verified: boolean | null; my_rating: number | null } | null;
  tripDate: string | null;
  payment: { status: string; amount: number; refund_amount?: number | null; refund_reason?: string | null; mur_rate?: number | null } | null;
  rejection: { reason: string } | null;
  check: ParcelCheck | null;
  total: number | null; price: number | null; handling: number; fee: number;
  canPay: boolean; payBy: string | null;
  onReported: () => void; onCancel: () => void; onCancelNow?: () => void; onChat: () => void; reload: () => void;
};

const smallCaps = "font-body text-[12px] font-extrabold tracking-[0.12em] uppercase text-slate";
const card = "rounded-2xl border border-line bg-white shadow-[0_1px_0_#E4DCCB,0_12px_28px_-18px_rgba(12,17,25,.35)]";
const Kente = () => <div aria-hidden className="h-1.5" style={{ background: "repeating-linear-gradient(90deg,#A33327 0 18px,#D9A62A 18px 30px,#1F5B40 30px 44px,#0C1119 44px 50px)" }} />;
const cancelBack = (traveler: number | null, total: number) => Math.min((traveler ?? 0) + 5, total);
const digits4 = (v: string) => (/^\d{8,}$/.test(v) ? v.replace(/(\d{4})(?=\d)/g, "$1 ") : v);
const code3 = (city: string) => ({ Accra: "ACC", "Port Louis": "MRU" } as Record<string, string>)[city] ?? city.slice(0, 3).toUpperCase();
const day = (iso?: string | null) => (iso ? new Date(iso.length === 10 ? iso + "T00:00:00" : iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : null);
const at = (iso: string, tz: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz });

/** Downloads a one-event calendar file the phone can add to its calendar. */
const addToCalendar = (title: string, startIso: string, place: string) => {
  const s = new Date(startIso);
  const e = new Date(s.getTime() + 60 * 60 * 1000);
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//EBAN//EN", "BEGIN:VEVENT", `UID:${f(s)}@ebancompany.com`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(s)}`, `DTEND:${f(e)}`, `SUMMARY:${title}`, `LOCATION:${place.replace(/,/g, "\\,")}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url; a.download = "eban.ics"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const copy = async (v: string, what: string) => {
  try { await navigator.clipboard.writeText(v); toast({ title: `${what} copied` }); } catch { toast({ title: "Couldn't copy", variant: "destructive" }); }
};

const CodeBoxes = ({ code, light = false }: { code: string; light?: boolean }) => (
  <div className="grid grid-cols-4 gap-2" aria-label={`Code ${code.split("").join(" ")}`}>
    {code.split("").map((d, i) => (
      <span key={i} className={`flex h-16 items-center justify-center rounded-xl font-display text-[34px] ${light ? "bg-paper-2 text-ink" : "bg-white text-ink"}`}>{d}</span>
    ))}
  </div>
);

const GreenNote = ({ title, sub }: { title: string; sub: string }) => (
  <div className="flex items-center gap-4 rounded-2xl bg-[#E5F0E8] p-4">
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-forest text-paper"><Check className="h-5 w-5" aria-hidden /></span>
    <div><p className="font-body text-[16px] font-bold text-ink">{title}</p><p className="font-body text-[14px] text-slate">{sub}</p></div>
  </div>
);

const BookedCard = ({ label, when, place, calTitle, startIso, mapsUrl, directions, children }: { label: string; when: string; place: string; calTitle: string; startIso: string; mapsUrl?: string | null; directions?: string | null; children?: React.ReactNode }) => (
  <section className="rounded-3xl bg-ink p-5 text-paper">
    <p className="font-body text-[12px] font-bold tracking-[0.12em] text-brass">{label}</p>
    <p className="mt-1 font-display text-[28px] leading-tight">{when}</p>
    <p className="mt-1 flex items-start gap-1.5 font-body text-[14px] text-paper/80"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brass" aria-hidden />{place}</p>
    {directions && <p className="mt-1 pl-[22px] font-body text-[13px] text-paper/70">{directions}</p>}
    <div className="mt-4 grid grid-cols-2 gap-2">
      <a href={mapsHref(place, mapsUrl)} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center rounded-xl bg-brass font-body text-[14px] font-bold text-ink">Open in Maps</a>
      <button type="button" onClick={() => addToCalendar(calTitle, startIso, place)} className="flex h-12 items-center justify-center gap-1.5 rounded-xl bg-white/10 font-body text-[14px] font-bold text-paper"><CalendarPlus className="h-4 w-4" aria-hidden /> Add to calendar</button>
    </div>
    {children}
  </section>
);

const CheckPhotos = ({ requestId, check }: { requestId: string; check: ParcelCheck | null }) => {
  const [photos, setPhotos] = useState<string[]>([]);
  const [big, setBig] = useState<string | null>(null);
  useEffect(() => {
    loadEvidence(requestId).then((rows) => setPhotos(rows.filter((r) => String(r.kind).startsWith("check_") && r.url).map((r) => r.url as string)));
  }, [requestId]);
  return (
    <section className={`${card} p-4`}>
      <div className="flex items-center justify-between">
        <p className="font-body text-[16px] font-bold text-ink">The check</p>
        <span className="rounded-full bg-forest/10 px-2.5 py-0.5 font-body text-[12px] font-bold text-forest">{check?.seal_intact ? "Seal intact" : "Passed"}</span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {(photos.length ? photos : [null, null, null]).slice(0, 3).map((u, i) =>
          u ? <button key={i} type="button" onClick={() => setBig(u)} className="aspect-square overflow-hidden rounded-xl bg-paper-2"><img src={u} alt={`EBAN check photo ${i + 1}`} className="h-full w-full object-cover" /></button>
            : <span key={i} className="aspect-square rounded-xl bg-paper-2" aria-hidden />)}
      </div>
      <p className="mt-1.5 font-body text-[12px] text-slate">EBAN's photos{photos.length ? " · tap to see them big" : ""}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-paper-2 p-3"><p className={smallCaps}>Weight</p><p className="font-body text-[16px] font-bold text-ink">{check?.weight_kg ?? "–"} kg</p></div>
        <div className="rounded-xl bg-paper-2 p-3"><p className={smallCaps}>Seal</p><p className="font-body text-[16px] font-bold text-ink">{check?.seal_number ?? "–"}</p></div>
      </div>
      {big && (
        <button type="button" onClick={() => setBig(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" aria-label="Close photo">
          <img src={big} alt="EBAN check photo" className="max-h-full max-w-full rounded-xl" />
        </button>
      )}
    </section>
  );
};

const STEP_DEFS = [
  ["Book a traveler", ""], ["Pay for your parcel", "EBAN holds the money"], ["Drop off at EBAN", "EBAN sets the time"],
  ["EBAN checked it", "Photos, weight, seal"], ["In flight", "Sealed, with your traveler"], ["Pick up from EBAN", "Bring the 4-digit code"],
] as const;

const YourSteps = ({ current, bookSub }: { current: number; bookSub: string }) => (
  <section className="mt-8">
    <p className={smallCaps}>Your steps</p>
    <ol className="mt-3">
      {STEP_DEFS.map(([t, sub], i) => {
        const done = i < current, here = i === current;
        return (
          <li key={t} className="relative flex gap-3 pb-5 last:pb-0" aria-current={here ? "step" : undefined}>
            {i < STEP_DEFS.length - 1 && <span className={`absolute left-[15px] top-8 h-[calc(100%-28px)] w-0.5 ${done ? "bg-forest" : "bg-line"}`} aria-hidden />}
            <span className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-body text-[13px] font-bold ${done ? "bg-forest text-paper" : here ? "bg-brass text-ink ring-4 ring-brass/25" : "bg-paper-2 text-slate"}`}>
              {done ? <Check className="h-4 w-4" aria-hidden /> : here ? i + 1 : <Lock className="h-3.5 w-3.5" aria-hidden />}
            </span>
            <span className={done || here ? "" : "opacity-60"}>
              <span className="flex flex-wrap items-center gap-2 font-body text-[16px] font-bold text-ink">{t}{here && <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold tracking-[0.08em] text-brass">YOU'RE HERE</span>}</span>
              <span className="font-body text-[13px] text-slate">{i === 0 ? bookSub : sub}</span>
            </span>
          </li>
        );
      })}
    </ol>
  </section>
);

export const CheckedParcel = (p: Props) => {
  const PAYMENT_METHODS = usePaymentMethods();
  const { request: r, traveler: t, check, payment } = p;
  const { rates, usd } = useCurrency();
  const people = useHandoverPeople(r.id);
  const { h } = useHandover(r.id);
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const [cancelPaid, setCancelPaid] = useState(false);
  const [agreed, setAgreed] = useState(!!(p.request as { refund_terms_accepted_at?: string | null }).refund_terms_accepted_at);
  const [agreeing, setAgreeing] = useState(false);
  const agree = async (on: boolean) => {
    if (!on) return setAgreed(false);
    setAgreeing(true);
    const { error } = await (supabase as any).rpc("accept_refund_terms", { p_request: p.request.id });
    setAgreeing(false);
    if (error) return toast({ title: "Couldn't save", description: errMsg(error), variant: "destructive" });
    setAgreed(true);
  };
  const pts = pointsOf(check);
  const tName = t?.first_name ?? "Your traveler";
  const tFull = t ? `${t.first_name}${t.last_initial ? ` ${t.last_initial}.` : ""}` : "Your traveler";
  const initials = t ? `${t.first_name[0]}${t.last_initial ?? ""}`.toUpperCase() : "EB";
  const s = r.status;
  const cs = check?.status ?? null;
  const refusedByEban = cs === "refused" && check?.refused_reason !== "Cancelled by the sender";
  const ref = paymentReference(r.id);
  const bank = PAYMENT_METHODS.filter((m) => m.details.length > 0);
  const code = h?.delivery_code ?? null;
  const reported = payment?.status === "pending";

  // Which of the 6 steps the sender is on.
  const current =
    ["submitted", "matched"].includes(s) ? 0
    : s === "accepted_by_traveller" ? 1
    : ["paid", "dropped_off"].includes(s) && cs !== "checked" ? 2
    : cs === "checked" && !["handed_to_traveller", "in_transit"].includes(s) ? 3
    : ["handed_to_traveller", "in_transit"].includes(s) ? 4
    : s === "delivered" ? 5 : 6;

  // 10a · Kwame accepted (before the pay screen)
  if (s === "accepted_by_traveller" && !payment && !paying) {
    return (
      <>
      <DesktopBar sub="Sender" back="/sender/requests" backLabel="My parcels" right={<button type="button" onClick={p.onChat} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-4 font-body text-[14px] font-bold text-ink"><MessageCircle className="h-4 w-4" aria-hidden /> Chat with EBAN</button>} />
      <main className="mx-auto max-w-md pb-10 text-center lg:pt-12">
        <div className="lg:hidden"><Kente /></div>
        <div className="flex items-center justify-between px-5 py-3.5 lg:hidden">
          <Link to="/sender/requests" aria-label="My parcels"><EbanWordmark className="h-9" /></Link>
          <button type="button" onClick={p.onChat} aria-label="Chat with EBAN" className="flex h-11 w-11 items-center justify-center text-ink"><MessageCircle className="h-6 w-6" /></button>
        </div>
        <div className="px-5">
        <div className="relative mx-auto mt-4 flex h-28 w-28 items-center justify-center rounded-full bg-brass font-body text-[38px] font-bold text-ink">
          {initials}
          <span className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full border-4 border-paper bg-forest text-paper"><Check className="h-4 w-4" aria-hidden /></span>
        </div>
        <h1 className="mt-5 font-display text-[34px] leading-tight text-ink">{tName} accepted!</h1>
        <p className="mt-1 font-body text-[15px] text-slate">{tName} will carry your {r.item_type}{p.tripDate ? ` on ${day(p.tripDate)}` : ""}. Pay to lock in the space.</p>
        <div className="mt-6 rounded-2xl border border-line bg-white p-4 text-left">
          <div className="flex items-start justify-between">
            <div><p className="font-body text-[16px] font-bold text-ink">{r.item_type} · {r.weight_kg} kg</p><p className="font-body text-[12px] text-slate">{code3(r.origin_city)} → {code3(r.destination_city)} · EBAN-checked</p></div>
            <span className="font-display text-[30px] leading-none text-ink">{usd(p.total)}</span>
          </div>
          {p.payBy && <p className="mt-3 flex justify-between border-t border-line pt-3 font-body text-[14px]"><span className="text-slate">Pay by</span><b className="text-red-700">{p.payBy}</b></p>}
        </div>
        <button type="button" onClick={() => { setPaying(true); window.scrollTo(0, 0); }} className="mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-bold text-ink">Pay <ArrowRight className="h-4 w-4" aria-hidden /></button>
        <p className="mt-2 font-body text-[13px] text-slate">If you don't pay in time, the booking is released.</p>
        <button type="button" onClick={p.onCancel} className="mt-6 min-h-11 font-body text-[14px] font-bold text-slate underline">Cancel this booking</button>
        </div>
      </main>
      </>
    );
  }

  let stage: React.ReactNode = null;

  if (s === "submitted") {
    stage = <div className={`${card} p-4`}><p className="font-body text-[16px] font-bold text-ink">Your request is on the board</p><p className="font-body text-[14px] text-slate">Travelers on this route can see it. We'll tell you when one accepts. Nothing is charged until then.</p><Link to="/sender/trips" className="mt-3 flex h-12 items-center justify-center rounded-xl bg-ink font-body text-[15px] font-bold text-paper">See who's flying</Link></div>;
  } else if (s === "matched") {
    stage = <div className={`${card} p-4`}><p className="flex items-center gap-2 font-body text-[16px] font-bold text-ink"><span className="h-2.5 w-2.5 rounded-full bg-brass ring-4 ring-brass/25" aria-hidden />Waiting for {tName} to accept</p><p className="mt-1 font-body text-[14px] text-slate">You pay once {tName} accepts. EBAN holds the money until it lands.</p></div>;
  } else if (s === "cancelled" && !refusedByEban) {
    stage = <div className={`${card} p-4`}><p className="font-body text-[16px] font-bold text-ink">This booking was cancelled</p><p className="font-body text-[14px] text-slate">{payment?.refund_amount != null ? `EBAN ${payment.status === "refunded" ? "sent back" : "sends back"} ${refundText(payment.refund_amount, payment.mur_rate, rates)} of the ${refundText(payment.amount, payment.mur_rate, rates)} you paid.${payment.refund_amount < payment.amount ? " EBAN keeps the rest." : ""}` : payment ? "EBAN sends your money back." : "Nothing was charged."} Post a new request if you still want to send it.</p><Link to="/sender/new-request" className="mt-3 flex h-12 items-center justify-center rounded-xl bg-brass font-body text-[15px] font-bold text-ink">Post a new request</Link></div>;
  } else if (s === "disputed" || cs === "seal_problem") {
    stage = <div className="rounded-2xl border-2 border-red-700/40 bg-red-50 p-4"><p className="font-body text-[16px] font-bold text-ink">EBAN is looking into your parcel</p><p className="font-body text-[14px] text-slate">EBAN keeps holding your payment while the team checks what happened. Your agent will message you.</p></div>;
  } else if (refusedByEban) {
    stage = <div className="rounded-2xl border-2 border-red-700/40 bg-white p-4"><p className="font-body text-[16px] font-bold text-ink">EBAN couldn't take it</p><p className="font-body text-[14px] text-ink">{check?.refused_reason}</p><p className="mt-1 font-body text-[14px] text-slate">{payment?.refund_amount != null ? `EBAN sends back ${refundText(payment.refund_amount, payment.mur_rate, rates)}, the traveler's part. EBAN keeps its part for the check, as in the refund policy you agreed to.` : "EBAN sends back the traveler's part of your payment."}</p></div>;
  } else if (s === "accepted_by_traveller") {
    // 10b · Pay, or payment sent and waiting
    stage = reported ? (
      <div className="rounded-2xl bg-brass/15 p-4"><p className="font-body text-[16px] font-bold text-ink">Thanks! EBAN is checking your payment</p><p className="font-body text-[14px] text-slate">Reference <b className="font-mono text-ink">{ref}</b> · {usd(payment?.amount)}. You'll get a notification when it's confirmed, usually within a few hours.</p></div>
    ) : !p.canPay ? (
      <div className={`${card} p-4`}><p className="font-body text-[16px] font-bold text-ink">Finish your ID check to pay</p><p className="font-body text-[14px] text-slate">It protects you and the traveler. It takes about 2 minutes.</p><Link to="/verify" className="mt-3 flex h-12 items-center justify-center rounded-xl bg-ink font-body text-[15px] font-bold text-paper">Verify my ID</Link></div>
    ) : (
      <section className="rounded-3xl bg-ink p-5 text-paper">
        {p.rejection && <p className="mb-3 rounded-xl bg-red-900/40 p-3 font-body text-[14px]">We couldn't confirm your last payment: {p.rejection.reason}</p>}
        <p className="font-body text-[12px] font-bold tracking-[0.12em] text-brass">PAY FOR YOUR PARCEL</p>
        <div className="mt-1 flex items-end justify-between">
          <div><p className="font-body text-[14px] text-paper/70">Send exactly</p><p className="font-display text-[44px] leading-none">{formatMoney(p.total, "MUR", rates)}</p></div>
          <p className="font-body text-[14px] text-paper/80">{usd(p.total)}</p>
        </div>
        <p className="mt-1 font-body text-[12px] text-paper/60">At EBAN's rate, Rs {rates.MUR} to $1</p>
        <RupeesOnly className="mt-3" />
        <p className="mt-3 border-t border-white/10 pt-3 font-body text-[14px] text-paper/80">One price, all in. EBAN holds it until your parcel arrives.</p>
        {bank.length === 0 ? (
          <p className="mt-4 font-body text-[14px] text-red-200">EBAN's bank details haven't been added yet. Message your EBAN agent before sending anything.</p>
        ) : (
          <>
            <p className="mt-4 font-body text-[12px] font-bold tracking-[0.12em] text-brass">HOW YOU'LL PAY</p>
            {bank.map((m) => (
              <div key={m.label} className="mt-2 rounded-2xl bg-white p-4 text-ink">
                <p className={smallCaps}>Bank</p><p className="font-body text-[16px] font-bold">{m.label.replace(/^Bank transfer \((.*)\)$/, "$1")}</p>
                {m.details.map((line) => {
                  const d = detailParts(line);
                  return (
                    <div key={line} className="mt-2 flex items-center justify-between border-t border-line pt-2">
                      <div><p className={smallCaps}>{d.label}</p><p className="font-body text-[16px] font-bold">{digits4(d.value)}</p></div>
                      <button type="button" onClick={() => copy(d.value, d.label || "Detail")} className="min-h-11 px-2 font-body text-[14px] font-bold text-brass-deep">Copy</button>
                    </div>
                  );
                })}
              </div>
            ))}
            <div className="mt-2 flex items-center justify-between rounded-2xl bg-white/10 p-4">
              <div><p className="font-body text-[11px] font-bold tracking-[0.1em] text-paper/70">REFERENCE: PUT IT IN THE PAYMENT NOTE</p><p className="font-mono text-[18px] font-bold">{ref}</p></div>
              <button type="button" onClick={() => copy(ref, "Reference")} aria-label="Copy reference" className="flex h-11 w-11 items-center justify-center rounded-xl text-brass"><Copy className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 rounded-2xl bg-white/10 p-4" id="refund-policy">
              <p className="font-body text-[12px] font-bold tracking-[0.12em] text-brass">IF PLANS CHANGE: REFUNDS</p>
              <ul className="mt-2 space-y-2 font-body text-[14px] text-paper/85">
                <li><b className="text-paper">You cancel before drop-off:</b> you get the traveler's part plus $5 back{p.price != null && p.total != null ? ` (${usd(cancelBack(p.price, p.total))})` : ""}. EBAN keeps the rest.</li>
                <li><b className="text-paper">EBAN refuses it at drop-off</b> (not what you described or showed in your photos, not allowed, or too heavy): you get the traveler's part back{p.price != null ? ` (${usd(p.price)})` : ""}. EBAN keeps its part for the check.</li>
                <li><b className="text-paper">The traveler or EBAN cancels, or it's lost or damaged with us:</b> everything back.</li>
              </ul>
              <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 font-body text-[14px] font-bold text-paper">
                <input type="checkbox" checked={agreed} disabled={agreeing} onChange={(e) => agree(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#D9A62A]" />
                <span>I agree to EBAN's refund policy. <Link to="/terms#refunds" className="font-normal text-brass underline">Full terms</Link></span>
              </label>
            </div>
            <button type="button" disabled={!agreed} onClick={() => setReceipt(true)} className="mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-bold text-ink disabled:opacity-50">Add receipt <ArrowRight className="h-4 w-4" aria-hidden /></button>
            {!agreed && <p className="mt-2 text-center font-body text-[13px] text-paper/60">Tick the box above to continue.</p>}
            {p.payBy && <p className="mt-2 text-center font-body text-[13px] text-paper/60">Pay by {p.payBy}, or the booking is released.</p>}
          </>
        )}
      </section>
    );
  } else if (current === 2) {
    // 10d · EBAN is setting the drop-off time · 10e · drop-off booked
    const dropper = people?.dropoff_by === "other" ? `${people.dropoff_name} · bring their ID` : "You · bring your ID";
    stage = check?.dropoff_at ? (
      <>
        <BookedCard label="DROP-OFF BOOKED" when={at(check.dropoff_at, "Africa/Accra")} place={`${pts.dropoff.name}${pts.dropoff.address ? `, ${pts.dropoff.address}` : ""}`} calTitle="Drop off parcel at EBAN" startIso={check.dropoff_at} mapsUrl={pts.dropoff.maps_url} directions={pts.dropoff.directions}>
          {check.dropoff_code && (
            <div className="mt-4 border-t border-white/10 pt-4">
              <p className="font-body text-[12px] font-bold tracking-[0.12em] text-brass">DROP-OFF CODE · SHOW IT AT EBAN</p>
              <p className="mt-1 font-display text-[44px] leading-none tracking-[0.18em]">{check.dropoff_code}</p>
            </div>
          )}
          {check.status === "awaiting_dropoff" && <MeetHere requestId={r.id} check={check} stage="dropoff" />}
        </BookedCard>
        <div className={`${card} p-4`}>
          <p className={smallCaps}>Dropping it off</p>
          <p className="font-body text-[16px] font-bold text-ink">{dropper}</p>
          {people?.dropoff_by === "other" && (
            <a className="mt-3 flex h-12 items-center justify-center rounded-xl bg-forest font-body text-[15px] font-bold text-paper" target="_blank" rel="noreferrer"
              href={`https://wa.me/${(people.dropoff_phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(`Hi ${people.dropoff_name}, please drop my parcel at EBAN: ${pts.dropoff.name}${pts.dropoff.address ? `, ${pts.dropoff.address}` : ""}, ${at(check.dropoff_at, "Africa/Accra")}.${check.dropoff_code ? ` Drop-off code: ${check.dropoff_code}.` : ""} Bring your ID and leave the parcel open so EBAN can check it.`)}`}>
              Send to {people.dropoff_name?.split(" ")[0]} on WhatsApp
            </a>
          )}
        </div>
        <section>
          <p className={smallCaps}>What happens at the handover</p>
          <ol className="mt-2">
            {[["Bring it open", "Don't seal the box. EBAN checks what's inside."], ["We weigh it and take photos", "You'll see them in the app."], ["We seal it", `It goes to ${tName} with an EBAN seal number.`]].map(([a, b], i) => (
              <li key={a} className="flex gap-3 border-b border-line py-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink font-body text-[12px] font-bold text-brass">{i + 1}</span><span><b className="block font-body text-[16px] text-ink">{a}</b><span className="font-body text-[14px] text-slate">{b}</span></span></li>
            ))}
          </ol>
        </section>
        <p className="rounded-2xl bg-red-50 p-4 font-body text-[14px] text-red-800">Can't make it? Message EBAN before the time so we can move it.</p>
        <EbanAgentBar requestId={r.id} stage={check?.status} onChat={p.onChat} />
      </>
    ) : (
      <>
        <GreenNote title="Payment confirmed" sub={`EBAN holds your ${usd(payment?.amount ?? p.total)} until the parcel lands.`} />
        <div className="rounded-2xl border-2 border-brass bg-white p-4 shadow-[0_0_0_4px_rgba(217,166,42,.18)]">
          <p className="font-body text-[12px] font-bold tracking-[0.12em] text-brass-deep">NEXT: DROP IT AT EBAN</p>
          <p className="mt-1 font-body text-[18px] font-bold text-ink">EBAN is setting your drop-off time</p>
          <p className="font-body text-[14px] text-slate">You'll get a notification with the day, time and place, usually today.</p>
          <button type="button" onClick={p.onChat} className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 font-body text-[13px] font-bold text-paper"><MessageCircle className="h-4 w-4" aria-hidden /> Chat with your EBAN agent</button>
        </div>
        <EbanAgentBar requestId={r.id} stage={check?.status} onChat={p.onChat} />
      </>
    );
  } else if (current === 3 || current === 4) {
    // 10f · EBAN checked it · 10g · your parcel is flying
    const flying = current === 4;
    const msg = `Hi${people?.recipient_name ? ` ${people.recipient_name.split(" ")[0]}` : ""}, my parcel is flying to Mauritius with EBAN. Your collection code is ${code}. EBAN will tell us the pick-up time and place. Bring this code and your ID.`;
    stage = (
      <>
        {flying && code ? (
          <section className="rounded-3xl bg-brass p-5">
            <p className="font-body text-[12px] font-bold tracking-[0.12em] text-ink/80">YOUR PARCEL IS FLYING</p>
            <p className="mt-1 font-body text-[15px] text-ink">{people?.pickup_by === "me" ? "Bring" : "Your recipient brings"} this code to the EBAN pick-up point in Mauritius. EBAN will set the time and place.</p>
            <div className="mt-3"><CodeBoxes code={code} /></div>
            {people?.pickup_by !== "me" && (
              <button type="button" onClick={async () => { if (navigator.share) { try { await navigator.share({ text: msg }); } catch { /* closed */ } } else copy(msg, "Message"); }}
                className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink font-body text-[15px] font-bold text-paper"><Share2 className="h-4 w-4" aria-hidden /> Send the code to {people?.recipient_name?.split(" ")[0] ?? "the recipient"}</button>
            )}
          </section>
        ) : (
          <GreenNote title="EBAN checked it" sub={`Sealed${check?.status === "checked" ? `. ${tName} collects it from EBAN at the airport.` : ` and handed to ${tName}.`}`} />
        )}
        <CheckPhotos requestId={r.id} check={check} />
        {!flying && (
          <div className={`${card} flex items-center gap-3 p-4`}>
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brass text-ink"><Plane className="h-5 w-5" aria-hidden /></span>
            <div><p className="font-body text-[16px] font-bold text-ink">Flying{p.tripDate ? ` ${day(p.tripDate)}` : " soon"}</p><p className="font-body text-[13px] text-slate">The collection code shows here once {tName} has it.</p></div>
          </div>
        )}
      </>
    );
  } else if (s === "delivered") {
    // 10h · pick-up booked (someone else) · 10h-b · collecting yourself
    const placeText = check?.pickup_place ?? null;
    const when = check?.pickup_at ? at(check.pickup_at, "Indian/Mauritius") : null;
    const first = people?.recipient_name?.split(" ")[0] ?? "them";
    const msg = `Hi ${first}, your parcel is ready at EBAN in Mauritius. Pick it up ${when ?? "when EBAN tells us"}${placeText ? ` at ${placeText}` : ""}. Bring this code: ${code} and your ID.`;
    stage = (
      <>
        <GreenNote title="It's in Mauritius" sub={`${tName} handed it to EBAN. Seal intact.`} />
        {when && placeText ? (
          <BookedCard label="PICK-UP BOOKED" when={when} place={placeText} calTitle="Collect parcel from EBAN" startIso={check!.pickup_at!} mapsUrl={check?.pickup_maps_url ?? (placeText === pts.collection.place ? pts.collection.maps_url : null)} directions={check?.pickup_note ?? pts.collection.directions}>
            {check?.status === "at_arrivals" && <MeetHere requestId={r.id} check={check} stage="pickup" />}
          </BookedCard>
        ) : (
          <div className="rounded-2xl border-2 border-brass bg-white p-4 shadow-[0_0_0_4px_rgba(217,166,42,.18)]"><p className="font-body text-[18px] font-bold text-ink">EBAN is setting the pick-up time</p><p className="font-body text-[14px] text-slate">You'll get a notification with the day, time and place.</p></div>
        )}
        {code && (people?.pickup_by === "other" ? (
          <div className={`${card} p-4`}>
            <p className={smallCaps}>{people.recipient_name} is collecting it: send them the details</p>
            <p className="mt-2 rounded-xl bg-forest/10 p-3 font-body text-[14px] text-ink">{msg}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a href={`https://wa.me/${(people.recipient_phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer" className="flex min-h-12 items-center justify-center rounded-xl bg-brass px-2 text-center font-body text-[14px] font-bold text-ink">Send to {first} on WhatsApp</a>
              <button type="button" onClick={() => copy(msg, "Message")} className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border-2 border-ink font-body text-[14px] font-bold text-ink"><Copy className="h-4 w-4" aria-hidden /> Copy</button>
            </div>
          </div>
        ) : (
          <div className={`${card} p-4`}>
            <p className={smallCaps}>You're collecting it yourself</p>
            <div className="mt-3"><CodeBoxes code={code} light /></div>
            <p className="mt-3 font-body text-[14px] text-ink">Bring this code and your ID. The EBAN agent checks both, then hands it over.</p>
          </div>
        ))}
      </>
    );
  } else if (s === "completed") {
    // 10i/10j · collected, all done, review
    stage = (
      <>
        <section className="rounded-3xl bg-brass p-6 text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-ink text-brass"><Check className="h-8 w-8" aria-hidden /></span>
          <p className="mt-3 font-display text-[30px] text-ink">Collected!</p>
          <p className="font-body text-[15px] text-ink">{people?.pickup_by === "other" ? people.recipient_name : "You"} picked it up from EBAN{check?.collected_at ? `, ${at(check.collected_at, "Indian/Mauritius")}` : ""}.</p>
          <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-body text-[12px] font-bold text-ink"><Check className="h-3 w-3" aria-hidden /> SEAL INTACT AT PICK-UP</span>
        </section>
        <RateCounterparty requestId={r.id} existingRating={t?.my_rating ?? null} who={tName} onDone={p.reload} />
        <Link to="/sender/new-request" className="flex h-14 items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-bold text-ink">Send another parcel <ArrowRight className="h-4 w-4" aria-hidden /></Link>
      </>
    );
  }

  const stepsEl = s !== "cancelled" && !refusedByEban ? <YourSteps current={current} bookSub={t ? `${tFull}${p.tripDate ? ` · ${day(p.tripDate)}` : ""}` : "Pick a trip"} /> : null;
  return (
    <>
    <DesktopBar sub="Sender" back="/sender/requests" backLabel="My parcels" />
    <main className={journeyMain}>
      <div className="lg:hidden"><Kente /></div>
      <div className="flex items-center justify-between px-5 pb-1.5 pt-3 lg:hidden">
        <Link to="/sender/requests" aria-label="Back to my parcels" className="-ml-2 flex h-11 w-11 items-center justify-center text-ink"><ArrowLeft className="h-6 w-6" /></Link>
        {current < 6 && <span className="rounded-full bg-[#F5EFE3] px-2.5 py-1 font-body text-[12px] font-bold text-ink">Step {Math.min(current + 1, 6)} of 6</span>}
      </div>
      <JourneyColumns
        step={current < 6 ? `Step ${Math.min(current + 1, 6)} of 6` : undefined}
        summary={
      <section className={`${card} p-4`}>
        <div className="flex items-start justify-between">
          <div><p className={smallCaps}>{r.item_type} · {r.weight_kg} kg</p><p className="font-body text-[22px] font-bold text-ink">{code3(r.origin_city)} <span className="text-brass">→</span> {code3(r.destination_city)}</p></div>
          <div className="text-right"><p className={smallCaps}>Total</p><p className="font-display text-[28px] leading-none text-ink">{usd(p.total)}</p></div>
        </div>
        {t && (
          <div className="mt-3 flex items-center gap-3 border-t border-line pt-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brass font-body text-[14px] font-bold text-ink" aria-hidden>{initials}</span>
            <div><p className={smallCaps}>Your traveler</p><p className="font-body text-[16px] font-bold text-ink">{tFull}</p><p className="font-body text-[12px] font-bold text-forest">{t.verified ? "ID verified" : "ID not verified"}{p.tripDate ? ` · ${day(p.tripDate)}` : ""}</p></div>
          </div>
        )}
        {t && !["submitted", "matched", "cancelled"].includes(s) && current !== 2 && <div className="mt-3"><EbanAgentBar requestId={r.id} stage={check?.status} onChat={p.onChat} /></div>}
      </section>
        }
        main={
      <div className="mt-4 space-y-4 lg:mt-0">
        {(["submitted", "matched", "accepted_by_traveller"].includes(s) || (s === "paid" && (!cs || cs === "awaiting_dropoff"))) && !reported && <SenderItemPhotos requestId={r.id} canAdd askedBy={s === "matched" && (r as { photos_asked_at?: string | null }).photos_asked_at ? tName : null} />}
        {stage}
      </div>
        }
        steps={stepsEl}
        after={<>
      {IN_FLIGHT.includes(s) && <div className="mt-6 text-center"><ReportIssueButton requestId={r.id} onDone={p.reload} /></div>}
      {s === "matched" && <div className="mt-6 text-center"><button type="button" onClick={p.onCancel} className="min-h-11 font-body text-[14px] font-bold text-slate underline">Cancel this booking</button></div>}
      {payment && ["pending", "paid", "held"].includes(payment.status) && (s === "paid" || s === "accepted_by_traveller") && (!cs || cs === "awaiting_dropoff") && p.onCancelNow && (
        <div className="mt-6 text-center">
          <button type="button" onClick={() => setCancelPaid(true)} className="min-h-11 font-body text-[14px] font-bold text-slate underline">Cancel this booking</button>
        </div>
      )}
        </>}
      />
      <Sheet open={cancelPaid} onOpenChange={setCancelPaid}>
        <SheetContent side="bottom" className="mx-auto max-w-lg rounded-t-3xl bg-paper px-5 pb-8">
          <SheetTitle className="pt-2 font-display text-[26px] text-ink">Cancel and get a refund?</SheetTitle>
          <SheetDescription className="font-body text-[15px] text-slate">You've already paid, so you get back the traveler's part plus $5. EBAN keeps the rest.</SheetDescription>
          {payment && (
            <dl className={`${card} mt-4 divide-y divide-line px-4`}>
              {[["You paid", refundText(payment.amount, payment.mur_rate, rates)], ["EBAN keeps", `− ${refundText(payment.amount - cancelBack(p.price, payment.amount), payment.mur_rate, rates)}`], ["EBAN sends back", refundText(cancelBack(p.price, payment.amount), payment.mur_rate, rates)]].map(([k, v], i) => (
                <div key={k} className={`flex justify-between py-3 font-body text-[15px] ${i === 2 ? "font-bold text-ink" : "text-slate"}`}><dt>{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
          )}
          <button type="button" onClick={() => { setCancelPaid(false); p.onCancelNow?.(); }} className="mt-5 h-14 w-full rounded-xl bg-[#A33327] font-body text-[16px] font-bold text-paper">Cancel my booking</button>
          <button type="button" onClick={() => setCancelPaid(false)} className="mt-2 min-h-11 w-full font-body text-[15px] font-bold text-ink">Keep my booking</button>
        </SheetContent>
      </Sheet>
      <Sheet open={receipt} onOpenChange={setReceipt}>
        <SheetContent side="bottom" className="mx-auto max-h-[90vh] max-w-lg overflow-y-auto rounded-t-3xl bg-paper px-5 pb-8">
          <SheetTitle className="pt-2 font-display text-[28px] text-ink">Add your receipt</SheetTitle>
          <SheetDescription className="font-body text-[15px] text-slate">A screenshot of the payment showing the amount, date and reference ({ref}). Only you and the EBAN team can see it.</SheetDescription>
          <div className="mt-4">
            <EvidencePicker requestId={r.id} kind="payment_proof" title="Payment screenshot" hint="The screenshot must show the amount in rupees (Rs)." buttonLabel="Send my receipt" withNote
              onUploaded={async () => { setReceipt(false); await p.onReported(); }} />
          </div>
        </SheetContent>
      </Sheet>
    </main>
    </>
  );
};
