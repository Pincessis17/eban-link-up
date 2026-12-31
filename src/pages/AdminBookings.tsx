// AD2 · Parcels: every request, from booking to pick-up.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { AdminDeleteButton } from "@/components/AdminDeleteButton";
import { AdminPage, adminCard, adminLabel } from "@/components/AdminPage";

type Row = {
  id: string; created_at: string; item_type: string | null; weight_kg: number; status: string; check_status: string | null;
  sender_name: string | null; dropoff_name: string | null; collector_name: string | null; traveler_name: string | null;
  departure_date: string | null; dropoff_at: string | null; pickup_at: string | null; collect_at: string | null; seal_number: string | null;
  matched_at: string | null; origin_city: string; destination_city: string; code_locked: boolean;
  /** No agent: the places they agreed, or undefined when an EBAN agent handles it. */
  meet?: { dropoff?: string; pickup?: string };
};

const short = (n?: string | null) => {
  const w = (n ?? "").trim().split(/\s+/).filter(Boolean);
  return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0] ?? "—";
};
const ref = (id: string) => `EBN-${id.replace(/-/g, "").slice(0, 4).toUpperCase()}`;
const day = (d?: string | null) => (d ? new Date(d.length === 10 ? d + "T12:00:00Z" : d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "") : "");
const dayTime = (iso: string, tz: string) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).replace(",", "");

type Stage = { label: string; tone: string; next: string; group: "time" | "unpaid" | "flight" | "mru" | "done" | "other" };
function stageOf(r: Row): Stage {
  const c = r.check_status;
  if (r.status === "cancelled") return { label: c === "refused" ? "Refused" : "Cancelled", tone: "bg-paper-2 text-slate", next: "Refund if paid", group: "other" };
  if (r.status === "disputed" || c === "seal_problem") return { label: "Dispute", tone: "bg-[#FBE9E6] text-[#A33327]", next: "Decide in Disputes", group: "other" };
  if (r.status === "submitted") return { label: "Waiting for traveler", tone: "bg-[#F5EFE3] text-ink", next: "Matching", group: "other" };
  if (r.status === "matched") return { label: "Traveler deciding", tone: "bg-[#F5EFE3] text-ink", next: "Traveler accepts", group: "other" };
  if (r.status === "accepted_by_traveller") return { label: "Accepted, not paid", tone: "bg-[#F5E3B5] text-[#7A5A10]", next: "Sender pays EBAN", group: "unpaid" };
  if (r.meet && ["paid", "dropped_off"].includes(r.status)) return { label: "Paid, no agent", tone: "bg-[#E5F0E8] text-forest", next: r.meet.dropoff ? `Meet ${r.meet.dropoff}` : "Meeting place not agreed", group: "other" };
  if (r.meet && ["handed_to_traveller", "in_transit"].includes(r.status)) return { label: "With traveler, no agent", tone: "bg-ink text-paper", next: r.meet.pickup ? `Hand over ${r.meet.pickup}` : "Pick-up place not agreed", group: "flight" };
  if (c === "awaiting_dropoff") return { label: "Paid", tone: "bg-[#E5F0E8] text-forest", next: r.dropoff_at ? `Drop-off ${dayTime(r.dropoff_at, "Africa/Accra")}` : "Drop-off not set", group: r.dropoff_at ? "other" : "time" };
  if (c === "checked") return { label: "Sealed", tone: "bg-[#F5EFE3] text-ink", next: r.collect_at ? `Hand to traveler ${dayTime(r.collect_at, "Africa/Accra")}` : "Collection time not set", group: r.collect_at ? "other" : "time" };
  if (c === "with_traveler") return { label: "In flight", tone: "bg-ink text-paper", next: r.pickup_at ? `Pick-up ${dayTime(r.pickup_at, "Indian/Mauritius")}` : "Pick-up not set", group: "flight" };
  if (c === "at_arrivals") return { label: "At EBAN Mauritius", tone: "bg-brass text-ink", next: r.code_locked ? "Code locked" : r.pickup_at ? `Pick-up ${dayTime(r.pickup_at, "Indian/Mauritius")}` : "Pick-up not set", group: "mru" };
  if (c === "collected" || ["delivered", "completed"].includes(r.status)) return { label: "Collected", tone: "bg-[#E5F0E8] text-forest", next: r.status === "completed" ? "Done" : "Ask sender to confirm", group: "done" };
  return { label: r.status.replace(/_/g, " "), tone: "bg-paper-2 text-ink", next: "", group: "other" };
}

const TABS: { key: string; label: string; test: (s: Stage, r: Row) => boolean }[] = [
  { key: "all", label: "All", test: () => true },
  { key: "time", label: "Needs a time", test: (s) => s.group === "time" || (s.group === "mru" && s.next === "Pick-up not set") },
  { key: "unpaid", label: "Unpaid", test: (s) => s.group === "unpaid" },
  { key: "flight", label: "In flight", test: (s) => s.group === "flight" },
  { key: "mru", label: "At EBAN Mauritius", test: (s) => s.group === "mru" },
  { key: "done", label: "Collected", test: (s) => s.group === "done" },
];

