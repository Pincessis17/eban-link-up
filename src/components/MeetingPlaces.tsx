// The meeting places in the chat: the black bar on top, the form, and the cards people agree to.
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { SUPPORT_WHATSAPP_URL } from "@/lib/siteConfig";
import { LEGS, meetParts, meetWhen, type Leg, type Meeting, type Meetings } from "@/lib/meetings";

const box = "mt-1 h-12 w-full min-w-0 rounded-xl border border-line bg-white px-3 font-body text-[16px] text-ink focus:border-brass focus:outline-none focus:ring-2 focus:ring-brass/25";
export const canEnter = (leg: Leg, status: string) => (leg === "dropoff" ? ["paid", "dropped_off"] : ["paid", "dropped_off", "handed_to_traveller", "in_transit"]).includes(status);

/** Both places at a glance, always on top of the chat. */
export const MeetingBar = ({ m, status, onEdit }: { m: Meetings; status: string; onEdit?: (leg: Leg) => void }) => (
  <div className="shrink-0 bg-ink px-4 pb-2 pt-1 font-body text-paper">
    {(["dropoff", "pickup"] as const).map((leg, i) => {
      const agreed = m.find(leg, "agreed");
      const open = m.find(leg, "open");
      const show = agreed ?? open;
      const editable = !!onEdit && canEnter(leg, status);
      return (
        <div key={leg} className={`flex min-h-[46px] items-center gap-3 py-1 ${i ? "border-t border-white/15" : ""}`}>
          <span className="w-[74px] shrink-0 text-[14px] font-bold text-brass">{LEGS[leg].city}</span>
          <span className="min-w-0 flex-1 text-[15px] leading-tight [overflow-wrap:anywhere]">
            {show ? <>{show.place}<span className="block text-[14px] text-paper/75">{meetWhen(show)}</span></> : <span className="text-paper/75">Not entered yet</span>}
          </span>
          {show && (
            <span className="shrink-0 text-right text-[14px] leading-tight">
              <span className={agreed ? "font-bold text-[#8FD3AE]" : "text-paper/75"}>{agreed ? "Agreed" : "Not agreed"}</span>
              {agreed && open ? <span className="block text-paper/75">New one sent</span>
                : agreed && editable && <button type="button" onClick={() => onEdit!(leg)} aria-label={`Change the ${LEGS[leg].word} in ${LEGS[leg].city}`} className="-my-1.5 -mr-2 block min-h-11 px-2 font-bold text-brass underline underline-offset-4">Change</button>}
            </span>
          )}
        </div>
      );
    })}
    <p className={`border-t border-white/15 pt-1.5 text-[13px] ${m.callsOpen ? "font-bold text-[#8FD3AE]" : "text-paper/75"}`}>{m.callHint}</p>
  </div>
);

export const MeetingForm = ({ requestId, leg, m, otherName, tripDate, onDone, onCancel }: { requestId: string; leg: Leg; m: Meetings; otherName: string; tripDate?: string | null; onDone: () => void; onCancel: () => void }) => {
  const agreed = m.find(leg, "agreed");
  const was = agreed ?? m.find(leg, "open");
  const [place, setPlace] = useState(was?.place ?? (leg === "pickup" ? "SSR Airport, arrivals hall" : ""));
  const [date, setDate] = useState(was ? meetParts(was).date : leg === "pickup" ? tripDate?.slice(0, 10) ?? "" : "");
  const [time, setTime] = useState(was ? meetParts(was).time : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { word, city } = LEGS[leg];
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (place.trim().length < 3 || !date || !time) return setError("Enter the location, the day and the time.");
    setBusy(true);
    const { error: er } = await (supabase as any).rpc("propose_meeting", { p_request: requestId, p_leg: leg, p_place: place.trim(), p_date: date, p_time: time });
    setBusy(false);
    if (er) return setError(errMsg(er, "Couldn't send that. Try again."));
    await m.reload();
    onDone();
  };
  return (
    <form onSubmit={send} className="space-y-2.5 font-body">
      <label className="block text-[15px] font-bold text-ink">{word[0].toUpperCase() + word.slice(1)} location in {city}
        <input className={`${box} font-normal`} value={place} maxLength={120} autoComplete="off" autoFocus placeholder="A public place, e.g. Accra Mall" onChange={(e) => { setPlace(e.target.value); setError(null); }} />
      </label>
      <div className="grid grid-cols-[1.25fr_1fr] gap-2">
        <label className="block min-w-0 text-[15px] font-bold text-ink">Day<input type="date" className={`${box} appearance-none font-normal`} value={date} onChange={(e) => { setDate(e.target.value); setError(null); }} /></label>
        <label className="block min-w-0 text-[15px] font-bold text-ink">Time in {city}<input type="time" className={`${box} appearance-none font-normal`} value={time} onChange={(e) => { setTime(e.target.value); setError(null); }} /></label>
      </div>
      {error ? (
        <p role="alert" className="text-[14px] font-bold text-[#A33327]">{error}{error.includes("Contact EBAN") && <> <a href={SUPPORT_WHATSAPP_URL} target="_blank" rel="noreferrer" className="underline">WhatsApp EBAN</a></>}</p>
      ) : (
        <p className="rounded-xl bg-[#F5E3B5] px-3 py-2 text-[14px] text-ink">{agreed ? `The old place stays until ${otherName} agrees. ` : ""}Check the day: you can only call each other on this day.</p>
      )}
      <div className="grid grid-cols-[1fr_1.4fr] gap-2">
        <button type="button" onClick={onCancel} className="min-h-12 rounded-xl bg-paper-2 text-[15px] font-bold text-ink">Cancel</button>
        <button type="submit" disabled={busy} className="min-h-12 rounded-xl bg-ink text-[15px] font-bold text-paper disabled:opacity-60">{busy ? "Sending…" : "Send location"}</button>
      </div>
    </form>
  );
};

