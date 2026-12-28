// Landing page waitlist for routes EBAN hasn't opened yet. People say if they send, travel or both,
// and where from and to. Admins read the demand per route on /admin/waitlist.
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, ArrowRight, Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { errMsg } from "@/lib/marketplace";

type Side = "sending" | "traveling" | "both";
const SIDES: { v: Side; label: string }[] = [
  { v: "sending", label: "I need items sent" },
  { v: "traveling", label: "I'm traveling" },
  { v: "both", label: "Both" },
];

const field = "h-12 w-full min-w-0 rounded-xl border border-line bg-white px-3.5 font-body text-[16px] text-ink placeholder:text-slate/70 focus:border-brass focus:outline-none focus:ring-2 focus:ring-brass/40";
const label = "mb-1.5 block font-body text-[13px] font-bold text-ink";

const isGhana = (s: string) => /accra|ghana|kumasi|kotoka/i.test(s);
const isMauritius = (s: string) => /mauritius|port louis|maurice/i.test(s);

export const RouteWaitlist = () => {
  const { user } = useAuth();
  const [side, setSide] = useState<Side | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const openRoute = (isGhana(from) && isMauritius(to)) || (isMauritius(from) && isGhana(to));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!side) return setError("Choose if you're sending, traveling or both.");
    if (from.trim().length < 2 || to.trim().length < 2) return setError("Add where you're going from and to.");
    if (!name.trim()) return setError("Add your name.");
    const c = contact.trim();
    const email = c.includes("@") ? c : null;
    const phone = email ? null : c.replace(/[^\d+]/g, "");
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setError("That email doesn't look right.");
    if (!email && (!phone || phone.length < 6)) return setError("Add an email or a WhatsApp number so we can tell you when it opens.");
    if (trap) return setDone(`${from.trim()} → ${to.trim()}`);
    setBusy(true);
    const { error: err } = await (supabase as any).from("route_waitlist").insert({
      side, from_place: from.trim(), to_place: to.trim(), name: name.trim(), email, phone, user_id: user?.id ?? null,
    });
    setBusy(false);
    if (err) return setError(`Couldn't join the waitlist. ${errMsg(err)}`);
    setDone(`${from.trim()} → ${to.trim()}`);
  };

  return (
    <section id="waitlist" className="scroll-mt-4 bg-ink text-paper">
      <div className="mx-auto max-w-6xl px-5 py-12 lg:grid lg:grid-cols-[minmax(0,1fr)_520px] lg:gap-14 lg:py-16">
        <div>
          <p className="font-body text-[11px] font-extrabold uppercase tracking-[0.16em] text-brass">New routes</p>
          <h2 className="mt-2 font-display text-[30px] leading-[1.1] md:text-[40px]">Not flying Accra ⇄ Mauritius? Join the waitlist.</h2>
          <p className="mt-3 max-w-md font-body text-[15px] leading-relaxed text-[#C9CED6]">
            Tell us your route. When enough people ask for the same one, we open it, and you hear first.
          </p>
        </div>

        <div className="mt-7 rounded-2xl bg-paper p-5 text-ink shadow-[0_20px_40px_-20px_rgba(0,0,0,.6)] lg:mt-0">
          {done ? (
            <div className="py-6 text-center" role="status">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-forest text-white"><Check className="h-6 w-6" aria-hidden /></span>
              <p className="mt-3 font-display text-[24px]">You're on the list.</p>
              <p className="mt-1 font-body text-[15px] text-slate">{done}. We'll message you when this route opens.</p>
              <button type="button" onClick={() => { setDone(null); setFrom(""); setTo(""); }} className="mt-4 min-h-11 font-body text-[14px] font-bold text-ink underline underline-offset-2">Add another route</button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate>
              <fieldset>
                <legend className={label}>Are you…</legend>
                <div className="grid grid-cols-3 gap-2">
                  {SIDES.map((s) => (
                    <button key={s.v} type="button" aria-pressed={side === s.v} onClick={() => setSide(s.v)}
                      className={`min-h-12 rounded-xl border-[1.5px] px-2 font-body text-[13px] font-extrabold leading-tight transition-colors ${side === s.v ? "border-ink bg-ink text-paper" : "border-line bg-white text-ink hover:border-ink"}`}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
                <div>
                  <label htmlFor="wl-from" className={label}>From</label>
                  <input id="wl-from" className={field} value={from} onChange={(e) => setFrom(e.target.value)} placeholder="City, country" maxLength={80} autoComplete="off" />
                </div>
                <button type="button" aria-label="Swap from and to" onClick={() => { setFrom(to); setTo(from); }}
                  className="flex h-12 w-11 items-center justify-center rounded-xl border border-line bg-white text-ink hover:border-ink">
                  <ArrowLeftRight className="h-4 w-4" aria-hidden />
                </button>
                <div>
                  <label htmlFor="wl-to" className={label}>To</label>
                  <input id="wl-to" className={field} value={to} onChange={(e) => setTo(e.target.value)} placeholder="City, country" maxLength={80} autoComplete="off" />
                </div>
              </div>

              {openRoute && (
                <p className="mt-3 rounded-xl bg-forest/10 px-3.5 py-2.5 font-body text-[14px] text-forest">
                  This route is open now. <Link to="/signup" className="font-extrabold underline underline-offset-2">Get started</Link>
                </p>
              )}

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="wl-name" className={label}>Your name</label>
                  <input id="wl-name" className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
                </div>
                <div>
                  <label htmlFor="wl-contact" className={label}>Email or WhatsApp</label>
                  <input id="wl-contact" className={field} value={contact} onChange={(e) => setContact(e.target.value)} maxLength={160} autoComplete="email" />
                </div>
              </div>

              <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                <label htmlFor="wl-company">Company</label>
                <input id="wl-company" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
              </div>

              {error && <p role="alert" className="mt-3 font-body text-[14px] font-bold text-[#A33327]">{error}</p>}

              <button type="submit" disabled={busy}
                className="mt-5 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink transition-opacity disabled:opacity-60">
                {busy ? "Joining…" : <>Join the waitlist <ArrowRight className="h-4 w-4" aria-hidden /></>}
              </button>
              <p className="mt-2.5 text-center font-body text-[12px] text-slate">We only use this to tell you when your route opens.</p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
};
