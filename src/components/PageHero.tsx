import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";

/**
 * Teal page header from the redesign: small line, big serif title, optional Back pill,
 * role label and step dashes. With `overlap`, the first card on the page sits on top of
 * the teal (give the content after it the class `hero-overlap`).
 */
export const PageHero = ({
  title,
  eyebrow,
  back,
  role,
  right,
  step,
  overlap = false,
  narrow = false,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  /** A path, or true to go back one page. */
  back?: string | boolean;
  role?: string;
  right?: ReactNode;
  step?: { at: number; of: number; label?: string };
  overlap?: boolean;
  narrow?: boolean;
}) => {
  const navigate = useNavigate();
  const pill = "inline-flex h-10 items-center gap-1 rounded-full bg-white/15 pl-1.5 pr-4 font-body text-[13px] font-bold text-white hover:bg-white/25";
  const backEl = back ? (
    typeof back === "string" ? (
      <Link to={back} className={pill}>
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20"><ChevronLeft className="h-4 w-4" strokeWidth={2.6} aria-hidden /></span>Back
      </Link>
    ) : (
      <button type="button" onClick={() => navigate(-1)} className={pill}>
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20"><ChevronLeft className="h-4 w-4" strokeWidth={2.6} aria-hidden /></span>Back
      </button>
    )
  ) : null;
  return (
    <div className="eban-rings relative overflow-hidden bg-teal text-white">
      <div aria-hidden className="eban-dots pointer-events-none absolute inset-0" />
      <div className={`container relative mx-auto px-4 sm:px-6 pt-5 ${narrow ? "max-w-xl" : "max-w-4xl"} ${overlap ? "pb-[92px]" : "pb-8"}`}>
        {(backEl || role) && (
          <div className="mb-4 flex items-center justify-between gap-3">
            {backEl ?? <span />}
            {role && <span className="inline-flex h-8 items-center rounded-full border border-white/35 px-3.5 font-body text-[12px] font-bold">{role}</span>}
          </div>
        )}
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            {eyebrow && <p className="mb-1.5 font-body text-[13px] font-semibold text-white/80">{eyebrow}</p>}
            <h1 className="font-display text-[29px] sm:text-[36px] font-extrabold leading-[1.12] text-white">{title}</h1>
          </div>
          {right && <div className="shrink-0">{right}</div>}
        </div>
        {step && (
          <div className="mt-4">
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${step.of}, minmax(0, 1fr))` }} aria-hidden>
              {Array.from({ length: step.of }, (_, i) => (
                <span key={i} className={`h-[5px] rounded-full ${i < step.at ? "bg-brass" : "bg-white/25"}`} />
              ))}
            </div>
            <p className="mt-2 font-body text-[12px] font-bold text-white/85">
              Step {step.at} of {step.of}{step.label ? ` · ${step.label}` : ""}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

/** Light button for the right side of a PageHero. */
export const HeroAction = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="inline-flex h-11 items-center gap-2 rounded-xl bg-brass px-4 font-body text-[13px] font-extrabold text-ink shadow-[0_10px_24px_rgba(245,178,41,0.35)] hover:brightness-105">
    {children}
  </Link>
);
