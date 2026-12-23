import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { MapPin, Clock, ShieldCheck, Scale, Tag, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { Photo } from "@/components/Photo";

/**
 * EBAN-checked parcels: EBAN checks and seals the parcel at drop-off, hands it to the traveler at the
 * airport and takes it back at arrivals. This file holds what the sender's and traveler's pages show.
 */

type Spot = { maps_url?: string | null; directions?: string | null };
export interface EbanPoints {
  dropoff?: { name?: string; address?: string; slots?: string[] } & Spot;
  departure?: { place?: string; note?: string } & Spot;
  arrival?: { place?: string; note?: string } & Spot;
  collection?: { place?: string; note?: string } & Spot;
}

export interface ParcelCheck {
  status: "awaiting_dropoff" | "checked" | "refused" | "with_traveler" | "at_arrivals" | "collected" | "seal_problem" | null;
  dropoff_code?: string | null;
  traveler_code?: string | null;
  dropoff_slot?: string | null;
  checked_at?: string | null;
  checked_by?: string | null;
  weight_kg?: number | null;
  contents_match?: boolean | null;
  seal_number?: string | null;
  refused_reason?: string | null;
  handed_at?: string | null;
  arrival_at?: string | null;
  arrival_weight_kg?: number | null;
  seal_intact?: boolean | null;
  collected_at?: string | null;
  /** Agents only: tries left on the recipient's collection code (0 = locked). */
  code_attempts_left?: number | null;
  dropoff_at?: string | null;
  dropoff_note?: string | null;
  pickup_at?: string | null;
  pickup_place?: string | null;
  pickup_note?: string | null;
  collect_at?: string | null;
  collect_place?: string | null;
  collect_note?: string | null;
  collect_maps_url?: string | null;
  pickup_maps_url?: string | null;
  here_stage?: string | null;
  here_at?: string | null;
  agent_here_stage?: string | null;
  agent_here_at?: string | null;
  points?: EbanPoints | null;
}

export const DEFAULT_POINTS: Required<EbanPoints> = {
  dropoff: { name: "EBAN point, Accra", address: "Address to confirm", slots: ["Weekdays 10:00-12:00", "Weekdays 16:00-18:00", "Saturday 10:00-13:00"] },
  departure: { place: "Kotoka Airport (ACC), Terminal 3, departures entrance", note: "2 and a half hours before your flight" },
  arrival: { place: "SSR Airport (MRU), arrivals hall", note: "Right after you land" },
  collection: { place: "SSR Airport arrivals hall, or the EBAN point in Mauritius", note: "EBAN messages you a time" },
};

export const pointsOf = (c: ParcelCheck | null) => ({
  dropoff: { ...DEFAULT_POINTS.dropoff, ...(c?.points?.dropoff ?? {}) },
  departure: { ...DEFAULT_POINTS.departure, ...(c?.points?.departure ?? {}) },
  arrival: { ...DEFAULT_POINTS.arrival, ...(c?.points?.arrival ?? {}) },
  collection: { ...DEFAULT_POINTS.collection, ...(c?.points?.collection ?? {}) },
});

export const NOT_ALLOWED = "No cash, gold, medicines without a prescription, batteries, or anything you can't open.";

export const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

/** "Tue 23 Dec · 10:00", in Accra time (where drop-offs happen). */
export const dropoffWhen = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Accra" }).replace(",", "");
  const t = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Accra" });
  return `${day} · ${t}`;
};

/** The parcel's check, as this person may see it. null while loading or before the parcel is paid. */
export function useParcelCheck(requestId: string | undefined, on: boolean, refreshKey?: unknown) {
  const [check, setCheck] = useState<ParcelCheck | null>(null);
  const reload = useCallback(async () => {
    if (!requestId || !on) return;
    const { data } = await (supabase as any).rpc("get_parcel_check", { p_request: requestId });
    setCheck((data as ParcelCheck) ?? null);
  }, [requestId, on]);
  useEffect(() => { reload(); }, [reload, refreshKey]);
  return { check, reload };
}

/** A big code on a dark tile, the way people will show it at a counter. */
export const CodeTile = ({ label, code, sub }: { label: string; code?: string | null; sub?: ReactNode }) => (
  <div className="rounded-3xl bg-ink text-[#FAF6EE] p-5">
    <p className="font-body text-[12px] font-bold tracking-[.12em] text-gold">{label}</p>
    <p className="font-display text-[52px] leading-none tracking-[.18em] mt-2 tabular-nums" aria-label={code ? code.split("").join(" ") : "Not ready yet"}>
      {code ?? "····"}
    </p>
    {sub && <p className="font-body text-sm text-[#B9B2A4] mt-2">{sub}</p>}
  </div>
);

