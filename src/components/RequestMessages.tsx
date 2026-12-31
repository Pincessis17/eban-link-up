import { useCallback, useEffect, useRef, useState } from "react";
import { Send, MapPin, MessageCircle, MessageCircleMore, UserRound, Lock, Phone, PhoneMissed, PhoneOff, ShieldCheck, X, ChevronDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { errMsg, CHAT_OPEN_STATUSES } from "@/lib/marketplace";
import { useCalls } from "@/components/CallProvider";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { LEGS, useMeetings, type Leg, type Meeting, type Meetings } from "@/lib/meetings";
import { canEnter, MeetingBar, MeetingCard, MeetingForm } from "@/components/MeetingPlaces";

interface CallLog {
  id: string;
  caller_id: string;
  status: string;
  created_at: string;
  answered_at: string | null;
  ended_at: string | null;
}

const callLength = (c: CallLog) => {
  if (!c.answered_at || !c.ended_at) return "";
  const s = Math.max(0, Math.round((new Date(c.ended_at).getTime() - new Date(c.answered_at).getTime()) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

// Phone numbers, emails and payment apps: the moment to remind people that escrow is the safer way to pay.
const CONTACT_PATTERN = /(\+?\d[\d\s().-]{7,}\d)|([\w.+-]+@[\w-]+\.[\w.]+)|whats\s?app|telegram|signal|paypal|western\s?union|cash\s+app|momo|mobile\s+money|outside/i;

interface Message {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
}

// A ?chat=1 link opens the chat once, not again every time the page re-renders its chat button.
let chatLinkUsed = "";

const seenKey = (requestId: string) => `eban-chat-seen-${requestId}`;
const readSeen = (requestId: string) => {
  try {
    return localStorage.getItem(seenKey(requestId)) ?? "";
  } catch {
    return "";
  }
};

/**
 * Chat between the sender and the matched traveler of one request.
 * Sits in the corner as a button, opens into a small panel and folds away again,
 * so it never makes the page longer.
 */
export const RequestMessages = ({
  requestId,
  status,
  otherName,
  raised = false,
  variant = "bubble",
  onOpenPage,
  tripDate,
  youPaid,
}: {
  requestId: string;
  status: string;
  otherName?: string;
  raised?: boolean;
  /** "page": the chat fills its container (the journey's chat page). "bubble": a button in the corner. */
  variant?: "bubble" | "page";
  /** With the bubble: open the chat page instead of a pop-up. */
  onOpenPage?: () => void;
  /** The flight date: the pick-up form starts on it. */
  tripDate?: string | null;
  /** Sender only: what they paid, for the first line of the chat. */
  youPaid?: string;
}) => {
  const { user } = useAuth();
  const chatOpen = CHAT_OPEN_STATUSES.includes(status);
  const meetings = useMeetings(requestId, chatOpen);
  const callsOpen = meetings.callsOpen;
  const { startCall, busy } = useCalls();
  const [calls, setCalls] = useState<CallLog[]>([]);
  const chatParam = (() => {
    try { return new URLSearchParams(window.location.search).get("chat") === "1" && chatLinkUsed !== window.location.href; } catch { return false; }
  })();
  // A link with ?chat=1 (e.g. "Chat" on the call screen) opens the chat: the chat page if there is one, else the pop-up.
  const [expanded, setExpanded] = useState(() => variant === "bubble" && !onOpenPage && chatParam);
  const [messages, setMessages] = useState<Message[]>([]);
  const [seenAt, setSeenAt] = useState(() => readSeen(requestId));
  const [body, setBody] = useState("");
  const bodyRef = useRef("");
  bodyRef.current = body;
  const [sendError, setSendError] = useState<string | null>(null);
  // Messages waiting to reach the server, oldest first. They show at once as "Sending…" and go one by one, in order.
  const outbox = useRef<{ id: string; text: string }[]>([]);
  const flushing = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wasExpanded = useRef(expanded);
  const isOpen = variant === "page" || expanded;
  const openPageRef = useRef(onOpenPage);
  openPageRef.current = onOpenPage;
  const availabilityNotified = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!chatOpen) return;
    const { data, error } = await supabase
      .from("messages")
      .select("id, author_id, body, created_at")
      .eq("request_id", requestId)
      .order("created_at", { ascending: true });
    // A failed refresh (bad signal) keeps what's on screen instead of emptying the chat.
    if (!error && data) {
      // Messages still on their way stay on screen, after the ones the server has.
      setMessages((current) => [...(data as Message[]), ...current.filter((m) => outbox.current.some((o) => o.id === m.id))]);
    }
    const { data: c } = await (supabase as any)
      .from("calls")
      .select("id, caller_id, status, created_at, answered_at, ended_at")
      .eq("request_id", requestId)
      .order("created_at", { ascending: true });
    if (c) setCalls(((c ?? []) as CallLog[]).filter((x) => !["ringing", "active"].includes(x.status)));
  }, [requestId, chatOpen]);
  useLiveRefresh(load);

  useEffect(() => {
    if (variant === "bubble" && chatParam && openPageRef.current) {
      chatLinkUsed = window.location.href;
      openPageRef.current();
    }
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Chat" on the call screen, or a link with ?chat=1, opens the panel.
  useEffect(() => {
    const open = () => {
      if (variant === "page") return;
      if (openPageRef.current) { openPageRef.current(); return; }
      setExpanded(true);
      // From the call screen: put focus straight in the message box.
      window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>("input, button")?.focus(), 0);
    };
    window.addEventListener("eban:open-chat", open);
    return () => window.removeEventListener("eban:open-chat", open);
  }, [variant]);

  useEffect(() => {
    if (!chatOpen || !user) return;

    const key = `eban-chat-available-${user.id}-${requestId}`;
    if (availabilityNotified.current === key) return;
    try {
      if (localStorage.getItem(key)) {
        availabilityNotified.current = key;
        return;
      }
      localStorage.setItem(key, "1");
    } catch {
      // The in-app notification should still work when storage is unavailable.
    }

    availabilityNotified.current = key;
    // Already looking at the chat: no need to announce it (the toast would cover the header).
    if (variant === "page") return;
    toast({
      title: "Chat is available",
      description: `You can now message ${otherName ?? "the other person"} about this delivery.`,
    });
  }, [chatOpen, otherName, requestId, user, variant]);

  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  const lastTime = messages.length ? messages[messages.length - 1].created_at : "";
  const timeline: TimelineItem[] = [
    ...meetings.rows.map((x) => ({ kind: "meet" as const, at: x.created_at, x })),
    ...messages.map((m) => ({ kind: "msg" as const, at: m.created_at, m })),
    ...calls.map((c) => ({ kind: "call" as const, at: c.created_at, c })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const call = () => startCall(requestId, otherName ?? "them");

  // Opening the chat marks everything as read.
  useEffect(() => {
    if (!isOpen || !lastTime) return;
    setSeenAt(lastTime);
    try {
      localStorage.setItem(seenKey(requestId), lastTime);
    } catch {
      /* ignore */
    }
  }, [isOpen, lastTime, requestId]);

  useEffect(() => {
    if (expanded) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, expanded]);

  // Keyboard and screen reader focus: into the panel when it opens, back to the chat button when it folds away.
  useEffect(() => {
    if (expanded && !wasExpanded.current) {
      panelRef.current?.querySelector<HTMLElement>("input, button")?.focus();
    } else if (!expanded && wasExpanded.current && panelRef.current === null) {
      bubbleRef.current?.focus();
    }
    wasExpanded.current = expanded;
  }, [expanded]);
  const onPanelKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); setExpanded(false); }
  };

  const unread = messages.filter((m) => m.author_id !== user?.id && m.created_at > seenAt).length;

  const inputRef = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  /** Sends what's waiting, one at a time and in order. A failure puts that text back in the box. */
  const flush = useCallback(async () => {
    if (flushing.current || !user) return;
    flushing.current = true;
    while (outbox.current.length) {
      const item = outbox.current[0];
      const { error } = await supabase.from("messages").insert({ request_id: requestId, author_id: user.id, body: item.text });
      outbox.current.shift();
      if (error) {
        setMessages((ms) => ms.filter((m) => m.id !== item.id));
        setBody((b) => (b.trim() ? `${item.text}\n${b}` : item.text));
        const why = errMsg(error);
        if (variant === "page") setSendError(`Couldn't send "${item.text.slice(0, 40)}${item.text.length > 40 ? "…" : ""}". It's back in the box: check your signal and try again.`);
        else toast({ title: "Couldn't send", description: why, variant: "destructive" });
      } else {
        await load();
      }
    }
    flushing.current = false;
  }, [user, requestId, load, variant]);
  /**
   * One tap always sends, even while an earlier message is still on its way: the message shows at once
   * ("Sending…"), the box clears and keeps focus so the keyboard stays open, and messages go in order.
   */
  const send = (e?: React.FormEvent | Event) => {
    e?.preventDefault();
    const text = bodyRef.current.trim();
    if (!text || !user) return;
    const id = `sending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    outbox.current.push({ id, text });
    setMessages((ms) => [...ms, { id, author_id: user.id, body: text, created_at: new Date().toISOString() }]);
    setBody("");
    bodyRef.current = "";
    setSendError(null);
    inputRef.current?.focus();
    void flush();
  };
  // Tapping Send mustn't take focus away from the message box: on phones that closes the keyboard,
  // the page jumps, and the tap misses the button (so it took two taps).
  const keepFocus = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();

  // On phones, sit above the bottom tab bar instead of covering it.
  // On journey step pages it sits higher still, above the Back to map / Next step bar.
  const wrap = `fixed right-4 ${raised ? "bottom-[148px] lg:bottom-[88px]" : "bottom-[76px] lg:bottom-4"} z-40 flex flex-col items-end gap-3`;
  const wrapStyle = { paddingRight: "env(safe-area-inset-right, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" };

  const bubble = (
    <button
      ref={bubbleRef}
      type="button"
      onClick={() => (onOpenPage && chatOpen ? onOpenPage() : setExpanded((v) => !v))}
      aria-expanded={expanded}
      aria-label={expanded ? "Close chat" : chatOpen ? (unread > 0 ? `Open chat, ${unread} unread` : "Open chat") : "Chat not available"}
      className="relative h-14 w-14 rounded-full bg-gradient-gold text-accent-foreground flex items-center justify-center hover:opacity-90 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {expanded ? (
        <ChevronDown className="w-6 h-6" />
      ) : chatOpen ? (
        <>
          <span className="h-10 w-10 rounded-full bg-background flex items-center justify-center shadow-inner">
            <UserRound className="w-7 h-7 text-foreground" strokeWidth={1.7} />
          </span>
          <span aria-hidden="true" className="absolute bottom-0 right-0 h-7 w-7 rounded-full bg-ink text-gold-light border-2 border-background flex items-center justify-center shadow-md">
            <MessageCircleMore className="w-4 h-4" />
          </span>
        </>
      ) : (
        <Lock className="w-6 h-6" />
      )}
      {!expanded && unread > 0 && (
        <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-destructive text-white text-[11px] font-bold flex items-center justify-center">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </button>
  );

  const panel = "w-[min(92vw,380px)] bg-card rounded-2xl border border-border shadow-2xl p-4";

  const panelBody = (
    <>
      <p className="font-body text-[11px] text-muted-foreground mb-3">
        Chat here to confirm your drop-off and pick-up points. {meetings.callHint}
      </p>
      <p className="font-body text-[11px] text-foreground bg-gold/10 border border-gold/30 rounded-lg px-3 py-2 mb-3 flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-gold-dark" />
        It is safer to pay through EBAN. EBAN holds your money until the parcel arrives, and EBAN steps in if something goes wrong.
      </p>

      <div className="h-64 max-h-[45vh] overflow-y-auto space-y-2 mb-3 pr-1" role="log" aria-live="polite" aria-label="Messages" tabIndex={0}>
        {timeline.length === 0 && (
          <p className="font-body text-sm text-muted-foreground text-center py-6">No messages yet. Say hello.</p>
        )}
        {timeline.map((item) => {
          if (item.kind === "meet") {
            return <div key={`meet-${item.x.id}`} className="flex flex-col"><MeetingCard x={item.x} mine={item.x.proposed_by === user?.id} otherName={otherName ?? "them"} m={meetings} /></div>;
          }
          if (item.kind === "call") {
            const c = item.c;
            const mine = c.caller_id === user?.id;
            const missed = c.status === "missed" || c.status === "declined";
            const failed = c.status === "failed";
            const label = c.status === "ended"
              ? `Voice call · ${callLength(c)}`
              : failed ? "Call couldn't connect"
              : mine ? (c.status === "declined" ? `${otherName ?? "They"} couldn't answer` : "No answer")
              : `Missed call from ${otherName ?? "them"}`;
            return (
              <div key={`call-${c.id}`} className="flex justify-center">
                <div className={`flex items-center gap-2 rounded-full border px-3 py-1.5 font-body text-xs ${missed && !mine ? "border-destructive/30 text-destructive bg-destructive/5" : "border-border text-muted-foreground bg-background"}`}>
                  {missed && !mine ? <PhoneMissed className="w-3.5 h-3.5" /> : failed ? <PhoneOff className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
                  <span>{label}</span>
                  <span className="opacity-60">{new Date(c.created_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span>
                  {callsOpen && missed && !mine && (
                    <button type="button" onClick={call} disabled={busy} className="ml-1 font-semibold underline underline-offset-2 text-foreground disabled:opacity-50">Call back</button>
                  )}
                </div>
              </div>
            );
          }
          const m = item.m;
          const mine = m.author_id === user?.id;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 font-body text-sm whitespace-pre-wrap break-words ${
                  mine ? "bg-gradient-gold text-accent-foreground" : "bg-secondary text-foreground"
                }`}
              >
                <span className="sr-only">{mine ? "You: " : `${otherName ?? "They"}: `}</span>
                {m.body}
                <span className="block text-[11px] opacity-80 mt-1">
                  {new Date(m.created_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {CONTACT_PATTERN.test(body) && (
        <p className="font-body text-[11px] text-foreground bg-gold/15 border border-gold/40 rounded-lg px-3 py-2 mb-2 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-gold-dark" />
          Paying through EBAN keeps you covered: disputes, refunds and your ratings only work for deliveries paid there.
        </p>
      )}
      <form onSubmit={send} className="flex gap-2">
        <input
          ref={inputRef}
          id={`chat-input-${requestId}`}
          aria-label={otherName ? `Message to ${otherName}` : "Message"}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={2000}
          enterKeyHint="send"
          placeholder="Write a message..."
          className="flex-1 min-w-0 bg-background border border-border rounded-xl px-3.5 py-2.5 font-body text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <button
          type="submit"
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          disabled={!body.trim()}
          className="min-h-11 min-w-11 flex items-center justify-center bg-gradient-gold text-accent-foreground rounded-xl px-3.5 hover:opacity-90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Send message"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </>
  );

  if (variant === "page") {
    if (!chatOpen) {
      const why =
        status === "cancelled" ? "This request was cancelled, so the chat is closed."
        : ["draft", "submitted", "matched", "accepted_by_traveller"].includes(status) ? "The chat opens once the sender has paid and EBAN has confirmed it. Then you agree where to meet."
        : "The chat isn't open for this request right now.";
      return (
        <div className="m-4 rounded-2xl border border-border bg-card p-5 font-body text-sm text-ink flex items-start gap-2">
          <Lock className="w-4 h-4 mt-0.5 text-gold-dark shrink-0" aria-hidden />
          {why}
        </div>
      );
    }
    return (
      <PageChat
        requestId={requestId}
        otherName={otherName}
        userId={user?.id}
        timeline={timeline}
        meetings={meetings}
        tripDate={tripDate}
        youPaid={youPaid}
        callsOpen={callsOpen}
        onCall={call}
        callBusy={busy}
        body={body}
        setBody={setBody}
        send={send}
        keepFocus={keepFocus}
        inputRef={inputRef}
        sendError={sendError}
        clearError={() => setSendError(null)}
        status={status}
      />
    );
  }

  if (!chatOpen) {
    return (
      <div className={wrap} style={wrapStyle}>
        {expanded && (
          <div ref={panelRef} className={panel} role="dialog" aria-label="Chat locked" onKeyDown={onPanelKey}>
            <div className="flex items-start justify-between gap-3 mb-2">
              <h3 className="font-display text-base font-medium text-foreground flex items-center gap-2">
                <Lock className="w-4 h-4 text-gold-dark" /> Chat is not available
              </h3>
              <button onClick={() => setExpanded(false)} aria-label="Close" className="-m-3 h-11 w-11 shrink-0 flex items-center justify-center text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
            </div>
            <p className="font-body text-xs text-muted-foreground">
              The chat opens once the sender has paid and EBAN has confirmed it.
            </p>
          </div>
        )}
        {bubble}
      </div>
    );
  }

  return (
    <div className={wrap} style={wrapStyle}>
      {expanded && (
        <div ref={panelRef} className={panel} role="dialog" aria-label={otherName ? `Chat with ${otherName}` : "Chat"} onKeyDown={onPanelKey}>
          <div className="flex items-center justify-between gap-3 mb-2">
            <h3 className="font-display text-base font-medium text-foreground flex items-center gap-2 min-w-0">
              <MessageCircle className="w-4 h-4 text-gold-dark shrink-0" /> <span className="truncate">{otherName ? `Chat with ${otherName}` : "Messages"}</span>
            </h3>
            <div className="flex items-center gap-1 shrink-0">
              {callsOpen && (
                <button
                  type="button"
                  onClick={call}
                  disabled={busy}
                  aria-label={`Call ${otherName ?? "them"}`}
                  className="h-11 w-11 rounded-full bg-ink text-gold-light flex items-center justify-center hover:opacity-90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Phone className="w-5 h-5" />
                </button>
              )}
              <button onClick={() => setExpanded(false)} aria-label="Minimise chat" className="h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          {panelBody}
        </div>
      )}
      {bubble}
    </div>
  );
};

type TimelineItem =
  | { kind: "meet"; at: string; x: Meeting }
  | { kind: "msg"; at: string; m: Message }
  | { kind: "call"; at: string; c: CallLog };

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/**
 * The chat as a whole screen (the journey's chat step): messages fill the space and sit at the bottom,
 * newest last, with the message box pinned under them. The safety note is one small line that scrolls away.
 */
const PageChat = ({
  requestId,
  otherName,
  userId,
  timeline,
  meetings,
  tripDate,
  youPaid,
  status,
  callsOpen,
  onCall,
  callBusy,
  body,
  setBody,
  send,
  keepFocus,
  inputRef,
  sendError,
  clearError,
}: {
  sendError: string | null;
  clearError: () => void;
  status: string;
  requestId: string;
  otherName?: string;
  userId?: string;
  timeline: TimelineItem[];
  meetings: Meetings;
  tripDate?: string | null;
  youPaid?: string;
  callsOpen: boolean;
  onCall: () => void;
  callBusy: boolean;
  body: string;
  setBody: (v: string) => void;
  send: (e?: React.FormEvent) => void;
  keepFocus: (e: React.PointerEvent | React.MouseEvent) => void;
  inputRef: React.RefObject<HTMLTextAreaElement & HTMLInputElement>;
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const [entering, setEntering] = useState<Leg | null>(null);
  const [tipOpen, setTipOpen] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const stuck = useRef(true);
  const count = timeline.length;
  // Messages I've just sent show up as "sending-…" items: that's how we know a new one is mine.
  const mineSending = timeline.filter((t) => t.kind === "msg" && t.m.id.startsWith("sending-")).length;
  const prevCount = useRef(count);
  const prevMine = useRef(mineSending);

  // Stay at the newest message when you're already there (or it's your own). If you've scrolled up to read,
  // new messages don't yank you down: a "New message" button appears instead.
  const toBottom = useCallback(() => {
    const el = listRef.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(() => {
    const added = count - prevCount.current;
    const iSent = mineSending > prevMine.current;
    prevCount.current = count;
    prevMine.current = mineSending;
    if (iSent) stuck.current = true;
    if (added <= 0) { if (iSent) toBottom(); return; }
    if (stuck.current) { toBottom(); setUnseen(0); }
    else setUnseen((u) => u + added);
  }, [count, mineSending, toBottom]);
  useEffect(() => { toBottom(); }, [toBottom]);
  const jumpDown = () => { stuck.current = true; setUnseen(0); const el = listRef.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); };
  useEffect(() => {
    const vv = window.visualViewport;
    const on = () => window.requestAnimationFrame(toBottom);
    vv?.addEventListener("resize", on);
    window.addEventListener("resize", on);
    return () => { vv?.removeEventListener("resize", on); window.removeEventListener("resize", on); };
  }, [toBottom]);
  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (stuck.current) setUnseen(0);
  };

  // The box grows with the message, up to about five lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [body, inputRef]);

  // Enter sends; Shift+Enter starts a new line. We listen for the line break itself ("beforeinput") rather
  // than the Enter key: on Android, Gboard reports keys typed while a word is underlined as code 229, but
  // the line break only arrives after the word is committed, so the whole message (last word included) goes.
  const shiftHeld = useRef(false);
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const onBefore = (e: InputEvent) => {
      if ((e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") && !shiftHeld.current) {
        e.preventDefault();
        sendRef.current();
      }
    };
    el.addEventListener("beforeinput", onBefore);
    return () => el.removeEventListener("beforeinput", onBefore);
  }, [inputRef]);
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => { shiftHeld.current = e.shiftKey; };
  const onKeyUp = (e: React.KeyboardEvent<HTMLTextAreaElement>) => { shiftHeld.current = e.shiftKey; };

  let lastDay = "";
  const who = otherName ?? "them";
  // Ready-made first messages: tapping one puts it in the box to edit or send.
  const starters = [`Hi ${otherName ?? ""}!`.replace(" !", "!"), "When can we meet for the drop-off?", "Which area is easy for you?"];
  const toEnter = (["dropoff", "pickup"] as const).filter((l) => canEnter(l, status) && !meetings.find(l, "agreed") && !meetings.find(l, "open"));
  return (
    <div className="relative flex flex-col h-full min-h-0 bg-paper">
      <div className="group-data-[keyboard=true]:hidden"><MeetingBar m={meetings} status={status} onEdit={setEntering} /></div>
      <div
        ref={listRef}
        onScroll={onScroll}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3"
        role="log"
        aria-live="polite"
        aria-label={otherName ? `Messages with ${otherName}` : "Messages"}
        tabIndex={0}
      >
        <div className="min-h-full flex flex-col justify-end gap-1.5 py-3">
          <div className="self-center max-w-full mb-2">
            <button
              type="button"
              onClick={() => setTipOpen((v) => !v)}
              aria-expanded={tipOpen}
              className="inline-flex items-center gap-1.5 min-h-11 rounded-full bg-gold/15 border border-gold/40 px-3.5 font-body text-[12px] font-semibold text-ink focus:outline-none focus-visible:ring-4 focus-visible:ring-gold"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-gold-dark shrink-0" aria-hidden />
              Only pay through EBAN to stay protected
              <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${tipOpen ? "rotate-180" : ""}`} aria-hidden />
            </button>
            {tipOpen && (
              <div className="mt-2 rounded-2xl bg-card border border-border p-3 font-body text-xs text-slate space-y-2">
                <p>{meetings.callHint} Calls are free in the app, and your phone number stays hidden.</p>
                <p>If something goes wrong, EBAN steps in. Deals made outside EBAN aren't covered.</p>
              </div>
            )}
          </div>

          <p className="mb-2 max-w-[92%] self-center rounded-xl bg-[#E3EFE7] px-3 py-2 text-center font-body text-[14px] font-semibold text-[#17442F]">
            Payment confirmed. EBAN is holding {youPaid ?? "the money"} until delivery. You can chat here to confirm your drop-off and pick-up points.
          </p>

          {count === 0 && (
            <div className="self-center text-center my-4 font-body">
              <p className="font-display text-xl text-ink">Say hello to {who}</p>
              <p className="text-sm text-slate mt-1">Agree where and when to meet. Tap one to start:</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {starters.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => { setBody(t); inputRef.current?.focus(); }}
                    className="min-h-11 rounded-full border-2 border-gold bg-card px-4 text-[13px] font-semibold text-ink active:bg-gold/20 focus:outline-none focus-visible:ring-4 focus-visible:ring-gold/60"
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          {timeline.map((item, i) => {
            const day = dayLabel(item.at);
            const showDay = day !== lastDay;
            lastDay = day;
            const sep = showDay && (
              <div key={`day-${item.at}`} className="self-center my-2 rounded-full bg-ink/5 px-3 py-0.5 font-body text-[11px] font-semibold text-slate">
                {day}
              </div>
            );
            if (item.kind === "meet") {
              return (
                <div key={`meet-${item.x.id}`} className="contents">
                  {sep}
                  <MeetingCard x={item.x} mine={item.x.proposed_by === userId} otherName={who} m={meetings} onEdit={canEnter(item.x.leg, status) ? setEntering : undefined} />
                </div>
              );
            }
            if (item.kind === "call") {
              const c = item.c;
              const mine = c.caller_id === userId;
              const missed = c.status === "missed" || c.status === "declined";
              const failed = c.status === "failed";
              const label = c.status === "ended"
                ? `Voice call · ${callLength(c)}`
                : failed ? "Call couldn't connect"
                : mine ? (c.status === "declined" ? `${otherName ?? "They"} couldn't answer` : "No answer")
                : `Missed call from ${otherName ?? "them"}`;
              return (
                <div key={`call-${c.id}`} className="contents">
                  {sep}
                  <div className="self-center my-1">
                    <div className={`flex items-center gap-2 rounded-full border px-3 py-1 font-body text-xs ${missed && !mine ? "border-destructive/40 text-[#9B1C1C] bg-card" : "border-border text-slate bg-card"}`}>
                      {missed && !mine ? <PhoneMissed className="w-3.5 h-3.5" /> : failed ? <PhoneOff className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
                      <span>{label}</span>
                      <span>{clock(c.created_at)}</span>
                      {callsOpen && missed && !mine && (
                        <button type="button" onClick={onCall} disabled={callBusy} className="ml-1 min-h-11 px-2 font-semibold underline underline-offset-2 text-ink disabled:opacity-50">Call back</button>
                      )}
                    </div>
                  </div>
                </div>
              );
            }
            const m = item.m;
            const mine = m.author_id === userId;
            const prev = timeline[i - 1];
            const grouped = !showDay && prev?.kind === "msg" && (prev.m.author_id === userId) === mine;
            const pending = m.id.startsWith("sending-");
            return (
              <div key={m.id} className="contents">
                {sep}
                <div className={`flex ${mine ? "justify-end" : "justify-start"} ${grouped ? "" : "mt-1.5"}`}>
                  <div
                    className={`max-w-[80%] px-3.5 py-2 font-body text-[15px] leading-snug whitespace-pre-wrap break-words [overflow-wrap:anywhere] shadow-sm ${
                      mine
                        ? "bg-gold text-ink rounded-2xl rounded-br-md"
                        : "bg-card text-ink border border-border rounded-2xl rounded-bl-md"
                    } ${pending ? "opacity-70" : ""}`}
                  >
                    <span className="sr-only">{mine ? "You: " : `${otherName ?? "They"}: `}</span>
                    {m.body}
                    <span className={`block text-right text-[11px] mt-0.5 ${mine ? "text-ink/80" : "text-slate"}`}>
                      {pending ? "Sending…" : clock(m.created_at)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {unseen > 0 && (
        <button
          type="button"
          onClick={jumpDown}
          className="absolute left-1/2 -translate-x-1/2 z-10 min-h-11 px-4 rounded-full bg-ink text-gold font-body text-sm font-bold shadow-lg"
          style={{ bottom: "84px" }}
        >
          {unseen === 1 ? "New message" : `${unseen} new messages`} ↓
        </button>
      )}
      <div className="shrink-0 border-t border-border bg-card px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {sendError && (
          <p role="alert" className="font-body text-[12.5px] text-[#9B1C1C] bg-destructive/10 border border-destructive/30 rounded-lg px-3 py-2 mb-2 flex items-start gap-2">
            <span className="flex-1">{sendError}</span>
            <button type="button" onClick={clearError} className="-my-2 -mr-2 min-h-11 px-2 font-semibold underline">OK</button>
          </p>
        )}
        {body.length > 1800 && (
          <p className={`font-body text-[12px] mb-1 text-right ${body.length >= 2000 ? "text-[#9B1C1C] font-bold" : "text-slate"}`} aria-live="polite">
            {body.length} / 2000 characters{body.length >= 2000 ? ": that's the limit" : ""}
          </p>
        )}
        {CONTACT_PATTERN.test(body) && (
          <p className="font-body text-[11px] text-ink bg-gold/15 border border-gold/40 rounded-lg px-3 py-1.5 mb-2 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0 text-gold-dark" aria-hidden />
            Pay through EBAN to stay covered: refunds, disputes and ratings only work there.
          </p>
        )}
        {entering ? (
          <MeetingForm key={entering} requestId={requestId} leg={entering} m={meetings} otherName={who} tripDate={tripDate} onCancel={() => setEntering(null)} onDone={() => { setEntering(null); jumpDown(); }} />
        ) : (
        <>
        {toEnter.length > 0 && (
          <div className="mb-2 flex gap-2 group-data-[keyboard=true]:hidden">
            {toEnter.map((l) => (
              <button key={l} type="button" onClick={() => setEntering(l)} className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-forest px-2 font-body text-[14px] font-bold leading-tight text-white">
                <MapPin className="h-4 w-4 shrink-0" aria-hidden /> Enter {LEGS[l].word} location
              </button>
            ))}
          </div>
        )}
        <form onSubmit={send} className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            id={`chat-input-${requestId}`}
            rows={1}
            aria-label={otherName ? `Message to ${otherName}` : "Message"}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={onKey}
            onKeyUp={onKeyUp}
            maxLength={2000}
            enterKeyHint="send"
            placeholder={`Message ${who}…`}
            className="flex-1 min-w-0 resize-none bg-paper border-2 border-border rounded-3xl px-4 py-2.5 font-body text-[16px] leading-6 text-ink placeholder:text-slate focus:outline-none focus:border-ink focus:ring-4 focus:ring-gold/50"
          />
          <button
            type="submit"
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
            disabled={!body.trim()}
            aria-label="Send message"
            className="shrink-0 h-12 w-12 rounded-full bg-ink text-gold flex items-center justify-center shadow-md active:scale-95 transition-transform disabled:bg-secondary disabled:text-muted-foreground disabled:shadow-none focus:outline-none focus-visible:ring-4 focus-visible:ring-gold"
          >
            <Send className="w-5 h-5" aria-hidden />
          </button>
        </form>
        </>
        )}
      </div>
    </div>
  );
};
