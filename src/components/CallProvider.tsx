import { FN } from "@/lib/functionNames";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mic, MicOff, MessageCircle, Phone, PhoneOff, ShieldCheck, Signal } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { startTone, stopTone } from "@/lib/sounds";

/**
 * In-app voice calls (WebRTC).
 * The audio goes straight between the two phones. Supabase keeps the call record (public.calls) and
 * passes the setup messages between them (public.call_signals): the caller's "offer", the answer, and
 * the network routes each phone finds ("candidates"). A relay (TURN) is used when a direct route fails.
 */

type CallStatus = "ringing" | "active" | "ended" | "missed" | "declined" | "failed";
type CallRow = { id: string; request_id: string; caller_id: string; callee_id: string; status: CallStatus; created_at: string };
type Phase = "idle" | "outgoing" | "incoming" | "connecting" | "active" | "ended";
type Signal = { id: number; call_id: string; from_user: string; kind: "offer" | "answer" | "candidate"; payload: RTCSessionDescriptionInit | RTCIceCandidateInit };
type Info = { other_name: string; request_id: string; my_link: string; status: CallStatus; created_at: string; i_am_caller: boolean };

const db = supabase as any; // the call tables aren't in the generated types yet
const RING_SECONDS = 35;
const FINISHED: CallStatus[] = ["ended", "missed", "declined", "failed"];

type Ctx = { startCall: (requestId: string, otherName: string) => Promise<void>; openCall: (callId: string) => Promise<void>; busy: boolean };
const CallContext = createContext<Ctx>({ startCall: async () => {}, openCall: async () => {}, busy: false });
export const useCalls = () => useContext(CallContext);

let iceCache: { at: number; servers: RTCIceServer[] } | null = null;
const iceServers = async (): Promise<RTCIceServer[]> => {
  if (iceCache && Date.now() - iceCache.at < 60 * 60 * 1000) return iceCache.servers;
  try {
    const { data, error } = await supabase.functions.invoke(FN.turnCredentials, { body: {} });
    if (error) throw error;
    const servers = (data?.iceServers ?? []) as RTCIceServer[];
    if (servers.length) {
      iceCache = { at: Date.now(), servers };
      return servers;
    }
  } catch { /* fall back to public STUN */ }
  return [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
};

const getMic = () =>
  navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });

