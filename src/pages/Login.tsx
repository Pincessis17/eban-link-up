// Log in (from the mockups): Google, or email and password.
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import heroArt from "@/assets/landing-hero.jpg";
import { rememberNext, takeNext, takeNextFor } from "@/lib/nextPage";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { resendConfirmation } from "@/lib/authEmails";
import { GOOGLE_SIGNUP_KEY, GoogleButton, IconField, Kente, OrLine, PasswordField } from "@/components/AuthParts";
import { AuthDesktopHead, AuthShell } from "@/components/AuthDesktop";
import { EbanWordmark } from "@/components/Brand";

const Login = () => {
  const { signIn, user, profile, switchRole } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const justConfirmed = params.get("confirmed") === "1";
  // Read once on arrival: set by the Google button just before leaving for Google.
  const [google] = useState<{ role?: string | null; at?: number } | null>(() => {
    try {
      const g = JSON.parse(localStorage.getItem(GOOGLE_SIGNUP_KEY) || "null");
      return g && Date.now() - (g.at ?? 0) < 60 * 60_000 ? g : null;
    } catch { return null; }
  });
  const backFromGoogle = justConfirmed && !!google;
  useEffect(() => { rememberNext(params.get("next")); }, [params]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);

  // Back from Google or an email link: already signed in, so go straight on (once).
  const handled = useRef(false);
  useEffect(() => {
    if (!justConfirmed || !user || !profile || handled.current) return;
    handled.current = true;
    try { localStorage.removeItem(GOOGLE_SIGNUP_KEY); } catch { /* ignore */ }
    (async () => {
      // A brand-new Google account from the sign-up page: give it the side they picked, then the same next page as email sign-ups.
      const isNew = !!user.created_at && Date.now() - new Date(user.created_at).getTime() < 15 * 60_000;
      const role = google?.role === "Traveller" || google?.role === "Sender" ? google.role : null;
      if (backFromGoogle && isNew && role && profile.role !== "Admin") {
        if (profile.role !== role) await switchRole(role);
        navigate(role === "Sender" ? "/verify?welcome=1" : takeNext("Traveller"), { replace: true });
        return;
      }
      if (backFromGoogle && isNew && !role && profile.role !== "Admin") {
        navigate("/welcome", { replace: true });
        return;
      }
      navigate(await takeNextFor(profile.role, user.id), { replace: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [justConfirmed, user?.id, profile?.role]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error: err, role } = await signIn(email.trim(), password);
    setLoading(false);
    if (err) return setError(err);
    const { data } = await supabase.auth.getUser();
    navigate(await takeNextFor(role, data.user?.id));
  };

  return (
    <AuthShell>
      <div className="lg:flex lg:flex-col lg:justify-center lg:px-10 lg:py-6">
        <div className="relative h-[230px] overflow-hidden lg:hidden" style={{ height: "calc(230px + env(safe-area-inset-top))", background: "linear-gradient(180deg,#FBF7EF 0%,#FDEAC5 100%)" }}>
          <Kente />
          <img src={heroArt} alt="" className="absolute -bottom-[34px] -right-6 h-[188px] w-[160px] object-cover" style={{ WebkitMaskImage: "linear-gradient(90deg,transparent 0,#000 30%)", maskImage: "linear-gradient(90deg,transparent 0,#000 30%)" }} />
          <div className="relative px-[22px] pt-[22px]" style={{ paddingTop: "calc(22px + env(safe-area-inset-top))" }}>
            <Link to="/?view=site" aria-label="EBAN homepage"><EbanWordmark className="h-10" /></Link>
            <h1 className="mb-1.5 mt-6 font-display text-[36px] leading-[1.05] text-ink">Welcome back.</h1>
            <p className="max-w-[200px] font-body text-[14px] text-slate">Sign in to manage your parcels and trips.</p>
          </div>
        </div>
        <AuthDesktopHead title="Welcome back." sub="Sign in to manage your parcels and trips." />
        <form onSubmit={submit} className="relative -mt-5 min-h-[600px] rounded-t-[32px] bg-[#FFFDF8] px-[22px] pb-8 pt-[26px] shadow-[0_-8px_24px_-18px_rgba(12,17,25,.4)] lg:mt-6 lg:min-h-0 lg:rounded-none lg:bg-transparent lg:p-0 lg:shadow-none">
          {justConfirmed && !backFromGoogle && !error && <p className="mb-4 rounded-xl bg-forest/10 px-3 py-2 font-body text-[14px] text-forest">Email confirmed. Welcome to EBAN.</p>}
          <GoogleButton label="Continue with Google" onError={setError} />
          <OrLine />
          <div className="space-y-3">
            <IconField icon="mail" label="Email address" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <PasswordField id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div className="mt-1 text-right"><Link to="/forgot-password" className="inline-flex min-h-11 items-center font-body text-[14px] font-bold text-brass-deep">Forgot password?</Link></div>
          {error && (
            <div role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 font-body text-[14px] text-red-800">
              {error}
              {error.startsWith("Please confirm your email") && email && (
                <button type="button" disabled={resent} onClick={async () => { setResent(true); const e2 = await resendConfirmation(email); if (e2) { setResent(false); setError(e2); } else navigate(`/signup?confirm=${encodeURIComponent(email.trim())}`); }} className="mt-1 block min-h-11 font-bold underline">Send me a new code</button>
              )}
            </div>
          )}
          <button type="submit" disabled={loading} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-brass font-body text-[16px] font-extrabold text-ink disabled:opacity-60">
            {loading ? "Signing in…" : <>Log in <ArrowRight className="h-4 w-4" aria-hidden /></>}
          </button>
          <p className="mt-5 text-center font-body text-[14px] text-ink">No account? <Link to="/signup" className="inline-flex min-h-11 items-center font-bold underline">Create one</Link></p>
        </form>
      </div>
    </AuthShell>
  );
};

export default Login;
