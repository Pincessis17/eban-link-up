import { FN } from "@/lib/functionNames";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Lock } from "lucide-react";
import { Check, Loader2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useVerification } from "@/hooks/useVerification";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { takeNext } from "@/lib/nextPage";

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

  const waiting = returned && !v.verified && !v.submitted && (!session || ["Not Started", "In Progress"].includes(session.status));
  const declined = !v.verified && !v.submitted && session?.status === "Declined";
  const role = profile?.role === "Traveller" ? "Traveller" : "Sender";
  const onward = role === "Sender" ? "/sender/trips" : takeNext("Traveller");
  const idSent = v.id === "pending" || v.id === "approved";
  const faceSent = v.face === "pending" || v.face === "approved";
  const chip = (st: string) =>
    st === "approved" ? <span className="rounded-full bg-forest/10 px-2.5 py-1 font-body text-[12px] font-bold text-forest">Verified</span>
    : st === "pending" ? <span className="rounded-full bg-[#FFF3D6] px-2.5 py-1 font-body text-[12px] font-bold text-brass-deep">In review</span>
    : st === "rejected" ? <span className="rounded-full bg-red-50 px-2.5 py-1 font-body text-[12px] font-bold text-red-800">Try again</span>
    : <span className="rounded-full bg-[#F5EFE3] px-2.5 py-1 font-body text-[12px] font-bold text-slate">Not sent</span>;

  // Step 1: Didit does the ID and the face together when it's set up; otherwise the photo page.
  const startStep1 = async () => {
    if (state === "not_configured") return navigate("/verify-id");
    setState("starting");
    setMessage("");
    const { data, error } = await supabase.functions.invoke(FN.kycStart, { body: {} });
    if (error || !data) { setState("error"); setMessage("The check couldn't start. Please try again in a minute."); return; }
    if (data.state === "ok" && data.url) { setCheckUrl(data.url); setState("idle"); return; }
    if (data.state === "verified" || data.state === "in_review") { await v.reload(); setState("idle"); return; }
    if (data.state === "not_configured") { setState("not_configured"); navigate("/verify-id"); return; }
    if (data.state === "too_many") { setState("too_many"); return; }
    setState("error");
    setMessage(data.error ?? "The check couldn't start. Please try again in a minute.");
  };

  const done = v.loaded && (v.verified || v.submitted);

  return (
    <div className="min-h-screen bg-[#FBF7EF]">
      <div className="mx-auto max-w-md">
        <div aria-hidden className="h-1.5" style={{ background: "repeating-linear-gradient(90deg,#A33327 0 18px,#D9A62A 18px 30px,#1F5B40 30px 44px,#0C1119 44px 50px)" }} />
        {done ? (
          // 6 · Both checks are in
          <main className="px-[22px] pb-8 text-center">
            <div className="py-3.5 text-left"><span className="font-display text-[22px] tracking-[0.06em] text-ink">EBAN</span></div>
            <span className="mx-auto mb-[22px] mt-8 flex h-24 w-24 items-center justify-center rounded-full bg-forest text-paper"><Check className="h-11 w-11" strokeWidth={3} aria-hidden /></span>
            <h1 className="font-display text-[32px] leading-tight text-ink">{v.verified ? "You're verified." : "Both checks are in."}</h1>
            <p className="mb-6 mt-2.5 font-body text-[15px] text-slate">{v.verified ? "Your ID and face check have passed. A badge shows on your profile." : "A person at EBAN reviews them, usually within a day. You'll get a notification, and a badge shows on your profile."}</p>
            <div className="mb-6 rounded-2xl border border-line bg-white p-3.5 text-left shadow-[0_1px_0_#E4DCCB,0_12px_28px_-18px_rgba(12,17,25,.35)]">
              <div className="flex items-center justify-between py-1.5"><b className="font-body text-[15px] text-ink">Passport or ID</b>{chip(v.id)}</div>
              <div className="flex items-center justify-between border-t border-line py-1.5"><b className="font-body text-[15px] text-ink">Face check</b>{chip(v.face)}</div>
            </div>
            <button type="button" onClick={() => navigate(onward)} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink">
              {role === "Sender" ? "See who's flying" : "Continue"} <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
            {!v.verified && <p className="mt-3 font-body text-[13px] text-slate">You can look around and plan your parcel while we check.</p>}
          </main>
        ) : (
          // 3 · Verify your identity
          <main className="pb-8">
            <div className="flex items-center justify-between px-5 pb-1.5 pt-3">
              <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center text-ink"><ArrowLeft className="h-6 w-6" /></button>
              <Link to={onward} className="inline-flex min-h-11 items-center font-body text-[14px] font-bold text-ink underline">Skip for now</Link>
            </div>
            <div className="px-5">
              <h1 className="mb-1 mt-1.5 font-display text-[30px] leading-[1.1] text-ink">Verify your identity.</h1>
              <p className="mb-[18px] mt-1.5 font-body text-[15px] text-slate">You need this before you post or book. Two quick steps, one after the other. It protects you and the traveler. A person at EBAN checks them, usually within a day.</p>

              {!v.loaded ? <p role="status" className="font-body text-[14px] text-slate">Loading…</p> : (
                <>
                  {(declined || v.id === "rejected" || v.face === "rejected") && (
                    <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 font-body text-[14px] text-red-800">
                      Your last check didn't pass. {session?.reason ?? "Try again in good light, with your whole passport or ID card in view."}
                    </p>
                  )}
                  {waiting && <p role="status" className="mb-3 flex items-center gap-2 rounded-xl bg-[#F5EFE3] p-3 font-body text-[14px] text-ink"><Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Checking your result. You can leave this page.</p>}

                  {[
                    { n: 1, title: "Passport or ID card", sub: "Take a photo of your passport or national ID card.", sent: idSent, label: declined ? "Try again" : "Start: upload passport or ID", go: startStep1 },
                    { n: 2, title: "Short face check", sub: "Opens by itself after your ID. 8 seconds, just look at the camera.", sent: faceSent, label: "Start: face check", go: () => navigate("/verify-identity") },
                  ].map((st) => {
                    const now = st.n === 1 ? !idSent : idSent && !faceSent;
                    return (
                      <div key={st.n} className={`mb-3 rounded-2xl bg-white p-4 ${now ? "border-2 border-ink shadow-[0_0_0_3px_#F2D27E]" : "border border-line opacity-65"}`}>
                        <div className="flex items-start gap-3">
                          <span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full font-body font-extrabold ${st.sent ? "bg-forest text-paper" : now ? "bg-brass text-ink" : "bg-[#EFE7D6] text-slate"}`}>
                            {st.sent ? <Check className="h-4 w-4" aria-hidden /> : now ? st.n : <Lock className="h-4 w-4" aria-hidden />}
                          </span>
                          <div>
                            <p className={`font-body text-[11px] font-extrabold uppercase tracking-[0.12em] ${now ? "text-brass-deep" : "text-slate"}`}>Step {st.n} · {st.sent ? "Sent" : now ? "Now" : "Next"}</p>
                            <b className="font-body text-[16px] text-ink">{st.title}</b>
                            <p className="font-body text-[13px] text-slate">{st.sent ? "Sent. EBAN is reviewing it." : st.sub}</p>
                          </div>
                        </div>
                        {now && (
                          <button type="button" onClick={st.go} disabled={state === "starting" || state === "too_many"}
                            className="mt-3.5 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink disabled:opacity-60">
                            {state === "starting" && st.n === 1 ? <><Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Opening…</> : <>{st.label} <ArrowRight className="h-4 w-4" aria-hidden /></>}
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {state === "too_many" && <p role="alert" className="font-body text-[14px] text-red-800">You've tried 3 times today. Please try again tomorrow, or message EBAN if something isn't working.</p>}
                  {state === "error" && <p role="alert" className="font-body text-[14px] text-red-800">{message}</p>}

                  <p className="mt-[18px] flex items-start gap-2.5 rounded-[14px] bg-[#F5EFE3] p-3.5 font-body text-[14px] text-ink">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    <span>Only the EBAN team sees your ID and video. <Link to="/privacy" className="font-bold underline decoration-brass decoration-[1.5px] underline-offset-2">Privacy Policy</Link></span>
                  </p>
                </>
              )}
            </div>
          </main>
        )}
      </div>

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
