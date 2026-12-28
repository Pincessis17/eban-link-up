// Route waitlist: people who want EBAN on a route that isn't open yet. Demand per route on top,
// every signup below, so you can see when a new corridor is worth opening.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminPage, adminCard, adminLabel } from "@/components/AdminPage";
import { AdminDeleteButton } from "@/components/AdminDeleteButton";
import { errMsg } from "@/lib/marketplace";

type Side = "sending" | "traveling" | "both";
type Row = { id: string; created_at: string; side: Side; from_place: string; to_place: string; name: string; email: string | null; phone: string | null; note: string | null };

const SIDE_LABEL: Record<Side, string> = { sending: "Sending", traveling: "Traveling", both: "Both" };
const tidy = (s: string) => s.trim().replace(/\s+/g, " ");
const key = (s: string) => tidy(s).toLowerCase();
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

const AdminWaitlist = () => {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await (supabase as any).from("route_waitlist")
      .select("id, created_at, side, from_place, to_place, name, email, phone, note").order("created_at", { ascending: false });
    if (error) toast({ title: "Couldn't load the waitlist", description: errMsg(error), variant: "destructive" });
    setRows((data as Row[]) ?? []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  // Group by route, ignoring case and extra spaces. Travelers and senders counted apart.
  const routes = useMemo(() => {
    const m = new Map<string, { k: string; from: string; to: string; total: number; senders: number; travelers: number; last: string }>();
    for (const r of rows) {
      const k = `${key(r.from_place)}→${key(r.to_place)}`;
      const g = m.get(k) ?? { k, from: tidy(r.from_place), to: tidy(r.to_place), total: 0, senders: 0, travelers: 0, last: r.created_at };
      g.total += 1;
      if (r.side !== "traveling") g.senders += 1;
      if (r.side !== "sending") g.travelers += 1;
      if (r.created_at > g.last) g.last = r.created_at;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total || b.last.localeCompare(a.last));
  }, [rows]);

  const shown = filter ? rows.filter((r) => `${key(r.from_place)}→${key(r.to_place)}` === filter) : rows;
  const top = routes[0]?.total ?? 1;

  const remove = async (r: Row) => {
    const { error } = await (supabase as any).from("route_waitlist").delete().eq("id", r.id);
    if (error) return errMsg(error);
    setRows((xs) => xs.filter((x) => x.id !== r.id));
    return null;
  };

  const csv = () => {
    const esc = (v: string | null) => `"${(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Date", "Name", "Side", "From", "To", "Email", "Phone"].join(","),
      ...shown.map((r) => [when(r.created_at), r.name, SIDE_LABEL[r.side], r.from_place, r.to_place, r.email, r.phone].map(esc).join(","))];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "eban-route-waitlist.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AdminPage title="Route waitlist" sub="People asking for routes that aren't open yet. Open a corridor when the demand is there."
      action={rows.length > 0 ? (
        <button type="button" onClick={csv} className="inline-flex h-11 items-center gap-2 rounded-xl border-[1.5px] border-ink px-4 font-body text-[14px] font-extrabold text-ink">
          <Download className="h-4 w-4" aria-hidden /> Download CSV
        </button>
      ) : undefined}>
      {loading ? (
        <p className="font-body text-[14px] text-slate">Loading…</p>
      ) : rows.length === 0 ? (
        <div className={`${adminCard} p-8 text-center`}>
          <p className="font-display text-[22px] text-ink">No one on the waitlist yet.</p>
          <p className="mt-1 font-body text-[14px] text-slate">Signups from the "New routes" form on the landing page show up here.</p>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-ink p-5 text-paper">
              <p className="font-body text-[11px] font-extrabold uppercase tracking-[0.14em] text-brass">Signups</p>
              <p className="mt-1 font-display text-[40px] leading-none">{rows.length}</p>
            </div>
            <div className="rounded-2xl bg-brass p-5 text-ink">
              <p className="font-body text-[11px] font-extrabold uppercase tracking-[0.14em]">Routes asked for</p>
              <p className="mt-1 font-display text-[40px] leading-none">{routes.length}</p>
            </div>
            <div className="rounded-2xl bg-forest p-5 text-white">
              <p className="font-body text-[11px] font-extrabold uppercase tracking-[0.14em] text-white/80">Top route</p>
              <p className="mt-1 truncate font-display text-[24px] leading-tight">{routes[0].from} → {routes[0].to}</p>
              <p className="font-body text-[13px] text-white/80">{routes[0].total} {routes[0].total === 1 ? "person" : "people"}</p>
            </div>
          </div>

          <h2 className={`${adminLabel} mt-8`}>Demand by route</h2>
          <div className={`${adminCard} mt-2 divide-y divide-line`}>
            {routes.map((g) => (
              <button key={g.k} type="button" aria-pressed={filter === g.k} onClick={() => setFilter(filter === g.k ? null : g.k)}
                className={`block w-full px-4 py-3.5 text-left transition-colors hover:bg-paper ${filter === g.k ? "bg-paper" : ""}`}>
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 truncate font-body text-[15px] font-extrabold text-ink">{g.from} → {g.to}</p>
                  <p className="shrink-0 font-display text-[22px] leading-none text-ink">{g.total}</p>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-brass" style={{ width: `${Math.max(6, (g.total / top) * 100)}%` }} />
                </div>
                <p className="mt-1.5 font-body text-[12px] text-slate">{g.senders} want items sent · {g.travelers} traveling · last {when(g.last)}</p>
              </button>
            ))}
          </div>

          <div className="mt-8 flex items-center justify-between">
            <h2 className={adminLabel}>{filter ? `Signups for ${routes.find((g) => g.k === filter)?.from} → ${routes.find((g) => g.k === filter)?.to}` : "All signups"}</h2>
            {filter && <button type="button" onClick={() => setFilter(null)} className="min-h-11 font-body text-[13px] font-bold text-ink underline underline-offset-2">Show all</button>}
          </div>
          <div className={`${adminCard} mt-2 overflow-x-auto`}>
            <table className="w-full min-w-[640px] font-body text-[14px]">
              <thead>
                <tr className="border-b border-line text-left">
                  {["Date", "Name", "Is", "Route", "Contact", ""].map((h) => <th key={h} className={`${adminLabel} px-4 py-3`}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0">
                    <td className="whitespace-nowrap px-4 py-3 text-slate">{when(r.created_at)}</td>
                    <td className="px-4 py-3 font-bold text-ink">{r.name}</td>
                    <td className="px-4 py-3"><span className="rounded-full bg-paper px-2.5 py-1 text-[12px] font-bold text-ink">{SIDE_LABEL[r.side]}</span></td>
                    <td className="px-4 py-3 text-ink">{r.from_place} → {r.to_place}</td>
                    <td className="px-4 py-3">
                      {r.email && <a href={`mailto:${r.email}`} className="block text-ink underline underline-offset-2">{r.email}</a>}
                      {r.phone && <a href={`https://wa.me/${r.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className="block text-ink underline underline-offset-2">{r.phone}</a>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <AdminDeleteButton title={`Remove ${r.name}?`} description="They'll be taken off the waitlist. This can't be undone." onConfirm={() => remove(r)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </AdminPage>
  );
};

export default AdminWaitlist;
