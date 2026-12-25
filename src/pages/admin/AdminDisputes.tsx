// AD6 · Disputes: EBAN keeps holding the money while you decide.
import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminPage, adminCard, adminLabel, usdAdmin } from "@/components/AdminPage";
import { errMsg } from "@/lib/marketplace";
import { paymentReference } from "@/lib/paymentConfig";
import { EvidenceGallery } from "@/components/EvidenceGallery";
import { useLiveRefresh } from "@/lib/liveRefresh";

type Row = {
  id: string; request_id: string; reason: string; kind: string; status: string; resolution: string | null; admin_note: string | null; created_at: string;
  title: string; route: string; sender: string; traveler: string; held: number | null; price: number | null; payout: string;
  wAccra: number | null; wArrival: number | null; seal: string | null; sealIntact: boolean | null;
};

const OUTCOMES = [
  { key: "release", label: "Item arrived: pay the traveler", style: "border-2 border-forest text-forest hover:bg-forest/5" },
  { key: "refund", label: "Not delivered: refund the sender", style: "bg-brass text-ink shadow-[0_10px_24px_-14px_rgba(212,160,23,.9)] hover:brightness-105" },
  { key: "back_to_delivered", label: "Send back to sender to confirm", style: "border-2 border-ink text-ink hover:bg-ink/5" },
] as const;

const chipFor = (r: Row) =>
  r.sealIntact === false ? { t: "Seal broken at arrivals", c: "bg-[#FBE9E4] text-kente" }
  : r.kind === "not_received" ? { t: "Item not received", c: "bg-[#FBE9E4] text-kente" }
  : { t: "Issue reported", c: "bg-paper-2 text-ink" };

