import { FN } from "@/lib/functionNames";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ShieldCheck, ScanFace, Check, Clock, BookOpen, IdCard, Loader2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useVerification } from "@/hooks/useVerification";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { takeNext } from "@/lib/nextPage";
import { SenderNav } from "@/components/SenderNav";
import { TravelerNav } from "@/components/TravelerNav";

type Session = { status: string; reason: string | null; document_type: string | null; created_at: string };
type StartState = "idle" | "starting" | "not_configured" | "too_many" | "error";

/**
 * One place to get verified. With Didit set up, the person scans their passport or national ID card
 * and does a live face check on Didit's page, and the result comes back on its own. Until Didit is
 * set up, it falls back to the manual upload and video pages.
 */
const Verify = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returned = params.get("done") === "1";
  const v = useVerification();
  const [session, setSession] = useState<Session | null>(null);
  const [state, setState] = useState<StartState>("idle");
  const [message, setMessage] = useState("");
  // The check runs inside this page (a panel over EBAN), so people never leave the site.
  const [checkUrl, setCheckUrl] = useState<string | null>(null);

  // When the check finishes, Didit sends the panel back to /verify?done=1. If that page loaded inside the
  // panel, move the whole window there instead, so the result shows on the full page.
  useEffect(() => {
    try {
      if (returned && window.top && window.top !== window.self) window.top.location.href = "/verify?done=1";
    } catch { /* ignore */ }
  }, [returned]);

  const loadSession = useCallback(async () => {
    if (!user) return;
    const { data } = await (supabase as any)
      .from("kyc_sessions")
      .select("status, reason, document_type, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    setSession(data ?? null);
  }, [user]);
  useEffect(() => { loadSession(); }, [loadSession]);
  useLiveRefresh(loadSession);

  // Just back from Didit: the result usually arrives within a minute, so check every few seconds for a bit.
  useEffect(() => {
    if (!returned) return;
    let n = 0;
    const t = window.setInterval(() => { n += 1; void loadSession(); void v.reload(); if (n >= 20) window.clearInterval(t); }, 4000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returned]);

  const start = async () => {
    setState("starting");
    setMessage("");
    const { data, error } = await supabase.functions.invoke(FN.kycStart, { body: {} });
    if (error || !data) {
      setState("error");
      setMessage("The check couldn't start. Please try again in a minute.");
      return;
    }
    if (data.state === "ok" && data.url) { setCheckUrl(data.url); setState("idle"); return; }
    if (data.state === "verified" || data.state === "in_review") { await v.reload(); setState("idle"); return; }
    if (data.state === "not_configured") { setState("not_configured"); return; }
    if (data.state === "too_many") { setState("too_many"); return; }
    setState("error");
    setMessage(data.error ?? "The check couldn't start. Please try again in a minute.");
  };

  const Nav = profile?.role === "Traveller" ? TravelerNav : SenderNav;
  const waiting = returned && !v.verified && !v.submitted && (!session || ["Not Started", "In Progress"].includes(session.status));
  const declined = !v.verified && !v.submitted && session?.status === "Declined";

  return (
    <div className="min-h-screen bg-background">
      <Nav />
      <main className="container mx-auto px-4 sm:px-6 py-10 max-w-xl">
        <h1 className="font-display text-3xl text-ink">Verify your identity</h1>
        <p className="font-body text-slate mt-2">
          Everyone on EBAN is verified, so senders know who carries their parcel and travelers know who they're carrying for.
        </p>

        {!v.loaded ? (
          <p className="mt-8 font-body text-sm text-slate" role="status">Loading...</p>
        ) : v.verified ? (
          <section className="mt-8 rounded-2xl border border-forest/30 bg-forest/10 p-6" role="status">
            <p className="font-display text-xl text-ink flex items-center gap-2"><Check className="w-5 h-5 text-forest" aria-hidden /> You're verified</p>
            <p className="font-body text-sm text-slate mt-2">Your document and face check have passed. You can use everything on EBAN.</p>
            <button
              type="button"
              onClick={() => navigate(takeNext(profile?.role === "Traveller" ? "Traveller" : "Sender"))}
              className="mt-4 h-11 px-5 rounded-xl bg-ink text-paper font-body text-sm font-semibold"
            >
              Continue
            </button>
          </section>
        ) : v.submitted ? (
          <section className="mt-8 rounded-2xl border border-line bg-paper-2 p-6" role="status">
            <p className="font-display text-xl text-ink flex items-center gap-2"><Clock className="w-5 h-5 text-brass-deep" aria-hidden /> A person at EBAN is finishing your check</p>
            <p className="font-body text-sm text-slate mt-2">You'll get a notification when it's done. You don't need to do anything else.</p>
          </section>
        ) : waiting ? (
          <section className="mt-8 rounded-2xl border border-line bg-paper-2 p-6" role="status" aria-live="polite">
            <p className="font-display text-xl text-ink flex items-center gap-2"><Loader2 className="w-5 h-5 text-brass-deep motion-safe:animate-spin" aria-hidden /> Checking your result</p>
            <p className="font-body text-sm text-slate mt-2">
              Thanks for finishing. This usually takes under a minute, and you can leave this page: you'll get a notification either way.
            </p>
          </section>
        ) : (
          <section className="mt-8 rounded-2xl border border-brass/40 bg-brass/10 p-6">
            {declined && (
              <div role="alert" className="mb-5 rounded-xl border border-kente/30 bg-kente/10 p-4 font-body text-sm text-ink">
                <p className="font-semibold">Your last check didn't pass.</p>
                <p className="mt-1 text-slate">{session?.reason ?? "Please try again in good light, with your whole passport or ID card in view."}</p>
              </div>
            )}
            <p className="font-display text-xl text-ink">It takes about 2 minutes</p>
            <ol className="mt-4 space-y-3 font-body text-sm text-ink">
              <li className="flex gap-3"><IdCard className="w-5 h-5 text-brass-deep shrink-0" aria-hidden /><span><strong>Take a photo of your passport or national ID card.</strong></span></li>
              <li className="flex gap-3"><ScanFace className="w-5 h-5 text-brass-deep shrink-0" aria-hidden /><span><strong>Do a short face check.</strong> No talking, just your face on camera.</span></li>
              <li className="flex gap-3"><ShieldCheck className="w-5 h-5 text-brass-deep shrink-0" aria-hidden /><span><strong>EBAN confirms it</strong> and sends you a notification.</span></li>
            </ol>
            <p className="mt-4 font-body text-xs text-slate">
              Use the name on your EBAN profile, the same as on your document. Your documents are used only to confirm who you are.
              See our <Link to="/privacy" className="underline">Privacy Policy</Link>.
            </p>

            {state === "not_configured" ? (
              <div className="mt-5 rounded-xl border border-line bg-paper p-4 font-body text-sm text-ink">
                <p>Two quick steps, one after the other. A person at EBAN checks them, usually within a day.</p>
                {(() => {
                  const idSent = v.id === "pending" || v.id === "approved";
                  return (
                    <Link
                      to={idSent ? "/verify-identity" : "/verify-id"}
                      className="mt-3 w-full h-12 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-ink text-paper font-semibold"
                    >
                      {idSent ? <><ScanFace className="w-4 h-4" aria-hidden /> Continue: face check</> : <><BookOpen className="w-4 h-4" aria-hidden /> Start: upload passport or ID</>}
                    </Link>
                  );
                })()}
              </div>
            ) : state === "too_many" ? (
              <p role="alert" className="mt-5 font-body text-sm text-kente">You've tried 3 times today. Please try again tomorrow, or contact EBAN if something isn't working.</p>
            ) : (
              <>
                <button
                  type="button"
                  onClick={start}
                  disabled={state === "starting"}
                  className="mt-5 w-full h-12 rounded-xl bg-ink text-paper font-body font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {state === "starting" ? <><Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden /> Opening...</> : declined ? "Try again" : "Start my ID check"}
                </button>
                {state === "error" && <p role="alert" className="mt-3 font-body text-sm text-kente">{message}</p>}
              </>
            )}
          </section>
        )}
      </main>

      {checkUrl && (
        <div role="dialog" aria-modal="true" aria-label="Verify your identity" className="fixed inset-0 z-[150] bg-paper flex flex-col">
          <div className="flex items-center justify-between gap-3 px-4 h-14 border-b border-line bg-paper" style={{ paddingTop: "env(safe-area-inset-top)" }}>
            <p className="font-display text-lg text-ink">Verify your identity</p>
            <button
              type="button"
              onClick={() => { setCheckUrl(null); void loadSession(); void v.reload(); }}
              aria-label="Close the identity check"
              className="h-11 w-11 -mr-2 flex items-center justify-center rounded-full text-ink hover:bg-paper-2"
            >
              <X className="w-5 h-5" aria-hidden />
            </button>
          </div>
          <iframe
            src={checkUrl}
            title="Identity check"
            allow="camera; microphone; fullscreen; autoplay; encrypted-media; clipboard-write"
            className="flex-1 w-full border-0 bg-paper"
          />
          <p className="px-4 py-2 text-center font-body text-xs text-slate border-t border-line" style={{ paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom))" }}>
            Camera not working here?{" "}
            <a href={checkUrl} className="underline font-semibold text-ink">Open the check full screen</a>
          </p>
        </div>
      )}
    </div>
  );
};

export default Verify;
