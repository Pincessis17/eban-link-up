import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAgentBase } from "@/hooks/useAgentBase";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { card } from "@/components/MockupUI";
import { pointsOf, type ParcelCheck } from "@/components/ParcelCheck";
import { AgentShell, agentInput, useIsAgent } from "./AgentShell";
import {
  type Job, loadJobs, itemLine, shortName, dateDay, whenIn, timeIn, dayIn, ACCRA, MRU,
  DropoffSheet, CollectSheet, PickupSheet,
} from "./AgentUI";

type Base = "Accra" | "Mauritius";
type Sheet = { kind: "dropoff" | "collect" | "pickup"; job: Job } | null;
type Tone = "gold" | "soft" | "grey" | "red";
interface Row { job: Job; line: string; badge: string; tone: Tone; sheet?: Sheet }
interface Group { title: string; rows: Row[]; empty?: string; red?: boolean }

const soon = (iso: string) => new Date(iso).getTime() - Date.now() < 30 * 60e3;
const who = (j: Job) => (j.dropoff_by === "other" && j.dropoff_name ? `${j.dropoff_name.split(" ")[0]} drops off for ${shortName(j.sender_full, "the sender")}` : `${shortName(j.sender_full, "Sender")} drops off`);
const collector = (j: Job) => (j.pickup_by === "other" && j.recipient_name ? shortName(j.recipient_name) : shortName(j.sender_full, "Sender"));

function groupsFor(base: Base, jobs: Job[]): Group[] {
  const by = (s: string) => jobs.filter((j) => j.check_status === s);
  if (base === "Accra") {
    const waiting = by("awaiting_dropoff");
    return [
      { title: "Set a drop-off time", rows: waiting.filter((j) => !j.dropoff_at).map((j) => ({ job: j, line: `Paid · sender: ${shortName(j.sender_full, "Sender")}${j.dropoff_slot ? ` · suits ${j.dropoff_slot}` : ""}`, badge: "Time not set", tone: "gold" as Tone, sheet: { kind: "dropoff" as const, job: j } })) },
      { title: "Drop-offs to check", rows: waiting.filter((j) => j.dropoff_at).map((j) => ({ job: j, line: `${whenIn(j.dropoff_at!, ACCRA)} · ${who(j)}`, badge: soon(j.dropoff_at!) ? "Due now" : timeIn(j.dropoff_at!, ACCRA), tone: soon(j.dropoff_at!) ? "gold" as Tone : "grey" as Tone })) },
      { title: "Hand to travelers", rows: by("checked").map((j) => ({ job: j, line: `Sealed · ${shortName(j.traveler_full ?? j.traveler_name)} flies ${dateDay(j.departure_date)}`, badge: j.collect_at ? whenIn(j.collect_at, ACCRA) : "Set a time", tone: j.collect_at ? "grey" as Tone : "gold" as Tone, sheet: j.collect_at ? undefined : { kind: "collect" as const, job: j } })) },
      { title: "Seal problems", rows: by("seal_problem").map((j) => ({ job: j, line: `Seal ${j.seal_number ?? "?"} · keep the parcel`, badge: "Look now", tone: "red" as Tone })), empty: "Nothing to look into.", red: true },
    ];
  }
  const arrived = by("at_arrivals");
  return [
    { title: "Flying in", rows: by("with_traveler").map((j) => ({ job: j, line: `${shortName(j.traveler_full ?? j.traveler_name)} lands ${dateDay(j.arrival_date ?? j.departure_date)}${j.flight_number ? ` · ${j.flight_number}` : ""}`, badge: j.arrival_date ? `Lands ${dateDay(j.arrival_date).split(" ").slice(1).join(" ")}` : "On the way", tone: "soft" as Tone })) },
    { title: "Set a pick-up time", rows: arrived.filter((j) => !j.pickup_at).map((j) => ({ job: j, line: `Received${j.arrival_at ? ` ${dayIn(j.arrival_at, MRU).split(" ")[0]}` : ""} · ${collector(j)} collects it`, badge: "Time not set", tone: "gold" as Tone, sheet: { kind: "pickup" as const, job: j } })) },
    { title: "Waiting for collection", rows: arrived.filter((j) => j.pickup_at).map((j) => ({ job: j, line: `${whenIn(j.pickup_at!, MRU)} · ${collector(j)} collects`, badge: j.code_locked ? "Code locked" : dayIn(j.pickup_at!, MRU) === dayIn(new Date().toISOString(), MRU) ? "Today" : dayIn(j.pickup_at!, MRU), tone: j.code_locked ? "red" as Tone : "grey" as Tone })) },
    { title: "Seal problems", rows: by("seal_problem").map((j) => ({ job: j, line: `Seal ${j.seal_number ?? "?"} · keep the parcel`, badge: "Look now", tone: "red" as Tone })), red: true },
  ];
}

const TONE: Record<Tone, string> = {
  gold: "bg-[#F5E3B5] text-[#7A5A10]",
  soft: "bg-[#F5E3B5] text-[#7A5A10]",
  grey: "bg-paper-2 text-ink",
  red: "bg-[#F6DCD8] text-[#A33327]",
};

