import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { LogOut, type LucideIcon } from "lucide-react";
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

/** The EBAN symbol and name. Always opens the EBAN homepage (signed-in users included, via ?view=site). */
export const HOME_PAGE = "/?view=site";
const toTop = () => window.scrollTo({ top: 0, behavior: "smooth" });
export const EbanLogo = ({ to = HOME_PAGE, sub, dark = false }: { to?: string; sub?: string; dark?: boolean }) => (
  <Link to={to} onClick={toTop} className="flex items-center gap-2.5 shrink-0" aria-label="EBAN homepage">
    <img src={ebanSymbol} alt="" className="w-9 h-9 object-contain scale-125" />
    <span className="leading-none">
      <span className={`block font-display text-[19px] font-bold tracking-[0.04em] ${dark ? "text-white" : "text-ink"}`}>EBAN</span>
      {sub && <span className={`block mt-1 text-[9px] font-body font-bold uppercase tracking-[0.18em] ${dark ? "text-brass" : "text-brass-deep"}`}>{sub}</span>}
    </span>
  </Link>
);

/** Shared top bar for the sender and traveler portals: paper bar, centred links, kente rail underneath. */
export const AppNav = ({ home, sub, items }: { home: string; sub: string; items: NavItem[] }) => {
  useExpireStale();
  const { signOut, profile, user } = useAuth();
  const { pathname } = useLocation();
  const active = (i: NavItem) => (i.match ? i.match(pathname) : pathname === i.to);

  const link = (i: NavItem) => (
    <Link
      key={i.to}
      to={i.to}
      className={`whitespace-nowrap px-1 py-2 text-[13px] font-body transition-colors ${
        active(i) ? "text-white font-bold" : "text-white/75 hover:text-white"
      }`}
      aria-current={active(i) ? "page" : undefined}
    >
      {i.label}
    </Link>
  );

  return (
    <>
      <AdminViewSwitcher />
      <header className="sticky top-0 z-40 bg-teal text-white">
        <div aria-hidden className="eban-dots pointer-events-none absolute inset-0" />
        <div className="container relative mx-auto flex h-16 items-center justify-between gap-4">
          <EbanLogo sub={sub} dark />
          <nav className="hidden lg:flex items-center gap-6" aria-label="Main">{items.map(link)}</nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <ModeSwitcher dark />
            <NotificationBell dark />
            <Link
              to="/profile"
              title="Your profile"
              aria-label="Your profile"
              className="relative after:absolute after:-inset-1.5 after:content-[''] w-9 h-9 rounded-full bg-brass border-2 border-white/45 flex items-center justify-center text-[12px] font-body font-extrabold text-ink hover:border-white transition-colors"
            >
              {initials(profile?.full_name, user?.email)}
            </Link>
            <button onClick={signOut} title="Sign out" className="hidden lg:inline-flex p-3 text-white/75 hover:text-white transition-colors" aria-label="Sign out">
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
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 rounded-t-3xl bg-white shadow-[0_-6px_24px_rgba(16,40,48,0.08)] pb-[env(safe-area-inset-bottom)]"
      aria-label="Main"
    >
      <ul className="grid px-1" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((i) => {
          const on = active(i);
          const Icon = i.icon;
          return (
            <li key={i.to}>
              <Link
                to={i.to}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-[72px] flex-col items-center justify-center gap-1 px-1 pb-1 font-body text-[11px] leading-none ${
                  on ? "text-brass-deep font-extrabold" : i.primary ? "text-ink font-bold" : "text-slate font-semibold"
                }`}
              >
                {i.primary ? (
                  <span className="-mt-8 flex h-[58px] w-[58px] items-center justify-center rounded-full bg-brass text-ink shadow-[0_10px_24px_rgba(245,178,41,0.45)] ring-[5px] ring-white">
                    {Icon && <Icon className="h-6 w-6" strokeWidth={2.6} aria-hidden />}
                  </span>
                ) : (
                  Icon && <Icon className={`h-[22px] w-[22px] ${on ? "text-brass-deep" : ""}`} strokeWidth={on ? 2.4 : 2} aria-hidden />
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
