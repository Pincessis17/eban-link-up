import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, LogOut, MapPin, Package, UserRound } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAgentBase } from "@/hooks/useAgentBase";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { KenteBar } from "@/components/MockupUI";
import { EbanWordmark } from "@/components/Brand";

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

const initials = (name?: string | null) =>
  (name ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "EB";

/** The agent look from the mockups: cream paper, kente bar, ink and brass. */
export const AgentShell = ({ children, back, chip, wide = false }: { children: ReactNode; back?: string; chip?: string; wide?: boolean }) => {
  const isAgent = useIsAgent();
  const { profile, user, signOut } = useAuth();
  const mine = useAgentBase(user?.id);
  const isAdmin = profile?.role === "Admin";
  return (
    <div className="min-h-screen bg-paper text-ink">
      <KenteBar />
      <header className={`mx-auto flex max-w-xl items-center justify-between gap-3 px-5 pt-4 md:max-w-2xl ${wide ? "lg:max-w-6xl lg:px-8 lg:pt-5" : ""}`}>
        {back ? (
          <Link to={back} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-paper-2">
            <ChevronLeft className="h-6 w-6" aria-hidden />
          </Link>
        ) : (
          <Link to="/agent" className="flex min-h-11 items-end gap-2" aria-label="EBAN agent jobs">
            <EbanWordmark className="h-10" />
            <span className="font-body text-[12px] font-extrabold tracking-[0.14em] text-brass-deep">AGENT</span>
          </Link>
        )}
        {chip ? (
          <span className="rounded-full bg-paper-2 px-3 py-1 font-body text-[13px] font-bold">{chip}</span>
        ) : (
          <div className="flex items-center gap-2">
            <Link to={isAdmin ? "/admin" : "/sender/requests"} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-ink px-4 font-body text-[14px] font-bold text-ink hover:bg-white">
              <Package className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">{isAdmin ? "Admin" : "Use EBAN as a sender"}</span><span className="sm:hidden">{isAdmin ? "Admin" : "Sender"}</span>
            </Link>
            <DropdownMenu>
              <DropdownMenuTrigger aria-label="Your agent profile" className="flex h-11 w-11 items-center justify-center rounded-full bg-brass font-body text-[14px] font-extrabold text-ink outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-ink">
                {initials((profile as { full_name?: string | null } | null)?.full_name)}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 rounded-xl p-2">
                <DropdownMenuLabel className="font-body">
                  <span className="block text-[15px] font-bold text-ink">{(profile as { full_name?: string | null } | null)?.full_name || "EBAN agent"}</span>
                  <span className="block truncate text-[12px] font-normal text-slate">{user?.email}</span>
                  <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-paper-2 px-2 py-0.5 text-[12px] font-bold text-ink">
                    <MapPin className="h-3 w-3" aria-hidden /> {isAdmin ? "Admin · all bases" : `Agent · ${mine?.base ?? "no base set"}`}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild><Link to="/profile" className="flex min-h-10 items-center gap-2 font-body text-[14px]"><UserRound className="h-4 w-4" aria-hidden /> My profile</Link></DropdownMenuItem>
                {!isAdmin && <DropdownMenuItem asChild><Link to="/sender/requests" className="flex min-h-10 items-center gap-2 font-body text-[14px]"><Package className="h-4 w-4" aria-hidden /> Use EBAN as a sender</Link></DropdownMenuItem>}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => signOut()} className="flex min-h-10 items-center gap-2 font-body text-[14px] text-[#A33327]"><LogOut className="h-4 w-4" aria-hidden /> Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </header>
      <main className={`mx-auto max-w-xl px-5 pb-16 pt-4 md:max-w-2xl ${wide ? "lg:max-w-6xl lg:px-8 lg:pt-6" : ""}`}>
        {isAgent === null ? (
          <p className="font-body text-slate">Checking…</p>
        ) : isAgent ? (
          children
        ) : (
          <div className="pt-10">
            <h1 className="font-display text-[34px] leading-tight">EBAN agents only</h1>
            <p className="mt-2 font-body text-slate">Ask EBAN to add you to the team.</p>
            <Link to="/" className="mt-6 inline-flex min-h-[52px] items-center rounded-2xl bg-brass px-6 font-body font-bold text-ink">Go home</Link>
          </div>
        )}
      </main>
    </div>
  );
};

export const agentInput =
  "w-full min-h-[52px] rounded-xl border border-line bg-white px-4 font-body text-[16px] text-ink placeholder:text-slate/60 focus:outline-none focus:border-ink focus:ring-2 focus:ring-brass/25";
export const agentBtnGold = "w-full min-h-[56px] rounded-2xl bg-brass text-ink font-body font-bold text-[16px] shadow-[0_10px_24px_-14px_rgba(180,130,20,.9)] disabled:opacity-50";
export const agentBtnGreen = "w-full min-h-[56px] rounded-2xl bg-forest text-paper font-body font-bold text-[16px] disabled:opacity-50";
export const agentBtnLine = "w-full min-h-[52px] rounded-2xl border border-ink/80 bg-white font-body font-bold text-[15px] text-ink disabled:opacity-50";
export const agentLabel = "block mb-1.5 font-body text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate";