const AgentHome = () => {
  const navigate = useNavigate();
  const { profile, user } = useAuth();
  const isAgent = useIsAgent();
  const mine = useAgentBase(user?.id);
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [check, setCheck] = useState<ParcelCheck | null>(null);
  const [base, setBase] = useState<Base>(() => {
    try { return localStorage.getItem("eban-agent-base") === "Mauritius" ? "Mauritius" : "Accra"; } catch { return "Accra"; }
  });
  const [code, setCode] = useState("");
  const [finding, setFinding] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  // First visit: start on the agent's own base.
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("eban-agent-base"); } catch { /* private mode */ }
    if (!saved && mine?.base) setBase(mine.base);
  }, [mine?.base]);

  const load = useCallback(async () => {
    const list = await loadJobs();
    setJobs(list);
    if (list[0] && !check) {
      const { data } = await (supabase as any).rpc("get_parcel_check", { p_request: list[0].request_id });
      setCheck((data as ParcelCheck) ?? null);
    }
  }, [check]);
  useEffect(() => { if (isAgent) load(); }, [isAgent]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickBase = (b: Base) => {
    setBase(b);
    try { localStorage.setItem("eban-agent-base", b); } catch { /* private mode */ }
  };

  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 4) return;
    setFinding(true);
    const { data, error } = await (supabase as any).rpc("agent_find_by_code", { p_code: code });
    setFinding(false);
    if (error || !data) {
      toast({ title: "No parcel with that code", description: error ? errMsg(error) : "Check the code and try again.", variant: "destructive" });
      return;
    }
    navigate(`/agent/parcels/${data}`);
  };

  const pts = pointsOf(check);
  const groups = jobs ? groupsFor(base, jobs) : [];

  return (
    <AgentShell wide>
      <div className="lg:flex lg:items-center lg:gap-4">
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-paper-2 p-1 lg:w-[340px] lg:shrink-0" role="group" aria-label="Your base">
        {(base === "Accra" ? ["Accra", "Mauritius"] : ["Mauritius", "Accra"]).map((b) => (
          <button key={b} type="button" aria-pressed={base === b} onClick={() => pickBase(b as Base)} className={`min-h-12 rounded-xl font-body text-[15px] font-bold ${base === b ? "bg-ink text-paper" : "text-ink"}`}>{b}</button>
        ))}
      </div>

      <form onSubmit={find} className="mt-4 flex flex-1 gap-2 lg:mt-0">
        <label htmlFor="agent-code" className="sr-only">4-digit drop-off or traveler code</label>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" aria-hidden />
          <input id="agent-code" inputMode="numeric" autoComplete="off" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="4-digit drop-off or traveler code" className={`${agentInput} pl-10`} />
        </div>
        <button type="submit" disabled={finding || code.length !== 4} className="min-h-[52px] shrink-0 rounded-xl bg-ink px-5 font-body text-[15px] font-bold text-paper disabled:opacity-50">Find</button>
      </form>
      </div>

      {jobs === null ? (
        <p className="mt-8 font-body text-slate">Loading jobs…</p>
      ) : (
        <div className="lg:grid lg:grid-cols-2 lg:gap-x-10">
        {groups.map((g) => {
          if (!g.rows.length && !g.empty) return null;
          return (
            <section key={g.title} className="mt-7" aria-label={g.title}>
              <div className="flex items-center justify-between">
                <h2 className="font-body text-[13px] font-extrabold uppercase tracking-[0.14em] text-slate">{g.title}</h2>
                <span className={`flex h-7 min-w-7 items-center justify-center rounded-full px-2 font-body text-[13px] font-bold ${g.rows.length ? (g.red ? "bg-[#A33327] text-paper" : "bg-brass text-ink") : "bg-paper-2 text-slate"}`}>{g.rows.length}</span>
              </div>
              {g.rows.length === 0 ? (
                <p className="mt-3 font-body text-[15px] text-slate">{g.empty}</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {g.rows.map((r) => {
                    const inner = (
                      <>
                        <span className="min-w-0 flex-1">
                          <span className="block font-body text-[17px] font-bold">{itemLine(r.job)}</span>
                          <span className="block font-body text-[13px] text-slate">{r.line}</span>
                        </span>
                        <span className={`shrink-0 rounded-full px-3 py-1.5 font-body text-[12px] font-bold ${TONE[r.tone]}`}>{r.badge}</span>
                      </>
                    );
                    return (
                      <li key={r.job.request_id}>
                        {r.sheet ? (
                          <button type="button" onClick={() => setSheet(r.sheet!)} className={`${card} flex w-full items-center gap-3 p-4 text-left`}>{inner}</button>
                        ) : (
                          <Link to={`/agent/parcels/${r.job.request_id}`} className={`${card} flex items-center gap-3 p-4`}>{inner}</Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
        </div>
      )}
      {jobs !== null && groups.every((g) => g.rows.length === 0) && (
        <div className="mt-8 rounded-2xl border border-line bg-white p-6 text-center">
          <p className="font-display text-[22px] text-ink">No jobs in {base} right now</p>
          <p className="mt-1 font-body text-[14px] text-slate">Paid parcels show up here. You'll get a notification when there's something to do.</p>
        </div>
      )}
      {base === "Mauritius" && jobs !== null && groups.some((g) => g.rows.length > 0) && <p className="mt-4 font-body text-[14px] text-slate">Recipients bring the 4-digit code.</p>}

      {sheet?.kind === "dropoff" && <DropoffSheet job={sheet.job} open onClose={() => setSheet(null)} onSaved={load} place={pts.dropoff.name ?? "EBAN drop-off point, Accra"} />}
      {sheet?.kind === "collect" && <CollectSheet job={sheet.job} open onClose={() => setSheet(null)} onSaved={load} place={pts.departure.place ?? "Kotoka T3 departures"} />}
      {sheet?.kind === "pickup" && <PickupSheet job={sheet.job} open onClose={() => setSheet(null)} onSaved={load} place={pts.collection.place ?? "EBAN pick-up point, Port Louis"} />}

      {profile?.role === "Admin" && <Link to="/admin/team" className="mt-10 flex min-h-12 items-center justify-center rounded-2xl border border-ink font-body text-[15px] font-bold">Team, places and support hours →</Link>}
    </AgentShell>
  );
};

export default AgentHome;
