import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { errMsg, formatDate } from "@/lib/marketplace";
import { Photo } from "@/components/Photo";
import { AgentShell, agentInput, agentBtnGold, agentBtnLine, useIsAgent } from "./AgentShell";
import { DropoffSetter } from "./DropoffSetter";
import { dropoffWhen } from "@/components/ParcelCheck";

interface Job {
  request_id: string;
  check_status: string;
  request_status: string;
  item_type: string | null;
  item_description: string | null;
  weight_kg: number | null;
  sender_name: string | null;
  traveler_name: string | null;
  traveler_phone: string | null;
  departure_date: string | null;
  dropoff_slot: string | null;
  seal_number: string | null;
  code_locked?: boolean | null;
  dropoff_at?: string | null;
  dropoff_note?: string | null;
}

const GROUPS: { key: string; title: string; hint: (j: Job) => string }[] = [
  { key: "seal_problem", title: "Seal problems", hint: () => "Look into it now" },
  { key: "awaiting_dropoff", title: "Drop-offs to check", hint: (j) => `${j.sender_name ?? "Sender"} · ${j.dropoff_at ? dropoffWhen(j.dropoff_at) : "Time not set"}` },
  { key: "checked", title: "Hand to travelers", hint: (j) => `${j.traveler_name ?? "Traveler"} flies ${formatDate(j.departure_date)}` },
  { key: "with_traveler", title: "Flying in", hint: (j) => `${j.traveler_name ?? "Traveler"} · seal ${j.seal_number ?? "?"}` },
  { key: "at_arrivals", title: "Waiting for collection", hint: () => "Recipient brings the 4-digit code" },
];

const AgentHome = () => {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const isAgent = useIsAgent();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [code, setCode] = useState("");
  const [finding, setFinding] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await (supabase as any).rpc("agent_jobs");
    if (error) {
      setJobs([]);
      return;
    }
    setJobs((data ?? []) as Job[]);
  }, []);
  useEffect(() => { if (isAgent) load(); }, [isAgent, load]);

  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 4) return;
    setFinding(true);
    const { data, error } = await (supabase as any).rpc("agent_find_by_code", { p_code: digits });
    setFinding(false);
    if (error || !data) {
      toast({ title: "No parcel with that code", description: error ? errMsg(error) : "Check the code and try again.", variant: "destructive" });
      return;
    }
    navigate(`/agent/parcels/${data}`);
  };

  return (
    <AgentShell>
      <h1 className="font-display text-[36px] font-extrabold leading-none">Your turn</h1>
      <form onSubmit={find} className="mt-5 flex gap-2">
        <label htmlFor="agent-code" className="sr-only">Drop-off or traveler code</label>
        <input
          id="agent-code"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          placeholder="4-digit code"
          className={`${agentInput} text-2xl tracking-[.3em] font-display`}
        />
        <button type="submit" disabled={finding || code.length !== 4} aria-label="Find parcel" className="shrink-0 w-[56px] min-h-[52px] rounded-2xl bg-gold text-ink flex items-center justify-center disabled:opacity-50">
          <Search className="w-6 h-6" aria-hidden />
        </button>
      </form>

      {jobs === null ? (
        <p className="font-body text-slate mt-8">Loading jobs…</p>
      ) : jobs.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-line p-6">
          <Photo name="sealed-parcel-scale" className="aspect-[16/7] mb-4" rounded="rounded-2xl" />
          <p className="font-display text-2xl">Nothing to do</p>
          <p className="font-body text-slate mt-1">Paid EBAN-checked parcels show up here.</p>
        </div>
      ) : (
        GROUPS.map((g) => {
          const list = jobs.filter((j) => j.check_status === g.key);
          // Booked drop-offs first, soonest first.
          if (g.key === "awaiting_dropoff") list.sort((a, b) => (a.dropoff_at ?? "~").localeCompare(b.dropoff_at ?? "~"));
          if (!list.length) return null;
          return (
            <section key={g.key} className="mt-8">
              <h2 className={`font-body text-[13px] font-bold tracking-[.12em] ${g.key === "seal_problem" ? "text-[#F28B82]" : "text-brass-deep"}`}>
                {g.title.toUpperCase()} · {list.length}
              </h2>
              <ul className="mt-2 space-y-2">
                {list.map((j) => (
                  <li key={j.request_id}>
                    <Link to={`/agent/parcels/${j.request_id}`} className="flex items-center gap-3 rounded-2xl bg-white shadow-[0_8px_24px_rgba(16,40,48,0.06)] border border-line p-4 min-h-[64px] hover:bg-paper-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-lg leading-tight truncate">
                          {j.item_type ?? "Parcel"} · {j.weight_kg} kg
                        </p>
                        <p className="font-body text-sm text-slate truncate">{g.hint(j)}</p>
                        {j.code_locked && j.check_status === "at_arrivals" && (
                          <span className="mt-1 inline-block rounded-full bg-[#B3261E] text-white px-2.5 py-0.5 font-body text-[12px] font-bold tracking-[.1em]">CODE LOCKED</span>
                        )}
                      </div>
                      <ChevronRight className="w-5 h-5 text-brass-deep shrink-0" aria-hidden />
                    </Link>
                    {g.key === "awaiting_dropoff" && (
                      <div className="mt-1.5">
                        <DropoffSetter
                          requestId={j.request_id}
                          dropoffAt={j.dropoff_at}
                          dropoffNote={j.dropoff_note}
                          slot={j.dropoff_slot}
                          onSaved={load}
                          idPrefix={`do-${j.request_id}`}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}

      {profile?.role === "Admin" && <AgentTeam />}
    </AgentShell>
  );
};

/** Admins add or remove agents. */
const AgentTeam = () => {
  const [email, setEmail] = useState("");
  const [base, setBase] = useState("Accra");
  const [busy, setBusy] = useState(false);
  const save = async (on: boolean) => {
    if (!email.includes("@")) return;
    setBusy(true);
    const { error } = await (supabase as any).rpc("admin_set_agent", { p_email: email.trim(), p_base: base.trim(), p_on: on });
    setBusy(false);
    if (error) {
      toast({ title: "Couldn't save", description: errMsg(error), variant: "destructive" });
      return;
    }
    toast({ title: on ? `${email} is now an EBAN agent` : `${email} is no longer an agent` });
    setEmail("");
  };
  return (
    <section className="mt-12 rounded-3xl border border-line p-5">
      <h2 className="font-display text-2xl">Team</h2>
      <p className="font-body text-sm text-slate mt-1">Admins are agents already.</p>
      <div className="mt-4 space-y-3">
        <div>
          <label htmlFor="agent-email" className="font-body text-[13px] font-bold tracking-[.08em] text-slate">EMAIL</label>
          <input id="agent-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={`${agentInput} mt-1`} />
        </div>
        <div>
          <label htmlFor="agent-base" className="font-body text-[13px] font-bold tracking-[.08em] text-slate">BASE</label>
          <select id="agent-base" value={base} onChange={(e) => setBase(e.target.value)} className={`${agentInput} mt-1`}>
            <option value="Accra">Accra</option>
            <option value="Mauritius">Mauritius</option>
          </select>
        </div>
        <button type="button" disabled={busy || !email.includes("@")} onClick={() => save(true)} className={agentBtnGold}>Add agent</button>
        <button type="button" disabled={busy || !email.includes("@")} onClick={() => save(false)} className={agentBtnLine}>Remove</button>
      </div>
    </section>
  );
};

export default AgentHome;
