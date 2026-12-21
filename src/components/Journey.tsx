import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, Lock, MessageCircle, Phone, type LucideIcon } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { CopyButton } from "@/components/CopyButton";
import { PAYMENT_METHODS, detailParts } from "@/lib/paymentConfig";

import { useCurrency, amountFor } from "@/lib/currency";
import { CurrencySwitch, UsdNote } from "@/components/CurrencySwitch";
import { Photo, type PhotoName } from "@/components/Photo";

/**
 * The parcel journey: a map of steps (one level at a time, later ones locked) and a page per step.
 * Used by both the sender's and the traveler's parcel pages.
 */

export interface JourneyStep {
  key: string;
  title: string;
  sub?: string;
  done: boolean;
  /** A step that doesn't block the next one (chatting): the step after it is open while it's current. */
  soft?: boolean;
  icon: LucideIcon;
  /** The last step: drawn as the finish line. */
  finish?: boolean;
}

export type StepState = "done" | "current" | "open" | "locked";

export const journeyStates = (steps: JourneyStep[]) => {
  let current = steps.findIndex((s) => !s.done);
  const allDone = current === -1;
  if (allDone) current = steps.length - 1;
  const reach = current + (steps[current]?.soft ? 1 : 0);
  const states: StepState[] = steps.map((s, i) =>
    s.done ? "done" : i === current ? "current" : i <= reach ? "open" : "locked",
  );
  return { current, states, allDone };
};

/** The kente stripe is off in the teal redesign. */
const STRIPE = { display: "none" } as const;

