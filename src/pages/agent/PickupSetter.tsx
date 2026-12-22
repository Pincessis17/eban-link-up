import { useState } from "react";
import { CalendarClock, MapPin, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { agentInput, agentBtnGold, agentBtnLine } from "./AgentShell";

// Mauritius is UTC+4 all year.
const parts = (iso?: string | null) => {
  if (!iso) return { date: "", time: "14:00" };
  const d = new Date(new Date(iso).getTime() + 4 * 3600 * 1000).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
};
const show = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Indian/Mauritius" });

/** The Mauritius agent sets when and where the parcel is collected. The sender is told each time. */
export const PickupSetter = ({ requestId, pickupAt, pickupPlace, pickupNote, onSaved }: {
  requestId: string; pickupAt?: string | null; pickupPlace?: string | null; pickupNote?: string | null; onSaved: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("14:00");
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  const start = () => {
    const p = parts(pickupAt);
    setDate(p.date); setTime(p.time); setPlace(pickupPlace ?? ""); setNote(pickupNote ?? "");
    setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const { error } = await (supabase as any).rpc("agent_set_pickup", {
      p_request: requestId, p_when: `${date}T${time}:00+04:00`, p_place: place.trim(), p_note: note.trim() || null,
    });
    setSaving(false);
    if (error) return toast({ title: "Couldn't save the pick-up", description: errMsg(error), variant: "destructive" });
    toast({ title: pickupAt ? "Pick-up moved. Sender told." : "Pick-up booked. Sender told." });
    setOpen(false);
    onSaved();
  };

  return (
    <div className="rounded-2xl bg-white/5 border border-white/10 p-4 font-body">
      <p className="text-[13px] font-bold tracking-[.08em] text-[#B9B2A4]">PICK-UP IN MAURITIUS</p>
      {!open ? (
        pickupAt ? (
          <div className="mt-2 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[15px] font-bold text-gold"><CalendarClock className="w-5 h-5 shrink-0" aria-hidden /> {show(pickupAt)}</p>
              <p className="mt-1 flex items-start gap-2 text-[14px]"><MapPin className="w-4 h-4 shrink-0 mt-0.5" aria-hidden /> {pickupPlace}</p>
            </div>
            <button type="button" onClick={start} className="shrink-0 inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl border border-white/20 text-sm font-bold"><Pencil className="w-4 h-4" aria-hidden /> Change</button>
          </div>
        ) : (
          <button type="button" onClick={start} className={`${agentBtnGold} mt-3 inline-flex items-center justify-center gap-2`}><CalendarClock className="w-5 h-5" aria-hidden /> Set pick-up time and place</button>
        )
      ) : (
        <form onSubmit={save} className="mt-3 space-y-3">
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor="pu-date" className="block text-[13px] font-bold tracking-[.08em] text-[#B9B2A4] mb-1">DATE</label>
              <input id="pu-date" type="date" min={today} required value={date} onChange={(e) => setDate(e.target.value)} className={`${agentInput} px-3 [color-scheme:dark]`} />
            </div>
            <div className="min-w-0">
              <label htmlFor="pu-time" className="block text-[13px] font-bold tracking-[.08em] text-[#B9B2A4] mb-1">TIME (MAURITIUS)</label>
              <input id="pu-time" type="time" step={900} required value={time} onChange={(e) => setTime(e.target.value)} className={`${agentInput} px-3 [color-scheme:dark]`} />
            </div>
          </div>
          <div>
            <label htmlFor="pu-place" className="block text-[13px] font-bold tracking-[.08em] text-[#B9B2A4] mb-1">WHERE</label>
            <input id="pu-place" required maxLength={200} value={place} onChange={(e) => setPlace(e.target.value)} className={agentInput} placeholder="e.g. SSR Airport arrivals hall, by the café" />
          </div>
          <div>
            <label htmlFor="pu-note" className="block text-[13px] font-bold tracking-[.08em] text-[#B9B2A4] mb-1">NOTE (OPTIONAL)</label>
            <input id="pu-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={agentInput} placeholder="e.g. Call when you arrive" />
          </div>
          <button type="submit" disabled={saving || !date || !time || place.trim().length < 3} className={agentBtnGold}>{saving ? "Saving…" : "Save and tell the sender"}</button>
          <button type="button" disabled={saving} onClick={() => setOpen(false)} className={agentBtnLine}>Cancel</button>
        </form>
      )}
    </div>
  );
};