const AdminDisputes = () => {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [showResolved, setShowResolved] = useState(false);

  const load = useCallback(async () => {
    const { data: ds } = await (supabase as any).from("disputes").select("*").order("created_at", { ascending: false });
    const list = (ds ?? []) as any[];
    if (list.length === 0) {
      setRows([]);
      setLoading(false);
      return;
    }
    const ids = list.map((d) => d.request_id);
    const [{ data: reqs }, { data: pays }, { data: checks }] = await Promise.all([
      supabase.from("delivery_requests").select("id, origin_city, destination_city, agreed_price, sender_id, matched_traveller_id, item_type, weight_kg").in("id", ids),
      supabase.from("payments").select("request_id, amount, status").in("request_id", ids),
      (supabase as any).from("parcel_checks").select("request_id, weight_kg, arrival_weight_kg, seal_number, seal_intact").in("request_id", ids),
    ]);
    const senderIds = [...new Set((reqs ?? []).map((r: any) => r.sender_id))];
    const travIds = [...new Set((reqs ?? []).map((r: any) => r.matched_traveller_id).filter(Boolean))] as string[];
    const [{ data: senders }, { data: travs }] = await Promise.all([
      supabase.from("profiles").select("id, full_name").in("id", senderIds),
      supabase.from("traveller_profiles").select("id, name, payout_method, payout_account_name, payout_account_number, payout_provider").in("id", travIds),
    ]);
    setRows(
      list.map((d) => {
        const r: any = (reqs ?? []).find((x: any) => x.id === d.request_id);
        const t: any = (travs ?? []).find((x: any) => x.id === r?.matched_traveller_id);
        const pay: any = (pays ?? []).find((p: any) => p.request_id === d.request_id);
        const c: any = ((checks as any[]) ?? []).find((x) => x.request_id === d.request_id);
        return {
          id: d.id, request_id: d.request_id, reason: d.reason, kind: d.kind ?? "general", status: d.status, resolution: d.resolution,
          admin_note: d.admin_note, created_at: d.created_at,
          title: [r?.item_type, r?.weight_kg ? `${r.weight_kg} kg` : null, paymentReference(d.request_id)].filter(Boolean).join(" · "),
          route: r ? `${r.origin_city} → ${r.destination_city}` : "Unknown route",
          sender: (senders ?? []).find((s: any) => s.id === r?.sender_id)?.full_name ?? "Sender",
          traveler: t?.name ?? "Traveler",
          held: pay ? Number(pay.amount) : null,
          price: r?.agreed_price != null ? Number(r.agreed_price) : null,
          payout: t?.payout_account_number ? `${t.payout_provider ?? (t.payout_method === "mobile_money" ? "Mobile money" : "Bank")} · ${t.payout_account_name ?? ""} · ${t.payout_account_number}` : "No payout details yet",
          wAccra: c?.weight_kg != null ? Number(c.weight_kg) : null,
          wArrival: c?.arrival_weight_kg != null ? Number(c.arrival_weight_kg) : null,
          seal: c?.seal_number ?? null,
          sealIntact: c?.seal_intact ?? null,
        };
      }),
    );
    setLoading(false);
  }, []);
  useLiveRefresh(load);
  useEffect(() => {
    load();
  }, [load]);

  const resolve = async (row: Row, outcome: string) => {
    const ask =
      outcome === "refund" ? `Refund ${row.sender}? The payment is marked refunded; you send the money back yourself.`
      : outcome === "release" ? `Pay ${row.traveler}? They'll show up in Payouts.`
      : `Send it back to ${row.sender} to confirm they got it?`;
    if (!window.confirm(ask)) return;
    setBusy(row.id);
    const { error } = await supabase.rpc("admin_resolve_dispute" as any, { p_request_id: row.request_id, p_outcome: outcome, p_note: notes[row.id] ?? "" } as any);
    setBusy(null);
    if (error) return toast({ title: "Couldn't resolve", description: errMsg(error), variant: "destructive" });
    toast({ title: outcome === "refund" ? "Marked refunded. Send the money back to the sender yourself." : outcome === "release" ? "Released. The traveler now shows in Payouts." : "Sent back to the sender." });
    load();
  };

  const open = rows.filter((r) => r.status === "open" || r.status === "under_review");
  const done = rows.filter((r) => !(r.status === "open" || r.status === "under_review"));

  return (
    <AdminPage title="Disputes" sub="EBAN keeps holding the money while you decide.">
      {loading && <p className="font-body text-sm text-slate">Loading…</p>}
      {!loading && open.length === 0 && <div className={`${adminCard} p-8 text-center font-body text-[15px] text-slate`}>No open disputes.</div>}

      <div className="space-y-5">
        {open.map((r) => {
          const chip = chipFor(r);
          const lighter = r.wAccra != null && r.wArrival != null && r.wArrival < r.wAccra - 0.05;
          return (
            <article key={r.id} className={`${adminCard} max-w-[960px] p-5 md:p-6`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-body text-[19px] font-extrabold text-ink">{r.title}</p>
                  <p className="font-body text-[13px] text-slate">{r.sender} (sender) · traveler {r.traveler} · {r.route} · opened {new Date(r.created_at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</p>
                </div>
                <span className={`rounded-full px-3 py-1.5 font-body text-[12px] font-bold ${chip.c}`}>{chip.t}</span>
              </div>

              <p className="mt-4 whitespace-pre-wrap rounded-2xl bg-paper p-4 font-body text-[15px] text-ink">{r.reason}</p>

              <div className="mt-4">
                <EvidenceGallery requestId={r.request_id} compact />
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-paper-2 p-3"><p className={adminLabel}>Weight in Accra</p><p className="font-body text-[16px] font-bold text-ink">{r.wAccra != null ? `${r.wAccra} kg` : "–"}</p></div>
                <div className="rounded-xl bg-paper-2 p-3"><p className={adminLabel}>At arrivals</p><p className={`font-body text-[16px] font-bold ${lighter ? "text-kente" : "text-ink"}`}>{r.wArrival != null ? `${r.wArrival} kg` : "–"}</p></div>
                <div className="rounded-xl bg-paper-2 p-3"><p className={adminLabel}>Seal</p><p className={`font-body text-[16px] font-bold ${r.sealIntact === false ? "text-kente" : "text-ink"}`}>{r.seal ?? "–"}{r.sealIntact === false ? " · broken" : r.sealIntact ? " · intact" : ""}</p></div>
                <div className="rounded-xl bg-ink p-3 text-paper"><p className="font-body text-[11px] font-extrabold uppercase tracking-[0.14em] text-paper/70">Money held</p><p className="font-display text-[20px] text-brass">{r.held != null ? usdAdmin(r.held) : "–"}</p></div>
              </div>
              <p className="mt-3 font-body text-[13px] text-slate">Traveler's part {r.price != null ? usdAdmin(r.price) : "–"} · pay to: {r.payout}</p>

              <label htmlFor={`note-${r.id}`} className="sr-only">Note for your records</label>
              <textarea
                id={`note-${r.id}`}
                rows={2}
                value={notes[r.id] ?? ""}
                onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                placeholder="Note for your records (optional)"
                className="mt-4 w-full resize-none rounded-xl border border-line bg-white px-3 py-2.5 font-body text-[14px] text-ink focus:border-ink focus:outline-none"
              />
              <div className="mt-4 grid gap-3 md:grid-cols-3">
                {OUTCOMES.map((o) => (
                  <button key={o.key} disabled={busy === r.id} onClick={() => resolve(r, o.key)} className={`min-h-[52px] rounded-2xl px-4 font-body text-[14px] font-bold disabled:opacity-50 ${o.style}`}>
                    {o.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 font-body text-[12px] text-slate">A refund only marks the payment refunded. You send the money back yourself.</p>
            </article>
          );
        })}
      </div>

      {done.length > 0 && (
        <div className="mt-8">
          <button onClick={() => setShowResolved((v) => !v)} className="inline-flex min-h-11 items-center gap-2 font-display text-[22px] text-ink">
            Resolved ({done.length}) <ChevronDown className={`h-5 w-5 transition-transform ${showResolved ? "rotate-180" : ""}`} aria-hidden />
          </button>
          {showResolved && (
            <div className={`${adminCard} mt-3 divide-y divide-line`}>
              {done.map((r) => (
                <div key={r.id} className="px-5 py-3 font-body text-[14px]">
                  <p className="font-bold text-ink">{r.title} · {r.resolution === "release" ? "Traveler paid" : r.resolution === "refund" ? "Sender refunded" : "Sent back to sender"}</p>
                  <p className="text-[13px] text-slate">{r.reason}</p>
                  {r.admin_note && <p className="text-[13px] text-ink">Note: {r.admin_note}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </AdminPage>
  );
};

export default AdminDisputes;
