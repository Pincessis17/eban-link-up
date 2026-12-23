import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { LogOut, ShieldCheck, type LucideIcon } from "lucide-react";
import { useAgentBase } from "@/hooks/useAgentBase";
import ebanSymbol from "@/assets/eban-symbol.png";
import { useAuth } from "@/hooks/useAuth";
import { AdminViewSwitcher } from "@/components/AdminViewSwitcher";
import { ModeSwitcher } from "@/components/ModeSwitcher";
import { useExpireStale } from "@/hooks/useExpireStale";
import { NotificationBell } from "@/components/NotificationBell";

export type NavItem = {
  to: string;
  label: string;
  match?: (path: string) => boolean;
  /** Icon for the phone tab bar. */
  icon?: LucideIcon;
  /** Shorter label for the phone tab bar. */
  short?: string;
  /** The main action, shown as a raised button in the middle of the phone tab bar. */
  primary?: boolean;
  /** Leave out of the phone tab bar (reachable another way, e.g. Profile via the avatar). */
  desktopOnly?: boolean;
};

const initials = (name?: string | null, email?: string | null) => {
  const src = (name || email || "").trim();
  if (!src) return "·";
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || src[0].toUpperCase();
};

export const HOME_PAGE = "/?view=site";
const toTop = () => window.scrollTo({ top: 0, behavior: "smooth" });
/** Where the EBAN logo goes: signed-in senders to Who's flying, travelers to Find parcels, admins to Overview. */
export const useLogoHome = () => {
  const { user, profile } = useAuth();
  if (!user) return HOME_PAGE;
  return profile?.role === "Traveller" ? "/traveler/browse" : profile?.role === "Admin" ? "/admin" : "/sender/trips";
};

export const EbanLogo = ({ to, sub, dark = false }: { to?: string; sub?: string; dark?: boolean }) => {
  const home = useLogoHome();
  return (
    <Link to={to ?? home} onClick={toTop} className="flex items-center gap-2.5 shrink-0" aria-label={to === HOME_PAGE || (!to && home === HOME_PAGE) ? "EBAN homepage" : "EBAN home"}>
      <img src={ebanSymbol} alt="" className="w-9 h-9 object-contain scale-125" />
      <span className="leading-none">
        <span className={`block font-display text-[19px] tracking-[0.04em] ${dark ? "text-paper" : "text-ink"}`}>EBAN</span>
        {sub && <span className="block mt-1 text-[9px] font-body font-semibold uppercase tracking-[0.18em] text-brass-deep">{sub}</span>}
      </span>
    </Link>
  );
};

/** Shared top bar for the sender and traveler portals: paper bar, centred links, kente rail underneath. */
export const AppNav = ({ home, sub, items }: { home: string; sub: string; items: NavItem[] }) => {
  useExpireStale();
  const { signOut, profile, user } = useAuth();
  const { pathname } = useLocation();
  const active = (i: NavItem) => (i.match ? i.match(pathname) : pathname === i.to);
  const agent = useAgentBase(profile?.role === "Admin" ? undefined : user?.id);

  const link = (i: NavItem) => (
    <Link
      key={i.to}
      to={i.to}
      className={`whitespace-nowrap px-1 py-2 text-[13px] font-body transition-colors ${
        active(i) ? "text-ink font-semibold" : "text-slate hover:text-ink"
      }`}
      aria-current={active(i) ? "page" : undefined}
    >
      {i.label}
    </Link>
  );

  return (
    <>
      <AdminViewSwitcher />
      <header className="sticky top-0 z-40 bg-paper/95 backdrop-blur">
        <div className="container mx-auto flex h-16 items-center justify-between gap-4">
          <EbanLogo sub={sub} />
          <nav className="hidden lg:flex items-center gap-6" aria-label="Main">{items.map(link)}</nav>
          <div className="flex items-center gap-2 sm:gap-3">
            {agent?.isAgent && (
              <Link to="/agent" className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink px-3 font-body text-[13px] font-bold text-brass">
                <ShieldCheck className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Agent jobs</span><span className="sm:hidden">Agent</span>
              </Link>
            )}
            <ModeSwitcher />
            <NotificationBell />
            <Link
              to="/profile"
              title="Your profile"
              aria-label="Your profile"
              className="relative after:absolute after:-inset-1.5 after:content-[''] w-8 h-8 rounded-full bg-paper-2 border border-line flex items-center justify-center text-[11px] font-body font-bold text-brass-deep hover:border-brass transition-colors"
            >
              {initials(profile?.full_name, user?.email)}
            </Link>
            <button onClick={signOut} title="Sign out" className="hidden lg:inline-flex p-3 text-slate hover:text-kente transition-colors" aria-label="Sign out">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="kente-rail" />
      </header>
      <TabBar items={items.filter((i) => !i.desktopOnly)} active={active} />
    </>
  );
};

/** Phone tab bar: every section one tap away, the main action raised in the middle. */
const TabBar = ({ items, active }: { items: NavItem[]; active: (i: NavItem) => boolean }) => {
  useEffect(() => {
    document.body.classList.add("has-tabbar");
    return () => document.body.classList.remove("has-tabbar");
  }, []);
  return (
    <nav
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-line bg-paper/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
      aria-label="Main"
    >
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((i) => {
          const on = active(i);
          const Icon = i.icon;
          return (
            <li key={i.to}>
              <Link
                to={i.to}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 font-body text-[11px] leading-none ${
                  on ? "text-ink font-semibold" : "text-slate"
                }`}
              >
                {i.primary ? (
                  <span className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-brass text-ink shadow-[0_8px_20px_-6px_rgba(139,97,24,0.6)] ring-4 ring-paper">
                    {Icon && <Icon className="h-5 w-5" aria-hidden />}
                  </span>
                ) : (
                  Icon && <Icon className={`h-5 w-5 ${on ? "text-brass-deep" : ""}`} aria-hidden />
                )}
                <span className="truncate max-w-full">{i.short ?? i.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
