// AD1 · Overview: what needs Princess today.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { AdminPage, adminCard, adminLabel, usdAdmin } from "@/components/AdminPage";

type Overview = {
  money_held: number; held_count: number;
  payments_to_confirm: number; payments_to_confirm_amount: number;
  payouts_to_send: number; payouts_to_send_amount: number; payouts_travelers: number;
  id_checks_waiting: number; id_checks_oldest: string | null;
  open_disputes: number;
  stages: Record<"waiting" | "unpaid" | "no_dropoff" | "to_check" | "sealed" | "in_flight" | "at_mru" | "collected_week", number>;
  month: { delivered: number; sent: number; to_travelers: number; eban: number };
  attention: { id: string; title: string; sub: string; action: string; tone: "gold" | "red"; link: string }[];
};

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};
const ago = (iso: string | null) => {
  if (!iso) return "";
  const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600e3);
  return h < 1 ? "under an hour" : h < 48 ? `${h} hour${h === 1 ? "" : "s"}` : `${Math.round(h / 24)} days`;
};

const STAGES: [keyof Overview["stages"], string][] = [
  ["waiting", "Waiting for traveler"], ["unpaid", "Accepted, not paid"], ["no_dropoff", "Paid, drop-off not set"], ["to_check", "Dropped off, to check"],
  ["sealed", "Sealed, with traveler soon"], ["in_flight", "In flight"], ["at_mru", "At EBAN Mauritius"], ["collected_week", "Collected this week"],
];

const AdminOverview = () => {
  const { profile } = useAuth();
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await (supabase as any).rpc("admin_overview");
    if (error) setErr(error.message);
    else setO(data as Overview);
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load);
  const first = (profile?.full_name ?? "").trim().split(/\s+/)[0] || "there";

  const tiles = o ? [
    { to: "/admin/payments", dark: true, label: "Money EBAN is holding", value: usdAdmin(o.money_held), sub: `${o.held_count} paid parcel${o.held_count === 1 ? "" : "s"}` },
    { to: "/admin/payments", gold: true, label: "Payments to confirm", value: String(o.payments_to_confirm), sub: `${usdAdmin(o.payments_to_confirm_amount)} in receipts` },
    { to: "/admin/payouts", label: "Payouts to send", value: String(o.payouts_to_send), sub: `${usdAdmin(o.payouts_to_send_amount)} owed to ${o.payouts_travelers} traveler${o.payouts_travelers === 1 ? "" : "s"}` },
    { to: "/admin/verifications", label: "ID checks waiting", value: String(o.id_checks_waiting), sub: o.id_checks_oldest ? `Oldest: ${ago(o.id_checks_oldest)}` : "All done" },
    { to: "/admin/disputes", red: o.open_disputes > 0, label: "Open disputes", value: String(o.open_disputes), sub: o.open_disputes ? "EBAN is holding the money" : "Nothing open" },
  ] : [];

  return (
    <AdminPage title={`${greeting()}, ${first}`} sub="Here's what needs you today.">
      {err && <p className="rounded-xl bg-red-50 p-3 font-body text-[14px] text-red-800">{err}</p>}
      {!o ? <p className="font-body text-slate">Loading…</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {tiles.map((t) => (
              <Link key={t.label} to={t.to} className={`rounded-2xl p-4 ${t.dark ? "bg-ink text-paper" : t.gold ? "bg-brass text-ink" : t.red ? "border border-[#F2C4BE] bg-[#FBE9E6] text-[#A33327]" : `${adminCard} text-ink`}`}>
                <p className={`font-body text-[11px] font-extrabold uppercase tracking-[0.12em] ${t.dark ? "text-paper/70" : t.gold ? "text-ink/70" : t.red ? "text-[#A33327]" : "text-slate"}`}>{t.label}</p>
                <p className="mt-1 font-display text-[34px] leading-none">{t.value}</p>
                <p className={`mt-2 font-body text-[13px] ${t.dark ? "text-paper/70" : t.gold ? "text-ink/80" : t.red ? "" : "text-slate"}`}>{t.sub}</p>
              </Link>
            ))}
          </div>

          <p className={`${adminLabel} mt-8`}>Where every parcel is</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
            {STAGES.map(([k, l]) => (
              <Link key={k} to="/admin/bookings" className={`${adminCard} p-3`}>
                <p className="font-display text-[26px] leading-none text-ink">{o.stages[k]}</p>
                <p className="mt-1 font-body text-[12px] text-slate">{l}</p>
              </Link>
            ))}
          </div>

          <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <section className={`${adminCard} p-5`} aria-labelledby="att-t">
              <div className="flex items-center justify-between">
                <h2 id="att-t" className="font-body text-[17px] font-bold text-ink">Needs attention</h2>
                <Link to="/admin/bookings" className="font-body text-[13px] font-bold text-brass-deep underline">All parcels →</Link>
              </div>
              {o.attention.length === 0 ? (
                <p className="mt-4 font-body text-[14px] text-slate">Nothing waiting. Nice.</p>
              ) : (
                <ul className="mt-2 divide-y divide-line">
                  {o.attention.map((a) => (
                    <li key={a.id + a.action}>
                      <Link to={a.link} className="flex items-center justify-between gap-3 py-3">
                        <span className="min-w-0"><span className="block font-body text-[15px] font-bold text-ink">{a.title}</span><span className="block truncate font-body text-[13px] text-slate">{a.sub}</span></span>
                        <span className={`shrink-0 rounded-full px-3 py-1 font-body text-[12px] font-bold ${a.tone === "red" ? "bg-[#FBE9E6] text-[#A33327]" : "bg-[#F5E3B5] text-[#7A5A10]"}`}>{a.action}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className={`${adminCard} p-5`} aria-labelledby="month-t">
              <h2 id="month-t" className="font-body text-[17px] font-bold text-ink">This month</h2>
              <dl className="mt-3 space-y-2.5 font-body text-[14px]">
                {[["Parcels delivered", String(o.month.delivered)], ["Sent by senders", usdAdmin(o.month.sent)], ["Paid to travelers", usdAdmin(o.month.to_travelers)]].map(([k, v]) => (
                  <div key={k} className="flex justify-between"><dt className="text-slate">{k}</dt><dd className="font-bold text-ink">{v}</dd></div>
                ))}
                <div className="flex justify-between border-t border-line pt-2.5"><dt className="text-slate">EBAN fee + handling</dt><dd className="font-bold text-forest">{usdAdmin(o.month.eban)}</dd></div>
              </dl>
            </section>
          </div>
        </>
      )}
    </AdminPage>
  );
};

export default AdminOverview;
