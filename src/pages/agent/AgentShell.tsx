import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import ebanSymbol from "@/assets/eban-symbol.png";



/** True if this person is an EBAN agent (admins count). null while checking. */
export function useIsAgent(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    (supabase as any).rpc("is_agent").then(({ data, error }: { data: boolean | null; error: unknown }) => {
      if (live) setOk(!error && data === true);
    });
    return () => { live = false; };
  }, []);
  return ok;
}

export const AgentBadge = () => (
  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/40 text-white px-3 py-1 font-body text-[12px] font-bold tracking-[.12em]">
    <ShieldCheck className="w-4 h-4" aria-hidden /> EBAN AGENT
  </span>
);

/** The agent look: teal header, big type, white cards on a light page. */
export const AgentShell = ({ children, back }: { children: ReactNode; back?: { to: string; label: string } }) => {
  const isAgent = useIsAgent();
  return (
    <div className="min-h-screen bg-background text-ink">
      <header className="eban-rings relative overflow-hidden bg-teal text-white">
        <div aria-hidden className="eban-dots pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-xl px-5 pt-4 pb-6 flex items-center justify-between gap-3">
          {back ? (
            <Link to={back.to} className="inline-flex h-10 items-center gap-1 rounded-full bg-white/15 pl-1.5 pr-4 font-body text-[13px] font-bold hover:bg-white/25">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20"><ChevronLeft className="h-4 w-4" strokeWidth={2.6} aria-hidden /></span>{back.label}
            </Link>
          ) : (
            <Link to="/" className="inline-flex items-center gap-2 min-h-11">
              <img src={ebanSymbol} alt="" className="w-8 h-8" />
              <span className="font-display text-xl font-bold tracking-wide">EBAN</span>
            </Link>
          )}
          <AgentBadge />
        </div>
      </header>
      <main className="mx-auto max-w-xl px-5 pt-5 pb-16">
        {isAgent === null ? (
          <p className="font-body text-slate">Checking…</p>
        ) : isAgent ? (
          children
        ) : (
          <div className="pt-10">
            <h1 className="font-display text-[34px] leading-tight">EBAN agents only</h1>
            <p className="font-body text-slate mt-2">Ask EBAN to add you to the team.</p>
            <Link to="/" className="mt-6 inline-flex min-h-[52px] items-center px-6 rounded-2xl bg-gold text-ink font-body font-bold">Go home</Link>
          </div>
        )}
      </main>
    </div>
  );
};

export const agentInput =
  "w-full min-h-[52px] rounded-2xl bg-white shadow-[0_8px_24px_rgba(16,40,48,0.06)] border border-line px-4 font-body text-[16px] text-ink placeholder:text-slate/70 focus:outline-none focus:border-brass";
export const agentBtnGold = "w-full min-h-[56px] rounded-2xl bg-gold text-ink font-body font-bold text-base disabled:opacity-50";
export const agentBtnGreen = "w-full min-h-[56px] rounded-2xl bg-[#1F7A4D] text-white font-body font-bold text-base disabled:opacity-50";
export const agentBtnLine = "w-full min-h-[52px] rounded-2xl border border-line font-body font-bold text-[15px] disabled:opacity-50";