const Row = ({ icon: Icon, label, children }: { icon: typeof MapPin; label: string; children: ReactNode }) => (
  <div className="flex gap-3 py-3 border-b border-border last:border-0">
    <Icon className="w-5 h-5 text-gold-dark shrink-0 mt-0.5" aria-hidden />
    <div className="min-w-0">
      <p className="font-body text-[12px] font-bold tracking-[.08em] text-muted-foreground">{label}</p>
      <div className="font-body text-[15px] text-ink break-words">{children}</div>
    </div>
  </div>
);

/** Green "EBAN checked it" stamp. */
export const CheckedBadge = ({ label = "EBAN CHECKED IT" }: { label?: string }) => (
  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1F7A4D] text-white px-3 py-1 font-body text-[12px] font-bold tracking-[.1em]">
    <ShieldCheck className="w-4 h-4" aria-hidden /> {label}
  </span>
);

/** Sender: bring the parcel, open, to the EBAN point. */
export const SenderDropoff = ({ requestId, check, onChange }: { requestId: string; check: ParcelCheck | null; onChange: () => void }) => {
  const pts = pointsOf(check);
  const [saving, setSaving] = useState<string | null>(null);
  const pick = async (slot: string) => {
    setSaving(slot);
    const { error } = await (supabase as any).rpc("choose_dropoff_slot", { p_request: requestId, p_slot: slot });
    setSaving(null);
    if (error) {
      toast({ title: "Couldn't save that time", description: errMsg(error), variant: "destructive" });
      return;
    }
    onChange();
  };
  if (check?.status === "refused") {
    return (
      <div className="rounded-2xl border-2 border-[#B3261E] bg-card p-5">
        <p className="font-display text-xl text-ink">EBAN couldn't take it</p>
        <p className="font-body text-[15px] text-ink mt-1">{check.refused_reason}</p>
        <p className="font-body text-sm text-muted-foreground mt-2">EBAN refunds your payment.</p>
      </div>
    );
  }
  const slots = (
    <div className="flex flex-wrap gap-2 mt-1.5">
      {(pts.dropoff.slots ?? []).map((slot) => {
        const on = check?.dropoff_slot === slot;
        return (
          <button
            key={slot}
            type="button"
            aria-pressed={on}
            disabled={!!saving || check?.status !== "awaiting_dropoff"}
            onClick={() => pick(slot)}
            className={`min-h-11 px-3.5 rounded-xl border font-body text-sm font-semibold ${on ? "bg-ink text-[#FAF6EE] border-ink" : "bg-card text-ink border-border hover:bg-secondary"} disabled:opacity-60`}
          >
            {saving === slot ? "Saving…" : slot}
          </button>
        );
      })}
    </div>
  );
  if (check?.dropoff_at) {
    return (
      <>
        <section aria-label="Your drop-off" className="rounded-3xl bg-ink text-[#FAF6EE] p-5">
          <p className="font-body text-[12px] font-bold tracking-[.12em] text-gold">DROP IT OFF</p>
          <p className="font-display text-[34px] leading-tight mt-2">{dropoffWhen(check.dropoff_at)}</p>
          <p className="font-body text-[15px] mt-2 flex items-start gap-2">
            <MapPin className="w-5 h-5 text-gold shrink-0 mt-0.5" aria-hidden />
            <span className="min-w-0 break-words"><strong>{pts.dropoff.name}</strong>{pts.dropoff.address ? <><br /><span className="text-[#B9B2A4]">{pts.dropoff.address}</span></> : null}</span>
          </p>
          {check.dropoff_note && <p className="font-body text-sm text-[#B9B2A4] mt-2">{check.dropoff_note}</p>}
          <div className="mt-4 pt-4 border-t border-white/10">
            <p className="font-body text-[12px] font-bold tracking-[.12em] text-gold">YOUR DROP-OFF CODE</p>
            <p className="font-display text-[52px] leading-none tracking-[.18em] mt-2 tabular-nums" aria-label={check.dropoff_code ? check.dropoff_code.split("").join(" ") : "Not ready yet"}>
              {check.dropoff_code ?? "····"}
            </p>
            <p className="font-body text-sm text-[#B9B2A4] mt-2">Show this at the EBAN point.</p>
          </div>
        </section>
        <p className="font-body text-sm text-muted-foreground">
          <strong className="text-ink">Leave it open.</strong> EBAN checks it, then seals it. {NOT_ALLOWED}
        </p>
        <p className="font-body text-sm text-muted-foreground">Can't make it? Message EBAN and we'll move it.</p>
      </>
    );
  }
  return (
    <>
      <Photo name="sealed-parcel-scale" className="aspect-[16/7]" />
      <CodeTile label="YOUR DROP-OFF CODE" code={check?.dropoff_code} sub="Show this at the EBAN point." />
      <div className="rounded-2xl border border-border bg-card px-5">
        <Row icon={MapPin} label="WHERE">
          <strong>{pts.dropoff.name}</strong>
          <br />
          {pts.dropoff.address}
        </Row>
        <Row icon={Clock} label="TIMES THAT SUIT YOU">
          <p className="text-[15px]">EBAN will set your drop-off time. Pick times that suit you:</p>
          {slots}
        </Row>
      </div>
      <p className="font-body text-sm text-muted-foreground">
        <strong className="text-ink">Leave it open.</strong> EBAN checks it, then seals it. {NOT_ALLOWED}
      </p>
    </>
  );
};

