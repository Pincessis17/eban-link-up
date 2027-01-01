import { useEffect, useState, useCallback } from "react";
import { Wallet, DollarSign, Clock, ArrowUpRight, CheckCircle2, Landmark, AlertCircle } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useTravellerProfile } from "@/hooks/useTravellerProfile";
import { TravelerNav } from "@/components/TravelerNav";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { useCurrency } from "@/lib/currency";
import { CurrencySwitch, UsdNote } from "@/components/CurrencySwitch";

interface Payout {
  id: string;
  amount: number;
  status: string;
  created_at: string;
  delivery_requests: { origin_city: string; destination_city: string; item_type?: string | null; weight_kg?: number | null; status?: string } | null;
}

const HELD_STATUSES = ["paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered"];

interface HeldRequest {
  id: string;
  agreed_price: number | null;
  status: string;
}

const inputCls =
  "w-full bg-background border border-border rounded-xl px-4 py-3 font-body text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring";

const statusLabels: Record<string, string> = {
  pending: "Waiting to send",
  processing: "Sending",
  paid: "Paid",
  failed: "Failed: check your details",
};

const statusColors: Record<string, string> = {
  pending: "bg-gold/15 text-gold-dark border-gold/30",
  processing: "bg-blue-500/15 text-blue-700 border-blue-500/30",
  paid: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30",
  failed: "bg-destructive/15 text-destructive border-destructive/30",
};