const micHelp = (e: unknown) => {
  const name = (e as { name?: string })?.name;
  if (name === "NotAllowedError") return "Allow EBAN to use your microphone in your browser or phone settings, then try again.";
  if (name === "NotFoundError") return "No microphone was found on this device.";
  return "Your microphone couldn't start. Close other apps using it and try again.";
};

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export const CallProvider = ({ children }: { children: React.ReactNode }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>("idle");
  const [call, setCall] = useState<CallRow | null>(null);
  const [otherName, setOtherName] = useState("");
  const [myLink, setMyLink] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [endText, setEndText] = useState("");
  const [weak, setWeak] = useState(false);
  const [minimized, setMinimized] = useState(false);

  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const sigChannel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const seen = useRef<Set<number>>(new Set());
  const pending = useRef<RTCIceCandidateInit[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timers = useRef<number[]>([]);
  const callRef = useRef<CallRow | null>(null);
  const phaseRef = useRef<Phase>("idle");
  const fromCallPage = useRef(false);
  const myLinkRef = useRef<string | null>(null);
  const otherNameRef = useRef("");
  const catchUpRef = useRef<(callId: string) => Promise<void>>(async () => {});
  callRef.current = call;
  phaseRef.current = phase;
  myLinkRef.current = myLink;
  otherNameRef.current = otherName;

  const clearTimers = () => { timers.current.forEach((t) => { window.clearTimeout(t); window.clearInterval(t); }); timers.current = []; };

  const teardown = useCallback((text: string) => {
    stopTone();
    clearTimers();
    try { pc.current?.close(); } catch { /* ignore */ }
    pc.current = null;
    mic.current?.getTracks().forEach((t) => t.stop());
    mic.current = null;
    if (audioEl.current) audioEl.current.srcObject = null;
    if (sigChannel.current) supabase.removeChannel(sigChannel.current);
    sigChannel.current = null;
    seen.current = new Set();
    pending.current = [];
    setMuted(false);
    setWeak(false);
    setMinimized(false);
    // Already finishing (e.g. we hung up and then heard the database say so): keep the first message.
    if (phaseRef.current === "idle" || phaseRef.current === "ended") return;
    phaseRef.current = "ended";
    setEndText(text);
    setPhase("ended");
    const link = fromCallPage.current ? myLinkRef.current : null;
    fromCallPage.current = false;
    window.setTimeout(() => {
      setPhase("idle");
      setCall(null);
      setSeconds(0);
      if (link) navigate(link);
    }, 1800);
  }, [navigate]);

  // ------------------------------------------------------------------ the connection
  const sendSignal = useCallback(async (callId: string, kind: Signal["kind"], payload: unknown) => {
    if (!user) return;
    await db.from("call_signals").insert({ call_id: callId, from_user: user.id, kind, payload });
  }, [user]);

  const handleSignal = useCallback((s: Signal) => {
    if (!user || s.from_user === user.id || seen.current.has(s.id)) return;
    seen.current.add(s.id);
    // One at a time, in order: the offer must be in place before the routes that follow it.
    queue.current = queue.current.then(async () => {
      const conn = pc.current;
      if (!conn) return;
      try {
        if (s.kind === "offer") {
          await conn.setRemoteDescription(s.payload as RTCSessionDescriptionInit);
          const answer = await conn.createAnswer();
          await conn.setLocalDescription(answer);
          await sendSignal(s.call_id, "answer", conn.localDescription?.toJSON());
        } else if (s.kind === "answer") {
          if (!conn.currentRemoteDescription) await conn.setRemoteDescription(s.payload as RTCSessionDescriptionInit);
        } else if (s.kind === "candidate") {
          if (!conn.remoteDescription) { pending.current.push(s.payload as RTCIceCandidateInit); return; }
          await conn.addIceCandidate(s.payload as RTCIceCandidateInit);
          return;
        }
        for (const c of pending.current.splice(0)) await conn.addIceCandidate(c).catch(() => {});
      } catch (e) {
        console.warn("call setup step failed", e);
      }
    });
  }, [sendSignal, user]);

  const connect = useCallback(async (callId: string, stream: MediaStream) => {
    const conn = new RTCPeerConnection({ iceServers: await iceServers() });
    pc.current = conn;
    stream.getTracks().forEach((t) => conn.addTrack(t, stream));
    conn.onicecandidate = (e) => { if (e.candidate) void sendSignal(callId, "candidate", e.candidate.toJSON()); };
    conn.ontrack = (e) => {
      if (audioEl.current) {
        audioEl.current.srcObject = e.streams[0];
        audioEl.current.play().catch(() => {});
      }
    };
    conn.onconnectionstatechange = () => {
      const st = conn.connectionState;
      if (st === "connected") {
        setWeak(false);
        if (phaseRef.current !== "active") {
          stopTone();
          setPhase("active");
          setSeconds(0);
          const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
          timers.current.push(t);
        }
      } else if (st === "disconnected") {
        setWeak(true);
      } else if (st === "failed") {
        void db.rpc("end_call", { p_call_id: callId, p_failed: true });
        teardown("The call couldn't connect. Check your internet and try again.");
      }
    };
    // Setup messages from the other phone, live.
    sigChannel.current = supabase
      .channel(`call-signals-${callId}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "call_signals", filter: `call_id=eq.${callId}` },
        (p: { new: Signal }) => handleSignal(p.new))
      .subscribe();
    // Until the call connects, also check for setup messages every 2 seconds, in case the live feed
    // joined late or is blocked on this network.
    timers.current.push(window.setInterval(() => {
      if (["outgoing", "connecting"].includes(phaseRef.current)) void catchUpRef.current(callId);
    }, 2000));
    return conn;
  }, [handleSignal, sendSignal, teardown]);

  // Catches up on setup messages sent before we were listening (and any the live feed missed).
  const catchUp = useCallback(async (callId: string) => {
    const { data } = await db.from("call_signals").select("*").eq("call_id", callId).order("id");
    ((data ?? []) as Signal[]).forEach(handleSignal);
  }, [handleSignal]);
  catchUpRef.current = catchUp;

  // If the phones can't find a route within 25 seconds, stop rather than hang on "Connecting...".
  const watchConnecting = useCallback((callId: string) => {
    timers.current.push(window.setTimeout(() => {
      if (phaseRef.current !== "connecting") return;
      void db.rpc("end_call", { p_call_id: callId, p_failed: true });
      teardown("The call couldn't connect. Check your internet and try again.");
    }, 25000));
  }, [teardown]);

  // ------------------------------------------------------------------ actions
  const startCall = useCallback(async (requestId: string, name: string) => {
    if (!user || phaseRef.current !== "idle") return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      toast({ title: "Calls don't work in this browser", description: "Try Chrome, Safari or Edge, or use the chat.", variant: "destructive" });
      return;
    }
    let stream: MediaStream;
    try { stream = await getMic(); } catch (e) {
      toast({ title: "Microphone needed", description: micHelp(e), variant: "destructive" });
      return;
    }
    const { data: id, error } = await db.rpc("start_call", { p_request_id: requestId });
    if (error || !id) {
      stream.getTracks().forEach((t) => t.stop());
      toast({ title: "Couldn't start the call", description: errMsg(error), variant: "destructive" });
      return;
    }
    mic.current = stream;
    setOtherName(name);
    setMyLink(null);
    setCall({ id, request_id: requestId, caller_id: user.id, callee_id: "", status: "ringing", created_at: new Date().toISOString() });
    setPhase("outgoing");
    startTone("ringback");
    const conn = await connect(id, stream);
    const offer = await conn.createOffer();
    await conn.setLocalDescription(offer);
    await sendSignal(id, "offer", conn.localDescription?.toJSON());
    void catchUp(id);
    // Ring their phone again every few seconds, then give up.
    timers.current.push(window.setInterval(() => {
      if (phaseRef.current === "outgoing") void db.rpc("ring_call", { p_call_id: id });
    }, 7000));
    timers.current.push(window.setTimeout(async () => {
      if (phaseRef.current !== "outgoing") return;
      await db.rpc("end_call", { p_call_id: id });
      teardown(`${name} didn't answer. They'll see a missed call.`);
    }, RING_SECONDS * 1000));
  }, [catchUp, connect, sendSignal, teardown, user]);

  const showIncoming = useCallback((row: CallRow, info: Info) => {
    if (phaseRef.current !== "idle") return;
    const age = (Date.now() - new Date(row.created_at).getTime()) / 1000;
    if (row.status !== "ringing" || age > RING_SECONDS + 10) return;
    setCall(row);
    setOtherName(info.other_name);
    setMyLink(info.my_link);
    setPhase("incoming");
    startTone("ring");
    if ("vibrate" in navigator) navigator.vibrate?.([400, 200, 400, 1200, 400, 200, 400]);
    timers.current.push(window.setTimeout(() => {
      if (phaseRef.current === "incoming") teardown(`Missed call from ${info.other_name}`);
    }, Math.max(5, RING_SECONDS + 5 - age) * 1000));
  }, [teardown]);

  const answer = useCallback(async () => {
    const c = callRef.current;
    if (!c) return;
    stopTone();
    navigator.vibrate?.(0);
    let stream: MediaStream;
    try { stream = await getMic(); } catch (e) {
      toast({ title: "Microphone needed", description: micHelp(e), variant: "destructive" });
      return;
    }
    const { error } = await db.rpc("answer_call", { p_call_id: c.id });
    if (error) {
      stream.getTracks().forEach((t) => t.stop());
      teardown("This call has already ended.");
      return;
    }
    mic.current = stream;
    setPhase("connecting");
    watchConnecting(c.id);
    await connect(c.id, stream);
    await catchUp(c.id);
  }, [catchUp, connect, teardown, watchConnecting]);

  const hangUp = useCallback(async () => {
    const c = callRef.current;
    if (!c) return;
    const was = phaseRef.current;
    await db.rpc("end_call", { p_call_id: c.id });
    teardown(was === "incoming" ? "Call declined" : was === "outgoing" ? "Call cancelled" : "Call ended");
  }, [teardown]);

  const openCall = useCallback(async (callId: string) => {
    fromCallPage.current = true;
    const { data } = await db.rpc("call_info", { p_call_id: callId });
    const info = (data as Info[] | null)?.[0];
    if (!info) { fromCallPage.current = false; navigate("/"); return; }
    if (info.i_am_caller || info.status !== "ringing") {
      if (phaseRef.current === "idle") {
        fromCallPage.current = false;
        toast({ title: info.status === "active" ? "This call was answered on another device" : "This call has ended" });
        navigate(info.my_link + "?chat=1");
      }
      return;
    }
    showIncoming({ id: callId, request_id: info.request_id, caller_id: "", callee_id: user?.id ?? "", status: info.status, created_at: info.created_at }, info);
  }, [navigate, showIncoming, user]);

  // ------------------------------------------------------------------ live: new calls and call endings
  useEffect(() => {
    if (!user) return;
    const onChange = async (p: { eventType: string; new: CallRow }) => {
      const row = p.new;
      if (!row?.id) return;
      const current = callRef.current;
      if (p.eventType === "INSERT" && row.callee_id === user.id && row.status === "ringing") {
        const { data } = await db.rpc("call_info", { p_call_id: row.id });
        const info = (data as Info[] | null)?.[0];
        if (info) showIncoming(row, info);
        return;
      }
      if (!current || current.id !== row.id) return;
      if (FINISHED.includes(row.status)) {
        const who = otherNameRef.current || "They";
        const text =
          row.status === "declined" ? (row.callee_id === user.id ? "Call declined" : `${who} can't talk right now. Try the chat.`)
          : row.status === "missed" ? (row.callee_id === user.id ? `Missed call from ${who}` : `${who} didn't answer.`)
          : row.status === "failed" ? "The call couldn't connect."
          : "Call ended";
        teardown(text);
      } else if (row.status === "active" && phaseRef.current === "outgoing") {
        stopTone();
        setPhase("connecting");
        watchConnecting(row.id);
      }
    };
    const ch = supabase
      .channel(`calls-${user.id}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "calls", filter: `callee_id=eq.${user.id}` }, (p: any) => void onChange(p))
      .on("postgres_changes", { event: "*", schema: "public", table: "calls", filter: `caller_id=eq.${user.id}` }, (p: any) => void onChange(p))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [showIncoming, teardown, user, watchConnecting]);

  // Hang up properly if the page is closed mid-call.
  useEffect(() => {
    const bye = () => { const c = callRef.current; if (c && phaseRef.current !== "idle" && phaseRef.current !== "ended") void db.rpc("end_call", { p_call_id: c.id }); };
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, []);

  const toggleMute = () => {
    const next = !muted;
    mic.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  };

  // Shrinks the call to a bar at the top and opens the chat underneath.
  const openChat = () => {
    setMinimized(true);
    const link = myLinkRef.current;
    if (link && !window.location.pathname.startsWith(link)) navigate(link + "?chat=1");
    else window.dispatchEvent(new Event("eban:open-chat"));
  };

  const initial = (otherName || "?").slice(0, 1).toUpperCase();
  const busy = phase !== "idle";

  // Keyboard and screen reader focus for the full-screen call: move focus in when it opens (Answer when
  // ringing, End otherwise), keep Tab inside it, and give focus back to where it was when it closes.
  const dialogOpen = phase !== "idle" && !(minimized && phase !== "incoming" && phase !== "ended");
  // While the call is shrunk to the bar at the top, push the page down so the bar doesn't cover the header.
  const barShown = phase !== "idle" && minimized && phase !== "incoming" && phase !== "ended";
  useEffect(() => {
    document.body.classList.toggle("has-callbar", barShown);
    return () => document.body.classList.remove("has-callbar");
  }, [barShown]);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (dialogOpen) {
      if (!restoreFocus.current) restoreFocus.current = document.activeElement as HTMLElement | null;
      const el = dialogRef.current;
      if (!el || el.contains(document.activeElement)) return;
      (el.querySelector<HTMLElement>("[data-autofocus]") ?? el).focus();
    } else if (restoreFocus.current) {
      const back = restoreFocus.current;
      restoreFocus.current = null;
      // Minimised for the chat: the chat panel takes focus instead.
      if (!minimized && back.isConnected) back.focus();
    }
  }, [dialogOpen, phase, minimized]);

  const trapTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled])"));
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === dialogRef.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <CallContext.Provider value={{ startCall, openCall, busy }}>
      {children}
      <audio ref={audioEl} autoPlay playsInline className="hidden" />
      {phase !== "idle" && minimized && phase !== "incoming" && phase !== "ended" && (
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="fixed top-0 inset-x-0 z-[200] min-h-[44px] bg-[#17744A] text-white font-body text-sm font-semibold py-2.5 px-4 flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[#D9A62A]"
          style={{ paddingTop: "calc(0.625rem + env(safe-area-inset-top))" }}
        >
          <Phone className="w-4 h-4" aria-hidden />
          {`On a call with ${otherName}`}
          {phase === "active" ? ` · ${mmss(seconds)}` : ""}
          <span className="underline underline-offset-2 ml-1">Return to call</span>
        </button>
      )}
      {phase !== "idle" && !(minimized && phase !== "incoming" && phase !== "ended") && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={phase === "incoming" ? `${otherName} is calling` : `Call with ${otherName}`}
          tabIndex={-1}
          onKeyDown={trapTab}
          className="fixed inset-0 z-[200] overflow-y-auto outline-none bg-[#0C1119] text-[#FBF7EF] flex flex-col items-center px-8 pt-20 pb-14 font-body"
          style={{ paddingBottom: "calc(3.5rem + env(safe-area-inset-bottom))" }}
        >
          <p className="text-[13px] font-semibold tracking-[0.16em] uppercase text-[#D9A62A]">EBAN voice call</p>
          <div
            className={`mt-12 w-32 h-32 rounded-full bg-[#2A2F38] flex items-center justify-center font-display text-5xl text-[#D9A62A] ${
              phase === "incoming" || phase === "outgoing" ? "border-2 border-[#D9A62A] shadow-[0_0_0_14px_rgba(217,166,42,0.12),0_0_0_30px_rgba(217,166,42,0.06)] motion-safe:animate-pulse" : ""
            }`}
            aria-hidden
          >
            {initial}
          </div>
          <h2 className="mt-10 font-display text-4xl leading-tight text-center">
            {phase === "incoming" ? `${otherName} is calling` : otherName}
          </h2>
          {/* The running timer is left out of announcements so a screen reader isn't read the time every second. */}
          <p className="mt-3 text-lg text-[#DDE1E7] tabular-nums" aria-live={phase === "active" ? "off" : "polite"}>
            {phase === "outgoing" && "Ringing..."}
            {phase === "connecting" && "Connecting..."}
            {phase === "active" && mmss(seconds)}
            {phase === "ended" && endText}
            {phase === "incoming" && <span className="text-base text-[#B9C0CB]">About your EBAN delivery</span>}
          </p>
          {phase === "active" && (
            <p role="status" className="mt-3 flex items-center gap-2 text-[13px] text-[#B9C0CB]">
              <Signal className={`w-4 h-4 ${weak ? "text-[#E0A23B]" : "text-[#1F8A55]"}`} aria-hidden />
              {weak ? "Weak connection, reconnecting..." : "Connected"}
            </p>
          )}
          {phase === "incoming" && (
            <p className="mt-5 flex items-center gap-2 rounded-full bg-[#1B2029] px-3.5 py-2 text-[13px] text-[#B9C0CB]">
              <ShieldCheck className="w-4 h-4 text-[#D9A62A]" aria-hidden /> Free call inside EBAN
            </p>
          )}

          <div className="mt-auto w-full max-w-sm">
            {phase === "incoming" ? (
              <div className="flex justify-between px-3">
                <CallButton label="Decline" color="bg-[#C2412D] text-white" onClick={hangUp}><PhoneOff className="w-8 h-8" /></CallButton>
                <CallButton label="Answer" color="bg-[#17744A] text-white" onClick={answer} autoFocus><Phone className="w-8 h-8" /></CallButton>
              </div>
            ) : phase === "ended" ? null : (
              <div className="flex justify-between items-start px-1">
                <CallButton label={muted ? "Unmute" : "Mute"} color={muted ? "bg-[#FBF7EF] text-[#0C1119]" : "bg-[#2A2F38] text-white"} onClick={toggleMute} small>
                  {muted ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
                </CallButton>
                <CallButton label={phase === "outgoing" ? "Cancel call" : "End call"} color="bg-[#C2412D] text-white" onClick={hangUp} autoFocus><PhoneOff className="w-8 h-8" /></CallButton>
                <CallButton label="Chat" color="bg-[#2A2F38] text-white" onClick={openChat} small><MessageCircle className="w-7 h-7" /></CallButton>
              </div>
            )}
          </div>
        </div>
      )}
    </CallContext.Provider>
  );
};

const CallButton = ({ label, color, onClick, small, autoFocus, children }: { label: string; color: string; onClick: () => void; small?: boolean; autoFocus?: boolean; children: React.ReactNode }) => (
  <div className="flex flex-col items-center gap-3">
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-autofocus={autoFocus ? "" : undefined}
      className={`${small ? "w-[68px] h-[68px]" : "w-[76px] h-[76px]"} rounded-full ${color} flex items-center justify-center focus:outline-none focus-visible:ring-4 focus-visible:ring-[#D9A62A]/60 motion-safe:active:scale-95 motion-safe:transition-transform`}
    >
      {children}
    </button>
    <span className="text-[15px] text-[#DDE1E7]" aria-hidden>{label}</span>
  </div>
);
