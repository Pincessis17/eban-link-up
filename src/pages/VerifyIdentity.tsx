import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Video, CheckCircle2, Clock, XCircle, RotateCcw, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { SenderNav } from "@/components/SenderNav";
import { TravelerNav } from "@/components/TravelerNav";
import { AdminNav } from "@/components/AdminNav";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { useVerification } from "@/hooks/useVerification";
import { VerifySteps } from "@/components/VerifySteps";

const SECONDS = 12;
const TICKS = 72;
const MIME_CHOICES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
/** Shortest recording we accept; anything shorter is recorded again instead of being sent. */
const MIN_SECONDS = 10;

/**
 * How long a recorded video really is. Phone browsers write WebM files without a length, so the
 * video element reports Infinity until it is asked to seek to the end.
 */
const measureSeconds = (blob: Blob) =>
  new Promise<number>((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const url = URL.createObjectURL(blob);
    const done = (n: number) => { URL.revokeObjectURL(url); resolve(n); };
    const timeout = window.setTimeout(() => done(NaN), 4000);
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) { window.clearTimeout(timeout); done(v.duration); return; }
      v.ontimeupdate = () => {
        v.ontimeupdate = null;
        window.clearTimeout(timeout);
        done(Number.isFinite(v.duration) ? v.duration : NaN);
      };
      v.currentTime = 1e101;
    };
    v.onerror = () => { window.clearTimeout(timeout); done(NaN); };
    v.src = url;
  });

const pickMime = () => (typeof MediaRecorder === "undefined" ? "" : MIME_CHOICES.find((m) => MediaRecorder.isTypeSupported(m)) ?? "");

type Check = { id: string; status: string; reviewer_note: string | null; created_at: string };
type Phase = "idle" | "ready" | "recording" | "sending" | "failed" | "done";