/** One location in the conversation. */
export const MeetingCard = ({ x, mine, otherName, m, onEdit }: { x: Meeting; mine: boolean; otherName: string; m: Meetings; onEdit?: (leg: Leg) => void }) => {
  const [busy, setBusy] = useState(false);
  const { word, city } = LEGS[x.leg];
  const answer = async (agree: boolean) => {
    setBusy(true);
    const { error } = await (supabase as any).rpc("answer_meeting", { p_id: x.id, p_agree: agree });
    await m.reload();
    setBusy(false);
    if (error) toast({ title: "Couldn't do that", description: errMsg(error), variant: "destructive" });
  };
  const old = x.status === "replaced" || x.status === "declined";
  return (
    <div className={`w-[86%] rounded-2xl border-2 bg-card p-3.5 font-body ${mine ? "self-end" : "self-start"} ${x.status === "agreed" ? "border-forest" : old ? "border-border" : "border-gold"}`}>
      <p className="text-[13px] font-bold text-brass-deep">{x.is_change ? `New ${word}` : word[0].toUpperCase() + word.slice(1)} in {city}</p>
      <p className={`text-[17px] font-bold leading-tight [overflow-wrap:anywhere] ${old ? "text-slate" : "text-ink"}`}>{x.place}</p>
      <p className="text-[15px] text-slate">{meetWhen(x)}</p>
      {x.status === "open" && !mine ? (
        <div className="mt-2.5 grid grid-cols-[1fr_1.3fr] gap-2">
          <button type="button" disabled={busy} onClick={() => answer(true)} className="min-h-12 rounded-xl bg-gold text-[15px] font-bold text-ink disabled:opacity-60">Agree</button>
          {x.is_change ? <button type="button" disabled={busy} onClick={() => answer(false)} className="min-h-12 rounded-xl bg-paper-2 text-[15px] font-bold text-ink disabled:opacity-60">Keep the old one</button>
            : <button type="button" disabled={busy || !onEdit} onClick={() => onEdit?.(x.leg)} className="min-h-12 rounded-xl bg-paper-2 text-[15px] font-bold text-ink disabled:opacity-60">Enter another</button>}
        </div>
      ) : (
        <p className={`mt-1.5 text-[14px] font-bold ${x.status === "agreed" ? "text-forest" : "text-slate"}`}>
          {x.status === "agreed" ? "Agreed by both" : x.status === "declined" ? "Not changed" : x.status === "replaced" ? "Replaced" : `Waiting for ${otherName} to agree`}
        </p>
      )}
    </div>
  );
};

/** On a journey step: where and when, for one end. */
export const MeetingSummary = ({ m, leg }: { m: Meetings; leg: Leg }) => {
  const a = m.find(leg, "agreed");
  return (
    <div className="rounded-2xl bg-ink p-4 font-body text-paper">
      <p className="text-[14px] font-bold text-brass">{leg === "dropoff" ? "Drop-off" : "Pick-up"} in {LEGS[leg].city}</p>
      {a ? <><p className="font-display text-[22px] leading-tight">{a.place}</p><p className="text-[15px] text-paper/80">{meetWhen(a)}</p></> : <p className="text-[15px] text-paper/80">Not agreed yet. Enter it in the chat.</p>}
    </div>
  );
};
