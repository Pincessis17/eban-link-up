// Admin sidebar from the mockups: dark ink, the main desks with red counts, more tools underneath.
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { NotificationBell } from "@/components/NotificationBell";
import { KENTE_BG } from "@/components/MockupUI";
import { EbanWordmark } from "@/components/Brand";

type Badges = { payments: number; payouts: number; id_checks: number; disputes: number };

const MAIN: { to: string; label: string; badge?: keyof Badges; match?: (p: string) => boolean }[] = [
  { to: "/admin", label: "Overview", match: (p) => p === "/admin" },
  { to: "/admin/bookings", label: "Parcels", match: (p) => p.startsWith("/admin/bookings") || p.startsWith("/admin/parcels") },
  { to: "/admin/payments", label: "Payments", badge: "payments" },
  { to: "/admin/payouts", label: "Payouts", badge: "payouts" },
  { to: "/admin/verifications", label: "ID checks", badge: "id_checks", match: (p) => p.startsWith("/admin/verifications") || p.startsWith("/admin/identity") },
  { to: "/admin/disputes", label: "Disputes", badge: "disputes" },
  { to: "/admin/fees", label: "Prices" },
  { to: "/admin/team", label: "Team" },
  { to: "/admin/notes", label: "Notes" },
];
const MORE: { to: string; label: string }[] = [
  { to: "/agent", label: "Agent desk" },
  { to: "/admin/match", label: "Smart matcher" },
  { to: "/admin/travelers", label: "Travelers" },
  { to: "/admin/identity", label: "Face checks" },
  { to: "/admin/waitlist", label: "Route waitlist" },
  { to: "/admin/feedback", label: "Feedback" },
  { to: "/admin/audit", label: "Audit log" },
  { to: "/admin/security", label: "Security" },
  { to: "/sender/requests", label: "Sender view" },
  { to: "/traveler", label: "Traveler view" },
  { to: "/?view=site", label: "Public site" },
];

export const ADMIN_SIDEBAR_OFFSET_CLASS = "md:pl-64";

function useBadges() {
  const [b, setB] = useState<Badges | null>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    (supabase as any).rpc("admin_badges").then(({ data }: { data: Badges | null }) => setB(data ?? null));
  }, [pathname]);
  return b;
}

function useTwoStep() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    (supabase as any).rpc("my_admin_security").then(({ data }: { data: { has_authenticator: boolean }[] | null }) => setOn(!!data?.[0]?.has_authenticator));
  }, []);
  return on;
}

const shortName = (n?: string | null) => {
  const w = (n ?? "").trim().split(/\s+/).filter(Boolean);
  return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0] ?? "Admin";
};

export const AdminNav = () => {
  const { signOut, profile } = useAuth();
  const { pathname } = useLocation();
  const badges = useBadges();
  const twoStep = useTwoStep();
  const inMore = MORE.some((m) => pathname.startsWith(m.to) && m.to !== "/?view=site");
  const [more, setMore] = useState(inMore);
  const active = (i: (typeof MAIN)[number]) => (i.match ? i.match(pathname) : pathname.startsWith(i.to));
  const count = (i: (typeof MAIN)[number]) => (i.badge && badges ? badges[i.badge] : 0);

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col overflow-y-auto bg-ink px-4 pb-4 text-paper md:flex">
        <div aria-hidden className="-mx-4 h-1.5" style={{ background: KENTE_BG }} />
        <div className="mb-6 mt-5 flex items-start justify-between px-2">
          <Link to="/admin" className="leading-none">
            <EbanWordmark dark className="h-11" />
            <span className="mt-1 block font-body text-[11px] font-extrabold uppercase tracking-[0.18em] text-brass">Admin</span>
          </Link>
          <NotificationBell dark />
        </div>
        <nav className="flex flex-col gap-1" aria-label="Admin">
          {MAIN.map((i) => {
            const on = active(i);
            const n = count(i);
            return (
              <Link key={i.to} to={i.to} aria-current={on ? "page" : undefined}
                className={`flex min-h-11 items-center justify-between rounded-xl px-3.5 font-body text-[15px] font-semibold ${on ? "bg-brass text-ink" : "text-paper/80 hover:bg-white/5 hover:text-paper"}`}>
                {i.label}
                {n > 0 && <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-[#B3261E] px-1.5 font-body text-[12px] font-bold text-white">{n}</span>}
              </Link>
            );
          })}
        </nav>
        <button type="button" onClick={() => setMore((x) => !x)} aria-expanded={more} className="mt-5 flex min-h-11 items-center justify-between px-3.5 font-body text-[11px] font-extrabold uppercase tracking-[0.16em] text-paper/45 hover:text-paper/70">
          More tools <ChevronDown className={`h-4 w-4 transition-transform ${more ? "rotate-180" : ""}`} aria-hidden />
        </button>
        {more && (
          <nav className="flex flex-col gap-0.5" aria-label="More admin tools">
            {MORE.map((m) => (
              <Link key={m.to} to={m.to} className={`flex min-h-10 items-center rounded-lg px-3.5 font-body text-[14px] ${pathname === m.to ? "bg-white/10 text-paper" : "text-paper/60 hover:bg-white/5 hover:text-paper"}`}>{m.label}</Link>
            ))}
          </nav>
        )}
        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/5 p-3.5">
            <Link to="/admin/security" className="min-w-0">
              <p className="truncate font-body text-[14px] font-bold">{shortName(profile?.full_name)}</p>
              <p className={`font-body text-[12px] ${twoStep === false ? "text-[#F28B82]" : "text-paper/60"}`}>Admin · {twoStep === false ? "2-step off" : "2-step on"}</p>
            </Link>
            <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-paper/60 hover:bg-white/10 hover:text-paper"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </aside>

      {/* Phones and tablets: top bar with the main desks in a scrolling row. */}
      <nav className="sticky top-0 z-30 bg-ink text-paper md:hidden" aria-label="Admin">
        <div aria-hidden className="h-1.5" style={{ background: KENTE_BG }} />
        <div className="flex items-center justify-between px-4 py-3">
          <Link to="/admin" className="font-display text-[20px]">EBAN <span className="font-body text-[11px] font-extrabold tracking-[0.16em] text-brass">ADMIN</span></Link>
          <div className="flex items-center gap-1"><NotificationBell dark /><button type="button" onClick={signOut} aria-label="Sign out" className="flex h-11 w-11 items-center justify-center text-paper/70"><LogOut className="h-4 w-4" /></button></div>
        </div>
        <div className="flex gap-1.5 overflow-x-auto px-3 pb-3">
          {[...MAIN, { to: "/agent", label: "Agent desk" } as (typeof MAIN)[number]].map((i) => {
            const on = active(i);
            const n = count(i);
            return (
              <Link key={i.to} to={i.to} className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 font-body text-[13px] font-bold ${on ? "bg-brass text-ink" : "bg-white/5 text-paper/80"}`}>
                {i.label}{n > 0 && <span className="rounded-full bg-[#B3261E] px-1.5 text-[11px] text-white">{n}</span>}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
};
