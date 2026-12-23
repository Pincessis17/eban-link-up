import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, Check, Loader2, Phone, Plus } from "lucide-react";
import { waHref } from "@/lib/maps";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { uploadEvidence, type EvidenceKind } from "@/lib/evidence";
import { card } from "@/components/MockupUI";
import { agentBtnGold, agentInput, agentLabel } from "./AgentShell";

/** One row of agent_jobs. */
export interface Job {
  request_id: string;
  check_status: string;
  request_status: string;
  item_type: string | null;
  item_description: string | null;
  weight_kg: number | null;
  sender_name: string | null;
  traveler_name: string | null;
  traveler_phone: string | null;
  departure_date: string | null;
  dropoff_slot: string | null;
  seal_number: string | null;
  code_locked?: boolean | null;
  dropoff_at?: string | null;
  dropoff_note?: string | null;
  sender_full?: string | null;
  traveler_full?: string | null;
  traveler_verified?: boolean | null;
  arrival_date?: string | null;
  airline?: string | null;
  flight_number?: string | null;
  dropoff_by?: string | null;
  dropoff_name?: string | null;
  pickup_by?: string | null;
  recipient_name?: string | null;
  collect_at?: string | null;
  collect_place?: string | null;
  pickup_at?: string | null;
  pickup_place?: string | null;
  arrival_at?: string | null;
  collect_maps_url?: string | null;
  pickup_maps_url?: string | null;
}

export async function loadJobs(): Promise<Job[]> {
  const { data, error } = await (supabase as any).rpc("agent_jobs");
  return error ? [] : ((data ?? []) as Job[]);
}

