// Where a sender and a traveler meet (parcels without an agent). Agreed in the chat; the database checks every rule.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useLiveRefresh } from "@/lib/liveRefresh";

export type Leg = "dropoff" | "pickup";
export type Meeting = {
  id: string; leg: Leg; place: string; meet_at: string; proposed_by: string;
  status: "open" | "agreed" | "declined" | "replaced"; is_change: boolean; created_at: string; answered_at: string | null;
};
export const LEGS: Record<Leg, { word: string; city: string; tz: string }> = {
  dropoff: { word: "drop-off", city: "Accra", tz: "Africa/Accra" },
  pickup: { word: "pick-up", city: "Mauritius", tz: "Indian/Mauritius" },
};
/** Always in the time of the place itself, wherever the person reading it is. */
export const meetDay = (m: Meeting) => new Date(m.meet_at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: LEGS[m.leg].tz }).replace(",", "");
export const meetWhen = (m: Meeting) => `${meetDay(m)}, ${new Date(m.meet_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: LEGS[m.leg].tz }).toLowerCase()}`;
/** Day and time as the form's boxes want them. */
export const meetParts = (m: Meeting) => {
  const d = new Date(m.meet_at);
  return { date: d.toLocaleDateString("en-CA", { timeZone: LEGS[m.leg].tz }), time: d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: LEGS[m.leg].tz }) };
};

/** It's the agreed day there, or later. */
export const dayReached = (m: Meeting | null) => !!m && new Date().toLocaleDateString("en-CA", { timeZone: LEGS[m.leg].tz }) >= meetParts(m).date;

export function useMeetings(requestId: string | undefined, enabled: boolean) {
  const [rows, setRows] = useState<Meeting[]>([]);
  const [callsOpen, setCallsOpen] = useState(false);
  const reload = useCallback(async () => {
    if (!requestId || !enabled) return;
    const [{ data, error }, { data: open }] = await Promise.all([
      (supabase as any).from("request_meetings").select("id, leg, place, meet_at, proposed_by, status, is_change, created_at, answered_at").eq("request_id", requestId).order("created_at", { ascending: true }),
      (supabase as any).rpc("calls_open", { p_request_id: requestId }),
    ]);
    if (!error && Array.isArray(data)) setRows(data as Meeting[]);
    setCallsOpen(open === true);
  }, [requestId, enabled]);
  useEffect(() => { reload(); }, [reload]);
  useLiveRefresh(reload);
  const find = (leg: Leg, status: Meeting["status"]) => rows.find((m) => m.leg === leg && m.status === status) ?? null;
  const days = (["dropoff", "pickup"] as const).map((l) => find(l, "agreed")).filter(Boolean).map((m) => meetDay(m!));
  const callHint = callsOpen ? "Calls are open today." : days.length ? `Calls open on ${[...new Set(days)].join(" and ")} only.` : "Calls open on the day you agree to meet.";
  return { rows, callsOpen, reload, find, callHint, bothAgreed: !!find("dropoff", "agreed") && !!find("pickup", "agreed") };
}
export type Meetings = ReturnType<typeof useMeetings>;
