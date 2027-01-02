import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminPage, adminCard, adminLabel } from "@/components/AdminPage";
import { errMsg, money } from "@/lib/marketplace";
import { formatMoney, refundText, useCurrency } from "@/lib/currency";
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
  /** Rupees to $1 when the sender paid. */
  mur_rate?: number | null;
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
  const [pick, setPick] = useState<string | null>(null);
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
    if (fn === "admin_refund_payment" && !window.confirm(`Have you already sent ${refundText(row.refund_amount ?? row.amount, row.mur_rate, rates)} back to the sender? This tells them their refund was sent.`)) return;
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
      {refund && <div className="w-full max-w-sm"><EvidenceGallery requestId={r.request_id} only="refusal_photo" compact /></div>}
      {refund && (
        <p className="w-full font-body text-sm text-ink">
          <b>Send back {refundText(r.refund_amount ?? r.amount, r.mur_rate, rates)}</b> of {refundText(r.amount, r.mur_rate, rates)} paid.{" "}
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

  const sel = pending.find((r) => r.id === pick) ?? pending[0] ?? null;
  const travelerGets = (r: PaymentRow) => Number(r.amount) - Number(r.service_fee ?? 0) - Number(r.handling_fee ?? 0);
  return (
    <AdminPage title="Payments to confirm" sub="Check the receipt against the money that actually arrived before confirming.">
      {loading && <p className="font-body text-sm text-slate">Loading…</p>}
      {!loading && pending.length === 0 && <p className={`${adminCard} p-6 font-body text-[15px] text-slate`}>Nothing to confirm.</p>}
      {pending.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
          <div className={`${adminCard} overflow-hidden`}>
            <div className="grid grid-cols-[1fr_auto_auto_auto] gap-3 border-b border-line px-4 py-3">
              {["Sender", "Ref", "Expected", "Sent"].map((h) => <span key={h} className={adminLabel}>{h}</span>)}
            </div>
            <ul>
              {pending.map((r) => {
                const on = sel?.id === r.id;
                return (
                  <li key={r.id}>
                    <button type="button" onClick={() => { setPick(r.id); setRejecting(null); }} aria-pressed={on}
                      className={`grid w-full grid-cols-[1fr_auto_auto_auto] items-center gap-3 border-b border-line px-4 py-3 text-left last:border-0 ${on ? "bg-[#FFF8E8]" : "hover:bg-paper"}`}>
                      <span className="min-w-0"><span className="block truncate font-body text-[14px] font-bold text-ink">{r.profiles?.full_name ?? "Sender"}</span><span className="block font-body text-[12px] text-slate">{r.delivery_requests?.origin_city} → {r.delivery_requests?.destination_city}</span></span>
                      <span className="font-body text-[13px] font-bold text-ink">{paymentReference(r.request_id)}</span>
                      <span className="font-body text-[14px] font-bold text-ink">{money(r.amount)}</span>
                      <span className={`font-body text-[12px] ${Date.now() - new Date(r.created_at).getTime() > 6 * 3600000 ? "font-bold text-[#A33327]" : "text-slate"}`}>{waited(r.created_at)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          {sel && (
            <section className={`${adminCard} p-5`} aria-label="Payment to check">
              <div className="flex items-start justify-between gap-3">
                <div><p className="font-body text-[18px] font-bold text-ink">{sel.profiles?.full_name ?? "Sender"} · {paymentReference(sel.request_id)}</p><p className="font-body text-[13px] text-slate">Bank transfer · {sel.profiles?.email}</p></div>
                <span className="rounded-full bg-[#F5E3B5] px-3 py-1 font-body text-[12px] font-bold text-[#7A5A10]">Waiting for you</span>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                <div className="overflow-hidden rounded-xl border border-line bg-paper"><EvidenceGallery requestId={sel.request_id} compact /></div>
                <div>
                  <dl className="divide-y divide-line font-body text-[14px]">
                    {[["Look for reference", paymentReference(sel.request_id)], ["Expected", `${money(sel.amount)} · or ${formatMoney(sel.amount, "MUR", rates)}`], ["Traveler gets", money(travelerGets(sel))], ["Handling + EBAN fee", money(Number(sel.service_fee ?? 0) + Number(sel.handling_fee ?? 0))]].map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3 py-2.5"><dt className="text-slate">{k}</dt><dd className="text-right font-bold text-ink">{v}</dd></div>
                    ))}
                  </dl>
                  <p className="mt-3 rounded-xl bg-[#F5EFE3] p-3 font-body text-[13px] text-ink">Open your bank app and check <b>{money(sel.amount)}</b> arrived with reference <b>{paymentReference(sel.request_id)}</b>.</p>
                </div>
              </div>
              {rejecting === sel.id ? (
                <form className="mt-4 space-y-2" onSubmit={(e) => { e.preventDefault(); act(sel, "admin_reject_payment", "Payment not accepted. The sender has been told."); }}>
                  <label htmlFor="rej" className={adminLabel}>Why? The sender sees this</label>
                  <input id="rej" value={reason} onChange={(e) => setReason(e.target.value)} className="h-11 w-full rounded-xl border border-line px-3 font-body text-[14px]" placeholder="e.g. No money arrived with this reference" />
                  <div className="flex gap-2">
                    <button type="submit" disabled={busy === sel.id || reason.trim().length < 3} className="min-h-11 flex-1 rounded-xl bg-[#A33327] font-body text-[14px] font-bold text-white disabled:opacity-50">Send reason</button>
                    <button type="button" onClick={() => setRejecting(null)} className="min-h-11 rounded-xl border border-ink px-4 font-body text-[14px] font-bold">Back</button>
                  </div>
                </form>
              ) : (
                <div className="mt-4 grid gap-2 sm:grid-cols-[1.4fr_1fr]">
                  <button type="button" disabled={busy === sel.id} onClick={() => act(sel, "admin_confirm_payment", "Payment confirmed. The sender and agent are told.")} className="min-h-12 rounded-xl bg-brass font-body text-[15px] font-bold text-ink disabled:opacity-50">Money arrived: confirm payment</button>
                  <button type="button" onClick={() => setRejecting(sel.id)} className="min-h-12 rounded-xl border-[1.5px] border-[#A33327] font-body text-[15px] font-bold text-[#A33327]">Not accepted</button>
                </div>
              )}
              <p className="mt-2 font-body text-[12px] text-slate">Confirming tells the sender, and asks the Accra agent to set a drop-off time.</p>
            </section>
          )}
        </div>
      )}

      {refunds.length > 0 && (
        <section className="mt-10">
          <h2 className="font-body text-[17px] font-bold text-ink">Refund needed ({refunds.length})</h2>
          <p className="mb-3 font-body text-[13px] text-slate">Send the money back to the sender, then mark it refunded.</p>
          <div className="grid gap-3">{refunds.map((r) => <div key={r.id}>{Card({ r, refund: true })}</div>)}</div>
        </section>
      )}

      <section className="mt-10">
          <h2 className="font-body text-[17px] font-bold text-ink mb-1">Matched, not paid yet ({waiting.length})</h2>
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

          <h2 className="font-body text-[17px] font-bold text-ink mb-3">Held for travelers ({held.length})</h2>
          <p className="font-body text-xs text-muted-foreground mb-3">Money you are holding. After the sender confirms delivery, pay the traveler in the Payout Console.</p>
          <div className="grid gap-3">
            {held.map((r) => (
              <div key={r.id}>{Card({ r })}</div>
            ))}
          </div>
      </section>
    </AdminPage>
  );
};

export default AdminPayments;