const fmt = (iso: string, tz: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-GB", { ...o, timeZone: tz }).replace(",", "");
/** "Mon 12 Jan" in Accra or Mauritius time. */
export const dayIn = (iso: string, tz: string) => fmt(iso, tz, { weekday: "short", day: "numeric", month: "short" });
/** "10:00". */
export const timeIn = (iso: string, tz: string) => fmt(iso, tz, { hour: "2-digit", minute: "2-digit", hour12: false });
export const ACCRA = "Africa/Accra";
export const MRU = "Indian/Mauritius";
const sameDay = (iso: string, tz: string) => dayIn(iso, tz) === dayIn(new Date().toISOString(), tz);
/** "Today 10:00" or "Mon 12 Jan, 10:00". */
export const whenIn = (iso: string, tz: string) => (sameDay(iso, tz) ? `Today ${timeIn(iso, tz)}` : `${dayIn(iso, tz)}, ${timeIn(iso, tz)}`);
/** "Fri 9 Jan" from a date column. */
export const dateDay = (d?: string | null) => (d ? new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "") : "");
/** "Kwame A." */
export const shortName = (full?: string | null, fallback = "Traveler") => {
  const w = (full ?? "").trim().split(/\s+/).filter(Boolean);
  return w.length ? (w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0]) : fallback;
};
export const initials = (full?: string | null) => (full ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("") || "?";
export const itemLine = (j: { item_type?: string | null; weight_kg?: number | null }) => `${j.item_type ?? "Parcel"} · ${j.weight_kg ?? "?"} kg`;
export const flightLine = (j: Job) => `ACC → MRU · ${shortName(j.traveler_full ?? j.traveler_name)} flies ${dateDay(j.departure_date)}`;

/** The parcel card at the top of each job (A3, A5, A7, A9). */
export const SummaryCard = ({ stage, item, sub }: { stage: string; item: string; sub?: string }) => (
  <div className={`${card} p-4`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="font-body text-[12px] font-extrabold uppercase tracking-[0.14em] text-slate">{stage}</p>
        <p className="mt-1 font-body text-[22px] font-extrabold leading-tight">{item}</p>
        {sub && <p className="mt-1 font-body text-[13px] text-slate">{sub}</p>}
      </div>
      <span className="shrink-0 rounded-full bg-[#E5F0E8] px-2.5 py-1 font-body text-[12px] font-bold text-forest">Paid</span>
    </div>
  </div>
);

export const PersonCard = ({ name, sub, right, phone, children }: { name: string; sub?: ReactNode; right?: ReactNode; phone?: string | null; children?: ReactNode }) => (
  <div className={`${card} p-4`}>
    <div className="flex items-center gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brass font-body text-[14px] font-extrabold" aria-hidden>{initials(name)}</span>
      <div className="min-w-0 flex-1">
        <p className="font-body text-[16px] font-bold">{name}</p>
        {sub && <div className="font-body text-[13px] text-slate">{sub}</div>}
      </div>
      {right}
      {phone && (
        <>
          <a href={waHref(phone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E5F0E8] font-body text-[11px] font-extrabold text-forest">WA</a>
          <a href={`tel:${phone}`} aria-label={`Call ${name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-paper-2 text-ink"><Phone className="h-4 w-4" aria-hidden /></a>
        </>
      )}
    </div>
    {children}
  </div>
);

/** A photo slot: tap to take the photo, it uploads straight away and shows a tick. */
export const PhotoTile = ({ requestId, kind, label, done, onDone, tall = false }: {
  requestId: string; kind: EvidenceKind; label: string; done: boolean; onDone: () => void; tall?: boolean;
}) => {
  const { user } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | null) => {
    if (!f || !user) return;
    setBusy(true);
    try {
      await uploadEvidence(user.id, requestId, kind, f);
      onDone();
    } catch (e) {
      toast({ title: "Couldn't save the photo", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-w-0 text-center">
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
      <button
        type="button"
        disabled={busy}
        onClick={() => { if (input.current) input.current.value = ""; input.current?.click(); }}
        aria-label={done ? `${label}: saved. Take it again` : `Take photo: ${label}`}
        className={`flex w-full items-center justify-center gap-2 rounded-xl ${tall ? "h-[110px]" : "aspect-square"} ${done ? "bg-[#E9D3A6] text-forest" : "border-2 border-dashed border-brass bg-white text-brass-deep"}`}
      >
        {busy ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> : done ? <Check className="h-6 w-6" aria-hidden /> : tall ? <Camera className="h-6 w-6" aria-hidden /> : <Plus className="h-7 w-7" aria-hidden />}
        {tall && <span className="font-body text-[15px] font-bold text-ink">{done ? label : `Take photo · ${label}`}</span>}
      </button>
      {!tall && <p className="mt-1.5 font-body text-[13px] font-semibold">{label}</p>}
    </div>
  );
};

/** Bottom sheet for booking a time (A2 drop-off, A4 traveler collection, A8 pick-up). */
export const TimeSheet = ({
  open, onClose, title, sub, tz, initial, place, placeEditable, placeholder, info, button, onSave, idp, withMaps = false,
}: {
  open: boolean; onClose: () => void; title: string; sub: string; tz: "accra" | "mru";
  initial?: { at?: string | null; place?: string | null; note?: string | null; maps?: string | null };
  place: string; placeEditable: boolean; placeholder: string; info: string; button: string;
  onSave: (whenIso: string, place: string, note: string, maps: string) => Promise<boolean>; idp: string; withMaps?: boolean;
}) => {
  const offset = tz === "mru" ? 4 : 0;
  const split = (iso?: string | null) => {
    if (!iso) return { date: "", time: tz === "mru" ? "14:00" : "10:00" };
    const d = new Date(new Date(iso).getTime() + offset * 3600e3).toISOString();
    return { date: d.slice(0, 10), time: d.slice(11, 16) };
  };
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [where, setWhere] = useState(place);
  const [note, setNote] = useState("");
  const [maps, setMaps] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    const p = split(initial?.at);
    setDate(p.date); setTime(p.time); setWhere(initial?.place || place); setNote(initial?.note ?? ""); setMaps(initial?.maps ?? "");
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  const today = new Date().toISOString().slice(0, 10);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || !time || where.trim().length < 3) return;
    setSaving(true);
    const ok = await onSave(`${date}T${time}:00${tz === "mru" ? "+04:00" : "Z"}`, where.trim(), note.trim(), maps.trim());
    setSaving(false);
    if (ok) onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink/50" onClick={onClose} />
      <form onSubmit={save} role="dialog" aria-modal="true" aria-labelledby={`${idp}-t`} className="relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-[28px] bg-paper px-5 pb-8 pt-3">
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line" aria-hidden />
        <h2 id={`${idp}-t`} className="font-display text-[30px] leading-tight">{title}</h2>
        <p className="mt-1 font-body text-[14px] text-slate">{sub}</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor={`${idp}-d`} className={agentLabel}>Date</label>
            <input id={`${idp}-d`} type="date" min={today} required value={date} onChange={(e) => setDate(e.target.value)} className={`${agentInput} px-3`} />
          </div>
          <div className="min-w-0">
            <label htmlFor={`${idp}-h`} className={agentLabel}>Time{tz === "mru" ? " (Mauritius)" : ""}</label>
            <input id={`${idp}-h`} type="time" step={900} required value={time} onChange={(e) => setTime(e.target.value)} className={`${agentInput} px-3`} />
          </div>
        </div>
        <div className="mt-4">
          <label htmlFor={`${idp}-p`} className={agentLabel}>Place</label>
          {placeEditable ? (
            <input id={`${idp}-p`} required maxLength={200} value={where} onChange={(e) => setWhere(e.target.value)} className={agentInput} />
          ) : (
            <p id={`${idp}-p`} className={`${agentInput} flex items-center font-semibold`}>{place}</p>
          )}
        </div>
        {withMaps && placeEditable && (
          <div className="mt-4">
            <label htmlFor={`${idp}-m`} className={agentLabel}>Google Maps link (optional)</label>
            <input id={`${idp}-m`} type="url" inputMode="url" maxLength={500} value={maps} onChange={(e) => setMaps(e.target.value)} className={agentInput} placeholder="Leave empty if it's the usual EBAN spot" />
            <p className="mt-1 font-body text-[12px] text-slate">In Google Maps: drop a pin, tap Share, Copy link. "Open in Maps" then goes to that exact spot.</p>
          </div>
        )}
        <div className="mt-4">
          <label htmlFor={`${idp}-n`} className={agentLabel}>Note (optional)</label>
          <input id={`${idp}-n`} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={agentInput} placeholder={placeholder} />
        </div>
        <p className="mt-4 rounded-xl bg-paper-2 p-3 font-body text-[14px] font-medium">{info}</p>
        <button type="submit" disabled={saving || !date || !time || where.trim().length < 3} className={`${agentBtnGold} mt-5`}>{saving ? "Saving…" : `${button} →`}</button>
        <button type="button" onClick={onClose} className="mt-2 min-h-11 w-full font-body text-[15px] font-semibold text-slate">Cancel</button>
      </form>
    </div>
  );
};

/** Calls an agent function and shows the error if it fails. */
export async function agentRpc(fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; data: unknown }> {
  const { data, error } = await (supabase as any).rpc(fn, args);
  if (error) {
    toast({ title: "Couldn't do that", description: errMsg(error), variant: "destructive" });
    return { ok: false, data: null };
  }
  return { ok: true, data };
}

/** The three booking sheets, wired to the database. */
export const DropoffSheet = ({ job, open, onClose, onSaved, place }: { job: Job; open: boolean; onClose: () => void; onSaved: () => void; place: string }) => (
  <TimeSheet
    open={open} onClose={onClose} idp={`do-${job.request_id}`} tz="accra"
    title="Set the drop-off time"
    sub={`${itemLine(job)} · ${job.dropoff_by === "other" && job.dropoff_name ? `${job.dropoff_name} drops it off for ${shortName(job.sender_full, "the sender")}` : `${shortName(job.sender_full, "The sender")} drops it off`}.${job.dropoff_slot ? ` Suits them: ${job.dropoff_slot}.` : ""}`}
    initial={{ at: job.dropoff_at, note: job.dropoff_note }}
    place={place} placeEditable={false} placeholder="e.g. Ring the gate bell"
    info="The sender gets a notification. If someone else is dropping off, they can send them the details."
    button="Book drop-off and tell the sender"
    onSave={async (at, _p, note) => {
      const r = await agentRpc("agent_set_dropoff", { p_request: job.request_id, p_when: at, p_note: note || null });
      if (r.ok) { toast({ title: job.dropoff_at ? "Drop-off moved. Sender told." : "Drop-off booked. Sender told." }); onSaved(); }
      return r.ok;
    }}
  />
);

export const CollectSheet = ({ job, open, onClose, onSaved, place }: { job: Job; open: boolean; onClose: () => void; onSaved: () => void; place: string }) => (
  <TimeSheet
    open={open} onClose={onClose} idp={`co-${job.request_id}`} tz="accra"
    title={`When does ${(job.traveler_full ?? job.traveler_name ?? "the traveler").split(" ")[0]} collect it?`}
    sub={`Sealed${job.seal_number ? ` · ${job.seal_number}` : ""} · ${shortName(job.traveler_full ?? job.traveler_name)} flies ${dateDay(job.departure_date)}${job.flight_number ? ` · ${job.flight_number}` : ""} from Kotoka.`}
    initial={{ at: job.collect_at, place: job.collect_place, maps: job.collect_maps_url }} withMaps
    place={place} placeEditable placeholder="e.g. Next to the Vodafone kiosk"
    info={`${(job.traveler_full ?? job.traveler_name ?? "The traveler").split(" ")[0]} gets a notification. Pick a time well before check-in closes.`}
    button="Book and tell the traveler"
    onSave={async (at, where, note, maps) => {
      const r = await agentRpc("agent_set_collect", { p_request: job.request_id, p_when: at, p_place: where, p_note: note || null, p_maps_url: maps || null });
      if (r.ok) { toast({ title: job.collect_at ? "Time moved. Traveler told." : "Booked. Traveler told." }); onSaved(); }
      return r.ok;
    }}
  />
);

export const PickupSheet = ({ job, open, onClose, onSaved, place }: { job: Job; open: boolean; onClose: () => void; onSaved: () => void; place: string }) => {
  const sender = shortName(job.sender_full, "the sender");
  const other = job.pickup_by === "other" && job.recipient_name;
  return (
    <TimeSheet
      open={open} onClose={onClose} idp={`pu-${job.request_id}`} tz="mru"
      title="Set the pick-up time"
      sub={`${itemLine(job)} · ${other ? `${job.recipient_name} collects it for ${sender}` : `${sender} collects it`}.`}
      initial={{ at: job.pickup_at, place: job.pickup_place, maps: job.pickup_maps_url }} withMaps
      place={place} placeEditable placeholder="e.g. Blue gate, first floor"
      info={other ? `${sender} and ${job.recipient_name!.split(" ")[0]} both get the time and place. Only ${sender} has the code to pass on.` : `${sender} gets the time and place, and brings the 4-digit code.`}
      button="Book pick-up and tell them"
      onSave={async (at, where, note, maps) => {
        const r = await agentRpc("agent_set_pickup", { p_request: job.request_id, p_when: at, p_place: where, p_note: note || null, p_maps_url: maps || null });
        if (r.ok) { toast({ title: job.pickup_at ? "Pick-up moved. They're told." : "Pick-up booked. They're told." }); onSaved(); }
        return r.ok;
      }}
    />
  );
};
