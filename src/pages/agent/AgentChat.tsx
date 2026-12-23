import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { agentInput } from "./AgentShell";

type Msg = { id: string; user_id: string; from_eban: boolean; body: string; created_at: string };

/** EBAN's side of the chat with the sender (and the traveler) about one parcel. */
export const AgentChat = ({ requestId, senderId, travelerUserId }: { requestId: string; senderId: string; travelerUserId?: string | null }) => {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [who, setWho] = useState(senderId);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    const { data } = await (supabase as any).from("support_messages").select("id, user_id, from_eban, body, created_at").eq("request_id", requestId).order("created_at");
    setMsgs((data as Msg[]) ?? []);
  }, [requestId]);
  useEffect(() => {
    load();
    const ch = supabase.channel(`agent-support-${requestId}`)
      .on("postgres_changes" as any, { event: "INSERT", schema: "public", table: "support_messages", filter: `request_id=eq.${requestId}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load, requestId]);

  const thread = msgs.filter((m) => m.user_id === who);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    const { error } = await (supabase as any).from("support_messages").insert({ request_id: requestId, user_id: who, body: text.trim() });
    setSending(false);
    if (error) return toast({ title: "Couldn't send", description: errMsg(error), variant: "destructive" });
    setText("");
    load();
  };

  return (
    <section className="rounded-2xl bg-white border border-line shadow-[0_12px_28px_-18px_rgba(12,17,25,.35)] p-4 font-body" aria-label="Messages">
      <p className="text-[13px] font-bold tracking-[.08em] text-slate">MESSAGES</p>
      {travelerUserId && (
        <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-paper-2 p-1">
          {([[senderId, "Sender"], [travelerUserId, "Traveler"]] as const).map(([id, l]) => (
            <button key={l} type="button" aria-pressed={who === id} onClick={() => setWho(id)} className={`min-h-11 rounded-lg text-sm font-bold ${who === id ? "bg-brass text-ink" : ""}`}>
              {l} ({msgs.filter((m) => m.user_id === id).length})
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 max-h-72 space-y-2 overflow-y-auto" role="log" aria-live="polite">
        {thread.length === 0 && <p className="text-sm text-slate">No messages yet.</p>}
        {thread.map((m) => (
          <div key={m.id} className={`max-w-[85%] rounded-2xl px-3 py-2 text-[15px] ${m.from_eban ? "ml-auto bg-brass text-ink" : "bg-paper-2"}`}>
            {m.body}
            <span className="block text-right text-[11px] opacity-60">{new Date(m.created_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
          </div>
        ))}
      </div>
      <form onSubmit={send} className="mt-3 flex gap-2">
        <label htmlFor="ag-msg" className="sr-only">Reply</label>
        <input id="ag-msg" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} className={agentInput} placeholder="Reply as EBAN" />
        <button type="submit" disabled={sending || !text.trim()} aria-label="Send" className="shrink-0 w-14 min-h-[52px] rounded-2xl bg-brass text-ink flex items-center justify-center disabled:opacity-50"><Send className="w-5 h-5" /></button>
      </form>
    </section>
  );
};
