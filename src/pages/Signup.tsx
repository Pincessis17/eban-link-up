// Sign up (mockup 1) and the 6-digit email code (mockup 2). After the code, senders go to the ID check.
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Mail, X } from "lucide-react";
import heroArt from "@/assets/landing-hero.jpg";
import { supabase } from "@/integrations/supabase/client";
import { rememberNext, takeNext } from "@/lib/nextPage";
import { useAuth } from "@/hooks/useAuth";
import { friendlyAuthError } from "@/lib/authEmails";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/legal";
import { CodeBoxes, GoogleButton, IconField, Kente, OrLine, PasswordField } from "@/components/AuthParts";
import { AuthDesktopHead, AuthShell } from "@/components/AuthDesktop";
import { EbanWordmark } from "@/components/Brand";

const RESEND_SECONDS = 60;
const strongEnough = (p: string) => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);

/** Where a new account goes once the email is confirmed. No side picked yet: they choose it next.
 *  Senders verify their ID first (they can skip). */
const afterSignup = (picked: "Sender" | "Traveller" | null) =>
  picked === null ? "/welcome" : picked === "Sender" ? "/verify?welcome=1" : takeNext("Traveller");

const Signup = () => {
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // A link can still pick the side (?as=traveler or ?as=sender); otherwise they choose right after sign-up.
  const as = (params.get("as") ?? "").toLowerCase();
  const picked: "Sender" | "Traveller" | null = as.startsWith("travel") ? "Traveller" : as.startsWith("send") ? "Sender" : null;
  const role: "Sender" | "Traveller" = picked ?? "Sender";
  useEffect(() => { rememberNext(params.get("next")); }, [params]);

  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [codeFor, setCodeFor] = useState<string | null>(() => params.get("confirm"));
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(() => (params.get("confirm") ? RESEND_SECONDS : 0));
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (first.trim().length < 1 || last.trim().length < 1) return setError("Add your first and last name, as on your ID.");
    if (!strongEnough(password)) return setError("Use at least 8 characters, with letters and numbers.");
    setLoading(true);
    const { error: err, needsConfirmation } = await signUp(email.trim(), password, `${first.trim()} ${last.trim()}`, role, {
      country: "", termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION,
    });
    setLoading(false);
    if (err) return setError(err);
    if (needsConfirmation) {
      setCodeFor(email.trim());
      setCode("");
      setWait(RESEND_SECONDS);
      window.scrollTo(0, 0);
      return;
    }
    navigate(afterSignup(picked), { replace: true });
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeFor || code.length !== 6) return;
    setLoading(true);
    setError(null);
    const { error: err } = await supabase.auth.verifyOtp({ email: codeFor, token: code, type: "signup" });
    setLoading(false);
    if (err) return setError(/expired|invalid/i.test(err.message) ? "That code is wrong or has expired. Check the latest email, or send a new code." : friendlyAuthError(err.message));
    navigate(afterSignup(picked), { replace: true });
  };

  const resend = async () => {
    if (!codeFor || wait > 0) return;
    setError(null);
    const { error: err } = await supabase.auth.resend({ type: "signup", email: codeFor });
    if (err) return setError(friendlyAuthError(err.message));
    setNote("New code sent. Check your inbox.");
    setWait(RESEND_SECONDS);
  };

  // 2 · Check your email
  if (codeFor) {
    return (
      <AuthShell bg="bg-[#FBF7EF]">
        <div className="lg:flex lg:flex-col lg:justify-center lg:px-10 lg:py-6">
          <div className="lg:hidden"><Kente /></div>
          <div className="flex items-center justify-between px-5 py-3 lg:px-0">
            <button type="button" onClick={() => { setCodeFor(null); setError(null); }} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center text-ink"><ArrowLeft className="h-6 w-6" /></button>
            <EbanWordmark className="h-9" label />
            <span className="w-11" />
          </div>
          <form onSubmit={confirm} className="px-5 pb-10 text-center lg:px-0">
            <span className="mx-auto mt-4 flex h-[76px] w-[76px] items-center justify-center rounded-full bg-brass text-ink"><Mail className="h-8 w-8" aria-hidden /></span>
            <h1 className="mt-5 font-display text-[32px] leading-tight text-ink">Check your email.</h1>
            <p className="mt-1 font-body text-[15px] text-slate">We sent a 6-digit code to<br /><b className="text-ink">{codeFor}</b></p>
            <p className="mb-2 mt-7 text-left font-body text-[12px] font-extrabold tracking-[0.12em] text-slate">CODE FROM THE EMAIL</p>
            <CodeBoxes value={code} onChange={setCode} />
            {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-left font-body text-[14px] text-red-800">{error}</p>}
            {note && !error && <p role="status" className="mt-3 font-body text-[14px] text-forest">{note}</p>}
            <button type="submit" disabled={loading || code.length !== 6} className="mt-5 flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-brass font-body text-[16px] font-extrabold text-ink disabled:opacity-60">
              {loading ? "Checking…" : <>Confirm and continue <ArrowRight className="h-4 w-4" aria-hidden /></>}
            </button>
            <p className="mt-4 font-body text-[14px] text-slate">
              No email? Check spam, or{" "}
              {wait > 0 ? <>send a new code in <b className="text-ink">{Math.floor(wait / 60)}:{String(wait % 60).padStart(2, "0")}</b></> : <button type="button" onClick={resend} className="min-h-11 font-bold text-ink underline">send a new code</button>}
            </p>
            <button type="button" onClick={() => { setCodeFor(null); setError(null); setNote(null); }} className="mt-1 min-h-11 font-body text-[14px] font-bold text-brass-deep underline">Use a different email</button>
          </form>
        </div>
      </AuthShell>
    );
  }

  // 1 · Create your account
  return (
    <AuthShell>
      <div className="relative lg:px-10 lg:py-6">
        <div className="relative h-[230px] overflow-hidden lg:hidden" style={{ height: "calc(230px + env(safe-area-inset-top))", background: "linear-gradient(180deg,#FBF7EF 0%,#FDEAC5 100%)" }}>
          <Kente />
          <img src={heroArt} alt="" className="absolute -bottom-[34px] -right-6 h-[188px] w-[160px] object-cover" style={{ WebkitMaskImage: "linear-gradient(90deg,transparent 0,#000 30%)", maskImage: "linear-gradient(90deg,transparent 0,#000 30%)" }} />
          <div className="relative px-[22px] pt-[22px]" style={{ paddingTop: "calc(22px + env(safe-area-inset-top))" }}>
            <Link to="/?view=site" aria-label="EBAN homepage"><EbanWordmark className="h-10" /></Link>
            <h1 className="mb-1.5 mt-5 font-display text-[34px] leading-[1.05] text-ink">Create your account</h1>
            <p className="max-w-[210px] font-body text-[14px] text-slate">Join EBAN to send items or travel and earn.</p>
          </div>
          <Link to="/?view=site" aria-label="Close" style={{ top: "calc(16px + env(safe-area-inset-top))" }} className="absolute right-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/70 text-ink"><X className="h-4 w-4" /></Link>
        </div>
        <AuthDesktopHead title="Create an account" sub="Send parcels with someone already flying, or carry them and earn. It takes a minute." />
        <form onSubmit={create} className="relative -mt-[26px] min-h-[600px] rounded-t-[32px] bg-[#FFFDF8] px-[22px] pb-8 pt-[26px] shadow-[0_-8px_24px_-18px_rgba(12,17,25,.4)] lg:mt-6 lg:min-h-0 lg:rounded-none lg:bg-transparent lg:p-0 lg:shadow-none">
          <GoogleButton label="Sign up with Google" signupRole={picked ?? undefined} onError={setError} />
          <OrLine />
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <IconField icon="user" label="First name" autoComplete="given-name" required value={first} onChange={(e) => setFirst(e.target.value)} />
              <IconField icon="user" label="Last name" autoComplete="family-name" required value={last} onChange={(e) => setLast(e.target.value)} />
            </div>
            <IconField icon="mail" label="Email address" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <PasswordField id="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
            <p className="font-body text-[12px] text-slate">At least 8 characters, with letters and numbers. Use the name on your ID.</p>
          </div>
          {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 font-body text-[14px] text-red-800">{error}</p>}
          <button type="submit" disabled={loading} className="mt-5 flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-brass font-body text-[16px] font-extrabold text-ink disabled:opacity-60">
            {loading ? "Creating account…" : <>Create account <ArrowRight className="h-4 w-4" aria-hidden /></>}
          </button>
          <p className="mt-4 text-center font-body text-[12px] text-slate">
            By creating an account, you agree to EBAN's<br />
            <Link to="/terms" className="font-bold text-ink underline">Terms of Service</Link> and <Link to="/privacy" className="font-bold text-ink underline">Privacy Policy</Link>.
          </p>
          <p className="mt-4 text-center font-body text-[14px] text-ink">Already have an account? <Link to="/login" className="inline-flex min-h-11 items-center font-bold underline">Log in</Link></p>
        </form>
      </div>
    </AuthShell>
  );
};

export default Signup;
