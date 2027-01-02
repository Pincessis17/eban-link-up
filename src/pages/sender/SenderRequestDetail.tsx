import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, Link, useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { ShieldCheck, Edit3, Star, Users, MessageCircle, Wallet, PackageCheck, Plane, Gift, Store } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { SenderNav } from "@/components/SenderNav";
import { DeleteButton } from "@/components/AdminDeleteButton";
import { ProfileLink } from "@/components/ProfileLink";
import { EvidencePicker } from "@/components/EvidencePicker";
import { EvidenceGallery } from "@/components/EvidenceGallery";
import { RequestMessages } from "@/components/RequestMessages";
import { ListedItemPhotos, splitItems } from "@/components/ItemPhotos";
import { MeetingSummary } from "@/components/MeetingPlaces";
import { dayReached, useMeetings } from "@/lib/meetings";
import { useCalls } from "@/components/CallProvider";
import { CallButton } from "@/components/CallButton";
import { RateCounterparty } from "@/components/RateCounterparty";
import { ReportIssueButton } from "@/components/ReportIssueButton";
import { ReportNotReceivedButton } from "@/components/ReportNotReceivedButton";
import { PriceChangeCard } from "@/components/PriceChangeCard";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { usePaymentMethods, paymentReference } from "@/lib/paymentConfig";
import { ebanFee, usePlatformFee } from "@/lib/fees";
import { quote, usePricing, wastedTripPay } from "@/lib/pricing";
import { SENDER_DELETABLE, IN_FLIGHT, CHAT_OPEN_STATUSES, errMsg, money, autoReleaseDate } from "@/lib/marketplace";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { SenderHandoverCard } from "@/components/HandoverCard";
import { useParcelCheck, SenderDropoff, CheckedReport, CollectionInfo, CheckedBadge, dropoffWhen, pointsOf } from "@/components/ParcelCheck";
import { VerificationNudge } from "@/components/VerificationNudge";
import { useVerification } from "@/hooks/useVerification";
import { refundText, useCurrency } from "@/lib/currency";
import { EbanAgentBar, EbanChatSheet, DropoffPerson, PickupCard } from "@/components/EbanContact";
import { CheckedParcel } from "@/pages/sender/CheckedParcel";
import { JourneyMap, StepPage, StepUnlocked, ChatScreen, useJustDone, journeyStates, PriceSplit, PayMethodCard, OpenChatButton, Note, type JourneyStep } from "@/components/Journey";