/** The level map. */
export const JourneyMap = ({
  backTo,
  backLabel,
  title,
  subtitle,
  people,
  steps,
  onOpen,
  banner,
  footer,
  photo,
}: {
  backTo: string;
  backLabel: string;
  title: string;
  subtitle: string;
  people?: ReactNode;
  steps: JourneyStep[];
  onOpen: (index: number) => void;
  banner?: ReactNode;
  footer?: ReactNode;
  photo?: PhotoName;
}) => {
  const { current, states, allDone } = journeyStates(steps);
  const lockedTap = (i: number) => {
    const blocker = steps[current];
    toast({ title: `"${steps[i].title}" is locked`, description: `Finish "${blocker?.title}" first. It opens by itself when that's done.` });
  };
  return (
    <div className="bg-background min-h-[calc(100vh-64px)] relative">
      <div className="eban-rings relative overflow-hidden bg-teal text-white">
        <div aria-hidden className="eban-dots pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-xl px-5 pt-5 pb-8">
          <div className="flex items-center justify-between">
            <Link to={backTo} aria-label={backLabel} className="inline-flex h-10 items-center gap-1 rounded-full bg-white/15 pl-1.5 pr-4 font-body text-[13px] font-bold hover:bg-white/25">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20"><ChevronLeft className="h-4 w-4" strokeWidth={2.6} aria-hidden /></span>Back
            </Link>
            <span className="font-body text-[12px] font-extrabold text-ink bg-brass px-3 py-1.5 rounded-full">
              {allDone ? "All done" : `Step ${current + 1} of ${steps.length}`}
            </span>
          </div>
          <p className="font-body text-[13px] font-semibold text-white/80 mt-4">{subtitle}</p>
          <h1 className="font-display text-[29px] font-extrabold leading-tight mt-1">{title.charAt(0).toUpperCase() + title.slice(1)}</h1>
        </div>
      </div>
      <div className="mx-auto max-w-xl px-5 pt-4 pb-32">
        {photo && <Photo name={photo} className="rise mt-1 aspect-[16/6]" rounded="rounded-2xl" />}
        {people && <div className="rise mt-3">{people}</div>}
        {banner && <div className="rise-2 mt-4">{banner}</div>}

        <ol className="mt-6" aria-label="Your steps">
          {steps.map((s, i) => {
            const st = states[i];
            const right = i % 2 === 1;
            const Icon = s.icon;
            const size = st === "current" ? "w-[84px] h-[84px]" : "w-[62px] h-[62px]";
            const circle =
              st === "done"
                ? "bg-brass text-ink shadow-[0_8px_18px_rgba(245,178,41,0.35)]"
                : st === "current"
                  ? "bg-ink text-brass journey-pulse"
                  : st === "open"
                    ? "bg-white border-[3px] border-brass text-brass-deep"
                    : s.finish
                      ? "bg-white border-[3px] border-dashed border-brass text-brass-deep"
                      : "bg-white border-2 border-line text-slate";
            const label = `Step ${i + 1}, ${st === "done" ? "done" : st === "locked" ? "locked" : st === "current" ? "you're here" : "open"}: ${s.title}`;
            const doneRoad = steps[i - 1]?.done;
            return (
              <li key={s.key}>
                {i > 0 && (
                  <svg viewBox="0 0 100 46" preserveAspectRatio="none" className="w-full h-[46px] -my-1" aria-hidden>
                    <path
                      d={right ? "M22 0 C 22 26, 78 20, 78 46" : "M78 0 C 78 26, 22 20, 22 46"}
                      fill="none"
                      stroke={doneRoad ? "#F5B229" : "#D5DDDE"}
                      strokeWidth="14"
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                    />
                    <path
                      d={right ? "M22 0 C 22 26, 78 20, 78 46" : "M78 0 C 78 26, 22 20, 22 46"}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="2.5"
                      vectorEffect="non-scaling-stroke"
                      strokeDasharray="2 10"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
                <div className={`flex items-center gap-4 ${right ? "flex-row-reverse text-right pr-[10%]" : "pl-[10%]"}`}>
                  <button
                    type="button"
                    aria-label={label}
                    onClick={() => (st === "locked" ? lockedTap(i) : onOpen(i))}
                    className={`${size} relative z-10 shrink-0 rounded-full flex items-center justify-center transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brass/50 ${circle}`}
                  >
                    {st === "done" ? <Check className="w-7 h-7" strokeWidth={3} aria-hidden /> : st === "locked" && !s.finish ? <Lock className="w-5 h-5" aria-hidden /> : <Icon className={st === "current" ? "w-9 h-9" : "w-6 h-6"} aria-hidden />}
                  </button>
                  <button type="button" tabIndex={-1} onClick={() => (st === "locked" ? lockedTap(i) : onOpen(i))} className={`min-w-0 font-body ${right ? "text-right" : "text-left"}`}>
                    {st === "current" && <span className="block text-[10px] font-extrabold tracking-[.14em] text-brass-deep">YOU'RE HERE</span>}
                    <span className={`block font-extrabold ${st === "current" ? "text-[17px] text-ink" : st === "locked" ? "text-[15px] text-slate" : "text-[15px] text-ink"}`}>{s.title}</span>
                    <span className="block text-xs text-slate mt-0.5">{st === "current" ? "Tap to open" : s.sub}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ol>

        {footer && <div className="mt-10 flex flex-wrap items-center justify-center gap-3">{footer}</div>}
      </div>

      <style>{`
        @keyframes journeyPulse{0%{box-shadow:0 0 0 6px rgba(245,178,41,.45)}70%{box-shadow:0 0 0 20px rgba(245,178,41,0)}100%{box-shadow:0 0 0 6px rgba(245,178,41,.45)}}
        .journey-pulse{box-shadow:0 0 0 6px rgba(245,178,41,.45);animation:journeyPulse 1.8s ease-out infinite}
        @media (prefers-reduced-motion: reduce){.journey-pulse{animation:none}}
      `}</style>
    </div>
  );
};

/** One step, on its own page. */
export const StepPage = ({
  index,
  total,
  title,
  intro,
  children,
  onMap,
  onNext,
  nextOpen,
  nextLabel = "Next step",
  primary,
  fill = false,
}: {
  index: number;
  total: number;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  onMap: () => void;
  onNext?: () => void;
  /** Whether the next step is open yet. */
  nextOpen: boolean;
  nextLabel?: string;
  /** Replaces the Next button with the step's own main action. */
  primary?: ReactNode;
  /** The content fills the screen between the header and the buttons (the chat). */
  fill?: boolean;
}) => (
  <div className="bg-background min-h-[calc(100vh-64px)]">
    <div className="eban-rings relative overflow-hidden bg-teal text-white">
      <div aria-hidden className="eban-dots pointer-events-none absolute inset-0" />
      <div className={`relative mx-auto max-w-xl px-5 ${fill ? "pt-3 pb-4" : "pt-5 pb-7"}`}>
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={onMap} className="inline-flex h-10 items-center gap-1 rounded-full bg-white/15 pl-1.5 pr-4 font-body text-[13px] font-bold hover:bg-white/25">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20"><ChevronLeft className="h-4 w-4" strokeWidth={2.6} aria-hidden /></span>Map
          </button>
          {fill && onNext && (
            <button
              type="button"
              onClick={onNext}
              disabled={!nextOpen}
              className="shrink-0 min-h-11 px-4 rounded-xl bg-brass font-body font-extrabold text-sm text-ink disabled:bg-white/15 disabled:text-white/80 inline-flex items-center gap-1.5"
            >
              {!nextOpen && <Lock className="w-3.5 h-3.5" aria-hidden />}
              {nextLabel}
            </button>
          )}
        </div>
        <h1 className={`font-display ${fill ? "text-2xl mt-2" : "text-[29px] mt-4"} font-extrabold leading-tight`}>{title}</h1>
        <div className="mt-3 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }} aria-hidden>
          {Array.from({ length: total }).map((_, i) => (
            <span key={i} className={`h-[5px] rounded-full ${i <= index ? "bg-brass" : "bg-white/25"}`} />
          ))}
        </div>
        <p className="mt-2 font-body text-[12px] font-bold text-white/85">Step {index + 1} of {total}</p>
      </div>
    </div>
    <div className={fill ? "journey-fill mx-auto max-w-xl px-5 pt-1 flex flex-col h-[calc(100dvh-64px-150px)] pb-[calc(84px+env(safe-area-inset-bottom))] lg:pb-0" : "mx-auto max-w-xl px-5 pt-5 pb-44 lg:pb-28"}>
      {intro && !fill && <div className="font-body text-[15px] text-slate mb-5">{intro}</div>}
      {fill ? <div className="mt-3 pb-3 flex-1 min-h-0 flex flex-col gap-3">{children}</div> : <div className="rise space-y-5">{children}</div>}
    </div>
    {!fill && <div className="fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] lg:bottom-0 z-30 bg-white/95 backdrop-blur shadow-[0_-8px_24px_rgba(16,40,48,0.06)]">
      <div className="mx-auto max-w-xl px-5 py-3 flex gap-3">
        <button type="button" onClick={onMap} className="flex-1 min-h-[52px] rounded-2xl border-[1.5px] border-[#D5DDDE] bg-white font-body font-bold text-[15px] text-ink hover:bg-secondary">
          Back to map
        </button>
        {primary ?? (onNext && (
          <button
            type="button"
            onClick={onNext}
            disabled={!nextOpen}
            className="flex-1 min-h-[52px] rounded-2xl bg-ink font-body font-bold text-[15px] text-white hover:bg-ink-2 disabled:bg-secondary disabled:text-muted-foreground inline-flex items-center justify-center gap-2"
          >
            {!nextOpen && <Lock className="w-4 h-4" aria-hidden />}
            {nextLabel}
          </button>
        ))}
      </div>
    </div>}
  </div>
);

/** The size of the part of the screen you can see: it shrinks when the phone keyboard opens. */
function useVisibleViewport() {
  const read = () => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (typeof window === "undefined") return { top: 0, height: 800, width: 400 };
    return vv ? { top: vv.offsetTop, height: vv.height, width: Math.round(vv.width ?? window.innerWidth) } : { top: 0, height: window.innerHeight, width: window.innerWidth };
  };
  const [box, setBox] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport;
    const on = () => setBox(read());
    vv?.addEventListener("resize", on);
    vv?.addEventListener("scroll", on);
    window.addEventListener("resize", on);
    on();
    return () => {
      vv?.removeEventListener("resize", on);
      vv?.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, []);
  return box;
}

/**
 * The chat step as a whole screen, like a messaging app: a slim dark header (back to the map, who you're
 * talking to, call, next step), an optional price bar, then the chat filling the rest. It always fits the
 * visible screen, so the message box sits right above the keyboard and nothing covers it.
 */
export const ChatScreen = ({
  name,
  index,
  total,
  onMap,
  onNext,
  nextOpen,
  nextHint,
  onCall,
  callLocked = false,
  priceBar,
  children,
}: {
  name: string;
  index: number;
  total: number;
  onMap: () => void;
  onNext?: () => void;
  nextOpen: boolean;
  /** Why Next is locked, read out and shown under the button's label. */
  nextHint?: string;
  onCall?: () => void;
  /** Show the call button greyed out (calls open once the payment is confirmed). */
  callLocked?: boolean;
  priceBar?: ReactNode;
  children: ReactNode;
}) => {
  const box = useVisibleViewport();
  const rootRef = useRef<HTMLDivElement>(null);
  // Typing in a box inside the chat?
  const [typing, setTyping] = useState(false);
  // The keyboard is open when you're typing and the visible screen is clearly shorter than it was.
  // The "full height" is measured again whenever the width changes (turning the phone).
  const full = useRef({ width: box.width, height: box.height });
  if (box.width !== full.current.width) full.current = { width: box.width, height: box.height };
  else if (!typing || box.height > full.current.height) full.current.height = Math.max(full.current.height, box.height);
  const keyboard = typing && box.height < full.current.height * 0.8;
  const landscape = box.width > full.current.height;
  const tight = keyboard && landscape;

  // A minimised call shows a "Return to call" bar at the very top: leave room for it.
  const [callBar, setCallBar] = useState(() => document.body.classList.contains("has-callbar"));
  useEffect(() => {
    const obs = new MutationObserver(() => setCallBar(document.body.classList.contains("has-callbar")));
    obs.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  // The page behind doesn't scroll, and pop-up messages appear just above the message box instead of over the header.
  useEffect(() => {
    const html = document.documentElement;
    const before = { body: document.body.style.overflow, html: html.style.overflow };
    document.body.style.overflow = "hidden";
    html.style.overflow = "hidden";
    document.body.classList.add("chat-screen-open");
    const style = document.createElement("style");
    style.textContent = "body.chat-screen-open .eban-toast-viewport{top:auto;bottom:var(--chat-toast-bottom,88px);max-height:40vh}";
    document.head.appendChild(style);
    return () => {
      style.remove();
      document.body.style.overflow = before.body;
      html.style.overflow = before.html;
      document.body.classList.remove("chat-screen-open");
      html.style.removeProperty("--chat-toast-bottom");
    };
  }, []);
  useEffect(() => {
    const below = Math.max(0, window.innerHeight - (box.top + box.height));
    document.documentElement.style.setProperty("--chat-toast-bottom", `${below + 80}px`);
  }, [box.top, box.height]);

  // Keyboard users: focus starts on "Back to map", Tab stays inside the chat, Escape goes back to the map.
  useEffect(() => {
    rootRef.current?.querySelector<HTMLElement>("[data-chat-back]")?.focus({ preventScroll: true });
  }, []);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onMap();
      return;
    }
    if (e.key !== "Tab" || !rootRef.current) return;
    const items = Array.from(
      rootRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), textarea, input, [tabindex="0"], a[href]'),
    ).filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || !rootRef.current.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !rootRef.current.contains(at))) { e.preventDefault(); first.focus(); }
  };
  const onFocusIn = (e: React.FocusEvent) => setTyping(/^(TEXTAREA|INPUT)$/.test((e.target as HTMLElement).tagName));
  const onFocusOut = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTyping(false);
    else if (!/^(TEXTAREA|INPUT)$/.test((e.relatedTarget as HTMLElement | null)?.tagName ?? "")) setTyping(false);
  };

  const ring = "focus:outline-none focus-visible:ring-4 focus-visible:ring-gold";
  const hintId = "chat-next-hint";
  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Chat with ${name}`}
      data-keyboard={keyboard}
      data-tight={tight}
      onKeyDown={onKeyDown}
      onFocus={onFocusIn}
      onBlur={onFocusOut}
      className="group fixed inset-x-0 z-[70] flex flex-col bg-teal"
      style={{ top: box.top, height: box.height, paddingTop: callBar ? "calc(44px + env(safe-area-inset-top))" : undefined }}
    >
      <div className={`shrink-0 bg-teal text-white ${callBar ? "" : "pt-[env(safe-area-inset-top)]"}`}>
        <div className={`mx-auto max-w-xl flex items-center gap-2 px-2 ${tight ? "h-11" : keyboard ? "h-12" : "h-16"}`}>
          <button type="button" data-chat-back onClick={onMap} aria-label="Back to map" className={`h-11 w-11 shrink-0 rounded-full flex items-center justify-center hover:bg-white/10 ${ring}`}>
            <ChevronLeft className="w-6 h-6" aria-hidden />
          </button>
          <span aria-hidden className={`${keyboard ? "h-8 w-8 text-base" : "h-10 w-10 text-lg"} shrink-0 rounded-full bg-gold text-ink font-display flex items-center justify-center`}>
            {name.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-body font-bold text-[16px] leading-tight truncate">{name}</p>
            <p className={`${keyboard ? "hidden" : ""} font-body text-[11.5px] text-white/80 font-semibold tracking-wide truncate`}>
              STEP {index + 1}/{total} · CHAT
            </p>
          </div>
          {!onCall && callLocked && (
            <button
              type="button"
              onClick={() => toast({ title: "Calls open after payment", description: `Once EBAN confirms the payment you can call ${name} free from here. Until then, use the chat.` })}
              aria-label={`Call ${name}: opens after payment`}
              className={`relative h-11 w-11 shrink-0 rounded-full border border-white/20 text-white/60 flex items-center justify-center ${ring}`}
            >
              <Phone className="w-5 h-5" aria-hidden />
              <span aria-hidden className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
                <Lock className="w-3 h-3" />
              </span>
            </button>
          )}
          {onCall && (
            <button type="button" onClick={onCall} aria-label={`Call ${name} free`} className={`h-11 w-11 shrink-0 rounded-full border border-white/20 text-gold flex items-center justify-center hover:bg-white/10 ${ring}`}>
              <Phone className="w-5 h-5" aria-hidden />
            </button>
          )}
          {onNext && (
            <button
              type="button"
              onClick={onNext}
              disabled={!nextOpen}
              aria-describedby={!nextOpen && nextHint ? hintId : undefined}
              title={!nextOpen ? nextHint : undefined}
              className={`h-11 shrink-0 pl-4 pr-2.5 rounded-full bg-gold text-ink font-body font-bold text-sm inline-flex items-center gap-0.5 disabled:bg-white/10 disabled:text-white/80 ${ring}`}
            >
              {!nextOpen && <Lock className="w-3.5 h-3.5 mr-1" aria-hidden />}
              Next
              <ChevronRight className="w-4 h-4" aria-hidden />
            </button>
          )}
        </div>
        {!nextOpen && nextHint && !keyboard && (
          <p id={hintId} className="mx-auto max-w-xl px-4 pb-1.5 -mt-1 text-right font-body text-[11.5px] text-white/80">
            <Lock className="inline w-3 h-3 -mt-0.5 mr-1" aria-hidden />
            {nextHint}
          </p>
        )}
        {!(!nextOpen && nextHint && !keyboard) && nextHint && <span id={hintId} className="sr-only">{nextHint}</span>}
        <div className={`${tight ? "hidden" : ""} h-1`} style={STRIPE} />
      </div>
      <div className="flex-1 min-h-0 flex flex-col bg-paper">
        <div className="mx-auto w-full max-w-xl flex-1 min-h-0 flex flex-col">
          {priceBar && (
            <div className="shrink-0 group-data-[tight=true]:hidden group-has-[.price-editing]:flex-1 group-has-[.price-editing]:min-h-0 group-has-[.price-editing]:overflow-y-auto group-has-[.price-editing]:!block">
              {priceBar}
            </div>
          )}
          <div className="flex-1 min-h-0 group-has-[.price-editing]:hidden">{children}</div>
        </div>
      </div>
    </div>
  );
};

/** Shown when the step you're on gets done: the next one has unlocked. */
export const StepUnlocked = ({ title, nextTitle, onNext, onMap }: { title: string; nextTitle?: string; onNext?: () => void; onMap: () => void }) => (
  <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[80] bg-ink text-white flex flex-col">
    <div className="h-1.5" style={STRIPE} />
    <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
      <div className="w-24 h-24 rounded-full bg-gold flex items-center justify-center border-4 border-[#FFE3A3] journey-pop">
        <Check className="w-12 h-12 text-ink" strokeWidth={3} aria-hidden />
      </div>
      <h2 className="font-display text-3xl mt-6">{title}</h2>
      {nextTitle && (
        <p className="font-body text-[15px] text-white/70 mt-3">
          Next up: <span className="text-gold font-semibold">{nextTitle}</span>
        </p>
      )}
    </div>
    <div className="mx-auto w-full max-w-xl px-5 pb-8 flex gap-3">
      <button type="button" onClick={onMap} className="flex-1 min-h-[52px] rounded-2xl border border-white/20 font-body font-bold text-[15px]">
        Back to map
      </button>
      {onNext && (
        <button type="button" onClick={onNext} className="flex-1 min-h-[52px] rounded-2xl bg-gold text-ink font-body font-bold text-[15px]">
          Next step
        </button>
      )}
    </div>
    <style>{`@keyframes journeyPop{0%{transform:scale(.4);opacity:0}70%{transform:scale(1.08)}100%{transform:scale(1);opacity:1}}.journey-pop{animation:journeyPop .5s ease-out both}@media (prefers-reduced-motion: reduce){.journey-pop{animation:none}}`}</style>
  </div>
);

/** Watches the step on screen; returns true once it goes from not done to done while it's open. */
export function useJustDone(stepKey: string | null, done: boolean) {
  const prev = useRef<{ key: string | null; done: boolean }>({ key: stepKey, done });
  const [justDone, setJustDone] = useState(false);
  useEffect(() => {
    if (prev.current.key === stepKey && !prev.current.done && done) setJustDone(true);
    if (prev.current.key !== stepKey) setJustDone(false);
    prev.current = { key: stepKey, done };
  }, [stepKey, done]);
  return [justDone, () => setJustDone(false)] as const;
}

/** A dark card that splits the price: the traveler's price + EBAN's fee = what the sender pays. */
export const PriceSplit = ({
  view,
  price,
  fee,
  feeNote,
  travelerName,
  senderName,
  handling = 0,
}: {
  view: "sender" | "traveler";
  price: number | null;
  fee: number;
  feeNote: string;
  travelerName?: string;
  senderName?: string;
  handling?: number;
}) => {
  const total = price != null ? Number(price) + fee + Number(handling || 0) : null;
  const { fmt } = useCurrency();
  return (
    <div className="rounded-2xl bg-ink text-white p-5 font-body">
      <div className="flex justify-end mb-2">
        <CurrencySwitch dark />
      </div>
      <div className="flex justify-between text-sm py-1">
        <span className="text-white/70">{view === "traveler" ? "You get" : `${travelerName ?? "The traveler"}'s price`}</span>
        <span className="font-semibold">{fmt(price)}</span>
      </div>
      <div className="flex justify-between text-sm py-1">
        <span className="text-white/70">+ EBAN's fee <span className="text-xs">({feeNote})</span></span>
        <span className="font-semibold">{fmt(fee)}</span>
      </div>
      {handling ? (
        <div className="flex justify-between text-sm py-1">
          <span className="text-white/70">+ EBAN handling</span>
          <span className="font-semibold">{fmt(handling)}</span>
        </div>
      ) : null}
      <div className="border-t border-white/20 mt-2 pt-3 flex justify-between items-baseline">
        <span className="font-semibold">{view === "traveler" ? `${senderName ?? "The sender"} pays` : "You pay"}</span>
        <span className="font-display text-3xl text-gold">{fmt(total)}</span>
      </div>
      <UsdNote usd={total} className="text-white/70 text-right mt-1" />
    </div>
  );
};

/** Where to send the money: Mobile money or Bank transfer, only the chosen one's details shown. */
export const PayMethodCard = ({ total, price, fee, travelerName, reference, handling = 0 }: { total: number | null; price: number | null; fee: number; travelerName?: string; reference: string; handling?: number }) => {
  const methods = PAYMENT_METHODS.filter((m) => m.details.length > 0);
  const [pick, setPick] = useState(0);
  const { fmt, currency, rates, isLocal, usd } = useCurrency();
  const amount = total != null ? amountFor(Number(total), currency, rates) : "";
  const method = methods[Math.min(pick, methods.length - 1)];
  const Row = ({ label, value, big = false }: { label: string; value: string; big?: boolean }) => (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs text-white/70">{label}</p>
        <p className={`${big ? "text-lg text-gold" : "text-base"} ${/\d/.test(value) ? "font-mono break-all" : "break-words"} font-bold mt-0.5`}>{value}</p>
      </div>
      <CopyButton value={value} label={label.toLowerCase()} />
    </div>
  );
  return (
    <div className="rounded-3xl bg-ink text-white p-5 font-body space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-white/70">Send exactly</span>
        <span className="font-display text-[34px] text-gold leading-none">{fmt(total)}</span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <UsdNote usd={total} className="text-white/70 min-w-0" />
        <CurrencySwitch dark className="shrink-0 ml-auto" />
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-white/70">
          {travelerName ?? "The traveler"} {fmt(price)} + EBAN fee {fmt(fee)}{handling ? ` + handling ${fmt(handling)}` : ""}
        </p>
        <CopyButton value={amount} label="amount" />
      </div>
      <div className="border-t border-white/20" />
      {methods.length === 0 ? (
        <p className="text-sm text-[#F3B4AE]">EBAN's payment details haven't been added yet. Please message the EBAN team before sending anything.</p>
      ) : (
        <>
          {methods.length > 1 && (
            <div role="tablist" aria-label="How you'll pay" className="flex gap-1 p-1 rounded-2xl bg-white/10">
              {methods.map((m, i) => (
                <button
                  key={m.label}
                  role="tab"
                  type="button"
                  aria-selected={i === pick}
                  onClick={() => setPick(i)}
                  className={`flex-1 min-h-10 rounded-xl text-sm font-bold ${i === pick ? "bg-gold text-ink" : "text-white"}`}
                >
                  {m.label.replace(/\s*\(.*\)$/, "")}
                </button>
              ))}
            </div>
          )}
          {methods.length === 1 && <p className="text-xs font-bold uppercase tracking-wider text-white/70">{method.label}</p>}
          <div className="space-y-3" role="tabpanel">
            {methods.length > 1 && method.label.includes("(") && <p className="text-xs text-white/70">{method.label.match(/\((.*)\)/)?.[1]}</p>}
            {method.details.map((d) => {
              const { label, value } = detailParts(d);
              return <Row key={d} label={label || method.label} value={value} />;
            })}
          </div>
        </>
      )}
      <div className="border-t border-white/20" />
      <Row label="Reference: put it in the payment note" value={reference} big />
      <p className="text-xs text-white/70">
        {isLocal
          ? `Rs at EBAN's rate (Rs ${rates.MUR} to $1). The price is ${usd(total)}.`
          : `If your app pays in another currency, send the equivalent of ${usd(total)}.`}
      </p>
    </div>
  );
};

/** Opens the chat in the corner. */
export const OpenChatButton = ({ name }: { name?: string }) => (
  <button
    type="button"
    onClick={() => window.dispatchEvent(new Event("eban:open-chat"))}
    className="inline-flex items-center gap-2 min-h-11 px-4 rounded-xl border border-border bg-card font-body text-sm font-semibold text-ink hover:bg-secondary"
  >
    <MessageCircle className="w-4 h-4" aria-hidden /> Open the chat{name ? ` with ${name}` : ""}
  </button>
);

/** A plain note card. */
export const Note = ({ title, children, tone = "plain" }: { title?: string; children: ReactNode; tone?: "plain" | "gold" | "green" | "red" }) => {
  const tones = {
    plain: "bg-card border-border",
    gold: "bg-gold/10 border-gold/40",
    green: "bg-emerald-500/10 border-emerald-500/30",
    red: "bg-destructive/10 border-destructive/30",
  };
  return (
    <div className={`rounded-2xl border p-4 font-body text-sm text-slate ${tones[tone]}`}>
      {title && <p className="font-semibold text-ink text-[15px] mb-1">{title}</p>}
      {children}
    </div>
  );
};