const TravelerEarnings = () => {
  const { travellerProfile, loading: profileLoading } = useTravellerProfile();
  const { fmt } = useCurrency();
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [held, setHeld] = useState<HeldRequest[]>([]);
  const [details, setDetails] = useState({ method: "bank", name: "", number: "", provider: "" });
  const [hasDetails, setHasDetails] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!travellerProfile) {
      if (!profileLoading) setLoading(false);
      return;
    }
    const { data } = await supabase
      .from("payouts")
      .select("id, amount, status, created_at, delivery_requests(origin_city, destination_city, item_type, weight_kg, status)")
      .eq("traveller_id", travellerProfile.id)
      .order("created_at", { ascending: false });
    setPayouts((data as unknown as Payout[]) || []);

    // Money already paid in by senders and held by EBAN, for deliveries not yet confirmed.
    const { data: heldRows } = await supabase
      .from("delivery_requests")
      .select("id, agreed_price, status")
      .eq("matched_traveller_id", travellerProfile.id)
      .in("status", HELD_STATUSES);
    setHeld((heldRows as unknown as HeldRequest[]) || []);

    const tp = travellerProfile;
    const saved = Boolean(tp.payout_method && tp.payout_account_number);
    setHasDetails(saved);
    setDetails({
      method: "bank",
      name: tp.payout_account_name ?? tp.name ?? "",
      number: tp.payout_account_number ?? "",
      provider: tp.payout_method === "bank" ? tp.payout_provider ?? "" : "",
    });
    // Opened from "Add payout details": go straight to the form.
    if (!saved && window.location.hash === "#payout") {
      setEditing(true);
      window.setTimeout(() => document.getElementById("payout")?.scrollIntoView({ block: "start" }), 50);
    }
    setLoading(false);
  }, [travellerProfile, profileLoading]);
  useLiveRefresh(load);

  useEffect(() => {
    load();
  }, [load]);

  const totalPaid = payouts.filter((p) => p.status === "paid").reduce((sum, p) => sum + Number(p.amount), 0);
  const awaitingTransfer = payouts.filter((p) => p.status === "pending" || p.status === "processing").reduce((sum, p) => sum + Number(p.amount), 0);
  const inEscrow = held.reduce((sum, r) => sum + Number(r.agreed_price ?? 0), 0);

  const saveDetails = async () => {
    if (!travellerProfile) return;
    if (!details.name.trim() || !details.number.trim() || !details.provider.trim()) {
      toast({ title: "Missing details", description: "Add the bank name, the name on the account and the account number.", variant: "destructive" });
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("traveller_profiles")
      .update({
        payout_method: details.method,
        payout_account_name: details.name.trim(),
        payout_account_number: details.number.trim(),
        payout_provider: details.provider.trim() || null,
      })
      .eq("id", travellerProfile.id);
    setSaving(false);
    if (error) {
      toast({ title: "Couldn't save", description: "Your payout details weren't saved. Try again.", variant: "destructive" });
      return;
    }
    setHasDetails(true);
    setEditing(false);
    toast({ title: "Payout details saved", description: "EBAN will send your earnings here." });
  };

  const waiting = payouts.filter((p) => p.status !== "paid" && p.status !== "failed").reduce((a, p) => a + Number(p.amount), 0);
  const field = "h-12 w-full rounded-xl border border-line bg-white px-4 font-body text-[15px] text-ink focus:outline-none focus:border-brass focus:ring-2 focus:ring-brass/25";
  const isMomo = travellerProfile?.payout_method && travellerProfile.payout_method !== "bank";

  return (
    <div className="min-h-screen bg-[#FBF7EF]">
      <TravelerNav />
      <main className="mx-auto max-w-2xl px-5 pb-10 pt-6">
        <h1 className="font-display text-[34px] leading-tight text-ink">Earnings</h1>

        <section className="mt-4 rounded-3xl bg-ink p-5 text-paper">
          <p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass">PAID OUT TO YOU</p>
          <p className="font-display text-[44px] leading-none">{fmt(totalPaid)}</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-white/10 p-3"><p className="font-body text-[12px] text-paper/70">On its way to you</p><p className="font-body text-[18px] font-bold">{fmt(waiting)}</p></div>
            <div className="rounded-xl bg-white/10 p-3"><p className="font-body text-[12px] text-paper/70">Parcels carried</p><p className="font-body text-[18px] font-bold">{payouts.length}</p></div>
          </div>
          {inEscrow > 0 && <p className="mt-3 font-body text-[13px] text-paper/70">{fmt(inEscrow)} more is held by EBAN for parcels still on the way.</p>}
        </section>
        <div className="mt-2 flex justify-end"><CurrencySwitch /></div>

        <section id="payout" className="mt-6 scroll-mt-24">
          <p className="font-body text-[12px] font-extrabold tracking-[0.12em] uppercase text-slate">Where we send your money</p>
          {hasDetails && !editing && !isMomo ? (
            <div className="mt-2 flex items-center gap-3 rounded-2xl border border-line bg-white p-4 shadow-[0_1px_0_#E4DCCB,0_12px_28px_-18px_rgba(12,17,25,.35)]">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-ink text-paper" aria-hidden><Landmark className="h-5 w-5" /></span>
              <span className="flex-1 font-body"><b className="block text-[16px] text-ink">{details.provider || "Bank transfer"}</b><span className="text-[13px] text-slate">{details.name} · account ••• {details.number.slice(-4)}</span></span>
              <button type="button" onClick={() => setEditing(true)} className="min-h-11 px-2 font-body text-[14px] font-bold text-brass-deep">Change</button>
            </div>
          ) : (
            <div className="mt-2 space-y-3 rounded-2xl border border-line bg-white p-4">
              {isMomo && !editing && <p className="rounded-xl bg-[#FFF3D6] p-3 font-body text-[14px] text-ink">EBAN pays travelers by bank for now. Add your bank account below.</p>}
              {!hasDetails && <p className="rounded-xl bg-[#FFF3D6] p-3 font-body text-[14px] text-ink">Add your bank account so EBAN can pay you.</p>}
              <div><label htmlFor="po-provider" className="font-body text-[12px] font-extrabold tracking-[0.12em] text-slate">BANK NAME</label><input id="po-provider" className={`${field} mt-1`} placeholder="e.g. GCB Bank" value={details.provider} onChange={(e) => setDetails({ ...details, method: "bank", provider: e.target.value })} /></div>
              <div><label htmlFor="po-name" className="font-body text-[12px] font-extrabold tracking-[0.12em] text-slate">NAME ON THE ACCOUNT</label><input id="po-name" autoComplete="name" className={`${field} mt-1`} value={details.name} onChange={(e) => setDetails({ ...details, method: "bank", name: e.target.value })} /></div>
              <div><label htmlFor="po-number" className="font-body text-[12px] font-extrabold tracking-[0.12em] text-slate">ACCOUNT NUMBER</label><input id="po-number" inputMode="numeric" autoComplete="off" className={`${field} mt-1`} value={details.number} onChange={(e) => setDetails({ ...details, method: "bank", number: e.target.value })} /></div>
              <div className="flex gap-2">
                <button type="button" onClick={saveDetails} disabled={saving} className="h-12 flex-1 rounded-xl bg-brass font-body text-[15px] font-extrabold text-ink disabled:opacity-60">{saving ? "Saving…" : "Save bank details"}</button>
                {hasDetails && editing && <button type="button" onClick={() => setEditing(false)} className="h-12 px-4 font-body text-[14px] font-bold text-slate">Cancel</button>}
              </div>
            </div>
          )}
          <p className="mt-2 font-body text-[13px] text-slate">The name must match your ID. Only EBAN sees it. EBAN pays in US dollars or the local equivalent.</p>
        </section>

        <section className="mt-7">
          <p className="font-body text-[12px] font-extrabold tracking-[0.12em] uppercase text-slate">Payout history</p>
          {loading ? <p role="status" className="py-8 text-center font-body text-slate">Loading…</p> : payouts.length === 0 ? (
            <p className="mt-2 rounded-2xl border border-line bg-white p-5 font-body text-[14px] text-slate">No payouts yet. EBAN pays you once it receives your parcel at arrivals.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-white px-4 shadow-[0_1px_0_#E4DCCB,0_12px_28px_-18px_rgba(12,17,25,.35)]">
              {payouts.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3.5">
                  <div>
                    <p className="font-body text-[16px] font-bold text-ink">{p.delivery_requests?.item_type ?? `${p.delivery_requests?.origin_city ?? ""} → ${p.delivery_requests?.destination_city ?? ""}`}{p.delivery_requests?.weight_kg ? ` · ${p.delivery_requests.weight_kg} kg` : ""}</p>
                    <p className="font-body text-[13px] text-slate">{p.delivery_requests?.status === "cancelled" ? "For your wasted trip · " : ""}{new Date(p.created_at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-body text-[16px] font-bold text-ink">{fmt(p.amount)}</p>
                    <p className={`font-body text-[12px] font-bold ${p.status === "paid" ? "text-forest" : p.status === "failed" ? "text-red-700" : "text-brass-deep"}`}>{p.status === "paid" ? "Sent" : p.status === "failed" ? "Failed: check your details" : p.status === "processing" ? "Sending" : "On its way"}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
};

export default TravelerEarnings;
