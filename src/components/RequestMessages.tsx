import { useCallback, useEffect, useRef, useState } from "react";
import { Send, MessageCircle, MessageCircleMore, UserRound, Lock, Phone, PhoneMissed, PhoneOff, ShieldCheck, X, ChevronDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { errMsg, CHAT_OPEN_STATUSES } from "@/lib/marketplace";
import { useCalls } from "@/components/CallProvider";
import { useLiveRefresh } from "@/lib/liveRefresh";

/** Calls open once the payment is held, until delivery (and during a dispute). */
export const CALL_OPEN_STATUSES = ["paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered", "disputed"];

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
}: {
  requestId: string;
  status: string;
  otherName?: string;
  raised?: boolean;
  /** "page": the chat fills its container (the journey's chat page). "bubble": a button in the corner. */
  variant?: "bubble" | "page";
  /** With the bubble: open the chat page instead of a pop-up. */
  onOpenPage?: () => void;
}) => {
  const { user } = useAuth();
  const chatOpen = CHAT_OPEN_STATUSES.includes(status);
  const callsOpen = CALL_OPEN_STATUSES.includes(status);
  const { startCall, busy } = useCalls();
  const [calls, setCalls] = useState<CallLog[]>([]);
  const [expanded, setExpanded] = useState(() => {
    try { return new URLSearchParams(window.location.search).get("chat") === "1"; } catch { return false; }
  });
  const [contact, setContact] = useState<{ first_name: string; phone: string | null } | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [seenAt, setSeenAt] = useState(() => readSeen(requestId));
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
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
    const { data } = await supabase
      .from("messages")
      .select("id, author_id, body, created_at")
      .eq("request_id", requestId)
      .order("created_at", { ascending: true });
    setMessages(data ?? []);
    const { data: c } = await (supabase as any)
      .from("calls")
      .select("id, caller_id, status, created_at, answered_at, ended_at")
      .eq("request_id", requestId)
      .order("created_at", { ascending: true });
    setCalls(((c ?? []) as CallLog[]).filter((x) => !["ringing", "active"].includes(x.status)));
  }, [requestId, chatOpen]);
  useLiveRefresh(load);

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
    if (!chatOpen) return;
    supabase.rpc("get_handover_contact", { p_request_id: requestId }).then(({ data }) => setContact(data?.[0] ?? null));
  }, [requestId, chatOpen]);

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
  const timeline = [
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
  const sendingRef = useRef(false);
  /**
   * One tap sends. The message shows straight away (marked "Sending…") and the box clears and keeps
   * focus, so the keyboard stays open for the next message. If it fails, the text comes back.
   */
  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = body.trim();
    if (!text || !user || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    const tempId = `sending-${Date.now()}`;
    setMessages((ms) => [...ms, { id: tempId, author_id: user.id, body: text, created_at: new Date().toISOString() }]);
    setBody("");
    inputRef.current?.focus();
    const { error } = await supabase.from("messages").insert({ request_id: requestId, author_id: user.id, body: text });
    sendingRef.current = false;
    setSending(false);
    if (error) {
      setMessages((ms) => ms.filter((m) => m.id !== tempId));
      setBody((b) => (b ? b : text));
      toast({ title: "Couldn't send", description: errMsg(error), variant: "destructive" });
      return;
    }
    load();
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
        Ask questions and agree on the handover here. {callsOpen ? "You can also call free with the phone button." : "Free calls open here once the payment is confirmed."}
      </p>
      <p className="font-body text-[11px] text-foreground bg-gold/10 border border-gold/30 rounded-lg px-3 py-2 mb-3 flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-gold-dark" />
        It is safer to pay through EBAN. EBAN holds your money until the parcel arrives, and EBAN steps in if something goes wrong.
      </p>
      {contact && (
        <p className="font-body text-xs text-foreground bg-secondary/60 rounded-xl px-3 py-2 mb-3 flex items-center gap-2">
          <Phone className="w-3.5 h-3.5 text-gold-dark shrink-0" />
          <span>
            Handover contact: <strong>{contact.first_name}</strong>
            {contact.phone ? <> · <span className="font-mono">{contact.phone}</span></> : " (no phone number added yet, use the chat)"}
          </span>
        </p>
      )}

      <div className="h-64 max-h-[45vh] overflow-y-auto space-y-2 mb-3 pr-1" role="log" aria-live="polite" aria-label="Messages" tabIndex={0}>
        {timeline.length === 0 && (
          <p className="font-body text-sm text-muted-foreground text-center py-6">No messages yet. Say hello.</p>
        )}
        {timeline.map((item) => {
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
      return (
        <div className="m-4 rounded-2xl border border-border bg-card p-5 font-body text-sm text-muted-foreground flex items-start gap-2">
          <Lock className="w-4 h-4 mt-0.5 text-gold-dark shrink-0" aria-hidden />
          Chat opens as soon as a traveler is matched with this request and closes if the request is cancelled.
        </div>
      );
    }
    return (
      <PageChat
        requestId={requestId}
        otherName={otherName}
        userId={user?.id}
        timeline={timeline}
        contact={contact}
        callsOpen={callsOpen}
        onCall={call}
        callBusy={busy}
        body={body}
        setBody={setBody}
        send={send}
        keepFocus={keepFocus}
        inputRef={inputRef}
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
              Chat opens as soon as a traveler is matched with this request and closes if the request is cancelled.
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
  contact,
  callsOpen,
  onCall,
  callBusy,
  body,
  setBody,
  send,
  keepFocus,
  inputRef,
}: {
  requestId: string;
  otherName?: string;
  userId?: string;
  timeline: TimelineItem[];
  contact: { first_name: string; phone: string | null } | null;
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
  const [tipOpen, setTipOpen] = useState(false);
  const stuck = useRef(true);
  const count = timeline.length;

  // Stay at the newest message: when one arrives, and when the keyboard opens or closes.
  const toBottom = useCallback(() => {
    const el = listRef.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(() => { stuck.current = true; toBottom(); }, [count, toBottom]);
  useEffect(() => {
    const vv = window.visualViewport;
    const on = () => window.requestAnimationFrame(toBottom);
    vv?.addEventListener("resize", on);
    window.addEventListener("resize", on);
    return () => { vv?.removeEventListener("resize", on); window.removeEventListener("resize", on); };
  }, [toBottom]);
  const onScroll = () => {
    const el = listRef.current;
    if (el) stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };

  // The box grows with the message, up to about five lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [body, inputRef]);

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  let lastDay = "";
  const who = otherName ?? "them";
  // Ready-made first messages: tapping one puts it in the box to edit or send.
  const starters = [`Hi ${otherName ?? ""}!`.replace(" !", "!"), "When can we meet for the handover?", "Is the price okay for you?"];
  return (
    <div className="flex flex-col h-full min-h-0 bg-paper">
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
              className="inline-flex items-center gap-1.5 rounded-full bg-gold/15 border border-gold/40 px-3 py-1.5 font-body text-[12px] font-semibold text-ink"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-gold-dark shrink-0" aria-hidden />
              Only pay through EBAN to stay protected
              <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${tipOpen ? "rotate-180" : ""}`} aria-hidden />
            </button>
            {tipOpen && (
              <div className="mt-2 rounded-2xl bg-card border border-border p-3 font-body text-xs text-slate space-y-2">
                <p>Ask questions and agree on the handover here. {callsOpen ? "You can also call free with the phone button at the top." : "Free calls open once the payment is confirmed."}</p>
                <p>If something goes wrong, EBAN steps in. Deals made outside EBAN aren't covered.</p>
                {contact && (
                  <p className="flex items-center gap-1.5 text-ink">
                    <Phone className="w-3.5 h-3.5 text-gold-dark shrink-0" aria-hidden />
                    Handover contact: <strong>{contact.first_name}</strong>
                    {contact.phone ? <> · <span className="font-mono">{contact.phone}</span></> : " (no number yet)"}
                  </p>
                )}
              </div>
            )}
          </div>

          {count === 0 && (
            <div className="self-center text-center my-4 font-body">
              <p className="font-display text-xl text-ink">Say hello to {who}</p>
              <p className="text-sm text-slate mt-1">Ask about the parcel and agree a price. Tap one to start:</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {starters.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => { setBody(t); inputRef.current?.focus(); }}
                    className="rounded-full border-2 border-gold bg-card px-3.5 py-2 text-[13px] font-semibold text-ink active:bg-gold/20"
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
                    <div className={`flex items-center gap-2 rounded-full border px-3 py-1.5 font-body text-xs ${missed && !mine ? "border-destructive/30 text-destructive bg-destructive/5" : "border-border text-slate bg-card"}`}>
                      {missed && !mine ? <PhoneMissed className="w-3.5 h-3.5" /> : failed ? <PhoneOff className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
                      <span>{label}</span>
                      <span className="opacity-60">{clock(c.created_at)}</span>
                      {callsOpen && missed && !mine && (
                        <button type="button" onClick={onCall} disabled={callBusy} className="ml-1 font-semibold underline underline-offset-2 text-ink disabled:opacity-50">Call back</button>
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
                    <span className={`block text-right text-[10.5px] mt-0.5 ${mine ? "text-ink/60" : "text-slate"}`}>
                      {pending ? "Sending…" : clock(m.created_at)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="shrink-0 border-t border-border bg-card px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {CONTACT_PATTERN.test(body) && (
          <p className="font-body text-[11px] text-ink bg-gold/15 border border-gold/40 rounded-lg px-3 py-1.5 mb-2 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0 text-gold-dark" aria-hidden />
            Pay through EBAN to stay covered: refunds, disputes and ratings only work there.
          </p>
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
            maxLength={2000}
            enterKeyHint="send"
            placeholder={`Message ${who}…`}
            className="flex-1 min-w-0 resize-none bg-paper border-2 border-border rounded-3xl px-4 py-2.5 font-body text-[16px] leading-6 text-ink placeholder:text-slate/70 focus:outline-none focus:border-gold"
          />
          <button
            type="submit"
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
            disabled={!body.trim()}
            aria-label="Send message"
            className="shrink-0 h-12 w-12 rounded-full bg-ink text-gold flex items-center justify-center shadow-md active:scale-95 transition-transform disabled:bg-secondary disabled:text-muted-foreground disabled:shadow-none"
          >
            <Send className="w-5 h-5" aria-hidden />
          </button>
        </form>
      </div>
    </div>
  );
};
