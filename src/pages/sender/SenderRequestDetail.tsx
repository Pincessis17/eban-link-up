import { useEffect, useState, useCallback } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { Plane, ArrowLeft, ShieldCheck, Edit3, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { SenderNav } from "@/components/SenderNav";
import { DeleteButton } from "@/components/AdminDeleteButton";
import { ProfileLink } from "@/components/ProfileLink";
import { EvidencePicker } from "@/components/EvidencePicker";
import { EvidenceGallery } from "@/components/EvidenceGallery";
import { RequestMessages } from "@/components/RequestMessages";
import { CallButton } from "@/components/CallButton";
import { RateCounterparty } from "@/components/RateCounterparty";
import { ReportIssueButton } from "@/components/ReportIssueButton";
import { ReportNotReceivedButton } from "@/components/ReportNotReceivedButton";
import { ExtraBagCard } from "@/components/ExtraBagCard";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { PAYMENT_METHODS, paymentReference } from "@/lib/paymentConfig";
import { calcServiceFee, usePlatformFee } from "@/lib/fees";
import { REQUEST_STEPS, stepIndex, SENDER_DELETABLE, IN_FLIGHT, errMsg, money, autoReleaseDate } from "@/lib/marketplace";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { SenderHandoverCard } from "@/components/HandoverCard";
import { VerificationNudge } from "@/components/VerificationNudge";
import { useVerification } from "@/hooks/useVerification";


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
const HANDLING_FLAGS = ["fragile", "high_value"] as const;

const inputClasses = "bg-secondary/60 rounded-xl p-4 border border-border/60 font-body";
const fieldClasses =
  "w-full bg-card border border-border/80 rounded-xl px-4 py-3 font-body text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-all";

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

const SenderRequestDetail = () => {
  const { id } = useParams<{ id: string }>();
  const [request, setRequest] = useState<DeliveryRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<EditForm | null>(null);
  const [acting, setActing] = useState(false);
  const [counterparty, setCounterparty] = useState<Counterparty | null>(null);
  const [payment, setPayment] = useState<{ status: string; amount: number; service_fee: number } | null>(null);
  const feeSettings = usePlatformFee();
  const [payOpen, setPayOpen] = useState(false);
  const [rejection, setRejection] = useState<{ reason: string; created_at: string } | null>(null);
  const [withdrawal, setWithdrawal] = useState<{ reason: string; note: string | null; was_paid: boolean; created_at: string } | null>(null);
  const verification = useVerification();
  const navigate = useNavigate();

  const load = useCallback(async () => {
    if (!id) return;
    const { data } = await supabase.from("delivery_requests").select("*").eq("id", id).maybeSingle();
    setRequest(data as DeliveryRequest);
    const { data: pay } = await supabase.from("payments").select("status, amount, service_fee").eq("request_id", id).maybeSingle();
    setPayment(pay);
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

  const startEditing = () => {
    if (!request) return;
    setForm(toEditForm(request));
    setEditing(true);
  };

  const toggleFlag = (flag: string) => {
    setForm((f) =>
      f ? { ...f, flags: f.flags.includes(flag) ? f.flags.filter((x) => x !== flag) : [...f.flags, flag] } : f
    );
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

  const reportPayment = async () => {
    await run(() => supabase.rpc("report_payment_sent", { p_request_id: request!.id }), "Thanks! EBAN will confirm your payment shortly.");
    setPayOpen(false);
  };
  const confirmReceipt = () =>
    run(() => supabase.rpc("confirm_receipt", { p_request_id: request!.id }), "Thanks! The traveler has been paid.");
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
  const currentIdx = stepIndex(request.status);
  const price = request.agreed_price ?? request.offered_price;
  const serviceFee = price != null ? calcServiceFee(price, feeSettings) : 0;
  const total = price != null ? Number(price) + serviceFee : null;
  const hasTraveler = !!request.matched_traveller_id && !isCancelled && request.status !== "submitted";
  const payBy = request.matched_at
    ? new Date(new Date(request.matched_at).getTime() + 48 * 3600 * 1000).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;
  const canPay = verification.submitted || verification.verified;

  return (
    <div className="min-h-screen bg-background">
      <SenderNav />

      <div className="container mx-auto px-6 py-10 max-w-3xl">
        <Link to="/sender/requests" className="inline-flex items-center gap-1.5 font-body text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors mb-6">
          <ArrowLeft className="w-4 h-4" /> Back to My Requests
        </Link>

        {/* Flight-Style Route Card */}
        <div className="bg-charcoal text-white rounded-2xl p-5 sm:p-8 mb-8 border border-gold/20 shadow-2xl relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-6 border-b border-white/10 mb-6">
            <div>
              <span className="font-body text-[10px] uppercase tracking-widest text-gold-light">Tracking Reference</span>
              <p className="font-mono text-sm font-bold text-white uppercase">{request.id.slice(0, 13)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && !editing && (
                <button
                  onClick={startEditing}
                  className="inline-flex items-center gap-1.5 min-h-11 bg-gold/10 hover:bg-gold/20 text-gold-light border border-gold/30 px-4 rounded-xl font-body text-xs font-semibold transition-all"
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden /> Edit request
                </button>
              )}
              {["matched", "accepted_by_traveller"].includes(request.status) && (
                <ConfirmAction
                  title="Cancel this request?"
                  body={`${counterparty?.first_name ?? "The traveler"} will no longer carry it, and the space on their trip goes back to them.${payment ? " You've reported a payment, so message the EBAN team about it." : " You haven't paid anything yet."}`}
                  confirmLabel="Cancel request"
                  keepLabel="Keep request"
                  onConfirm={cancelRequest}
                  trigger={
                    <button
                      disabled={acting}
                      className="inline-flex items-center gap-1.5 min-h-11 border border-white/20 text-white/80 hover:bg-white/10 px-4 rounded-xl font-body text-xs font-semibold transition-all disabled:opacity-50"
                    >
                      Cancel request
                    </button>
                  }
                />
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

          <div className="flex items-center justify-between gap-4">
            <div>
              <span className="font-mono text-3xl font-bold text-white">{request.origin_city.slice(0, 3).toUpperCase()}</span>
              <p className="font-body text-xs text-gray-300">{request.origin_city}</p>
              <p className="font-body text-[10px] text-gray-400 uppercase">{request.origin_country}</p>
            </div>

            <div className="flex-1 flex flex-col items-center px-4">
              <div className="w-full flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-gold" />
                <div className="h-px bg-gold/40 flex-1 relative flex items-center justify-center">
                  <Plane className="w-5 h-5 text-gold absolute -top-2.5" />
                </div>
                <span className="w-2 h-2 rounded-full bg-gold" />
              </div>
              <span className="font-body text-[10px] uppercase tracking-widest text-gold-light mt-2 font-medium">P2P Delivery Route</span>
            </div>

            <div className="text-right">
              <span className="font-mono text-3xl font-bold text-white">{request.destination_city.slice(0, 3).toUpperCase()}</span>
              <p className="font-body text-xs text-gray-300">{request.destination_city}</p>
              <p className="font-body text-[10px] text-gray-400 uppercase">{request.destination_country}</p>
            </div>
          </div>
        </div>

        {/* Status Tracker Line */}
        {!isCancelled && !isDisputed && (
          <div className="bg-card rounded-2xl border border-border/80 p-8 mb-8">
            <h3 className="font-display text-xl font-medium text-foreground mb-6">Delivery progress</h3>
            <div className="flex items-center justify-between relative overflow-x-auto pb-4">
              {REQUEST_STEPS.map((step, idx) => {
                const done = idx <= currentIdx;
                const isCurrent = idx === currentIdx;
                return (
                  <div key={step.key} className="flex-1 text-center min-w-[70px]">
                    <div
                      className={`w-7 h-7 rounded-full mx-auto mb-2 flex items-center justify-center font-body text-xs font-semibold transition-all ${
                        done
                          ? "bg-gradient-gold text-accent-foreground"
                          : "bg-muted text-muted-foreground border border-border"
                      } ${isCurrent ? "ring-4 ring-gold/20 scale-110" : ""}`}
                    >
                      {done ? "✓" : idx + 1}
                    </div>
                    <p className={`font-body text-[11px] leading-tight ${done ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                      {step.label}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Status banners */}
        {withdrawal && ["submitted", "cancelled"].includes(request.status) && (
          <div role="status" className="bg-amber-500/10 border border-amber-500/40 rounded-2xl p-6 mb-8">
            <h4 className="font-display text-lg font-semibold text-foreground">Your traveler stepped back</h4>
            <p className="font-body text-sm text-slate mt-2">
              Reason: {WITHDRAW_REASONS[withdrawal.reason] ?? "they can't carry it"}
              {withdrawal.note ? <> · "{withdrawal.note}"</> : null}.{" "}
              {withdrawal.was_paid
                ? "EBAN will send your payment back. You'll get a notification when the refund is sent."
                : "Your request is back on the board, so other travelers can take it."}
            </p>
          </div>
        )}

        {request.status === "submitted" && (
          <div className="bg-gold/10 border border-gold/30 rounded-2xl p-6 mb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h4 className="font-display text-lg font-semibold text-foreground">Your request is on the open board</h4>
              <p className="font-body text-sm text-slate mt-2">Travelers on your route can claim it. You can also pick a traveler yourself.</p>
            </div>
            <Link to="/sender/trips" className="bg-earth text-gold-light font-body font-semibold text-xs py-3 px-6 rounded-xl hover:opacity-90 whitespace-nowrap">
              Browse trips
            </Link>
          </div>
        )}

        {request.status === "matched" && (
          <div className="bg-blue-500/10 border border-blue-500/30 rounded-2xl p-6 mb-8">
            <h4 className="font-display text-lg font-semibold text-foreground">Waiting for {counterparty?.first_name ?? "the traveler"} to accept</h4>
            <p className="font-body text-sm text-slate mt-2">Nothing to do yet. Once they accept, you'll be asked to pay here. EBAN holds the money until the parcel arrives.</p>
          </div>
        )}

        {request.status === "accepted_by_traveller" && payment?.status === "pending" && (
          <div className="bg-gold/10 border border-gold/30 rounded-2xl p-6 mb-8">
            <h4 className="font-display text-lg font-semibold text-foreground">Payment reported. Waiting for EBAN to confirm it arrived.</h4>
            <p className="font-body text-sm text-slate mt-2">
              Reference <span className="font-mono font-semibold text-foreground">{paymentReference(request.id)}</span> · {money(payment.amount)}. Once confirmed, the traveler can collect your item.
            </p>
          </div>
        )}

        {request.status === "accepted_by_traveller" && !payment && rejection && (
          <div role="alert" className="bg-destructive/10 border border-destructive/30 rounded-2xl p-6 mb-4">
            <h4 className="font-display text-lg font-semibold text-destructive">We couldn't confirm your last payment</h4>
            <p className="font-body text-sm text-foreground mt-2">{rejection.reason}</p>
            <p className="font-body text-sm text-slate mt-2">Check the amount and reference, then pay or send your proof again below.</p>
          </div>
        )}

        {request.status === "accepted_by_traveller" && !payment && (
          <div className="bg-blue-500/10 border border-blue-500/30 rounded-2xl p-6 mb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h4 className="font-display text-lg font-semibold text-foreground">
                {counterparty?.first_name ?? "The traveler"} accepted. Pay to lock it in.
              </h4>
              <p className="font-body text-sm text-slate mt-2">
                EBAN holds your payment and only releases it to the traveler after you confirm you received the item. Chat and the handover contact unlock once payment is confirmed.
              </p>
              <p className="font-body text-sm text-foreground mt-2">
                {payBy ? <>Pay by <strong>{payBy}</strong>, or the match is released.</> : "Unpaid matches are released after 48 hours."}
              </p>
            </div>
            <button
              onClick={() => setPayOpen(true)}
              className="min-h-11 bg-gradient-gold text-accent-foreground font-body font-semibold text-sm px-6 rounded-xl hover:opacity-90 whitespace-nowrap"
            >
              {`Pay ${money(total)}`}
            </button>
          </div>
        )}

        {["paid", "dropped_off", "handed_to_traveller", "in_transit"].includes(request.status) && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-6 mb-8">
            <h4 className="font-display text-lg font-semibold text-emerald-700">{money(payment?.amount ?? price)} is held by EBAN</h4>
            <p className="font-body text-sm text-slate mt-2">
              It stays safe until you confirm receipt. Agree the handover with the traveler in Messages below.
            </p>
            {["handed_to_traveller", "in_transit"].includes(request.status) && (
              <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <p className="font-body text-sm text-slate flex-1">Has the recipient already got it? You can confirm now and pay the traveler.</p>
                <ConfirmAction
                  title="Has the recipient got the parcel?"
                  body={`Only confirm once the person receiving it has the parcel and has checked it. ${counterparty?.first_name ?? "The traveler"} is paid straight away and this can't be undone.`}
                  confirmLabel="Yes, it arrived"
                  keepLabel="Not yet"
                  onConfirm={confirmReceipt}
                  trigger={
                    <button
                      disabled={acting}
                      className="min-h-11 border border-emerald-600 text-emerald-700 font-body font-semibold text-xs px-5 rounded-xl hover:bg-emerald-600/10 disabled:opacity-50 whitespace-nowrap"
                    >
                      {acting ? "Confirming..." : "Confirm receipt"}
                    </button>
                  }
                />
              </div>
            )}
          </div>
        )}

        {!isCancelled && <SenderHandoverCard requestId={request.id} status={request.status} />}

        {request.status === "delivered" && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-6 mb-8 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div>
              <h4 className="font-display text-lg font-semibold text-emerald-700">The traveler says it's delivered</h4>
              <p className="font-body text-sm text-slate mt-2">
                Check the item. Confirming releases {money(price)} to the traveler. If it hasn't arrived, tell us and EBAN keeps holding your payment while we look into it.
              </p>
              {autoReleaseDate(request.delivered_at) && (
                <p className="font-body text-xs text-slate mt-2">
                  If you do nothing, the payment is released automatically on <strong className="text-ink">{autoReleaseDate(request.delivered_at)}</strong>.
                </p>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
              <ReportNotReceivedButton requestId={request.id} onDone={load} />
              <ConfirmAction
                title="Has the recipient got the parcel?"
                body={`Only confirm once the person receiving it has the parcel and has checked it. ${counterparty?.first_name ?? "The traveler"} is paid straight away and this can't be undone.`}
                confirmLabel="Yes, it arrived"
                keepLabel="Not yet"
                onConfirm={confirmReceipt}
                trigger={
                  <button
                    disabled={acting}
                    className="min-h-11 bg-emerald-600 text-white font-body font-bold text-xs uppercase tracking-wider px-6 rounded-xl hover:bg-emerald-700 transition-all shadow-sm disabled:opacity-50 whitespace-nowrap"
                  >
                    {acting ? "Confirming..." : "It arrived: pay the traveler"}
                  </button>
                }
              />
            </div>
          </div>
        )}

        {isDisputed && (
          <div className="bg-destructive/10 border border-destructive/30 rounded-2xl p-6 mb-8">
            <h4 className="font-display text-lg font-semibold text-destructive">Dispute open</h4>
            <p className="font-body text-sm text-slate mt-2">EBAN keeps holding your payment while the team reviews what happened. Use Messages below to add anything that helps.</p>
          </div>
        )}

        {isCancelled && (
          <div className="bg-secondary/60 border border-border rounded-2xl p-6 mb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h4 className="font-display text-lg font-semibold text-foreground">This request was cancelled</h4>
              <p className="font-body text-sm text-slate mt-2">No traveler will carry it. Post a new request if you still want to send it.</p>
            </div>
            <Link to="/sender/new-request" className="min-h-11 inline-flex items-center bg-gradient-gold text-accent-foreground font-body font-semibold text-xs px-6 rounded-xl hover:opacity-90 whitespace-nowrap">
              Post a new request
            </Link>
          </div>
        )}

        {request.status === "completed" && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-6 mb-8">
            <h4 className="font-display text-lg font-semibold text-emerald-700">Delivered and done</h4>
            <p className="font-body text-sm text-slate mt-2">
              {counterparty?.first_name ?? "The traveler"} has been paid.{counterparty && counterparty.my_rating == null ? " Leave a rating below to help other senders." : ""}
            </p>
          </div>
        )}

        {hasTraveler && counterparty && counterparty.counterparty_role === "traveller" && (
          <div className="bg-card rounded-2xl border border-border/80 p-5 mb-8 flex items-center justify-between gap-4">
            <div>
              <p className="font-body text-[10px] uppercase font-semibold text-muted-foreground">Your traveler</p>
              <p className="font-display text-lg font-semibold text-foreground">{counterparty.first_name}</p>
              <ProfileLink requestId={request.id} name={counterparty.first_name} />
              <div className="mt-3"><CallButton requestId={request.id} status={request.status} name={counterparty.first_name} /></div>
            </div>
            <div className="text-right font-body text-xs text-muted-foreground">
              <p className="flex items-center justify-end gap-1">
                <Star className="w-3.5 h-3.5 text-gold" /> {Number(counterparty.rating ?? 0).toFixed(1)} &middot; {counterparty.total_deliveries ?? 0} deliveries
              </p>
              <p className="flex items-center justify-end gap-1 mt-1">
                <ShieldCheck className={`w-3.5 h-3.5 ${counterparty.verified ? "text-emerald-600" : "text-amber-500"}`} />
                {counterparty.verified ? "ID verified" : "ID not verified"}
              </p>
            </div>
          </div>
        )}

        {hasTraveler && <ExtraBagCard requestId={request.id} role="sender" requestStatus={request.status} />}

        {/* Package Specifications Container */}
        <div className="bg-card rounded-2xl border border-border/80 p-8">
          {editing && form ? (
            <form onSubmit={handleSave} className="space-y-5">
              <h3 className="font-display text-2xl font-normal text-foreground">Edit Package Details</h3>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ed-originCountry" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Origin Country</label>
                  <input id="ed-originCountry" required className={fieldClasses} value={form.originCountry} onChange={(e) => setForm({ ...form, originCountry: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="ed-originCity" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Origin City</label>
                  <input id="ed-originCity" required className={fieldClasses} value={form.originCity} onChange={(e) => setForm({ ...form, originCity: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="ed-destinationCountry" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Destination Country</label>
                  <input id="ed-destinationCountry" required className={fieldClasses} value={form.destinationCountry} onChange={(e) => setForm({ ...form, destinationCountry: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="ed-destinationCity" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Destination City</label>
                  <input id="ed-destinationCity" required className={fieldClasses} value={form.destinationCity} onChange={(e) => setForm({ ...form, destinationCity: e.target.value })} />
                </div>
              </div>

              <div>
                <label className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Item Type</label>
                <div className="flex flex-wrap gap-2">
                  {ITEM_TYPES.map((type) => (
                    <button
                      key={type}
                      type="button"
                      className={`px-3.5 py-1.5 rounded-xl font-body text-xs font-semibold border transition-all ${
                        form.itemType === type ? "bg-gradient-gold text-accent-foreground border-transparent" : "bg-card border-border text-muted-foreground hover:border-gold/50"
                      }`}
                      onClick={() => setForm({ ...form, itemType: type })}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="ed-desc" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Item Description</label>
                <textarea id="ed-desc"
                  required
                  rows={3}
                  className={`${fieldClasses} resize-none`}
                  value={form.itemDescription}
                  onChange={(e) => setForm({ ...form, itemDescription: e.target.value })}
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ed-kg" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Weight (kg)</label>
                  <input id="ed-kg" type="number" step="0.1" min="0" required className={fieldClasses} value={form.weightKg} onChange={(e) => setForm({ ...form, weightKg: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="ed-val" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Declared Value (USD $)</label>
                  <input id="ed-val" type="number" step="1" min="0" required className={fieldClasses} value={form.itemValue} onChange={(e) => setForm({ ...form, itemValue: e.target.value })} />
                </div>
              </div>

              <div>
                <label htmlFor="ed-offer" className="font-body text-xs font-semibold uppercase text-foreground mb-1 block">Price you offer the traveler (USD $)</label>
                <input id="ed-offer" type="number" step="0.5" min="0" className={fieldClasses} placeholder="Leave empty to accept the traveler's price per kg. EBAN's service fee is added when you pay." value={form.offeredPrice} onChange={(e) => setForm({ ...form, offeredPrice: e.target.value })} />
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  disabled={saving}
                  className="flex-1 border border-border text-foreground font-body font-semibold py-3.5 rounded-xl text-xs uppercase tracking-wider hover:bg-secondary transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 bg-gradient-gold text-accent-foreground font-body font-semibold py-3.5 rounded-xl text-xs hover:opacity-90 transition-all"
                >
                  {saving ? "Saving Changes..." : "Save Changes"}
                </button>
              </div>
            </form>
          ) : (
            <div>
              <h3 className="font-display text-2xl font-normal text-foreground mb-6">Item details</h3>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
                <div className={inputClasses}>
                  <span className="font-body text-[10px] uppercase font-semibold text-muted-foreground block mb-1">Category</span>
                  <span className="font-body text-sm font-semibold text-foreground">{request.item_type}</span>
                </div>
                <div className={inputClasses}>
                  <span className="font-body text-[10px] uppercase font-semibold text-muted-foreground block mb-1">Weight</span>
                  <span className="font-body text-sm font-semibold text-foreground">{request.weight_kg} kg</span>
                </div>
                <div className={inputClasses}>
                  <span className="font-body text-[10px] uppercase font-semibold text-muted-foreground block mb-1">Declared Value</span>
                  <span className="font-body text-sm font-semibold text-foreground">${request.item_value} USD</span>
                </div>
                <div className={inputClasses}>
                  <span className="font-body text-[10px] uppercase font-semibold text-muted-foreground block mb-1">Needed by</span>
                  <span className="font-body text-sm font-semibold text-foreground">
                    {request.preferred_date ? new Date(request.preferred_date).toLocaleDateString() : "Flexible"}
                  </span>
                </div>
              </div>

              {request.item_description && (
                <div className="mb-6 bg-secondary/30 p-4 rounded-xl border border-border/60">
                  <span className="font-body text-xs font-semibold uppercase text-muted-foreground block mb-1">Item Description</span>
                  <p className="font-body text-sm text-foreground leading-relaxed">{request.item_description}</p>
                </div>
              )}

              {request.special_handling_flags?.length > 0 && (
                <div className="mb-6">
                  <span className="font-body text-xs font-semibold uppercase text-muted-foreground block mb-2">Special Handling Instructions</span>
                  <div className="flex flex-wrap gap-2">
                    {request.special_handling_flags.map((flag) => (
                      <span key={flag} className="px-3 py-1 rounded-xl text-xs font-body font-semibold bg-earth text-gold-light border border-gold/30 capitalize">
                        + {flag.replace("_", " ")}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-gold/10 border border-gold/20 text-gold-dark rounded-xl p-4 font-body text-xs flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-gold shrink-0" />
                <span>EBAN is a marketplace: you and the traveler are responsible for the item and its handover. EBAN holds your payment and only pays the traveler when you confirm it arrived, or automatically 72 hours after delivery unless you report a problem.</span>
              </div>
              {price != null && (
                <p className="font-body text-xs text-muted-foreground mt-4">
                  Total: <strong className="text-foreground">{money(total)}</strong>, including EBAN's service fee
                  {request.agreed_price == null && " (based on your offer; the traveler confirms when they claim it)"}
                </p>
              )}
            </div>
          )}
        </div>

        {hasTraveler && (
          <div className="mt-8 space-y-6">
            <EvidenceGallery requestId={request.id} refreshKey={request.status} />
            <RequestMessages requestId={request.id} status={request.status} otherName={counterparty?.first_name} />
            {request.status === "completed" && (
              <RateCounterparty
                requestId={request.id}
                existingRating={counterparty?.my_rating ?? null}
                who={counterparty?.first_name ?? "the traveler"}
                onDone={load}
              />
            )}
            {IN_FLIGHT.includes(request.status) && (
              <div className="text-center">
                <ReportIssueButton requestId={request.id} onDone={load} />
              </div>
            )}
          </div>
        )}
      </div>
      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-display">Pay {money(total)}</DialogTitle>
            <DialogDescription>Send the money to EBAN, then tell us you've sent it. EBAN holds it until you confirm delivery.</DialogDescription>
          </DialogHeader>
          {!canPay ? (
            <div className="space-y-3 font-body text-sm">
              <p className="text-foreground">Before you pay, finish your ID and face check. It protects you and the traveler.</p>
              <VerificationNudge compact why="so you can pay and hand over your parcel" />
            </div>
          ) : (
          <div className="space-y-4 font-body text-sm">
            <div className="rounded-xl border border-border p-4">
              <div className="flex justify-between font-semibold"><span>Total to send</span><span>{money(total)}</span></div>
              <p className="text-xs text-muted-foreground mt-1">
                Price includes EBAN's service fee.
                {serviceFee > 0 && price != null && serviceFee > Math.round(Number(price) * feeSettings.percent) / 100 && ` Small parcels have a ${money(feeSettings.minimum)} minimum.`}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-secondary/40 p-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Use this reference</p>
              <p className="font-mono text-lg font-bold text-foreground">{request ? paymentReference(request.id) : ""}</p>
            </div>
            {PAYMENT_METHODS.filter((m) => m.details.length > 0).length === 0 ? (
              <p className="rounded-xl border border-destructive/30 bg-destructive/10 text-destructive p-4 text-xs">
                EBAN's payment details haven't been added yet. Please message the EBAN team before sending anything.
              </p>
            ) : (
              PAYMENT_METHODS.filter((m) => m.details.length > 0).map((m) => (
                <div key={m.label} className="rounded-xl border border-border p-4">
                  <p className="font-semibold text-foreground">{m.label}</p>
                  {m.details.map((d) => (
                    <p key={d} className="text-muted-foreground">{d}</p>
                  ))}
                </div>
              ))
            )}
            <ol className="list-decimal pl-5 text-xs text-muted-foreground space-y-1">
              <li>Send exactly {money(total)} and put the reference in the note.</li>
              <li>Attach a screenshot or receipt of the transfer below.</li>
              <li>EBAN checks it against the money received, usually within a few hours.</li>
            </ol>
            {request && PAYMENT_METHODS.some((m) => m.details.length > 0) && (
              <EvidencePicker
                requestId={request.id}
                kind="payment_proof"
                title="Proof of payment"
                hint="A screenshot of the mobile money or bank confirmation showing the amount, date and reference. Only you and the EBAN team can see it."
                buttonLabel={acting ? "Saving..." : "Send proof and confirm I've paid"}
                withNote
                onUploaded={reportPayment}
              />
            )}
          </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default SenderRequestDetail;