const VerifyIdentity = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [latest, setLatest] = useState<Check | null>(null);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  // Which way to turn first is random, so an old recording can't be reused. The reviewer sees which way was asked.
  const [turnLeftFirst] = useState(() => Math.random() < 0.5);
  const [error, setError] = useState<string | null>(null);
  const v = useVerification();
  const idSent = v.id === "pending" || v.id === "approved";
  const liveRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const blobRef = useRef<Blob | null>(null);
  const timerRef = useRef<number | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const secondsRef = useRef(SECONDS);
  const abortRef = useRef<string | null>(null);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (phase === "ready" || phase === "failed") nextRef.current?.focus();
  }, [phase]);

  const loadLatest = useCallback(async () => {
    if (!user) return;
    const { data } = await (supabase as any).from("identity_checks").select("id, status, reviewer_note, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    setLatest((data as Check) ?? null);
  }, [user]);
  useLiveRefresh(loadLatest);

  useEffect(() => {
    loadLatest();
  }, [loadLatest]);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };
  const releaseWake = () => {
    wakeRef.current?.release().catch(() => {});
    wakeRef.current = null;
  };
  useEffect(() => () => {
    stopStream();
    releaseWake();
    if (timerRef.current) window.clearInterval(timerRef.current);
  }, []);

  // Phones pause recording when the screen locks, the app goes to the background or a call comes in.
  // That would leave a short or broken video, so stop and ask to record again.
  const abortRecording = useCallback((why: string) => {
    const rec = recRef.current;
    if (!rec || rec.state === "inactive") return;
    abortRef.current = why;
    if (timerRef.current) window.clearInterval(timerRef.current);
    rec.stop();
  }, []);
  useEffect(() => {
    if (phase !== "recording") return;
    const onHide = () => document.hidden && abortRecording("The recording stopped because the screen locked or you left the app. Keep EBAN open for the full 12 seconds.");
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [phase, abortRecording]);

  const openCamera = async () => {
    setError(null);
    try {
      // Video only: nobody has to speak, they just need to be clearly visible.
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } }, audio: false });
      streamRef.current = stream;
      // If the camera is taken away (another app, a call), stop instead of recording a frozen picture.
      stream.getVideoTracks().forEach((t) => (t.onended = () => abortRecording("The camera stopped while recording. Close other apps using the camera and try again.")));
      setPhase("ready");
      requestAnimationFrame(() => {
        if (liveRef.current) {
          liveRef.current.srcObject = stream;
          liveRef.current.play().catch(() => {});
        }
      });
    } catch {
      setError("We couldn't open your camera. Allow camera access in your browser settings and try again.");
    }
  };

  // Sends the recording as soon as it ends: no review screen, no submit button.
  const send = async () => {
    if (!user || !blobRef.current) return;
    setPhase("sending");
    setError(null);
    const blob = blobRef.current;
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    const path = `${user.id}/${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("kyc-videos").upload(path, blob, { contentType: blob.type, upsert: false });
    if (upErr) {
      setError(`Your video didn't send. Check your internet and try again. (${errMsg(upErr)})`);
      return setPhase("failed");
    }
    const { error } = await (supabase as any).rpc("submit_identity_video", { p_path: path, p_mime: blob.type, p_seconds: secondsRef.current, p_challenge: turnLeftFirst ? "left-first" : "right-first" });
    if (error) {
      setError(errMsg(error));
      return setPhase("failed");
    }
    blobRef.current = null;
    setPhase("done");
    void v.reload();
    if (idSent) {
      toast({ title: "Face check sent", description: "Both checks are in. EBAN will review them, usually within a day." });
      window.setTimeout(() => navigate("/verify", { replace: true }), 2500);
    } else {
      // They did the face first: take them on to the ID upload.
      toast({ title: "Face check sent. Now your ID", description: "Last step: a photo of your passport or ID." });
      window.setTimeout(() => navigate("/verify-id", { replace: true }), 2000);
    }
  };

  const startRecording = () => {
    if (!streamRef.current) return;
    chunksRef.current = [];
    abortRef.current = null;
    const mime = pickMime();
    const rec = new MediaRecorder(streamRef.current, mime ? { mimeType: mime, videoBitsPerSecond: 800_000 } : { videoBitsPerSecond: 800_000 });
    rec.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);
    let started = 0;
    rec.onstop = async () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      releaseWake();
      stopStream();
      const recordedMs = started ? performance.now() - started : 0;
      if (abortRef.current) {
        blobRef.current = null;
        setError(abortRef.current);
        return setPhase("failed");
      }
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || mime || "video/webm" });
      // Check the video really is long enough before sending it.
      const measured = await measureSeconds(blob);
      const seconds = Number.isFinite(measured) && measured > 0 ? measured : recordedMs / 1000;
      if (blob.size < 20_000 || seconds < MIN_SECONDS) {
        blobRef.current = null;
        setError(`Your video was only ${Math.max(0, Math.round(seconds))} seconds long. Record again and keep EBAN open until the ring is full.`);
        return setPhase("failed");
      }
      secondsRef.current = Math.round(seconds);
      blobRef.current = blob;
      send();
    };
    // The 12 seconds count from when recording really starts, not from the button tap.
    rec.onstart = () => {
      started = performance.now();
      setElapsedMs(0);
      timerRef.current = window.setInterval(() => {
        const ms = performance.now() - started;
        setElapsedMs(Math.min(ms, SECONDS * 1000));
        if (ms >= SECONDS * 1000 + 250) {
          if (timerRef.current) window.clearInterval(timerRef.current);
          rec.state !== "inactive" && rec.stop();
        }
      }, 100);
    };
    recRef.current = rec;
    setElapsedMs(0);
    setPhase("recording");
    // Keep the screen awake while recording, where the phone allows it.
    (navigator as any).wakeLock?.request?.("screen").then((l: any) => (wakeRef.current = l)).catch(() => {});
    rec.start(1000);
  };

  const recordAgain = () => {
    blobRef.current = null;
    setError(null);
    if (consent) openCamera();
    else setPhase("idle");
  };

  const elapsed = Math.floor(elapsedMs / 1000);
  const first = turnLeftFirst ? "left" : "right";
  const second = turnLeftFirst ? "right" : "left";
  const step = elapsed < 4 ? { title: "Look straight at the camera", sub: "Keep your whole face inside the circle" }
    : elapsed < 7 ? { title: `Slowly turn your head ${first}`, sub: "Keep your face in the circle" }
    : elapsed < 10 ? { title: `Now turn ${second}`, sub: "Almost done" }
    : { title: "Look straight again", sub: "Hold still" };
  const lit = Math.floor((elapsedMs / (SECONDS * 1000)) * TICKS);
  const ringOn = phase === "recording" || phase === "done";

  const Nav = profile?.role === "Admin" ? AdminNav : profile?.role === "Traveller" ? TravelerNav : SenderNav;
  const canStart = !latest || latest.status === "rejected";

  return (
    <div className="min-h-screen bg-background">
      <Nav />
      <div className="container mx-auto px-6 py-10 max-w-xl">
        {v.loaded && <VerifySteps current={2} id={v.id} face={v.face} />}
        <h1 className="font-display text-3xl md:text-[34px] leading-tight text-ink flex items-center gap-3">
          <Video className="w-7 h-7 text-gold-dark" /> Face check
        </h1>
        <p className="font-body text-sm text-muted-foreground mt-2">
          A 12-second video so the EBAN team can confirm you are a real person. You don't need to say anything. Senders and travelers both do this. A member of the team reviews every video by hand.
        </p>

        {latest && (
          <div className={`mt-6 rounded-2xl border p-5 font-body text-sm flex items-start gap-3 ${latest.status === "approved" ? "border-emerald-500/40 bg-emerald-500/10" : latest.status === "rejected" ? "border-destructive/40 bg-destructive/10" : "border-gold/40 bg-gold/10"}`}>
            {latest.status === "approved" ? <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" /> : latest.status === "rejected" ? <XCircle className="w-5 h-5 text-destructive shrink-0" /> : <Clock className="w-5 h-5 text-gold-dark shrink-0" />}
            <div>
              <p className="font-semibold text-foreground">
                {latest.status === "approved" ? "Your face check is approved" : latest.status === "rejected" ? "Your last video was not accepted" : "Your video is waiting for review"}
              </p>
              <p className="text-muted-foreground text-xs mt-1">
                {latest.status === "pending" && "We usually review within a day. You will see a badge on your profile once it is approved."}
                {latest.status === "approved" && "A badge shows on your profile so other people know you are verified."}
                {latest.status === "rejected" && (latest.reviewer_note ? `Reason: ${latest.reviewer_note}. You can record a new one below.` : "You can record a new one below.")}
              </p>
            </div>
          </div>
        )}

        {(canStart || phase === "done") && (
          <div className="mt-6 bg-card rounded-2xl border border-border/80 p-6">
            {phase === "idle" && (
              <>
                <ol className="font-body text-sm text-foreground list-decimal pl-5 space-y-1.5 mb-5">
                  <li>Find good light and take off glasses or a hat.</li>
                  <li>Fit your face inside the circle and look at the camera.</li>
                  <li>Turn your head slowly when we tell you. It takes 12 seconds and sends by itself.</li>
                </ol>
                <label className="flex items-start gap-3 font-body text-xs text-muted-foreground mb-5 cursor-pointer">
                  <input id="kyc-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
                  <span>I agree to record a short video of my face. Only the EBAN team can watch it, and it is used only to check that I am a real person.</span>
                </label>
                <button disabled={!consent} onClick={openCamera} className="bg-gradient-gold text-accent-foreground font-body font-semibold text-xs px-6 py-3 rounded-xl disabled:opacity-50">
                  Open camera
                </button>
              </>
            )}

            {phase !== "idle" && (
              <div className="text-center -m-6 px-4 pt-6 pb-7 rounded-2xl bg-ink text-paper">
                <div className="relative mx-auto aspect-square w-full max-w-[380px]">
                  {/* Ring of ticks: fills up as the 12 seconds pass, spins while sending, full when done. */}
                  <svg viewBox="0 0 280 280" className="absolute inset-0 w-full h-full" aria-hidden>
                    {phase === "sending" ? (
                      <circle cx="140" cy="140" r="134" fill="none" stroke="hsl(var(--gold))" strokeWidth="4" strokeLinecap="round" strokeDasharray="130 700" className="origin-center motion-safe:animate-spin" style={{ animationDuration: "1s" }} />
                    ) : (
                      Array.from({ length: TICKS }, (_, i) => {
                        const ang = (i / TICKS) * 2 * Math.PI - Math.PI / 2;
                        const on = phase === "done" || (ringOn && i < lit);
                        return <line key={i} x1={140 + Math.cos(ang) * 129} y1={140 + Math.sin(ang) * 129} x2={140 + Math.cos(ang) * 139} y2={140 + Math.sin(ang) * 139} stroke={on ? "hsl(var(--gold))" : "rgba(255,255,255,0.22)"} strokeWidth="2.6" strokeLinecap="round" className="transition-colors duration-150" />;
                      })
                    )}
                  </svg>
                  <div className="absolute inset-[7%] rounded-full overflow-hidden bg-black">
                    {phase === "done" ? (
                      <div className="w-full h-full flex items-center justify-center">
                        <div className="w-28 h-28 rounded-[28px] bg-[#161B26] border border-[#2B3242] flex items-center justify-center motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:fade-in motion-safe:duration-500">
                          <ShieldCheck className="w-16 h-16 text-[#4DA3FF]" strokeWidth={1.75} aria-hidden />
                        </div>
                      </div>
                    ) : (
                      <video ref={liveRef} muted playsInline className="w-full h-full object-cover" style={{ transform: "scaleX(-1) scale(1.45)", transformOrigin: "50% 42%" }} />
                    )}
                  </div>
                  {phase === "recording" && (
                    <span className="absolute top-1 right-1 inline-flex items-center gap-1.5 rounded-full bg-white/15 text-paper font-body text-xs px-2.5 py-1">
                      <span className="w-2 h-2 rounded-full bg-red-500 motion-safe:animate-pulse" aria-hidden /> {elapsed}s
                    </span>
                  )}
                </div>

                <div role="status" aria-live="polite" className="mt-5 min-h-[56px]">
                  <p className="font-body text-lg font-semibold text-paper">
                    {phase === "ready" && "Fit your face inside the circle"}
                    {phase === "recording" && step.title}
                    {phase === "sending" && "Sending your face check…"}
                    {phase === "failed" && (blobRef.current ? "Your video didn't send" : "Let's record that again")}
                    {phase === "done" && "Face check sent"}
                  </p>
                  <p className="font-body text-sm text-paper/70 mt-1">
                    {phase === "ready" && "Good light, face clearly visible. Press start when you're ready."}
                    {phase === "recording" && step.sub}
                    {phase === "sending" && "Keep this page open"}
                    {phase === "done" && "EBAN will review it and let you know, usually within a day."}
                  </p>
                </div>

                {phase === "ready" && (
                  <button ref={nextRef} onClick={startRecording} className="mt-4 w-full max-w-xs bg-gradient-gold text-accent-foreground font-body font-bold text-sm px-6 py-3.5 rounded-xl">Start recording</button>
                )}
                {phase === "failed" && (
                  <div className="flex justify-center gap-3 mt-4">
                    <button ref={blobRef.current ? undefined : nextRef} onClick={recordAgain} className={blobRef.current ? "inline-flex items-center gap-1.5 border border-white/25 text-xs font-body font-semibold px-5 py-3 rounded-xl text-paper/80" : "inline-flex items-center gap-1.5 bg-gradient-gold text-accent-foreground text-sm font-body font-bold px-6 py-3.5 rounded-xl"}><RotateCcw className="w-3.5 h-3.5" aria-hidden /> Record again</button>
                    {blobRef.current && <button ref={nextRef} onClick={send} className="bg-gradient-gold text-accent-foreground font-body font-semibold text-xs px-6 py-3 rounded-xl">Try sending again</button>}
                  </div>
                )}
                {phase === "done" && (
                  <Link to={idSent ? "/verify" : "/verify-id"} className="inline-block mt-3 text-xs font-semibold text-gold hover:underline">{idSent ? "See your status" : "Next: upload your ID"}</Link>
                )}
              </div>
            )}
            {error && <p role="alert" className="font-body text-sm text-destructive mt-4">{error}</p>}
          </div>
        )}

      </div>
    </div>
  );
};

export default VerifyIdentity;
