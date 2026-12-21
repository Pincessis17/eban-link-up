import { useState } from "react";
import { CalendarClock, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { dropoffWhen } from "@/components/ParcelCheck";
import { agentInput, agentBtnGold, agentBtnLine } from "./AgentShell";

// Accra runs on GMT all year, so a date and time typed here are UTC.
const parts = (iso?: string | null) => (iso ? { date: iso.slice(0, 10), time: new Date(iso).toISOString().slice(11, 16) } : { date: "", time: "10:00" });

/** The agent books the drop-off: date, time and an optional note. The sender is told each time it changes. */
export const DropoffSetter = ({
  requestId,
  dropoffAt,
  dropoffNote,
  slot,
  onSaved,
  idPrefix = "do",
}: {
  requestId: string;
  dropoffAt?: string | null;
  dropoffNote?: string | null;
  slot?: string | null;
  onSaved: () => void;
  idPrefix?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(parts(dropoffAt).date);
  const [time, setTime] = useState(parts(dropoffAt).time);
  const [note, setNote] = useState(dropoffNote ?? "");
  const [saving, setSaving] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  const start = () => {
    const p = parts(dropoffAt);
    setDate(p.date);
    setTime(p.time);
    setNote(dropoffNote ?? "");
    setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || !time) return;
    setSaving(true);
    const { error } = await (supabase as any).rpc("agent_set_dropoff", {
      p_request: requestId,
      p_when: `${date}T${time}:00Z`,
      p_note: note.trim() || null,
    });
    setSaving(false);
    if (error) {
      toast({ title: "Couldn't save the time", description: errMsg(error), variant: "destructive" });
      return;
    }
    toast({ title: dropoffAt ? "Drop-off moved. Sender told." : "Drop-off booked. Sender told." });
    setOpen(false);
    onSaved();
  };

  return (
    <div className="rounded-2xl bg-white shadow-[0_8px_24px_rgba(16,40,48,0.06)] border border-line p-4 font-body">
      <p className="text-[13px] text-slate">
        Suits them: <strong className="text-ink">{slot ?? "No time picked"}</strong>
      </p>
      {!open ? (
        dropoffAt ? (
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="min-w-0 flex items-center gap-2 text-[15px] font-bold text-brass-deep">
              <CalendarClock className="w-5 h-5 shrink-0" aria-hidden /> {dropoffWhen(dropoffAt)}
            </p>
            <button type="button" onClick={start} className="shrink-0 inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl border border-line text-sm font-bold">
              <Pencil className="w-4 h-4" aria-hidden /> Change
            </button>
          </div>
        ) : (
          <button type="button" onClick={start} className={`${agentBtnGold} mt-3 inline-flex items-center justify-center gap-2`}>
            <CalendarClock className="w-5 h-5" aria-hidden /> Set drop-off time
          </button>
        )
      ) : (
        <form onSubmit={save} className="mt-3 space-y-3">
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor={`${idPrefix}-date`} className="block text-[13px] font-bold tracking-[.08em] text-slate mb-1">DATE</label>
              <input id={`${idPrefix}-date`} type="date" min={today} required value={date} onChange={(e) => setDate(e.target.value)} className={`${agentInput} px-3 [color-scheme:dark]`} />
            </div>
            <div className="min-w-0">
              <label htmlFor={`${idPrefix}-time`} className="block text-[13px] font-bold tracking-[.08em] text-slate mb-1">TIME</label>
              <input id={`${idPrefix}-time`} type="time" step={900} required value={time} onChange={(e) => setTime(e.target.value)} className={`${agentInput} px-3 [color-scheme:dark]`} />
            </div>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-note`} className="block text-[13px] font-bold tracking-[.08em] text-slate mb-1">NOTE (OPTIONAL)</label>
            <input id={`${idPrefix}-note`} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={agentInput} placeholder="e.g. Ring the gate bell" />
          </div>
          <button type="submit" disabled={saving || !date || !time} className={agentBtnGold}>{saving ? "Saving…" : "Save"}</button>
          <button type="button" disabled={saving} onClick={() => setOpen(false)} className={agentBtnLine}>Cancel</button>
        </form>
      )}
    </div>
  );
};
