import { useEffect, useState, useCallback } from "react";
import { Smartphone, Landmark, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminNav, ADMIN_SIDEBAR_OFFSET_CLASS } from "@/components/AdminNav";
import { CopyButton } from "@/components/CopyButton";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { errMsg, money } from "@/lib/marketplace";
import { paymentReference } from "@/lib/paymentConfig";

type Traveler = {
  name: string | null;
  phone: string | null;
  payout_method: string | null;
  payout_account_name: string | null;
  payout_account_number: string | null;
  payout_provider: string | null;
};
type Payout = {
  id: string;
  request_id: string;
  amount: number;
  status: string;
  created_at: string;
  traveller_profiles: Traveler | null;
  delivery_requests: { origin_city: string; destination_city: string } | null;
};

const ago = (iso: string) => {
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000);
  return h < 1 ? "just now" : h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
};

/**
 * Traveler payouts. A payout is created automatically when the sender confirms receipt (or the payment
 * auto-releases). Send the money by mobile money or bank, then tick it off: the traveler is notified.
 */
const AdminPayouts = () => {
  const [rows, setRows] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  // Travelers carrying a booked parcel who haven't said where to send their money yet.
  const [missing, setMissing] = useState<{ id: string; name: string | null; phone: string | null; parcels: number }[]>([]);

  const load = useCallback(async () => {
    const { data } = await (supabase as any)
      .from("payouts")
      .select(
        "id, request_id, amount, status, created_at, traveller_profiles:traveller_id(name, phone, payout_method, payout_account_name, payout_account_number, payout_provider), delivery_requests:request_id(origin_city, destination_city)",
      )
      .order("created_at", { ascending: true });
    setRows((data as Payout[]) ?? []);
    const { data: booked } = await (supabase as any)
      .from("delivery_requests")
      .select("id, traveller_profiles:matched_traveller_id(id, name, phone, payout_account_number)")
      .in("status", ["accepted_by_traveller", "paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered"]);
    const byTraveler = new Map<string, { id: string; name: string | null; phone: string | null; parcels: number }>();
    for (const r of (booked ?? []) as any[]) {
      const t = r.traveller_profiles;
      if (!t || t.payout_account_number) continue;
      const cur = byTraveler.get(t.id) ?? { id: t.id, name: t.name, phone: t.phone, parcels: 0 };
      cur.parcels += 1;
      byTraveler.set(t.id, cur);
    }
    setMissing([...byTraveler.values()]);
    setLoading(false);
  }, []);
  useLiveRefresh(load);
  useEffect(() => { load(); }, [load]);

  const setStatus = async (p: Payout, status: "paid" | "failed" | "pending") => {
    if (status === "paid" && !window.confirm(`Have you already sent ${money(p.amount)} to ${p.traveller_profiles?.name ?? "the traveler"}? They'll be told it's on its way.`)) return;
    setBusy(p.id);
    const { error } = await supabase.from("payouts").update({ status }).eq("id", p.id);
    setBusy(null);
    if (error) { toast({ title: "Couldn't update the payout", description: errMsg(error), variant: "destructive" }); return; }
    toast({ title: status === "paid" ? "Marked paid. The traveler has been told." : status === "failed" ? "Marked as failed." : "Back on the to-pay list." });
    load();
  };

  const toPay = rows.filter((r) => r.status === "pending" || r.status === "processing" || r.status === "failed");
  const paid = rows.filter((r) => r.status === "paid").reverse().slice(0, 20);
  const totalOwed = toPay.reduce((s, r) => s + Number(r.amount || 0), 0);

  return (
    <div className={`min-h-screen bg-background ${ADMIN_SIDEBAR_OFFSET_CLASS}`}>
      <AdminNav />
      <div className="container mx-auto px-4 sm:px-6 py-10 max-w-3xl">
        <h1 className="font-display text-3xl md:text-[34px] leading-tight text-ink mb-2">Traveler payouts</h1>
        <p className="font-body text-sm text-muted-foreground mb-6">Send the money, put the reference in the note, then tap "I've paid them".</p>

        {missing.length > 0 && (
          <div className="mb-8 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 font-body">
            <p className="flex items-center gap-2 font-semibold text-amber-900"><AlertTriangle className="w-4 h-4" aria-hidden /> No payout details yet</p>
            <ul className="mt-2 space-y-1 text-sm text-amber-900">
              {missing.map((m) => (
                <li key={m.id}>
                  <strong>{m.name ?? "Traveler"}</strong> · {m.parcels} booked parcel{m.parcels === 1 ? "" : "s"}{m.phone ? ` · ${m.phone}` : ""}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-amber-800">They see a reminder in the app. A message speeds it up.</p>
          </div>
        )}

        {loading && <p className="font-body text-sm text-muted-foreground" role="status">Loading...</p>}

        <div className="flex items-baseline justify-between gap-3 mb-3">
          <h2 className="font-display text-lg font-semibold">To pay ({toPay.length})</h2>
          {toPay.length > 0 && <p className="font-body text-sm text-slate">Total owed: <strong className="text-ink">{money(totalOwed)}</strong></p>}
        </div>
        <div className="grid gap-3 mb-10">
          {!loading && toPay.length === 0 && (
            <p className="font-body text-sm text-muted-foreground bg-card p-6 rounded-2xl border border-border">Nobody is waiting to be paid.</p>
          )}
          {toPay.map((r) => {
            const t = r.traveller_profiles;
            const momo = t?.payout_method === "mobile_money";
            const old = Date.now() - new Date(r.created_at).getTime() > 24 * 3600000;
            return (
              <div key={r.id} className={`p-5 rounded-xl border bg-card ${r.status === "failed" ? "border-destructive/40" : "border-border"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-2xl font-bold text-ink">{money(r.amount)}</span>
                  <span className="font-body text-sm text-slate">to {t?.name ?? "Traveler"}</span>
                  <span className={`ml-auto font-body text-xs font-semibold px-2.5 py-1 rounded-full ${old ? "bg-red-100 text-red-700" : "bg-secondary text-muted-foreground"}`}>
                    Waiting {ago(r.created_at)}
                  </span>
                </div>
                <p className="font-body text-xs text-slate mt-1">
                  {r.delivery_requests?.origin_city} → {r.delivery_requests?.destination_city} · reference{" "}
                  <span className="font-mono font-semibold text-ink">{paymentReference(r.request_id)}</span>
                  {r.status === "failed" && <span className="text-destructive font-semibold"> · last attempt failed</span>}
                </p>

                {t?.payout_account_number ? (
                  <div className="mt-3 rounded-lg bg-secondary/50 p-3 font-body text-sm">
                    <p className="flex items-center gap-2 font-semibold text-ink">
                      {momo ? <Smartphone className="w-4 h-4" aria-hidden /> : <Landmark className="w-4 h-4" aria-hidden />}
                      {momo ? "Mobile money" : "Bank"}{t.payout_provider ? ` · ${t.payout_provider}` : ""}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">{momo ? "Number" : "Account number"}</p>
                        <p className="font-mono font-bold text-ink break-all">{t.payout_account_number}</p>
                      </div>
                      <CopyButton value={t.payout_account_number} label="account number" />
                    </div>
                    {t.payout_account_name && <p className="mt-1 text-xs text-slate">Name on account: <strong className="text-ink">{t.payout_account_name}</strong></p>}
                  </div>
                ) : (
                  <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 font-body text-sm text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
                    <span>
                      No payout details yet. The traveler adds them on their Earnings page{t?.phone ? <>. You can also reach them at <strong>{t.phone}</strong></> : ""}.
                    </span>
                  </p>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    onClick={() => setStatus(r, "paid")}
                    disabled={busy === r.id || !t?.payout_account_number}
                    className="min-h-11 px-5 rounded-lg bg-green-600 text-white font-body text-sm font-semibold disabled:opacity-50"
                  >
                    I've paid them
                  </button>
                  {r.status !== "failed" ? (
                    <button
                      onClick={() => setStatus(r, "failed")}
                      disabled={busy === r.id}
                      className="min-h-11 px-4 rounded-lg border border-border font-body text-sm font-semibold text-muted-foreground disabled:opacity-50"
                    >
                      Transfer failed
                    </button>
                  ) : (
                    <button
                      onClick={() => setStatus(r, "pending")}
                      disabled={busy === r.id}
                      className="min-h-11 px-4 rounded-lg border border-border font-body text-sm font-semibold text-muted-foreground disabled:opacity-50"
                    >
                      Try again
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <h2 className="font-display text-lg font-semibold mb-3">Paid recently</h2>
        <div className="grid gap-2">
          {!loading && paid.length === 0 && <p className="font-body text-sm text-muted-foreground">Nothing paid yet.</p>}
          {paid.map((r) => (
            <div key={r.id} className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center justify-between gap-3 font-body text-sm">
              <span><strong className="text-ink">{money(r.amount)}</strong> to {r.traveller_profiles?.name ?? "Traveler"} · {r.delivery_requests?.origin_city} → {r.delivery_requests?.destination_city}</span>
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">Paid</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default AdminPayouts;
