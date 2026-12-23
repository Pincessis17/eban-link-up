// Desktop layout for the one-parcel journey pages (sender, traveler). On phones nothing changes:
// one column, as in the mockups. From 1024px: a top bar, the current step on the left,
// and the parcel summary and "Your steps" in a column on the right that stays in view.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { EbanLogo } from "@/components/AppNav";
import { NotificationBell } from "@/components/NotificationBell";
import { KenteBar } from "@/components/MockupUI";

export const DesktopBar = ({ sub, back, backLabel, right }: { sub: string; back: string; backLabel: string; right?: ReactNode }) => (
  <header className="sticky top-0 z-30 hidden border-b border-line bg-paper/95 backdrop-blur lg:block">
    <KenteBar />
    <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-8">
      <div className="flex items-center gap-8">
        <EbanLogo sub={sub} />
        <Link to={back} className="inline-flex min-h-11 items-center gap-1.5 font-body text-[14px] font-bold text-ink hover:text-brass-deep">
          <ArrowLeft className="h-4 w-4" aria-hidden /> {backLabel}
        </Link>
      </div>
      <div className="flex items-center gap-3">{right}<NotificationBell /></div>
    </div>
  </header>
);

/** Phone: summary, main, steps, after. Desktop: main and after on the left; summary and steps on the right. */
export const JourneyColumns = ({ summary, main, steps, after, step }: { summary: ReactNode; main: ReactNode; steps?: ReactNode; after?: ReactNode; step?: string }) => (
  <div className="px-5 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-10 lg:px-0">
    <aside className="lg:sticky lg:top-28 lg:col-start-2 lg:row-start-1">
      {summary}
      {steps && <div className="hidden lg:block">{steps}</div>}
    </aside>
    <div className="lg:col-start-1 lg:row-start-1">
      {step && <p className="mb-3 hidden font-body text-[12px] font-extrabold uppercase tracking-[0.14em] text-brass-deep lg:block">{step}</p>}
      {main}
      {steps && <div className="lg:hidden">{steps}</div>}
      {after}
    </div>
  </div>
);

export const journeyMain = "mx-auto max-w-md pb-10 md:max-w-xl lg:max-w-6xl lg:px-8 lg:pt-8 lg:pb-16";