const AdminBookings = () => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  const load = useCallback(async () => {
    const { data } = await (supabase as any).rpc("admin_parcels");
    const list = (data ?? []) as Row[];
    const [{ data: direct }, { data: places }] = await Promise.all([
      (supabase as any).from("delivery_requests").select("id").eq("handover_mode", "direct"),
      (supabase as any).from("request_meetings").select("request_id, leg, place, meet_at").eq("status", "agreed"),
    ]);
    const meet = new Map<string, { dropoff?: string; pickup?: string }>((Array.isArray(direct) ? direct : []).map((d: { id: string }) => [d.id, {}]));
    for (const p of (Array.isArray(places) ? places : []) as { request_id: string; leg: "dropoff" | "pickup"; place: string; meet_at: string }[]) {
      const m = meet.get(p.request_id);
      if (m) m[p.leg] = `${dayTime(p.meet_at, p.leg === "dropoff" ? "Africa/Accra" : "Indian/Mauritius")}, ${p.place}`;
    }
    setRows(list.map((r) => ({ ...r, meet: meet.get(r.id) })));
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load);

  const withStage = useMemo(() => (rows ?? []).map((r) => ({ r, s: stageOf(r) })), [rows]);
  const query = q.trim().toLowerCase();
  const shown = withStage.filter(({ r, s }) => TABS.find((t) => t.key === tab)!.test(s, r))
    .filter(({ r }) => !query || [ref(r.id), r.sender_name, r.traveler_name, r.collector_name, r.dropoff_name, r.seal_number, r.item_type].some((x) => (x ?? "").toLowerCase().includes(query)));

  const deleteRequest = async (id: string): Promise<string | null> => {
    const { data, error } = await supabase.from("delivery_requests").delete().eq("id", id).select("id");
    if (error) return error.message;
    if (!data || data.length === 0) return "Nothing was deleted. You may not have permission.";
    load();
    return null;
  };

  return (
    <AdminPage title="Parcels" sub="Every request, from booking to pick-up."
      action={<Link to="/admin/match" className="inline-flex min-h-11 items-center rounded-xl bg-brass px-4 font-body text-[14px] font-bold text-ink">Match a request to a trip</Link>}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter parcels">
          {TABS.map((t) => {
            const n = withStage.filter(({ r, s }) => t.test(s, r)).length;
            return (
              <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}
                className={`min-h-10 rounded-full px-3.5 font-body text-[13px] font-bold ${tab === t.key ? "bg-ink text-paper" : "bg-[#F5EFE3] text-ink"}`}>
                {t.label}{t.key !== "done" ? ` · ${n}` : ""}
              </button>
            );
          })}
        </div>
        <label className="relative w-full sm:w-72">
          <span className="sr-only">Search parcels</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code, name, seal" className="h-11 w-full rounded-xl border border-line bg-white pl-10 pr-3 font-body text-[14px] text-ink outline-none focus:border-ink" />
        </label>
      </div>

      <div className={`${adminCard} mt-4 overflow-x-auto`}>
        {rows === null ? <p className="p-5 font-body text-slate">Loading…</p> : shown.length === 0 ? <p className="p-5 font-body text-slate">No parcels here.</p> : (
          <table className="w-full min-w-[860px] text-left">
            <thead>
              <tr className="border-b border-line">
                {["Ref", "Parcel", "From → collected by", "Traveler", "Stage", "Next", ""].map((h) => <th key={h} scope="col" className={`${adminLabel} px-4 py-3`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map(({ r, s }) => (
                <tr key={r.id} className={`border-b border-line last:border-0 ${s.group === "time" || s.next === "Code locked" ? "bg-[#FFF8E8]" : ""}`}>
                  <td className="px-4 py-3 font-body text-[13px] font-bold text-ink">{ref(r.id)}</td>
                  <td className="px-4 py-3 font-body text-[14px] text-ink">{r.item_type ?? "Parcel"} · {r.weight_kg} kg<span className="block text-[12px] text-slate">{r.origin_city} → {r.destination_city}</span></td>
                  <td className="px-4 py-3 font-body text-[14px] text-ink">
                    {r.dropoff_name ? `${short(r.sender_name)} (${short(r.dropoff_name)} drops)` : short(r.sender_name)} → {r.collector_name ? short(r.collector_name) : "self"}
                  </td>
                  <td className="px-4 py-3 font-body text-[14px] text-ink">{r.traveler_name ? `${short(r.traveler_name)}${r.departure_date ? ` · ${day(r.departure_date)}` : ""}` : <span className="text-slate">No traveler yet</span>}</td>
                  <td className="px-4 py-3"><span className={`inline-block rounded-full px-2.5 py-1 font-body text-[12px] font-bold ${s.tone}`}>{s.label}</span></td>
                  <td className={`px-4 py-3 font-body text-[13px] ${s.next.includes("not set") || s.next === "Code locked" ? "font-bold text-[#7A5A10]" : "text-slate"}`}>{s.next}</td>
                  <td className="px-4 py-3 text-right">
                    {r.status === "cancelled" ? (
                      <AdminDeleteButton label="Delete" title="Delete this parcel?" description={`${ref(r.id)} from ${r.sender_name ?? "this sender"} will be permanently removed, with its matches, payments, payouts, ratings and disputes. This can't be undone.`} onConfirm={() => deleteRequest(r.id)} />
                    ) : (
                      <Link to={r.check_status ? `/agent/parcels/${r.id}` : "/admin/match"} className="inline-flex min-h-11 items-center font-body text-[14px] font-bold text-brass-deep">Open</Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-3 font-body text-[12px] text-slate">"Collected by" shows who picks it up in Mauritius when it isn't the sender.</p>
    </AdminPage>
  );
};

export default AdminBookings;
