import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { card } from "@/components/MockupUI";
import { DEFAULT_POINTS, type EbanPoints } from "@/components/ParcelCheck";
import { mapsHref } from "@/lib/maps";
import { agentBtnGold, agentInput, agentLabel } from "./AgentShell";

type Key = "dropoff" | "departure" | "arrival" | "collection";
type Row = { place: string; address: string; maps_url: string; directions: string };
const TITLES: [Key, string, string][] = [
  ["dropoff", "Drop-off point, Accra", "Senders bring parcels here."],
  ["departure", "Traveler collection, Kotoka", "Travelers collect the sealed parcel here."],
  ["arrival", "Arrivals, SSR Mauritius", "Travelers hand the parcel to EBAN here."],
  ["collection", "Pick-up point, Mauritius", "Recipients collect here. Agents can change it for one parcel."],
];

/** Admins: the fixed EBAN places, each with an exact Google Maps pin and one line of directions. */
export const AdminPlaces = () => {
  const [rows, setRows] = useState<Record<Key, Row> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    (supabase as any).rpc("get_eban_points").then(({ data }: { data: EbanPoints | null }) => {
      const p = { ...DEFAULT_POINTS, ...(data ?? {}) } as Required<EbanPoints>;
      const row = (k: Key): Row => {
        const v = { ...(DEFAULT_POINTS as any)[k], ...((p as any)[k] ?? {}) };
        return { place: (k === "dropoff" ? v.name : v.place) ?? "", address: v.address ?? "", maps_url: v.maps_url ?? "", directions: v.directions ?? "" };
      };
      setRows({ dropoff: row("dropoff"), departure: row("departure"), arrival: row("arrival"), collection: row("collection") });
    });
  }, []);
  if (!rows) return null;
  const set = (k: Key, f: keyof Row, v: string) => setRows({ ...rows, [k]: { ...rows[k], [f]: v } });
  const save = async () => {
    setBusy(true);
    const body: Record<string, Record<string, string>> = {};
    for (const [k] of TITLES) {
      const r = rows[k];
      body[k] = k === "dropoff" ? { name: r.place, address: r.address, maps_url: r.maps_url, directions: r.directions } : { place: r.place, maps_url: r.maps_url, directions: r.directions };
    }
    const { error } = await (supabase as any).rpc("admin_set_points", { p_points: body });
    setBusy(false);
    if (error) return toast({ title: "Couldn't save the places", description: errMsg(error), variant: "destructive" });
    toast({ title: "Places saved", description: "Senders and travelers see them straight away." });
  };
  return (
    <section className={`${card} mt-8 p-5`} aria-labelledby="places-t">
      <h2 id="places-t" className="font-display text-2xl">EBAN places</h2>
      <p className="mt-1 font-body text-sm text-slate">For each place: drop a pin in Google Maps, tap Share, Copy link, and paste it here. "Open in Maps" then goes to that exact spot.</p>
      {TITLES.map(([k, title, hint]) => (
        <fieldset key={k} className="mt-5 space-y-3 border-t border-line pt-4">
          <legend className="font-body text-[16px] font-bold">{title}</legend>
          <p className="-mt-2 font-body text-[13px] text-slate">{hint}</p>
          <div>
            <label htmlFor={`pl-${k}-p`} className={agentLabel}>Name</label>
            <input id={`pl-${k}-p`} maxLength={200} value={rows[k].place} onChange={(e) => set(k, "place", e.target.value)} className={agentInput} />
          </div>
          {k === "dropoff" && (
            <div>
              <label htmlFor={`pl-${k}-a`} className={agentLabel}>Address</label>
              <input id={`pl-${k}-a`} maxLength={200} value={rows[k].address} onChange={(e) => set(k, "address", e.target.value)} className={agentInput} placeholder="Street, area" />
            </div>
          )}
          <div>
            <label htmlFor={`pl-${k}-m`} className={agentLabel}>Google Maps link</label>
            <input id={`pl-${k}-m`} type="url" inputMode="url" maxLength={500} value={rows[k].maps_url} onChange={(e) => set(k, "maps_url", e.target.value)} className={agentInput} placeholder="https://maps.app.goo.gl/…" />
            {rows[k].maps_url && <a href={mapsHref(rows[k].place, rows[k].maps_url)} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-11 items-center font-body text-[13px] font-bold underline">Test the link</a>}
          </div>
          <div>
            <label htmlFor={`pl-${k}-d`} className={agentLabel}>Directions (one line)</label>
            <input id={`pl-${k}-d`} maxLength={200} value={rows[k].directions} onChange={(e) => set(k, "directions", e.target.value)} className={agentInput} placeholder="e.g. Next to the Vodafone kiosk, look for the yellow EBAN sign" />
          </div>
        </fieldset>
      ))}
      <button type="button" disabled={busy} onClick={save} className={`${agentBtnGold} mt-6`}>{busy ? "Saving…" : "Save places"}</button>
    </section>
  );
};