/** What EBAN found at the check: shown to the sender and the traveler. */
export const CheckedReport = ({ check, slipFor }: { check: ParcelCheck | null; slipFor?: string }) => {
  if (!check?.checked_at || check.status === "refused") return null;
  return (
    <div className="rounded-2xl border-2 border-[#1F7A4D] bg-card p-5">
      <CheckedBadge />
      <div className="grid grid-cols-2 gap-3 mt-4">
        <div className="rounded-xl bg-secondary p-3">
          <p className="font-body text-[12px] font-bold tracking-[.08em] text-muted-foreground flex items-center gap-1"><Scale className="w-3.5 h-3.5" aria-hidden /> WEIGHT</p>
          <p className="font-display text-2xl text-ink">{check.weight_kg} kg</p>
        </div>
        <div className="rounded-xl bg-secondary p-3 min-w-0">
          <p className="font-body text-[12px] font-bold tracking-[.08em] text-muted-foreground flex items-center gap-1"><Tag className="w-3.5 h-3.5" aria-hidden /> SEAL</p>
          <p className="font-display text-2xl text-ink truncate">{check.seal_number}</p>
        </div>
      </div>
      <p className="font-body text-sm text-muted-foreground mt-3">
        Contents match. Checked by {check.checked_by ?? "EBAN"}, {when(check.checked_at)}.
      </p>
      {slipFor && (
        <Link to={`/slip/${slipFor}`} className="mt-3 inline-flex items-center gap-2 min-h-11 font-body text-sm font-bold text-ink underline">
          <Printer className="w-4 h-4" aria-hidden /> Parcel slip
        </Link>
      )}
    </div>
  );
};

/** Traveler: collect the sealed parcel from EBAN at the departure airport. */
export const TravelerCollect = ({ check }: { check: ParcelCheck | null }) => {
  const pts = pointsOf(check);
  return (
    <>
      <Photo name="departures" className="aspect-[16/7]" />
      <CodeTile
        label="YOUR COLLECTION CODE"
        code={check?.traveler_code}
        sub={check?.status === "checked" ? "Show it to your EBAN agent. They hand you the sealed parcel." : "It works once EBAN has sealed the parcel."}
      />
      <div className="rounded-2xl border border-border bg-card px-5">
        <Row icon={MapPin} label="WHERE">{pts.departure.place}</Row>
        <Row icon={Clock} label="WHEN">{pts.departure.note}</Row>
        {check?.seal_number && <Row icon={Tag} label="SEAL NUMBER">Check it matches: <strong>{check.seal_number}</strong></Row>}
      </div>
    </>
  );
};

/** Traveler: hand it back to EBAN as soon as you land. */
export const ArrivalsHandIn = ({ check }: { check: ParcelCheck | null }) => {
  const pts = pointsOf(check);
  return (
    <>
    <Photo name="arrivals-mountains" className="aspect-[16/7]" />
    <div className="rounded-2xl border border-border bg-card px-5">
      <Row icon={MapPin} label="MEET EBAN AT">{pts.arrival.place}</Row>
      <Row icon={Clock} label="WHEN">{pts.arrival.note}</Row>
      {check?.seal_number && <Row icon={Tag} label="SEAL">Don't open it. EBAN checks seal {check.seal_number}.</Row>}
    </div>
    </>
  );
};

/** Sender: where the recipient collects it in Mauritius. */
export const CollectionInfo = ({ check }: { check: ParcelCheck | null }) => {
  const pts = pointsOf(check);
  return (
    <>
    <Photo name="port-louis" className="aspect-[16/7]" />
    <div className="rounded-2xl border border-border bg-card px-5">
      <Row icon={MapPin} label="YOUR RECIPIENT COLLECTS AT">{pts.collection.place}</Row>
      <Row icon={Clock} label="WHEN">{pts.collection.note}</Row>
    </div>
    </>
  );
};
