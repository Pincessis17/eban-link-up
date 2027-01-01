// AD4 · Traveler payouts: who's owed, where to send it, then "I've paid them".
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Landmark, MessageCircle, Smartphone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminPage, adminCard, adminLabel, usdAdmin } from "@/components/AdminPage";
import { CopyButton } from "@/components/CopyButton";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { errMsg } from "@/lib/marketplace";
import { paymentReference } from "@/lib/paymentConfig";
import { waHref } from "@/lib/maps";

type Traveler = { name: string | null; phone: string | null; payout_method: string | null; payout_account_name: string | null; payout_account_number: string | null; payout_provider: string | null };
type Payout = {
  id: string;
  request_id: string;
  amount: number;
  status: string;
  created_at: string;
  traveller_profiles: Traveler | null;
  delivery_requests: { origin_city: string; destination_city: string; item_type: string | null; weight_kg: number | null; status?: string } | null;
};
type Missing = { id: string; name: string | null; phone: string | null; parcels: number };

const waiting = (iso: string) => {
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000);
  return h < 1 ? "just now" : h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`;
};
const masked = (n: string) => (n.length > 4 ? `••• ${n.slice(-4)}` : n);

const AdminPayouts = () => {
  const [rows, setRows] = useState<Payout[]>([]);
  const [missing, setMissing] = useState<Missing[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await (supabase as any)
      .from("payouts")
      .select(
        "id, request_id, amount, status, created_at, traveller_profiles:traveller_id(name, phone, payout_method, payout_account_name, payout_account_number, payout_provider), delivery_requests:request_id(origin_city, destination_city, item_type, weight_kg, status)",
      )
      .order("created_at", { ascending: true });
    setRows((data as Payout[]) ?? []);
    const { data: booked } = await (supabase as any)
      .from("delivery_requests")
      .select("id, traveller_profiles:matched_traveller_id(id, name, phone, payout_account_number)")
      .in("status", ["accepted_by_traveller", "paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered"]);
    const by = new Map<string, Missing>();
    for (const r of (booked ?? []) as any[]) {
      const t = r.traveller_profiles;
      if (!t || t.payout_account_number) continue;
      const cur = by.get(t.id) ?? { id: t.id, name: t.name, phone: t.phone, parcels: 0 };
      cur.parcels += 1;
      by.set(t.id, cur);
    }
    setMissing([...by.values()]);
    setLoading(false);
  }, []);
  useLiveRefresh(load);
  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (p: Payout, status: "paid" | "failed" | "pending") => {
    if (status === "paid" && !window.confirm(`Have you already sent ${usdAdmin(p.amount)} to ${p.traveller_profiles?.name ?? "the traveler"}? They'll be told it's on its way.`)) return;
    setBusy(p.id);
    const { error } = await supabase.from("payouts").update({ status }).eq("id", p.id);
    setBusy(null);
    if (error) return toast({ title: "Couldn't update the payout", description: errMsg(error), variant: "destructive" });
    toast({ title: status === "paid" ? "Marked paid. The traveler has been told." : status === "failed" ? "Marked as failed." : "Back on the to-pay list." });
    load();
  };

  const toPay = rows.filter((r) => r.status === "pending" || r.status === "processing" || r.status === "failed");
  const paid = rows.filter((r) => r.status === "paid");
  const owed = toPay.reduce((s, r) => s + Number(r.amount || 0), 0);
  const owedPeople = new Set(toPay.map((r) => r.traveller_profiles?.name ?? r.id)).size;
  const paidTotal = paid.reduce((s, r) => s + Number(r.amount || 0), 0);
  const noDetails = new Set([...missing.map((m) => m.id), ...toPay.filter((r) => !r.traveller_profiles?.payout_account_number).map((r) => r.traveller_profiles?.name ?? r.id)]).size;

  const wa = (phone: string | null, name: string | null) =>
    phone ? waHref(phone, `Hi ${name?.split(" ")[0] ?? ""}, it's EBAN. Please add your bank details on your Earnings page in the EBAN app so we can send your money.`) : null;

  return (
    <AdminPage title="Traveler payouts" sub={`Send the money, put the reference in the note, then tap "I've paid them".`}>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl bg-ink p-5 text-paper">
          <p className="font-body text-[11px] font-extrabold uppercase tracking-[0.12em] text-paper/70">Total owed</p>
          <p className="mt-1 font-display text-[36px] leading-tight text-brass">{usdAdmin(owed)}</p>
          <p className="font-body text-[13px] text-paper/75">{owedPeople} traveler{owedPeople === 1 ? "" : "s"} · {toPay.length} parcel{toPay.length === 1 ? "" : "s"}</p>
        </div>
        <div className={`${adminCard} p-5`}>
          <p className={adminLabel}>Paid so far</p>
          <p className="mt-1 font-display text-[36px] leading-tight text-ink">{usdAdmin(paidTotal)}</p>
          <p className="font-body text-[13px] text-slate">{paid.length} parcel{paid.length === 1 ? "" : "s"}</p>
        </div>
        <div className={`rounded-2xl p-5 ${noDetails ? "bg-[#FFF3D6] text-brass-deep" : "border border-line bg-white text-ink"}`}>
          <p className="font-body text-[11px] font-extrabold uppercase tracking-[0.12em] opacity-80">Missing bank details</p>
          <p className="mt-1 font-display text-[36px] leading-tight">{noDetails}</p>
          <p className="font-body text-[13px] opacity-80">They see a reminder in the app</p>
        </div>
      </div>

      <h2 className="mb-3 mt-8 font-display text-[22px] text-ink">To pay ({toPay.length})</h2>
      {loading ? (
        <p className="font-body text-sm text-slate" role="status">Loading…</p>
      ) : toPay.length === 0 ? (
        <div className={`${adminCard} p-8 text-center font-body text-[15px] text-slate`}>Nobody is waiting to be paid.</div>
      ) : (
        <div className={`${adminCard} divide-y divide-line overflow-hidden`}>
          <div className="hidden grid-cols-[1.2fr_1.4fr_110px_200px] gap-4 bg-paper/60 px-5 py-3 md:grid">
            {["Traveler · for", "Send to", "Amount", ""].map((h) => <p key={h} className={adminLabel}>{h}</p>)}
          </div>
          {toPay.map((r) => {
            const t = r.traveller_profiles;
            const momo = t?.payout_method === "mobile_money";
            const old = Date.now() - new Date(r.created_at).getTime() > 24 * 3600000;
            const d = r.delivery_requests;
            const ref = paymentReference(r.request_id);
            const isOpen = open === r.id;
            return (
              <div key={r.id} className={r.status === "failed" ? "bg-[#FBE9E4]/40" : ""}>
                <div className="grid gap-3 px-5 py-4 md:grid-cols-[1.2fr_1.4fr_110px_200px] md:items-center md:gap-4">
                  <div className="min-w-0">
                    <p className="font-body text-[15px] font-bold text-ink">{t?.name ?? "Traveler"}</p>
                    <p className="font-body text-[12px] text-slate">
                      {[d?.status === "cancelled" ? "Wasted trip, refused at drop-off" : null, d?.item_type, d?.weight_kg ? `${d.weight_kg} kg` : null, d ? `${d.origin_city} → ${d.destination_city}` : null].filter(Boolean).join(" · ")}
                    </p>
                    <p className={`mt-1 inline-block rounded-full px-2 py-0.5 font-body text-[11px] font-bold ${old ? "bg-red-100 text-red-700" : "bg-paper-2 text-slate"}`}>
                      Waiting {waiting(r.created_at)}{r.status === "failed" ? " · last transfer failed" : ""}
                    </p>
                  </div>
                  <div className="min-w-0 font-body text-[14px]">
                    {t?.payout_account_number ? (
                      <button type="button" onClick={() => setOpen(isOpen ? null : r.id)} className="text-left">
                        <span className="flex items-center gap-1.5 font-bold text-ink">
                          {momo ? <Smartphone className="h-4 w-4" aria-hidden /> : <Landmark className="h-4 w-4" aria-hidden />}
                          {t.payout_provider ?? (momo ? "Mobile money" : "Bank")} · {t.payout_account_name ?? t.name}
                        </span>
                        <span className="block text-[12px] text-slate">
                          {momo ? "Number" : "Account"} {isOpen ? t.payout_account_number : masked(t.payout_account_number)} · ref <span className="font-mono font-bold text-ink">{ref}</span>{" "}
                          <span className="font-bold text-brass-deep underline">{isOpen ? "hide" : "show"}</span>
                        </span>
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#F7E7BE] px-2.5 py-1 text-[12px] font-bold text-brass-deep">No bank details yet</span>
                        {wa(t?.phone ?? null, t?.name ?? null) && (
                          <a href={wa(t?.phone ?? null, t?.name ?? null)!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-forest underline">
                            <MessageCircle className="h-4 w-4" aria-hidden /> Remind on WhatsApp
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="font-display text-[22px] text-ink">{usdAdmin(r.amount)}</p>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <button onClick={() => setStatus(r, "paid")} disabled={busy === r.id || !t?.payout_account_number} className="min-h-11 rounded-xl bg-ink px-4 font-body text-[14px] font-bold text-paper hover:brightness-125 disabled:opacity-40">
                      I've paid them
                    </button>
                    {r.status !== "failed" ? (
                      <button onClick={() => setStatus(r, "failed")} disabled={busy === r.id} className="min-h-11 rounded-xl border border-line px-3 font-body text-[13px] font-bold text-slate hover:text-kente disabled:opacity-50">
                        Failed
                      </button>
                    ) : (
                      <button onClick={() => setStatus(r, "pending")} disabled={busy === r.id} className="min-h-11 rounded-xl border border-line px-3 font-body text-[13px] font-bold text-slate disabled:opacity-50">
                        Try again
                      </button>
                    )}
                  </div>
                </div>
                {isOpen && t?.payout_account_number && (
                  <div className="mx-5 mb-4 grid gap-3 rounded-2xl bg-paper p-4 font-body text-[14px] sm:grid-cols-3">
                    <div className="flex items-center justify-between gap-2 sm:block">
                      <div><p className={adminLabel}>{momo ? "Number" : "Account number"}</p><p className="font-mono font-bold text-ink break-all">{t.payout_account_number}</p></div>
                      <CopyButton value={t.payout_account_number} label="account number" />
                    </div>
                    <div><p className={adminLabel}>Name on account</p><p className="font-bold text-ink">{t.payout_account_name ?? "–"}</p></div>
                    <div className="flex items-center justify-between gap-2 sm:block">
                      <div><p className={adminLabel}>Reference for the note</p><p className="font-mono font-bold text-ink">{ref}</p></div>
                      <CopyButton value={ref} label="reference" />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {missing.length > 0 && (
        <div className="mt-6 rounded-2xl border-2 border-[#F2D27E] bg-[#FFF8E6] p-4 font-body">
          <p className="flex items-center gap-2 font-bold text-brass-deep"><AlertTriangle className="h-4 w-4" aria-hidden /> Carrying a parcel, no bank details yet</p>
          <ul className="mt-2 space-y-1.5 text-[14px] text-ink">
            {missing.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span><b>{m.name ?? "Traveler"}</b> · {m.parcels} parcel{m.parcels === 1 ? "" : "s"}</span>
                {wa(m.phone, m.name) && (
                  <a href={wa(m.phone, m.name)!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] font-bold text-forest underline">
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden /> Remind on WhatsApp
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <h2 className="mb-3 mt-8 font-display text-[22px] text-ink">Paid recently</h2>
      {paid.length === 0 ? (
        <p className="font-body text-[14px] text-slate">Nothing paid yet.</p>
      ) : (
        <div className={`${adminCard} divide-y divide-line`}>
          {[...paid].reverse().slice(0, 20).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 font-body text-[14px]">
              <span><b className="text-ink">{usdAdmin(r.amount)}</b> to {r.traveller_profiles?.name ?? "Traveler"} · {r.delivery_requests?.origin_city} → {r.delivery_requests?.destination_city}</span>
              <span className="rounded-full bg-[#E3F0E8] px-3 py-1 text-[12px] font-bold text-forest">Paid</span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-4 font-body text-[12px] text-slate">The name on the account should match the traveler's ID.</p>
    </AdminPage>
  );
};

export default AdminPayouts;
