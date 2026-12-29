import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, Phone, Send, Headset, KeyRound, Copy, MapPin, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { errMsg } from "@/lib/marketplace";
import { SUPPORT_HOURS, SUPPORT_PHONE } from "@/lib/siteConfig";
import { useHandover } from "@/components/HandoverCard";
import type { ParcelCheck } from "@/components/ParcelCheck";
import { waHref } from "@/lib/maps";

type Msg = { id: string; author_id: string; from_eban: boolean; body: string; created_at: string };

/** Chat between one customer and the EBAN team about one parcel. */
export const EbanChatSheet = ({ requestId, open, onOpenChange }: { requestId: string; open: boolean; onOpenChange: (o: boolean) => void }) => {
  const { user } = useAuth();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const { data } = await (supabase as any).from("support_messages").select("id, author_id, from_eban, body, created_at")
      .eq("request_id", requestId).eq("user_id", user.id).order("created_at");
    setMsgs((data as Msg[]) ?? []);
  }, [requestId, user]);

  useEffect(() => {
    if (!open) return;
    load();
    const ch = supabase.channel(`support-${requestId}`)
      .on("postgres_changes" as any, { event: "INSERT", schema: "public", table: "support_messages", filter: `request_id=eq.${requestId}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [open, load, requestId]);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, open]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || !user) return;
    setSending(true);
    const { error } = await (supabase as any).from("support_messages").insert({ request_id: requestId, user_id: user.id, body });
    setSending(false);
    if (error) return toast({ title: "Couldn't send", description: errMsg(error), variant: "destructive" });
    setText("");
    load();
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto flex h-[85vh] max-w-lg flex-col rounded-t-3xl bg-paper px-0 pb-0">
        <div className="flex items-center gap-3 border-b border-line px-5 pb-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-brass"><Headset className="h-5 w-5" aria-hidden /></span>
          <div>
            <SheetTitle className="font-body text-[16px] font-bold text-ink">Your EBAN agent</SheetTitle>
            <SheetDescription className="font-body text-[13px] text-slate">Questions about this parcel. The traveler can't see this chat.</SheetDescription>
          </div>
        </div>
        <div className="flex-1 space-y-2 overflow-y-auto px-5 py-4" role="log" aria-live="polite" aria-label="Messages with EBAN">
          {msgs.length === 0 && <p className="py-10 text-center font-body text-[14px] text-slate">Ask EBAN anything about drop-off, pick-up or payment.</p>}
          {msgs.map((m) => (
            <div key={m.id} className={`max-w-[80%] rounded-2xl px-3.5 py-2 font-body text-[15px] ${m.from_eban ? "bg-white text-ink border border-line" : "ml-auto bg-ink text-paper"}`}>
              {m.from_eban && <span className="block text-[11px] font-bold tracking-[0.1em] text-brass-deep">EBAN</span>}
              {m.body}
              <span className={`block text-right text-[11px] ${m.from_eban ? "text-slate" : "text-paper/60"}`}>{new Date(m.created_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span>
            </div>
          ))}
          <div ref={end} />
        </div>
        <form onSubmit={send} className="flex gap-2 border-t border-line px-5 py-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
          <label htmlFor="eban-msg" className="sr-only">Message EBAN</label>
          <input id="eban-msg" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="Message EBAN"
            className="h-12 flex-1 rounded-xl border border-line bg-white px-4 font-body text-[15px] text-ink focus:outline-none focus:ring-2 focus:ring-brass/25" />
          <button type="submit" disabled={sending || !text.trim()} aria-label="Send" className="flex h-12 w-12 items-center justify-center rounded-xl bg-brass text-ink disabled:opacity-50"><Send className="h-5 w-5" /></button>
        </form>
      </SheetContent>
    </Sheet>
  );
};

/** "Your EBAN agent" row with chat and call. The only contact a sender has once a traveler accepts. */
let hoursCache: string | null | undefined;
function useSupportHours() {
  const [h, setH] = useState<string | null>(hoursCache ?? (SUPPORT_HOURS || null));
  useEffect(() => {
    if (hoursCache !== undefined) return;
    (supabase as any).rpc("get_support_hours").then(({ data }: { data: string | null }) => { hoursCache = data ?? null; if (data) setH(data); });
  }, []);
  return h;
}

export type EbanAgent = { base: string; name: string | null; phone: string; named: boolean };
const FALLBACK: EbanAgent = { base: "", name: null, phone: SUPPORT_PHONE, named: false };

/** The agent for this parcel right now: Accra until the traveler has it, Mauritius after. `stage` is the check status, so it updates when the parcel moves. */
export function useEbanAgent(requestId: string, stage?: string | null): EbanAgent {
  const [agent, setAgent] = useState<EbanAgent>(FALLBACK);
  useEffect(() => {
    let live = true;
    (supabase as any).rpc("eban_agent_for", { p_request: requestId }).then(({ data }: { data: { base: string; name: string | null; phone: string | null }[] | null }) => {
      const a = data?.[0];
      // No number saved for this end yet: keep the general EBAN line, without naming someone else.
      if (live) setAgent(a?.phone ? { base: a.base, name: a.name, phone: a.phone, named: !!a.name } : FALLBACK);
    });
    return () => { live = false; };
  }, [requestId, stage]);
  return agent;
}
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

export const EbanAgentBar = ({ requestId, stage, onChat }: { requestId: string; stage?: string | null; onChat: () => void }) => {
  const hours = useSupportHours();
  const agent = useEbanAgent(requestId, stage);
  const who = agent.named ? agent.name! : "EBAN";
  return (
  <div className="flex items-center gap-2.5 rounded-[14px] bg-ink px-3 py-2.5 text-paper">
    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-brass font-body text-[13px] font-extrabold text-ink" aria-hidden>{agent.named ? who.slice(0, 2).toUpperCase() : "EB"}</span>
    <div className="min-w-0 flex-1 leading-tight">
      <p className="truncate font-body text-[14px] font-bold">{agent.named ? who : "Your EBAN agent"}</p>
      <p className="font-body text-[12px] text-[#C9CED6]">{agent.named ? `Agent, ${agent.base}` : hours ? `Here to help, ${hours}` : "Here to help with this parcel"}</p>
      {agent.named && hours && <p className="whitespace-nowrap font-body text-[12px] text-[#C9CED6]">{hours}</p>}
    </div>
    <button type="button" onClick={onChat} aria-label="Chat with EBAN" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1A2230] text-brass"><MessageCircle className="h-[18px] w-[18px]" /></button>
    <a href={waHref(agent.phone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${who}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1A2230] font-body text-[11px] font-extrabold text-[#4ADE80]">WA</a>
    <a href={telHref(agent.phone)} aria-label={`Call ${who}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1A2230] text-brass"><Phone className="h-[18px] w-[18px]" /></a>
  </div>
  );
};

export type MeetStage = "dropoff" | "collect" | "arrivals" | "pickup";
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
const fresh = (iso?: string | null) => !!iso && Date.now() - new Date(iso).getTime() < 6 * 3600e3;

/** On a dark meeting card: "I'm here" tells the EBAN agents you've arrived; shows when the agent says they're there. */
export const MeetHere = ({ requestId, check, stage }: { requestId: string; check: ParcelCheck | null; stage: MeetStage }) => {
  const [toldAt, setToldAt] = useState<string | null>(check?.here_stage === stage && fresh(check?.here_at) ? check!.here_at! : null);
  const [busy, setBusy] = useState(false);
  const agentHere = check?.agent_here_stage === stage && fresh(check?.agent_here_at) ? check!.agent_here_at! : null;
  const tell = async () => {
    setBusy(true);
    const { error } = await (supabase as any).rpc("im_here", { p_request: requestId });
    setBusy(false);
    if (error) return toast({ title: "Couldn't tell EBAN", description: errMsg(error), variant: "destructive" });
    setToldAt(new Date().toISOString());
    toast({ title: "EBAN knows you're here", description: "Your agent is coming to meet you." });
  };
  return (
    <div className="mt-4 border-t border-white/10 pt-4">
      {agentHere && (
        <p className="mb-3 flex items-center gap-2 rounded-xl bg-forest px-3 py-2.5 font-body text-[14px] font-bold text-paper">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden /> Your EBAN agent is at the spot · {hhmm(agentHere)}
        </p>
      )}
      {toldAt ? (
        <p className="flex items-center gap-2 font-body text-[14px] text-paper/80" role="status">
          <Clock className="h-4 w-4 shrink-0 text-brass" aria-hidden /> You told EBAN you're here at {hhmm(toldAt)}. Your agent is coming.
          <button type="button" onClick={tell} disabled={busy} className="ml-auto min-h-11 shrink-0 font-bold text-brass underline">Again</button>
        </p>
      ) : (
        <button type="button" onClick={tell} disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-brass font-body text-[15px] font-bold text-brass disabled:opacity-60">
          <MapPin className="h-4 w-4" aria-hidden /> {busy ? "Telling EBAN…" : "I'm here"}
        </button>
      )}
    </div>
  );
};

type People = { dropoff_by: "me" | "other"; dropoff_name: string | null; dropoff_phone: string | null; pickup_by: "me" | "other"; recipient_name: string | null; recipient_phone: string | null };

export function useHandoverPeople(requestId: string | undefined) {
  const [p, setP] = useState<People | null>(null);
  useEffect(() => {
    if (!requestId) return;
    (supabase as any).rpc("get_handover_people", { p_request_id: requestId }).then(({ data }: { data: People[] | null }) => setP(data?.[0] ?? null));
  }, [requestId]);
  return p;
}

const waLink = (phone: string | null, text: string) => `https://wa.me/${(phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
const whenText = (iso?: string | null, tz?: string) =>
  iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz }) : null;

/** Drop-off in Accra: who brings it, and a WhatsApp message for them when it's someone else. */
export const DropoffPerson = ({ requestId, check, place }: { requestId: string; check: ParcelCheck | null; place: string }) => {
  const p = useHandoverPeople(requestId);
  if (!p) return null;
  if (p.dropoff_by === "me") {
    return <p className="rounded-2xl border border-line bg-white p-4 font-body text-[15px] text-ink"><b>Dropping it off:</b> You · bring your ID</p>;
  }
  const when = whenText(check?.dropoff_at, "Africa/Accra");
  const msg = `Hi ${p.dropoff_name}, please drop my parcel at EBAN: ${place}${when ? `, ${when}` : ""}.${check?.dropoff_code ? ` Drop-off code: ${check.dropoff_code}.` : ""} Bring your ID and leave the parcel open so EBAN can check it.`;
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="font-body text-[15px] text-ink"><b>{p.dropoff_name} is dropping it off</b></p>
      <p className="font-body text-[13px] text-slate">{p.dropoff_phone}. Send them the place{check?.dropoff_code ? ", time and code" : " and time"}.</p>
      <a href={waLink(p.dropoff_phone, msg)} target="_blank" rel="noreferrer" className="mt-3 flex h-12 items-center justify-center rounded-xl bg-forest font-body text-[15px] font-bold text-paper">Send to {p.dropoff_name?.split(" ")[0]} on WhatsApp</a>
    </div>
  );
};

/** Pick-up in Mauritius: time and place set by the agent, who collects, and the code. */
export const PickupCard = ({ requestId, check, status }: { requestId: string; check: ParcelCheck | null; status: string }) => {
  const p = useHandoverPeople(requestId);
  const { h } = useHandover(requestId);
  const when = whenText(check?.pickup_at, "Indian/Mauritius");
  const place: string | null = check?.pickup_place ?? null;
  const note: string | null = check?.pickup_note ?? null;
  const code = h?.delivery_code ?? null;
  const done = status === "completed" || !!h?.code_confirmed;
  const other = p?.pickup_by === "other";
  const first = p?.recipient_name?.split(" ")[0] ?? "them";
  const msg = `Hi ${first}, my parcel is ready at EBAN in Mauritius.${place ? ` Collect it at ${place}` : ""}${when ? `, ${when}` : ""}.${code ? ` Your collection code: ${code}.` : ""} Bring your ID. Only give the code to the EBAN agent once the parcel is in your hands.`;

  return (
    <div className="space-y-3">
      <section className="rounded-3xl bg-ink p-5 text-paper" aria-label="Pick-up">
        <p className="font-body text-[12px] font-bold tracking-[0.12em] text-brass">PICK UP FROM EBAN</p>
        {place ? (
          <>
            <p className="mt-2 font-display text-[28px] leading-tight">{when}</p>
            <p className="mt-2 flex items-start gap-2 font-body text-[15px]"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-brass" aria-hidden />{place}</p>
            {note && <p className="mt-1 font-body text-[14px] text-paper/70">{note}</p>}
          </>
        ) : (
          <p className="mt-2 flex items-start gap-2 font-body text-[15px] text-paper/85"><Clock className="mt-0.5 h-5 w-5 shrink-0 text-brass" aria-hidden />Your EBAN agent in Mauritius sets the time and place when it lands. We'll notify you.</p>
        )}
        {code && !done && (
          <div className="mt-4 border-t border-white/10 pt-4">
            <p className="font-body text-[12px] font-bold tracking-[0.12em] text-brass">COLLECTION CODE</p>
            <p className="mt-1 font-display text-[48px] leading-none tracking-[0.18em] tabular-nums" aria-label={code.split("").join(" ")}>{code}</p>
            <p className="mt-1 font-body text-[13px] text-paper/70">Given to the EBAN agent only once the parcel is in hand.</p>
          </div>
        )}
      </section>
      {p && !done && (other ? (
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="font-body text-[15px] text-ink"><b>{p.recipient_name} is collecting it</b></p>
          <p className="font-body text-[13px] text-slate">{p.recipient_phone}. Send them the details{code ? " and the code" : ""}. They bring their ID.</p>
          <a href={waLink(p.recipient_phone, msg)} target="_blank" rel="noreferrer" className="mt-3 flex h-12 items-center justify-center rounded-xl bg-forest font-body text-[15px] font-bold text-paper">Send to {first} on WhatsApp</a>
          {code && (
            <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(code); toast({ title: "Code copied" }); } catch { /* ignore */ } }}
              className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 font-body text-[14px] font-bold text-ink"><Copy className="h-4 w-4" aria-hidden /> Copy code</button>
          )}
        </div>
      ) : (
        <p className="flex items-center gap-2 rounded-2xl border border-line bg-white p-4 font-body text-[15px] text-ink"><KeyRound className="h-4 w-4 text-brass-deep" aria-hidden /><span><b>You're collecting it.</b> Bring your ID and the code.</span></p>
      ))}
    </div>
  );
};
