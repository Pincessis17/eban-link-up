import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

export interface TurnItem {
  to: string;
  title: string;
  sub: string;
}

/** The first thing on a home screen: what's waiting on you, one tap each. */
export const YourTurn = ({ items, loading = false }: { items: TurnItem[]; loading?: boolean }) => {
  if (loading) return null;
  return (
    <section aria-label="Your turn" className="rise relative rounded-3xl bg-ink text-white p-5 mb-6 shadow-[0_16px_40px_rgba(16,40,48,0.18)]">
      <p className="font-body text-[11px] font-extrabold tracking-[.14em] text-brass">YOUR TURN</p>
      {items.length === 0 ? (
        <p className="font-display text-2xl font-bold mt-1">You're all caught up</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((it) => (
            <li key={it.to + it.title}>
              <Link to={it.to} className="flex items-center gap-3 rounded-2xl bg-gold text-ink px-4 py-3 min-h-[60px] hover:brightness-105">
                <div className="min-w-0 flex-1">
                  <p className="font-body font-bold text-[16px] leading-tight">{it.title}</p>
                  <p className="font-body text-sm truncate opacity-80">{it.sub}</p>
                </div>
                <ChevronRight className="w-5 h-5 shrink-0" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
