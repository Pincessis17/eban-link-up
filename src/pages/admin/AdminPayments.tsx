import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminNav, ADMIN_SIDEBAR_OFFSET_CLASS } from "@/components/AdminNav";
import { errMsg, money } from "@/lib/marketplace";
import { formatMoney, useCurrency } from "@/lib/currency";
import { paymentReference } from "@/lib/paymentConfig";
import { EvidenceGallery } from "@/components/EvidenceGallery";
import { useLiveRefresh } from "@/lib/liveRefresh";

interface PaymentRow {
  id: string;
  request_id: string;
  amount: number;
  service_fee: number;
  handling_fee?: number;
  refund_amount?: number | null;
  refund_reason?: string | null;
  status: string;
  created_at: string;
  delivery_requests: { origin_city: string; destination_city: string; status: string } | null;
  profiles: { full_name: string | null; email: string | null } | null;
}

const AdminPayments = () => {
  const { rates } = useCurrency();
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [waiting, setWaiting] = useState<{ id: string; origin_city: string; destination_city: string; status: string; matched_at: string | null; sender: string; traveler: string }[]>([]);

  const load = useCallback(async () => {
    await supabase.rpc("expire_stale_matches");
    const { data } = await supabase
      .from("payments")
      .select("*, id, request_id, amount, service_fee, status, created_at, delivery_requests(origin_city, destination_city, status), profiles:sender_id(full_name, email)")
      .in("status", ["pending", "held"])
      .order("created_at", { ascending: false });
    setRows((data as unknown as PaymentRow[]) || []);

    // Matches that have not been paid yet, oldest first. These expire after the payment window.
    const { data: unpaid } = await (supabase as any)
      .from("delivery_requests")
      .select("id, origin_city, destination_city, status, matched_at, sender_id, matched_traveller_id")
      .in("status", ["matched", "accepted_by_traveller"])
      .order("matched_at", { ascending: true });
    const list = (unpaid ?? []) as any[];
    if (list.length === 0) {
      setWaiting([]);
    } else {
      const { data: senders } = await supabase.from("profiles").select("id, full_name").in("id", list.map((r) => r.sender_id));
      const { data: travs } = await supabase.from("traveller_profiles").select("id, name").in("id", list.map((r) => r.matched_traveller_id).filter(Boolean));
      setWaiting(
        list.map((r) => ({
          id: r.id,
          origin_city: r.origin_city,
          destination_city: r.destination_city,
          status: r.status,
          matched_at: r.matched_at,
          sender: senders?.find((s) => s.id === r.sender_id)?.full_name ?? "Sender",
          traveler: travs?.find((t) => t.id === r.matched_traveller_id)?.name ?? "Traveler",
        }))
      );
    }
    setLoading(false);
  }, []);
  useLiveRefresh(load);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (row: PaymentRow, fn: "admin_confirm_payment" | "admin_reject_payment" | "admin_refund_payment", okTitle: string) => {
    if (fn === "admin_refund_payment" && !window.confirm(`Have you already sent ${money(row.refund_amount ?? row.amount)} back to the sender? This tells them their refund was sent.`)) return;
    setBusy(row.id);
    const args = fn === "admin_reject_payment" ? { p_request_id: row.request_id, p_reason: reason.trim() } : { p_request_id: row.request_id };
    const { error } = await (supabase as any).rpc(fn, args);
    setBusy(null);
    if (error) return toast({ title: "Couldn't do that", description: errMsg(error), variant: "destructive" });
    toast({ title: okTitle });
    setRejecting(null);
    setReason("");
    load();
  };

  const cancelled = (r: PaymentRow) => r.delivery_requests?.status === "cancelled";
  const refunds = rows.filter(cancelled);
  // Oldest first: whoever has waited longest gets checked first.
  const pending = rows.filter((r) => r.status === "pending" && !cancelled(r)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const waited = (iso: string) => {
    const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000);
    return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ${h % 24}h ago`;
  };
  const held = rows.filter((r) => r.status === "held" && !cancelled(r));

  const Card = ({ r, actions, refund }: { r: PaymentRow; actions?: boolean; refund?: boolean }) => (
    <div className="p-5 rounded-xl border border-border bg-card flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-4">
      <div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="font-display text-2xl font-bold text-foreground">{money(r.amount)}</span>
            <span className="font-body text-sm font-semibold text-slate">or {formatMoney(r.amount, "MUR", rates)}</span>
            <span className="font-body text-xs text-slate">expected · look for reference</span>
            <span className="font-mono text-sm font-bold text-foreground bg-secondary rounded px-2 py-0.5">{paymentReference(r.request_id)}</span>
            <span className={`font-body text-xs font-semibold px-2.5 py-1 rounded-full ${Date.now() - new Date(r.created_at).getTime() > 6 * 3600000 ? "bg-red-100 text-red-700" : "bg-secondary text-muted-foreground"}`}>
              Reported {waited(r.created_at)}
            </span>
          </div>
        )}
        <p className="font-display text-sm font-bold text-foreground">
          {money(r.amount)}{Number(r.service_fee) > 0 ? ` (incl. ${money(r.service_fee)} EBAN fee${Number(r.handling_fee) > 0 ? ` + ${money(r.handling_fee)} handling` : ""})` : ""} · {r.delivery_requests?.origin_city} → {r.delivery_requests?.destination_city}
        </p>
        <p className="font-body text-sm text-slate mt-2">
          From {r.profiles?.full_name ?? "sender"} ({r.profiles?.email ?? "-"}) · reference{" "}
          <span className="font-mono font-semibold text-foreground">{paymentReference(r.request_id)}</span> · {new Date(r.created_at).toLocaleString()}
        </p>
        {actions && (
          <div className="mt-3 max-w-sm">
            <EvidenceGallery requestId={r.request_id} compact />
            <p className="font-body text-[11px] text-slate mt-1">Check the receipt against the money that actually arrived before confirming.</p>
          </div>
        )}
      </div>
      {actions && (
        <div className="flex gap-2">
          <button
            disabled={busy === r.id}
            onClick={() => act(r, "admin_confirm_payment", "Payment confirmed. The request is now paid.")}
            className="px-4 py-2 rounded-lg bg-green-600 text-white text-xs font-body font-semibold disabled:opacity-50"
          >
            Money received
          </button>
          <button
            disabled={busy === r.id}
            onClick={() => { setRejecting(r.id); setReason(""); }}
            className="px-4 py-2 rounded-lg border border-border text-xs font-body font-semibold text-muted-foreground disabled:opacity-50"
          >
            Not received
          </button>
        </div>
      )}
      {actions && rejecting === r.id && (
        <form
          className="w-full sm:basis-full flex flex-col gap-2"
          onSubmit={(e) => { e.preventDefault(); act(r, "admin_reject_payment", "Payment claim removed. The sender has been told why."); }}
        >
          <label htmlFor={`reject-${r.id}`} className="font-body text-xs font-semibold text-foreground">Why wasn't it accepted? The sender sees this.</label>
          <textarea
            id={`reject-${r.id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={2}
            required
            placeholder="e.g. No payment with this reference arrived yet, or the amount was $20 instead of $34."
            className="w-full bg-background border border-border rounded-lg px-3 py-2 font-body text-sm"
          />
          <div className="flex gap-2">
            <button type="submit" disabled={busy === r.id || reason.trim().length < 3} className="px-4 py-2 rounded-lg bg-destructive text-white text-xs font-body font-semibold disabled:opacity-50">Send reason and remove claim</button>
            <button type="button" onClick={() => setRejecting(null)} className="px-4 py-2 rounded-lg border border-border text-xs font-body font-semibold">Cancel</button>
          </div>
        </form>
      )}
      {refund && (
        <p className="w-full font-body text-sm text-ink">
          <b>Send back {money(r.refund_amount ?? r.amount)}</b> of {money(r.amount)} paid.{" "}
          <span className="text-slate">{r.refund_reason ?? "Full refund (traveler or EBAN cancelled)."}</span>
        </p>
      )}
      {refund && (
        <button
          disabled={busy === r.id}
          onClick={() => act(r, "admin_refund_payment", "Marked refunded. The sender has been told.")}
          className="px-4 py-2 rounded-lg bg-ink text-white text-xs font-body font-semibold disabled:opacity-50"
        >
          I've refunded it
        </button>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <AdminNav />
      <div className={ADMIN_SIDEBAR_OFFSET_CLASS}>
        <div className="container mx-auto px-6 py-10 max-w-3xl">
          <h1 className="font-display text-3xl md:text-[34px] leading-tight text-ink mb-2">Payments</h1>
          <p className="font-body text-sm text-muted-foreground mb-8">
            Senders pay EBAN directly and tap "I've sent the payment". Check your mobile money or bank account for the reference and amount, then confirm.
          </p>

          {loading && <p className="font-body text-sm text-muted-foreground">Loading...</p>}

          {refunds.length > 0 && (
            <>
              <h2 className="font-display text-lg font-semibold mb-1">Refund needed ({refunds.length})</h2>
              <p className="font-body text-xs text-muted-foreground mb-3">
                The traveler stepped back or the request was cancelled after the sender paid. Send the money back to the sender, then mark it refunded.
              </p>
              <div className="grid gap-3 mb-10">
                {refunds.map((r) => <div key={r.id}>{Card({ r, refund: true })}</div>)}
              </div>
            </>
          )}

          <h2 className="font-display text-lg font-semibold mb-3">Waiting for you to confirm ({pending.length})</h2>
          <div className="grid gap-3 mb-10">
            {!loading && pending.length === 0 && (
              <p className="font-body text-sm text-muted-foreground bg-card p-6 rounded-2xl border border-border">Nothing to confirm.</p>
            )}
            {pending.map((r) => (
              <div key={r.id}>{Card({ r, actions: true })}</div>
            ))}
          </div>

          <h2 className="font-display text-lg font-semibold mb-1">Matched, not paid yet ({waiting.length})</h2>
          <p className="font-body text-xs text-muted-foreground mb-3">
            Chat stays locked until payment. Matches still unpaid after 48 hours are released automatically. Many stalled
            matches with the same people can mean a deal moved off EBAN.
          </p>
          <div className="grid gap-3 mb-10">
            {!loading && waiting.length === 0 && (
              <p className="font-body text-sm text-muted-foreground bg-card p-6 rounded-2xl border border-border">No unpaid matches.</p>
            )}
            {waiting.map((w) => {
              const hrs = w.matched_at ? Math.floor((Date.now() - new Date(w.matched_at).getTime()) / 3600000) : 0;
              return (
                <div key={w.id} className="p-4 rounded-xl border border-border bg-card flex items-center justify-between gap-4">
                  <div>
                    <p className="font-display text-sm font-bold text-foreground">{w.origin_city} → {w.destination_city}</p>
                    <p className="font-body text-sm text-slate mt-2">{w.sender} with {w.traveler} · {w.status === "matched" ? "waiting for traveler" : "accepted, waiting for payment"}</p>
                  </div>
                  <span className={`font-body text-xs font-semibold px-3 py-1 rounded-full ${hrs >= 24 ? "bg-red-100 text-red-700" : "bg-secondary text-muted-foreground"}`}>
                    {hrs}h ago
                  </span>
                </div>
              );
            })}
          </div>

          <h2 className="font-display text-lg font-semibold mb-3">Held for travelers ({held.length})</h2>
          <p className="font-body text-xs text-muted-foreground mb-3">Money you are holding. After the sender confirms delivery, pay the traveler in the Payout Console.</p>
          <div className="grid gap-3">
            {held.map((r) => (
              <div key={r.id}>{Card({ r })}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminPayments;