/** Asks once before an action that can't be undone (releasing payment, cancelling). */
const ConfirmAction = ({
  trigger,
  title,
  body,
  confirmLabel,
  keepLabel,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  body: string;
  confirmLabel: string;
  keepLabel: string;
  onConfirm: () => void;
}) => (
  <AlertDialog>
    <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{body}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel className="min-h-11">{keepLabel}</AlertDialogCancel>
        <AlertDialogAction className="min-h-11" onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

const WITHDRAW_REASONS: Record<string, string> = {
  not_as_described: "the parcel wasn't what was described",
  cant_check: "they couldn't check what's inside",
  not_allowed: "it contains something they can't carry",
  plans_changed: "their travel plans changed",
  other: "something else",
};
interface DeliveryRequest {
  id: string;
  origin_country: string;
  origin_city: string;
  destination_country: string;
  destination_city: string;
  item_type: string;
  item_description: string;
  weight_kg: number;
  item_value: number;
  urgency_level: string;
  preferred_date: string | null;
  status: string;
  special_handling_flags: string[];
  created_at: string;
  matched_traveller_id: string | null;
  offered_price: number | null;
  handling_fee?: number | null;
  handover_mode?: "eban_checked" | "direct" | null;
  photos_asked_at?: string | null;
  agreed_price: number | null;
  delivered_at: string | null;
  matched_at?: string | null;
  pickup_confirmed_at: string | null;
}

interface Counterparty {
  counterparty_role: string;
  first_name: string;
  rating: number | null;
  total_deliveries: number | null;
  verified: boolean | null;
  my_rating: number | null;
}

// Same list as the request form, so a saved type (e.g. "Food (packaged)") still shows as selected.
const ITEM_TYPES = ["Documents", "Clothing", "Gifts", "Food (packaged)", "Electronics", "Cosmetics", "Other"];
const URGENCY_LEVELS = ["standard", "priority", "urgent"] as const;

const fieldClasses =
  "w-full bg-card border border-border/80 rounded-xl px-4 py-3 font-body text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-all";
const btnLine = "w-full min-h-[52px] rounded-2xl border border-border bg-card font-body font-bold text-[15px] text-ink hover:bg-secondary disabled:opacity-50";

type EditForm = {
  originCountry: string;
  originCity: string;
  destinationCountry: string;
  destinationCity: string;
  itemType: string;
  itemDescription: string;
  weightKg: string;
  itemValue: string;
  urgencyLevel: (typeof URGENCY_LEVELS)[number];
  preferredDate: string;
  offeredPrice: string;
  flags: string[];
};

const toEditForm = (r: DeliveryRequest): EditForm => ({
  originCountry: r.origin_country,
  originCity: r.origin_city,
  destinationCountry: r.destination_country,
  destinationCity: r.destination_city,
  itemType: r.item_type,
  itemDescription: r.item_description ?? "",
  weightKg: String(r.weight_kg ?? ""),
  itemValue: String(r.item_value ?? ""),
  urgencyLevel: (r.urgency_level as (typeof URGENCY_LEVELS)[number]) ?? "standard",
  preferredDate: r.preferred_date ? r.preferred_date.slice(0, 10) : "",
  offeredPrice: r.offered_price != null ? String(r.offered_price) : "",
  flags: r.special_handling_flags ?? [],
});

const ACCEPTED = ["accepted_by_traveller", "paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered", "completed"];
const PAID_PLUS = ["paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered", "completed"];
const COLLECTED = ["handed_to_traveller", "in_transit", "delivered", "completed"];
const DELIVERED = ["delivered", "completed"];
const DROPPED = ["dropped_off", "handed_to_traveller", "in_transit", "delivered", "completed"];

const SenderRequestDetail = () => {
  const PAYMENT_METHODS = usePaymentMethods();
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const [request, setRequest] = useState<DeliveryRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<EditForm | null>(null);
  const [acting, setActing] = useState(false);
  const [counterparty, setCounterparty] = useState<Counterparty | null>(null);
  const [payment, setPayment] = useState<{ status: string; amount: number; service_fee: number; refund_amount?: number | null; refund_reason?: string | null; mur_rate?: number | null } | null>(null);
  const feeSettings = usePlatformFee();
  const pricing = usePricing();
  const { fmt, rates } = useCurrency();
  const [rejection, setRejection] = useState<{ reason: string; created_at: string } | null>(null);
  const [withdrawal, setWithdrawal] = useState<{ reason: string; note: string | null; was_paid: boolean; created_at: string } | null>(null);
  const verification = useVerification();
  const { startCall } = useCalls();
  const [termsBusy, setTermsBusy] = useState(false);
  const meetings = useMeetings(request?.id, request?.handover_mode === "direct" && CHAT_OPEN_STATUSES.includes(request?.status ?? ""));
  const [ebanChat, setEbanChat] = useState(false);
  const [travInitial, setTravInitial] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    (supabase as any).rpc("request_traveler_initial", { p_request_id: id }).then(({ data }: { data: string | null }) => setTravInitial(data ?? null));
  }, [id, request?.matched_traveller_id]);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    if (!id) return;
    const { data } = await supabase.from("delivery_requests").select("*").eq("id", id).maybeSingle();
    setRequest(data as DeliveryRequest);
    const { data: pay } = await supabase.from("payments").select("*").eq("request_id", id).maybeSingle();
    setPayment(pay as any);
    // Why the last payment wasn't accepted, and why a traveler stepped back (if either happened).
    const [{ data: rej }, { data: wd }] = await Promise.all([
      (supabase as any).from("payment_rejections").select("reason, created_at").eq("request_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      (supabase as any).from("traveler_withdrawals").select("reason, note, was_paid, created_at").eq("request_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    setRejection(rej ?? null);
    setWithdrawal(wd ?? null);
    if (data?.matched_traveller_id) {
      const { data: cp } = await supabase.rpc("get_request_counterparty", { p_request_id: id });
      setCounterparty(cp?.[0] ?? null);
    } else {
      setCounterparty(null);
    }
    setLoading(false);
  }, [id]);
  useLiveRefresh(load);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (params.get("chat") === "eban") setEbanChat(true);
  }, [params]);

  const startEditing = () => {
    if (!request) return;
    setForm(toEditForm(request));
    setEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!request || !form) return;
    setSaving(true);

    const { error } = await supabase
      .from("delivery_requests")
      .update({
        origin_country: form.originCountry,
        origin_city: form.originCity,
        destination_country: form.destinationCountry,
        destination_city: form.destinationCity,
        item_type: form.itemType,
        item_description: form.itemDescription,
        weight_kg: parseFloat(form.weightKg) || 0,
        item_value: parseFloat(form.itemValue) || 0,
        urgency_level: form.urgencyLevel,
        preferred_date: form.preferredDate || null,
        offered_price: form.offeredPrice ? parseFloat(form.offeredPrice) : null,
        special_handling_flags: form.flags,
      })
      .eq("id", request.id);

    setSaving(false);

    if (error) {
      toast({ title: "Error", description: "Couldn't save your changes. Try again.", variant: "destructive" });
      return;
    }

    toast({ title: "Request updated successfully" });
    setEditing(false);
    load();
  };

  const run = async (call: () => PromiseLike<{ error: unknown }>, okTitle: string) => {
    setActing(true);
    const { error } = await call();
    setActing(false);
    if (error) {
      toast({ title: "Couldn't do that", description: errMsg(error), variant: "destructive" });
      return;
    }
    toast({ title: okTitle });
    load();
  };

  const reportPayment = () =>
    run(() => supabase.rpc("report_payment_sent", { p_request_id: request!.id }), "Thanks! EBAN will confirm your payment shortly.");
  const confirmReceipt = () =>
    run(() => supabase.rpc("confirm_receipt", { p_request_id: request!.id }), "Thanks! The traveler has been paid.");
  const agreeTerms = async () => {
    setTermsBusy(true);
    const { error } = await (supabase as any).rpc("accept_refund_terms", { p_request: request!.id });
    setTermsBusy(false);
    if (error) return toast({ title: "Couldn't save", description: errMsg(error), variant: "destructive" });
    load();
  };
  const cancelRequest = () =>
    run(() => supabase.rpc("cancel_request", { p_request_id: request!.id }), "Request cancelled");

  const deleteRequest = async (): Promise<string | null> => {
    if (!request) return null;
    const { data, error } = await supabase.from("delivery_requests").delete().eq("id", request.id).select("id");
    if (error) return errMsg(error);
    if (!data || data.length === 0) return "Nothing was deleted. You may not have permission.";
    navigate("/sender/requests");
    return null;
  };

  // ----- The journey -----
  const s = request?.status ?? "";
  const tName = counterparty?.first_name ?? "the traveler";
  const TName = counterparty?.first_name ?? "Your traveler";
  const price = request ? request.agreed_price ?? request.offered_price : null;
  const handling = Number(request?.handling_fee ?? 0);
  const serviceFee = price != null ? ((request as any)?.eban_fee != null ? Number((request as any).eban_fee) : ebanFee(price, feeSettings, handling)) : 0;
  const total = price != null ? Number(price) + serviceFee + handling : null;
  // No agent: what the sender gets back. Same as cancel_request and traveler_withdraw in the database.
  const backEarly = total != null ? Math.min(Number(price) + 5, total) : null;
  const backLate = total != null ? Math.max(total - wastedTripPay(request?.weight_kg) - serviceFee, 0) : null;
  const lateCancel = request?.status === "paid" && dayReached(meetings.find("dropoff", "agreed"));

  const checkedMode = request?.handover_mode === "eban_checked";
  const { check, reload: reloadCheck } = useParcelCheck(request?.id, checkedMode && (PAID_PLUS.includes(s) || s === "cancelled"), s);
  const allSteps: JourneyStep[] = [
    {
      key: "book",
      title: "Book a traveler",
      sub: s === "submitted" ? "Pick a trip" : s === "matched" ? `Waiting for ${tName}` : counterparty ? `${counterparty.first_name} accepted` : "Pick a trip",
      done: ACCEPTED.includes(s),
      icon: Users,
    },
    { key: "agree", title: "Agree where to meet", sub: meetings.bothAgreed ? "Both places agreed" : `In the chat with ${tName}`, done: meetings.bothAgreed || COLLECTED.includes(s), soft: true, icon: MessageCircle },
    { key: "pay", title: "Pay for your parcel", sub: payment?.status === "pending" ? "EBAN is checking it" : "EBAN holds the money", done: PAID_PLUS.includes(s), icon: Wallet },
    { key: "handover", title: "Hand over the parcel", sub: "Meet where you agreed", done: COLLECTED.includes(s), icon: PackageCheck },
    { key: "dropoff", title: "Drop off at EBAN", sub: check?.dropoff_at ? dropoffWhen(check.dropoff_at) : "EBAN sets the time", done: DROPPED.includes(s), icon: Store },
    { key: "checked", title: "EBAN checked it", sub: check?.seal_number ? `Seal ${check.seal_number}` : "Photos, weight, seal", done: COLLECTED.includes(s), icon: ShieldCheck },
    { key: "flight", title: "In flight", sub: checkedMode ? "Sealed, with your traveler" : "Follow it to the door", done: DELIVERED.includes(s), icon: Plane },
    { key: "arrived", title: "It arrived", sub: "Confirm and you're done", done: s === "completed", icon: Gift, finish: true },
    { key: "collect", title: "Pick up from EBAN", sub: check?.pickup_at ? dropoffWhen(check.pickup_at) : "EBAN sets the time and place", done: s === "completed", icon: Gift, finish: true },
  ];
  // No agent: the chat opens once the payment is confirmed, so paying comes before agreeing where to meet.
  const steps = checkedMode
    ? allSteps.filter((x) => !["agree", "handover", "arrived"].includes(x.key))
    : ["book", "pay", "agree", "handover", "flight", "arrived"].map((k) => allSteps.find((x) => x.key === k)!);
  const chatIdx = steps.findIndex((x) => x.key === "agree");
  const { states, current: currentIdx } = journeyStates(steps);
  const stepParam = params.get("step");
  const openIdx = stepParam ? Math.max(0, steps.findIndex((x) => x.key === stepParam)) : -1;
  // The chat (the "agree" step) is always reachable once there's a traveler.
  const viewing = openIdx >= 0 && (states[openIdx] !== "locked" || (steps[openIdx].key === "agree" && !!request?.matched_traveller_id)) ? openIdx : -1;
  const [justDone, clearJustDone] = useJustDone(!loading && viewing >= 0 ? steps[viewing].key : null, viewing >= 0 ? steps[viewing].done : false);

  const location = useLocation();
  const mapScroll = useRef(0);
  /**
   * Moving between the map and the steps. Steps opened from the map go on top of it in the history, and
   * "Back to map" goes back to that same entry, so the phone's back button never returns to the chat.
   * The map comes back where you left it.
   */
  const goTo = (i: number | null) => {
    clearJustDone();
    setEditing(false);
    const fromMap = viewing < 0;
    if (viewing < 0) mapScroll.current = window.scrollY;
    if (i == null) {
      if ((location.state as { fromMap?: boolean } | null)?.fromMap) navigate(-1);
      else setParams({}, { replace: true });
      return;
    }
    if (fromMap) setParams({ step: steps[i].key }, { state: { fromMap: true } });
    else setParams({ step: steps[i].key }, { replace: true, state: location.state });
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    if (viewing < 0 && !loading) window.requestAnimationFrame(() => window.scrollTo(0, mapScroll.current));
  }, [viewing, loading]);
  const nextHint = (i: number) => (states[i + 1] === "locked" ? `Opens after "${steps[currentIdx]?.title}"` : undefined);

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <SenderNav />
        <div className="text-center py-20 font-body text-muted-foreground">
          <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          Loading request details...
        </div>
      </div>
    );
  }

  if (!request) {
    return (
      <div className="min-h-screen bg-background">
        <SenderNav />
        <div className="text-center py-20 font-body text-muted-foreground">
          Request not found.{" "}
          <Link to="/sender/requests" className="text-gold-dark font-semibold hover:underline">
            Back to requests
          </Link>
        </div>
      </div>
    );
  }

  const isCancelled = request.status === "cancelled";
  const isDisputed = request.status === "disputed";
  const canEdit = request.status === "submitted";
  const hasTraveler = !!request.matched_traveller_id && !isCancelled && request.status !== "submitted";
  const payBy = request.matched_at
    ? new Date(new Date(request.matched_at).getTime() + 48 * 3600 * 1000).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;
  const canPay = verification.submitted || verification.verified;

  // In the corner on every page except the chat step itself; tapping it opens the chat step.
  const agentBar = checkedMode && hasTraveler ? <EbanAgentBar requestId={request.id} stage={check?.status} onChat={() => setEbanChat(true)} /> : null;
  const ebanSheet = checkedMode ? <EbanChatSheet requestId={request.id} open={ebanChat} onOpenChange={setEbanChat} /> : null;
  const chat = hasTraveler && !checkedMode && CHAT_OPEN_STATUSES.includes(request.status) && steps[viewing]?.key !== "agree" ? (
    <RequestMessages requestId={request.id} status={request.status} otherName={counterparty?.first_name} raised={viewing >= 0} onOpenPage={() => goTo(chatIdx)} />
  ) : null;

  const confirmButton = (label: string, className: string) => (
    <ConfirmAction
      title="Has the recipient got the parcel?"
      body={`Only confirm once the person receiving it has the parcel and has checked it. ${TName} is paid straight away and this can't be undone.`}
      confirmLabel="Yes, it arrived"
      keepLabel="Not yet"
      onConfirm={confirmReceipt}
      trigger={
        <button type="button" disabled={acting} className={className}>
          {acting ? "Confirming..." : label}
        </button>
      }
    />
  );

  const travelerCard = hasTraveler && counterparty && counterparty.counterparty_role === "traveller" && (
    <div className="rounded-2xl border border-border bg-card p-4 flex items-center justify-between gap-4 font-body">
      <div>
        <p className="text-xs text-muted-foreground">Your traveler</p>
        <p className="font-display text-lg text-ink">{counterparty.first_name}</p>
        <ProfileLink requestId={request.id} name={counterparty.first_name} />
        {!checkedMode && <div className="mt-2"><CallButton requestId={request.id} meetings={meetings} name={counterparty.first_name} /></div>}
      </div>
      <div className="text-right text-xs text-muted-foreground">
        <p className="flex items-center justify-end gap-1">
          <Star className="w-3.5 h-3.5 text-gold" /> {Number(counterparty.rating ?? 0).toFixed(1)} · {counterparty.total_deliveries ?? 0} deliveries
        </p>
        <p className="flex items-center justify-end gap-1 mt-1">
          <ShieldCheck className={`w-3.5 h-3.5 ${counterparty.verified ? "text-emerald-600" : "text-amber-500"}`} />
          {counterparty.verified ? "ID verified" : "ID not verified"}
        </p>
      </div>
    </div>
  );

  const split = <PriceSplit view="sender" price={price} total={total} />;
  const reportIssue = IN_FLIGHT.includes(request.status) && (
    <div className="text-center pt-2"><ReportIssueButton requestId={request.id} onDone={load} /></div>
  );

  // EBAN-checked parcels: one screen per stage, as in the mockups.
  if (checkedMode) {
    return (
      <div className="min-h-screen bg-[#FBF7EF]">
        <CheckedParcel
          request={request}
          traveler={counterparty && counterparty.counterparty_role === "traveller" ? { first_name: counterparty.first_name, last_initial: travInitial, verified: counterparty.verified, my_rating: counterparty.my_rating } : null}
          tripDate={request.preferred_date}
          payment={payment}
          rejection={rejection}
          check={check}
          total={total}
          price={price}
          handling={handling}
          fee={serviceFee}
          canPay={canPay}
          payBy={payBy}
          onReported={reportPayment}
          onCancel={() => { if (window.confirm(`Cancel this booking? ${TName} will no longer carry it.`)) cancelRequest(); }}
          onCancelNow={cancelRequest}
          onChat={() => setEbanChat(true)}
          reload={() => { load(); reloadCheck(); }}
        />
        {ebanSheet}
      </div>
    );
  }

  // ----- The map -----
  if (viewing < 0) {
    const banner = isCancelled ? (
      <div className="rounded-2xl bg-[#1C222E] border border-[#3A4150] p-4 font-body text-sm">
        <p className="font-semibold">This request was cancelled</p>
        <p className="text-[#B9B2A4] mt-1">
          {withdrawal ? <>Your traveler stepped back: {WITHDRAW_REASONS[withdrawal.reason] ?? "they can't carry it"}. {payment?.refund_amount != null && payment.refund_amount < payment.amount ? `EBAN ${payment.status === "refunded" ? "sent back" : "will send back"} ${refundText(payment.refund_amount, payment.mur_rate, rates)} of the ${refundText(payment.amount, payment.mur_rate, rates)} you paid. The rest pays the traveler for the wasted trip and covers EBAN's fee. If this is wrong, contact EBAN.` : withdrawal.was_paid ? "EBAN will send your payment back." : ""} </> : payment?.refund_amount != null ? `EBAN ${payment.status === "refunded" ? "sent back" : "will send back"} ${refundText(payment.refund_amount, payment.mur_rate, rates)} of the ${refundText(payment.amount, payment.mur_rate, rates)} you paid. ` : null}
          Post a new request if you still want to send it.
        </p>
        {payment?.refund_amount != null && <div className="mt-3"><EvidenceGallery requestId={request.id} only="refusal_photo" compact /></div>}
        <Link to="/sender/new-request" className="inline-flex items-center mt-3 min-h-11 px-5 rounded-xl bg-gold text-ink font-bold">Post a new request</Link>
      </div>
    ) : isDisputed ? (
      <div className="rounded-2xl bg-[#3A1512] border border-[#B3261E] p-4 font-body text-sm">Dispute open. EBAN keeps holding your payment while the team reviews what happened.</div>
    ) : withdrawal && request.status === "submitted" ? (
      <div className="rounded-2xl bg-[#3A2A0C] border border-gold p-4 font-body text-sm">
        Your traveler stepped back: {WITHDRAW_REASONS[withdrawal.reason] ?? "they can't carry it"}.{" "}
        {withdrawal.was_paid ? "EBAN will send your payment back." : "Your request is back on the board."}
      </div>
    ) : null;
    return (
      <div className="min-h-screen bg-ink">
        <SenderNav />
        <JourneyMap
          backTo="/sender/requests"
          backLabel="Back to your requests"
          title={request.item_type}
          photo="parcel-contents"
          subtitle={`${request.weight_kg} kg · ${request.origin_city} → ${request.destination_city}${counterparty ? ` · with ${counterparty.first_name}` : ""}`}
          banner={banner || agentBar ? <div className="space-y-3">{banner}{agentBar}</div> : null}
          steps={steps}
          onOpen={(i) => goTo(i)}
          footer={
            <>
              {(["matched", "accepted_by_traveller"].includes(request.status) || (request.status === "paid" && !checkedMode)) && (
                <ConfirmAction
                  title="Cancel this request?"
                  body={`${TName} will no longer carry it, and the space on their trip goes back to them.${!payment ? " You haven't paid anything yet." : lateCancel ? ` It's the drop-off day, so you get back ${refundText(backLate, payment.mur_rate, rates)} of the ${refundText(total, payment.mur_rate, rates)} you paid. The rest pays ${tName} for the trip and covers EBAN's fee. If ${tName} didn't come, don't cancel: tap "Report an issue" instead.` : ` EBAN sends back ${refundText(backEarly, payment.mur_rate, rates)}.`}`}
                  confirmLabel="Cancel request"
                  keepLabel="Keep request"
                  onConfirm={cancelRequest}
                  trigger={
                    <button disabled={acting} className="min-h-11 px-4 rounded-xl border border-[#3A4150] text-[#B9B2A4] font-body text-sm font-semibold hover:bg-white/5 disabled:opacity-50">
                      Cancel request
                    </button>
                  }
                />
              )}
              {IN_FLIGHT.includes(request.status) && <div className="[&_button]:text-[#B9B2A4]"><ReportIssueButton requestId={request.id} onDone={load} /></div>}
            </>
          }
        />
        {chat}
        {ebanSheet}
      </div>
    );
  }

  // ----- One step -----
  const step = steps[viewing];
  const next = viewing + 1 < steps.length ? viewing + 1 : null;
  const nextOpen = next != null && states[next] !== "locked";
  const common = {
    index: viewing,
    total: steps.length,
    onMap: () => goTo(null),
    onNext: next != null ? () => goTo(next) : undefined,
    nextOpen,
  };

  let page: React.ReactNode;
  switch (step.key) {
    case "book":
      page = (
        <StepPage
          {...common}
          title="Book a traveler"
          intro={
            request.status === "submitted" ? (
              <>Your request is on the open board. Travelers on your route can claim it, or pick one yourself.</>
            ) : request.status === "matched" ? (
              <>Waiting for {tName} to accept. Nothing to do yet: we'll tell you the moment they do.</>
            ) : (
              <>{TName} accepted your parcel.</>
            )
          }
          primary={
            request.status === "submitted" ? (
              <Link to="/sender/trips" className="flex-1 min-h-[52px] rounded-2xl bg-gold font-body font-bold text-[15px] text-ink inline-flex items-center justify-center">
                Browse trips
              </Link>
            ) : undefined
          }
        >
          {travelerCard}
          {["submitted", "matched", "accepted_by_traveller"].includes(request.status) && <ListedItemPhotos requestId={request.id} items={splitItems(request.item_description)} askedBy={request.status === "matched" && request.photos_asked_at ? tName : null} askedAt={request.photos_asked_at} />}
          {editing && form ? (
            <form onSubmit={handleSave} className="space-y-4 rounded-2xl border border-border bg-card p-4">
              <p className="font-display text-xl text-ink">Edit your parcel</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ed-originCity" className="font-body text-xs font-semibold text-ink mb-1 block">From (city)</label>
                  <input id="ed-originCity" required className={fieldClasses} value={form.originCity} onChange={(e) => setForm({ ...form, originCity: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="ed-originCountry" className="font-body text-xs font-semibold text-ink mb-1 block">Country</label>
                  <input id="ed-originCountry" required className={fieldClasses} value={form.originCountry} onChange={(e) => setForm({ ...form, originCountry: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="ed-destinationCity" className="font-body text-xs font-semibold text-ink mb-1 block">To (city)</label>
                  <input id="ed-destinationCity" required className={fieldClasses} value={form.destinationCity} onChange={(e) => setForm({ ...form, destinationCity: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="ed-destinationCountry" className="font-body text-xs font-semibold text-ink mb-1 block">Country</label>
                  <input id="ed-destinationCountry" required className={fieldClasses} value={form.destinationCountry} onChange={(e) => setForm({ ...form, destinationCountry: e.target.value })} />
                </div>
              </div>
              <div>
                <p className="font-body text-xs font-semibold text-ink mb-1">Item type</p>
                <div className="flex flex-wrap gap-2">
                  {ITEM_TYPES.map((type) => (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={form.itemType === type}
                      className={`min-h-9 px-3.5 rounded-xl font-body text-xs font-semibold border ${form.itemType === type ? "bg-gold text-ink border-transparent" : "bg-card border-border text-muted-foreground"}`}
                      onClick={() => setForm({ ...form, itemType: type })}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="ed-desc" className="font-body text-xs font-semibold text-ink mb-1 block">What's inside</label>
                <textarea id="ed-desc" required rows={3} className={`${fieldClasses} resize-none`} value={form.itemDescription} onChange={(e) => setForm({ ...form, itemDescription: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ed-kg" className="font-body text-xs font-semibold text-ink mb-1 block">Weight (kg)</label>
                  <input id="ed-kg" type="number" step="0.1" min="0" max={pricing.maxKg} required className={fieldClasses} value={form.weightKg} onChange={(e) => setForm({ ...form, weightKg: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="ed-val" className="font-body text-xs font-semibold text-ink mb-1 block">Value (USD)</label>
                  <input id="ed-val" type="number" step="1" min="0" required className={fieldClasses} value={form.itemValue} onChange={(e) => setForm({ ...form, itemValue: e.target.value })} />
                </div>
              </div>
              {pricing.allowPriceChanges ? <div>
                <label htmlFor="ed-offer" className="font-body text-xs font-semibold text-ink mb-1 block">Price you offer the traveler (USD)</label>
                <input id="ed-offer" type="number" step="0.5" min="0" className={fieldClasses} placeholder="Empty: use the traveler's price per kg" value={form.offeredPrice} onChange={(e) => setForm({ ...form, offeredPrice: e.target.value })} />
                <p className="font-body text-xs text-muted-foreground mt-1">EBAN's fee is added when you pay.</p>
              </div> : (
                <p className="font-body text-xs text-muted-foreground">New total: <strong className="text-ink">{fmt(quote(parseFloat(form.weightKg) || 0, request.handover_mode === "direct" ? "direct" : "eban_checked", pricing).total)}</strong></p>
              )}
              <div className="flex gap-3">
                <button type="button" onClick={() => setEditing(false)} disabled={saving} className={btnLine}>Cancel</button>
                <button type="submit" disabled={saving} className="w-full min-h-[52px] rounded-2xl bg-gold font-body font-bold text-[15px] text-ink disabled:opacity-50">
                  {saving ? "Saving..." : "Save changes"}
                </button>
              </div>
            </form>
          ) : (
            <div className="rounded-2xl border border-border bg-card p-4 font-body">
              <div className="grid grid-cols-2 gap-3">
                <div><p className="text-xs text-muted-foreground">Item</p><p className="text-sm font-semibold text-ink">{request.item_type}</p></div>
                <div><p className="text-xs text-muted-foreground">Weight</p><p className="text-sm font-semibold text-ink">{request.weight_kg} kg</p></div>
                <div><p className="text-xs text-muted-foreground">Declared value</p><p className="text-sm font-semibold text-ink">${request.item_value}</p></div>
                <div><p className="text-xs text-muted-foreground">Needed by</p><p className="text-sm font-semibold text-ink">{request.preferred_date ? new Date(request.preferred_date).toLocaleDateString() : "Flexible"}</p></div>
              </div>
              {request.item_description && (
                <div className="mt-3 pt-3 border-t border-border">
                  <p className="text-xs text-muted-foreground mb-1">What's inside</p>
                  <p className="text-sm text-ink">{request.item_description}</p>
                </div>
              )}
              {price != null && (
                <p className="text-xs text-muted-foreground mt-3">
                  You pay <strong className="text-ink">{fmt(total)}</strong>, all in.
                </p>
              )}
              <div className="flex flex-wrap gap-2 mt-3">
                {canEdit && (
                  <button type="button" onClick={startEditing} className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-xl border border-border font-semibold text-sm text-ink hover:bg-secondary">
                    <Edit3 className="w-4 h-4" aria-hidden /> Edit
                  </button>
                )}
                {SENDER_DELETABLE.includes(request.status) && (
                  <DeleteButton
                    label="Delete"
                    title="Delete this request?"
                    description="This request will be permanently removed. Space reserved on a traveler's trip goes back to them. This can't be undone."
                    onConfirm={deleteRequest}
                  />
                )}
              </div>
            </div>
          )}
        </StepPage>
      );
      break;
    case "agree":
      page = (
        <ChatScreen
          name={counterparty?.first_name ?? "Your traveler"}
          index={viewing}
          total={steps.length}
          onMap={() => goTo(null)}
          onNext={next != null ? () => goTo(next) : undefined}
          nextOpen={nextOpen}
          nextHint={nextHint(viewing)}
          onCall={meetings.callsOpen ? () => startCall(request.id, counterparty?.first_name ?? "them") : undefined}
          callLocked={!meetings.callsOpen}
          callHint={meetings.callHint}
          priceBar={pricing.allowPriceChanges && <PriceChangeCard compact requestId={request.id} role="sender" requestStatus={request.status} price={price} handling={handling} otherName={counterparty?.first_name} onChanged={load} />}
        >
          <RequestMessages requestId={request.id} status={request.status} otherName={counterparty?.first_name} variant="page" tripDate={request.preferred_date} youPaid={payment ? fmt(payment.amount) : undefined} />
        </ChatScreen>
      );
      break;
    case "pay": {
      const reported = payment?.status === "pending" && !step.done;
      const methodsReady = PAYMENT_METHODS.some((m) => m.details.length > 0);
      page = (
        <StepPage
          {...common}
          title="Pay for your parcel"
          intro={
            step.done ? (
              <>Payment confirmed. EBAN is holding {fmt(payment?.amount ?? total)} and only pays {tName} after you confirm it arrived.</>
            ) : reported ? (
              <>Thanks! EBAN is checking your payment. You'll get a notification when it's confirmed.</>
            ) : (
              <>EBAN holds your money and only pays {tName} after you confirm it arrived.</>
            )
          }
        >
          {agentBar}
          {reported && (
            <Note tone="gold" title="Payment reported">
              Reference <span className="font-mono font-semibold text-ink">{paymentReference(request.id)}</span> · {money(payment!.amount)}. Once confirmed, the chat with {tName} opens and you agree where to meet.
            </Note>
          )}
          {!step.done && !payment && rejection && (
            <Note tone="red" title="We couldn't confirm your last payment">
              {rejection.reason} Check the amount and reference, then pay or send your proof again.
            </Note>
          )}
          {!step.done && !payment && (
            <>
              {payBy && <p className="font-body text-sm text-ink">Pay by <strong>{payBy}</strong>, or the booking is released.</p>}
              {!canPay ? (
                <div className="space-y-3 font-body text-sm">
                  <p className="text-ink">Before you pay, finish your ID and face check. It protects you and the traveler.</p>
                  <VerificationNudge compact why="so you can pay and hand over your parcel" />
                </div>
              ) : !(request as { refund_terms_accepted_at?: string | null }).refund_terms_accepted_at ? (
                <Note tone="gold">
                  <p className="font-display text-[26px] leading-none text-[#A33327]">NOTE!!</p>
                  <p className="mt-2 text-[16px] font-bold text-ink">Read this before you pay.</p>
                  <ul className="mt-1 divide-y divide-gold/40">
                    {([
                      ["IF you cancel BEFORE the drop-off day", backEarly],
                      [`IF ${tName} cancels, or your parcel is lost or damaged`, total],
                      ["IF you cancel ON the drop-off day, or after it", backLate],
                      [`IF ${tName} refuses your parcel because something is not on your list, is not allowed, or you won't let ${tName} check it`, backLate],
                    ] as [string, number | null][]).map(([when, back]) => (
                      <li key={when} className="py-3 text-[16px] font-bold leading-snug text-ink">
                        {when}
                        <span className={`mt-1 block text-[17px] ${back === total ? "text-forest" : "text-[#A33327]"}`}>→ You get {refundText(back, null, rates)} back{back === total ? ": all of it" : ", not all of it"}</span>
                      </li>
                    ))}
                  </ul>
                  {total != null && backLate != null && <p className="font-bold text-ink">Why {refundText(total - backLate, null, rates)} less? It pays {tName} for the trip and covers EBAN's fee.</p>}
                  <p className="mt-2">EBAN doesn't check this parcel, so only pack what's on your list. <Link to="/terms" className="underline">Read the terms</Link></p>
                  <button type="button" disabled={termsBusy} onClick={agreeTerms} className="mt-3 min-h-[52px] w-full rounded-2xl bg-gold font-body text-[15px] font-bold text-ink disabled:opacity-50">{termsBusy ? "Saving..." : "I agree, show me how to pay"}</button>
                </Note>
              ) : (
                <>
                  <PayMethodCard total={total} reference={paymentReference(request.id)} />
                  {methodsReady && (
                    <EvidencePicker
                      requestId={request.id}
                      kind="payment_proof"
                      title="Add your receipt"
                      hint="A screenshot of the payment showing the amount, date and reference. Only you and the EBAN team can see it."
                      buttonLabel={acting ? "Saving..." : "I've paid: send my receipt"}
                      withNote
                      onUploaded={reportPayment}
                    />
                  )}
                </>
              )}
            </>
          )}
          {step.done && split}
        </StepPage>
      );
      break;
    }
    case "handover":
      page = (
        <StepPage
          {...common}
          title="Hand over the parcel"
          intro={step.done ? <>{TName} has your parcel.</> : <>EBAN has your payment. Meet {tName} where you agreed, and bring the parcel open.</>}
        >
          {!step.done && <MeetingSummary m={meetings} leg="dropoff" />}
          {!step.done && (
            <Note title="What happens when you meet">
              {TName} checks everything against your list and photos, then takes a photo. If something isn't on the list, they won't take it. You'll see the photo here.
            </Note>
          )}
          {request.status === "paid" && <ListedItemPhotos requestId={request.id} items={splitItems(request.item_description)} />}
          <SenderHandoverCard requestId={request.id} status={request.status} />
          <EvidenceGallery requestId={request.id} refreshKey={request.status} hideItemPhotos={request.status === "paid"} />
          <div className="flex flex-wrap gap-3">
            <OpenChatButton name={counterparty?.first_name} />
            <CallButton requestId={request.id} meetings={meetings} name={counterparty?.first_name} />
          </div>
          {reportIssue}
        </StepPage>
      );
      break;
    case "dropoff":
      page = (
        <StepPage
          {...common}
          title="Drop it at EBAN"
          intro={step.done ? <>EBAN has your parcel.</> : <>Bring it open. EBAN checks it, then seals it.</>}
        >
          {agentBar}
          {step.done ? <CheckedReport check={check} slipFor={request.id} /> : <><SenderDropoff requestId={request.id} check={check} onChange={reloadCheck} /><DropoffPerson requestId={request.id} check={check} place={pointsOf(check).dropoff.name ?? "the EBAN point"} /></>}
          {reportIssue}
        </StepPage>
      );
      break;
    case "checked":
      page = (
        <StepPage
          {...common}
          title="EBAN checked it"
          intro={step.done ? <>Sealed and with {tName}.</> : <>Sealed. {TName} collects it from EBAN at the airport.</>}
        >
          {agentBar}
          <CheckedReport check={check} slipFor={request.id} />
          <EvidenceGallery requestId={request.id} refreshKey={request.status} title="EBAN's photos" />
          {reportIssue}
        </StepPage>
      );
      break;
    case "collect":
      page = (
        <StepPage
          {...common}
          title={step.done ? "Collected!" : checkedMode ? "Pick up from EBAN" : "Collect at arrivals"}
          intro={step.done ? <>Collected. Thanks for sending with EBAN.</> : request.status === "delivered" ? <>It's in Mauritius, seal intact. Collect it from EBAN with the 4-digit code.</> : <>Collect it from EBAN in Mauritius with the 4-digit code.</>}
        >
          {agentBar}
          {request.status === "delivered" && <CheckedBadge label="SEAL INTACT AT ARRIVALS" />}
          {checkedMode ? <PickupCard requestId={request.id} check={check} status={request.status} /> : <><CollectionInfo check={check} /><SenderHandoverCard requestId={request.id} status={request.status} /></>}
          <EvidenceGallery requestId={request.id} refreshKey={request.status} />
          {request.status === "completed" && (
            <RateCounterparty requestId={request.id} existingRating={counterparty?.my_rating ?? null} who={counterparty?.first_name ?? "the traveler"} onDone={load} />
          )}
          {reportIssue}
        </StepPage>
      );
      break;
    case "flight":
      page = (
        <StepPage
          {...common}
          title={request.status === "in_transit" ? "Your parcel is flying" : "In flight"}
          intro={
            checkedMode ? (step.done ? <>EBAN has it in Mauritius.</> : <>Sealed and with {tName}. EBAN takes it back at arrivals.</>) : step.done ? <>{TName} says it's delivered.</> : request.status === "in_transit" ? <>{TName} is on the way. Give the recipient the code below: they share it only when they have the parcel.</> : <>{TName} has your parcel and will tell you when they set off.</>
          }
        >
          {agentBar}
          {!checkedMode && !step.done && <MeetingSummary m={meetings} leg="pickup" />}
          {!checkedMode && <SenderHandoverCard requestId={request.id} status={request.status} />}
          <EvidenceGallery requestId={request.id} refreshKey={request.status} />
          {checkedMode && <CheckedReport check={check} />}
          {!checkedMode && ["handed_to_traveller", "in_transit"].includes(request.status) && (
            <Note title="Has the recipient already got it?">
              You can confirm now and pay {tName}.
              <div className="mt-3">{confirmButton("Confirm it arrived", btnLine)}</div>
            </Note>
          )}
          {reportIssue}
        </StepPage>
      );
      break;
    default:
      page = (
        <StepPage {...common} title="It arrived" intro={step.done ? <>Delivered and done. {TName} has been paid.</> : <>{TName} says it's delivered. Check with the recipient, then confirm.</>}>
          {request.status === "delivered" && (
            <>
              <Note tone="green" title={`Confirming pays ${tName} ${fmt(price)}`}>
                If it hasn't arrived, tell us and EBAN keeps holding your payment while we look into it.
                {autoReleaseDate(request.delivered_at) && <> If you do nothing, the payment is released automatically on <strong className="text-ink">{autoReleaseDate(request.delivered_at)}</strong>.</>}
              </Note>
              {confirmButton("It arrived: pay the traveler", "w-full min-h-[52px] rounded-2xl bg-gold font-body font-bold text-[15px] text-ink disabled:opacity-50")}
              <ReportNotReceivedButton requestId={request.id} onDone={load} />
            </>
          )}
          <EvidenceGallery requestId={request.id} refreshKey={request.status} />
          {request.status === "completed" && (
            <RateCounterparty requestId={request.id} existingRating={counterparty?.my_rating ?? null} who={counterparty?.first_name ?? "the traveler"} onDone={load} />
          )}
          {reportIssue}
        </StepPage>
      );
  }

  return (
    <div className="min-h-screen bg-background">
      <SenderNav />
      {page}
      {chat}
      {ebanSheet}
      {justDone && (
        <StepUnlocked
          title={`${step.title}: done`}
          nextTitle={next != null ? steps[next].title : undefined}
          onNext={next != null ? () => goTo(next) : undefined}
          onMap={() => goTo(null)}
        />
      )}
    </div>
  );
};

export default SenderRequestDetail;
