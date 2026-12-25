// Pieces shared by the sign-up, email code and log-in screens (from the mockups).
import { useRef, useState } from "react";
import { Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const KENTE_STYLE = { background: "repeating-linear-gradient(90deg,#A33327 0 18px,#D9A62A 18px 30px,#1F5B40 30px 44px,#0C1119 44px 50px)" };
export const Kente = () => <div aria-hidden className="h-1.5" style={KENTE_STYLE} />;

const box = "flex h-[52px] items-center gap-2.5 rounded-2xl border-[1.5px] border-line bg-white px-3.5 focus-within:border-brass focus-within:ring-2 focus-within:ring-brass/25";
const inputCls = "min-w-0 flex-1 border-0 bg-transparent p-0 font-body text-[16px] text-ink placeholder:text-slate/70 outline-none";

export const IconField = ({ icon, label, ...rest }: { icon: "user" | "mail"; label: string } & React.InputHTMLAttributes<HTMLInputElement>) => {
  const I = icon === "user" ? User : Mail;
  return (
    <label className={box}>
      <I className="h-[18px] w-[18px] shrink-0 text-slate" aria-hidden />
      <span className="sr-only">{label}</span>
      <input placeholder={label} className={inputCls} {...rest} />
    </label>
  );
};

export const PasswordField = (props: React.InputHTMLAttributes<HTMLInputElement>) => {
  const [show, setShow] = useState(false);
  return (
    <div className={box}>
      <Lock className="h-[18px] w-[18px] shrink-0 text-slate" aria-hidden />
      <label htmlFor={props.id} className="sr-only">Password</label>
      <input type={show ? "text" : "password"} placeholder="Password" className={inputCls} {...props} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="-mr-2 flex h-11 w-11 items-center justify-center text-slate">
        {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
      </button>
    </div>
  );
};

const GoogleG = () => (
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

/** Google sign-in. Needs the Google provider switched on in Supabase (Authentication → Sign In / Providers). */
export const GOOGLE_SIGNUP_KEY = "eban-google-signup";

/** On the sign-up page, pass signupRole so a new Google account keeps the side they picked (Google can't carry it). */
export const GoogleButton = ({ label, onError, signupRole }: { label: string; onError: (m: string) => void; signupRole?: "Sender" | "Traveller" }) => {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      // Remember it was Google (and, from the sign-up page, which side), so the page they come back to can tell.
      localStorage.setItem(GOOGLE_SIGNUP_KEY, JSON.stringify({ role: signupRole ?? null, at: Date.now() }));
    } catch { /* ignore */ }
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/login?confirmed=1` } });
    setBusy(false);
    if (error) onError(/not enabled|unsupported provider/i.test(error.message) ? "Google sign-in isn't switched on yet. Use your email for now." : error.message);
  };
  return (
    <button type="button" onClick={go} disabled={busy} className="flex h-[54px] w-full items-center justify-center gap-3 rounded-full border-[1.5px] border-line bg-white font-body text-[16px] font-bold text-ink shadow-[0_6px_14px_-10px_rgba(12,17,25,.35)] disabled:opacity-60">
      <GoogleG /> {busy ? "Opening Google…" : label}
    </button>
  );
};

export const OrLine = () => (
  <div className="my-5 flex items-center gap-3" aria-hidden><span className="h-px flex-1 bg-line" /><span className="font-body text-[14px] text-slate">or</span><span className="h-px flex-1 bg-line" /></div>
);

/** Six boxes for a 6-digit code. Pasting the whole code fills them all. */
export const CodeBoxes = ({ value, onChange, length = 6, big = false, label }: { value: string; onChange: (v: string) => void; length?: number; big?: boolean; label?: string }) => {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const set = (i: number, raw: string) => {
    const digits = raw.replace(/\D/g, "");
    if (digits.length > 1) {
      const v = (value.slice(0, i) + digits).slice(0, length);
      onChange(v);
      refs.current[Math.min(v.length, length - 1)]?.focus();
      return;
    }
    const arr = value.padEnd(length, " ").split("");
    arr[i] = digits || " ";
    onChange(arr.join("").replace(/\s+$/, "").replace(/ /g, ""));
    if (digits && i < length - 1) refs.current[i + 1]?.focus();
  };
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }} role="group" aria-label={label ?? `${length}-digit code`}>
      {Array.from({ length }, (_, i) => (
        <input key={i} ref={(el) => (refs.current[i] = el)} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={length}
          aria-label={`Digit ${i + 1}`} value={value[i] ?? ""}
          onChange={(e) => set(i, e.target.value)}
          onKeyDown={(e) => { if (e.key === "Backspace" && !value[i] && i > 0) { refs.current[i - 1]?.focus(); onChange(value.slice(0, i - 1)); } }}
          className={`${big ? "h-16 font-display text-[30px]" : "h-14 font-body text-[22px] font-extrabold"} w-full rounded-xl border bg-white text-center text-ink outline-none focus:border-ink focus:ring-2 focus:ring-brass/25 ${value.length === i ? "border-ink border-2" : "border-line"}`} />
      ))}
    </div>
  );
};
