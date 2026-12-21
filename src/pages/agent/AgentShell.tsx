import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import ebanSymbol from "@/assets/eban-symbol.png";

const STRIPE = { background: "repeating-linear-gradient(90deg, #0E1116 0 18px, #D4A017 18px 30px, #1F7A4D 30px 44px, #B3261E 44px 52px)" };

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
  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1F7A4D] text-white px-3 py-1 font-body text-[12px] font-bold tracking-[.12em]">
    <ShieldCheck className="w-4 h-4" aria-hidden /> EBAN AGENT
  </span>
);

/** The dark agent look: big type, gold and green on ink. */
export const AgentShell = ({ children, back }: { children: ReactNode; back?: { to: string; label: string } }) => {
  const isAgent = useIsAgent();
  return (
    <div className="min-h-screen bg-[#0E1116] text-[#FAF6EE]">
      <div className="h-1.5" style={STRIPE} />
      <header className="mx-auto max-w-xl px-5 pt-4 flex items-center justify-between gap-3">
        {back ? (
          <Link to={back.to} className="-ml-2 inline-flex items-center gap-1 min-h-11 px-2 rounded-lg font-body text-[15px] font-semibold hover:bg-white/5">
            <ChevronLeft className="w-5 h-5" aria-hidden /> {back.label}
          </Link>
        ) : (
          <Link to="/" className="inline-flex items-center gap-2 min-h-11">
            <img src={ebanSymbol} alt="" className="w-8 h-8" />
            <span className="font-display text-xl tracking-wide">EBAN</span>
          </Link>
        )}
        <AgentBadge />
      </header>
      <main className="mx-auto max-w-xl px-5 pt-5 pb-16">
        {isAgent === null ? (
          <p className="font-body text-[#B9B2A4]">Checking…</p>
        ) : isAgent ? (
          children
        ) : (
          <div className="pt-10">
            <h1 className="font-display text-[34px] leading-tight">EBAN agents only</h1>
            <p className="font-body text-[#B9B2A4] mt-2">Ask EBAN to add you to the team.</p>
            <Link to="/" className="mt-6 inline-flex min-h-[52px] items-center px-6 rounded-2xl bg-gold text-ink font-body font-bold">Go home</Link>
          </div>
        )}
      </main>
    </div>
  );
};

export const agentInput =
  "w-full min-h-[52px] rounded-2xl bg-white/5 border border-white/15 px-4 font-body text-[16px] text-[#FAF6EE] placeholder:text-[#7D7768] focus:outline-none focus:border-gold";
export const agentBtnGold = "w-full min-h-[56px] rounded-2xl bg-gold text-ink font-body font-bold text-base disabled:opacity-50";
export const agentBtnGreen = "w-full min-h-[56px] rounded-2xl bg-[#1F7A4D] text-white font-body font-bold text-base disabled:opacity-50";
export const agentBtnLine = "w-full min-h-[52px] rounded-2xl border border-white/20 font-body font-bold text-[15px] disabled:opacity-50";
