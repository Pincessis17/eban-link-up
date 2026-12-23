import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Check, Printer, CalendarClock, X, MapPin } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { loadEvidence } from "@/lib/evidence";
import { EvidenceGallery } from "@/components/EvidenceGallery";
import { type ParcelCheck, pointsOf } from "@/components/ParcelCheck";
import { CodeBoxes } from "@/components/AuthParts";
import { card } from "@/components/MockupUI";
import { useAuth } from "@/hooks/useAuth";
import { useHandoverPeople } from "@/components/EbanContact";
import { ItemPhotosStrip } from "@/components/ItemPhotos";
import { AgentShell, agentInput, agentBtnGold, agentBtnLine, agentLabel } from "./AgentShell";
import { CodeLockPanel } from "./CodeLockPanel";
import { AgentChat } from "./AgentChat";
import {
  type Job, loadJobs, itemLine, flightLine, shortName, whenIn, dateDay, ACCRA, MRU,
  SummaryCard, PersonCard, PhotoTile, agentRpc, DropoffSheet, CollectSheet, PickupSheet,
} from "./AgentUI";

interface Req {
  id: string;
  item_type: string | null;
  item_description: string | null;
  weight_kg: number;
  status: string;
  sender_id: string;
  matched_traveller_id: string | null;
}

const H1 = ({ children }: { children: ReactNode }) => <h1 className="mt-6 font-display text-[34px] leading-tight break-words">{children}</h1>;
const Note = ({ children }: { children: ReactNode }) => <p className="mt-2 text-center font-body text-[14px] text-slate">{children}</p>;
const first = (n?: string | null, fb = "them") => (n ?? "").trim().split(/\s+/)[0] || fb;

/** Booked time row with a Change button, or a gold button to book it. */
const TimeRow = ({ label, at, tz, place, onOpen, cta, quiet = false }: { label: string; at?: string | null; tz: string; place?: string | null; onOpen: () => void; cta: string; quiet?: boolean }) =>
  at ? (
    <div className={`${card} mt-4 flex items-center gap-3 p-4`}>
      <CalendarClock className="h-5 w-5 shrink-0 text-brass-deep" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-body text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate">{label}</p>
        <p className="font-body text-[15px] font-bold">{whenIn(at, tz)}{place ? ` · ${place}` : ""}</p>
      </div>
      <button type="button" onClick={onOpen} className="min-h-11 shrink-0 rounded-xl border border-line px-3 font-body text-[14px] font-bold">Change</button>
    </div>
  ) : (
    <button type="button" onClick={onOpen} className={`${quiet ? agentBtnLine : agentBtnGold} mt-4 inline-flex items-center justify-center gap-2`}>
      <CalendarClock className="h-5 w-5" aria-hidden /> {cta}
    </button>
  );

const YesNo = ({ value, onChange, no = "No", legend }: { value: boolean | null; onChange: (v: boolean) => void; no?: string; legend: ReactNode }) => (
  <fieldset className="mt-6">
    <legend className={agentLabel}>{legend}</legend>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" aria-pressed={value === true} onClick={() => onChange(true)} className={`min-h-[52px] rounded-xl font-body text-[16px] font-bold ${value === true ? "bg-ink text-paper" : "border border-ink bg-white"}`}>Yes</button>
      <button type="button" aria-pressed={value === false} onClick={() => onChange(false)} className={`min-h-[52px] rounded-xl font-body text-[16px] font-bold ${value === false ? "bg-[#A33327] text-paper" : no === "No" ? "border border-ink bg-white" : "border border-[#A33327] bg-white text-[#A33327]"}`}>{no}</button>
    </div>
  </fieldset>
);

type Stage = "dropoff" | "collect" | "arrivals" | "pickup";
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
const fresh = (iso?: string | null) => !!iso && Date.now() - new Date(iso).getTime() < 6 * 3600e3;

/** "Ama is here" when they tapped I'm here, and the agent's own "I'm at the spot" button. */
const MeetBar = ({ requestId, check, stage, who, onDone }: { requestId: string; check: ParcelCheck | null; stage: Stage; who: string; onDone: () => void }) => {
  const [busy, setBusy] = useState(false);
  const here = check?.here_stage === stage && fresh(check?.here_at) ? check!.here_at! : null;
  const mine = check?.agent_here_stage === stage && fresh(check?.agent_here_at) ? check!.agent_here_at! : null;
  return (
    <div className="mt-4 space-y-2">
      {here && (
        <p className="flex items-center gap-2 rounded-xl bg-forest px-4 py-3 font-body text-[15px] font-bold text-paper" role="status">
          <MapPin className="h-5 w-5 shrink-0" aria-hidden /> {who} is here · {hhmm(here)}. Go and meet them.
        </p>
      )}
      {mine ? (
        <p className="font-body text-[14px] text-slate">You told {who} you're at the spot at {hhmm(mine)}.</p>
      ) : (
        <button type="button" disabled={busy} onClick={async () => { setBusy(true); const r = await agentRpc("agent_im_here", { p_request: requestId }); setBusy(false); if (r.ok) { toast({ title: `${who} knows you're there` }); onDone(); } }}
          className={`${agentBtnLine} inline-flex items-center justify-center gap-2`}>
          <MapPin className="h-4 w-4" aria-hidden /> I'm at the spot · tell {who}
        </button>
      )}
    </div>
  );
};

const KgInput = ({ id, value, onChange, side }: { id: string; value: string; onChange: (v: string) => void; side?: string }) => (
  <div className="flex items-center gap-3">
    <div className="relative min-w-0 flex-1">
      <input id={id} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))} className={`${agentInput} h-14 pr-12 text-[20px] font-bold`} placeholder="0.0" />
      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-body text-[15px] font-semibold text-slate">kg</span>
    </div>
    {side && <span className="shrink-0 font-body text-[14px] text-slate">{side}</span>}
  </div>
);

const AgentParcel = () => {
  const { id } = useParams<{ id: string }>();
  const { profile } = useAuth();
  const isAdmin = profile?.role === "Admin";
  const people = useHandoverPeople(id);
  const [req, setReq] = useState<Req | null>(null);
  const [check, setCheck] = useState<ParcelCheck | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [kinds, setKinds] = useState<string[]>([]);
  const [travUser, setTravUser] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [weight, setWeight] = useState("");
  const [match, setMatch] = useState<boolean | null>(null);
  const [seal, setSeal] = useState("");
  const [sealOk, setSealOk] = useState<boolean | null>(null);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [wrong, setWrong] = useState(false);
  const [lockedNow, setLockedNow] = useState(false);
  const [sheet, setSheet] = useState<"dropoff" | "collect" | "pickup" | null>(null);
  const [done, setDone] = useState<{ to: string; seal: string; at: string } | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const [{ data: r }, { data: c }, ev, jobs] = await Promise.all([
      supabase.from("delivery_requests").select("*").eq("id", id).maybeSingle(),
      (supabase as any).rpc("get_parcel_check", { p_request: id }),
      loadEvidence(id),
      loadJobs(),
    ]);
    setReq((r as unknown as Req) ?? null);
    setCheck((c as ParcelCheck) ?? null);
    setKinds(ev.map((e) => e.kind));
    setJob(jobs.find((j) => j.request_id === id) ?? null);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!req?.matched_traveller_id) return;
    (supabase as any).from("traveller_profiles").select("user_id").eq("id", req.matched_traveller_id).maybeSingle().then(({ data }: any) => setTravUser(data?.user_id ?? null));
  }, [req?.matched_traveller_id]);

  const run = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true);
    const { ok, data } = await agentRpc(fn, args);
    setBusy(false);
    if (!ok) return null;
    if (data === "wrong") { setWrong(true); setCode(""); load(); return null; }
    if (data === "locked") { setLockedNow(true); setCode(""); load(); return null; }
    setWrong(false);
    setCode("");
    return data ?? "ok";
  };

  if (!req) {
    return <AgentShell back="/agent"><p className="font-body text-slate">Loading…</p></AgentShell>;
  }

  const st = check?.status ?? null;
  const chip = st === "with_traveler" || st === "at_arrivals" ? "Mauritius" : "Accra";
  const pts = pointsOf(check);
  const j: Job = job ?? ({
    request_id: req.id, check_status: st ?? "", request_status: req.status, item_type: req.item_type, item_description: req.item_description,
    weight_kg: req.weight_kg, sender_name: null, traveler_name: null, traveler_phone: null, departure_date: null, dropoff_slot: check?.dropoff_slot ?? null,
    seal_number: check?.seal_number ?? null, dropoff_at: check?.dropoff_at, pickup_at: check?.pickup_at, pickup_place: check?.pickup_place,
  } as Job);
  const item = itemLine(req);
  const sub = j.departure_date ? flightLine(j) : undefined;
  const travFirst = first(j.traveler_full ?? j.traveler_name, "the traveler");
  const w = Number(weight);
  const booked = Number(req.weight_kg);
  const tooHeavy = w > booked * 1.1 + 0.2;
  const photos = [["check_inside", "Before you open"], ["check_items", "Everything laid out"], ["check_sealed", "Sealed"]] as const;
  const photosDone = photos.every(([k]) => kinds.includes(k));
  const collector = people?.pickup_by === "other" && people.recipient_name ? people.recipient_name : j.sender_full ?? "The sender";
  const locked = lockedNow || check?.code_attempts_left === 0;

  // A10 · collected
  if (done || st === "collected") {
    return (
      <AgentShell>
        <div className="pt-8 text-center">
          <span className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-forest text-paper"><Check className="h-12 w-12" aria-hidden /></span>
          <h1 className="mt-6 font-display text-[34px] leading-tight">Collected. All done!</h1>
          <p className="mt-2 font-body text-[15px] text-slate">
            {done ? `${first(done.to)} has the parcel. ` : ""}{shortName(j.sender_full, "The sender")} is asked to confirm, and the traveler's payout is released.
          </p>
        </div>
        <div className={`${card} mt-6 divide-y divide-line px-4`}>
          {[["Handed to", done?.to ?? collector], ["Seal", `${done?.seal ?? check?.seal_number ?? "—"} intact`], ["Time", done?.at ?? (check?.collected_at ? whenIn(check.collected_at, MRU) : "—")]].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 py-3 font-body text-[15px]"><span className="text-slate">{k}</span><span className="text-right font-bold">{v}</span></div>
          ))}
        </div>
        <Link to="/agent" className="mt-6 flex min-h-[56px] items-center justify-center rounded-2xl bg-ink font-body text-[16px] font-bold text-paper">Back to jobs</Link>
      </AgentShell>
    );
  }

  return (
    <AgentShell back="/agent" chip={chip} wide>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-10">
      <div className="min-w-0">
      {/* A3 · check and seal */}
      {st === "awaiting_dropoff" && !refusing && (
        <>
          <SummaryCard stage={`Drop-off · ${check?.dropoff_at ? whenIn(check.dropoff_at, ACCRA) : "time not set"}`} item={item} sub={sub} />
          <TimeRow label="Drop-off" at={check?.dropoff_at} tz={ACCRA} onOpen={() => setSheet("dropoff")} cta="Set the drop-off time" />
          {check?.dropoff_at && <MeetBar requestId={req.id} check={check} stage="dropoff" who={first(people?.dropoff_by === "other" ? people.dropoff_name : j.sender_full, "the sender")} onDone={load} />}
          <H1>Check and seal</H1>
          <p className={`${agentLabel} mt-5`} id="dc-l">Sender's drop-off code</p>
          <CodeBoxes value={code} onChange={setCode} length={4} big label="Sender's drop-off code" />
          {people && (
            <div className="mt-3">
              <PersonCard
                name={people.dropoff_by === "other" && people.dropoff_name ? people.dropoff_name : j.sender_full ?? "The sender"}
                sub={people.dropoff_by === "other" ? `Dropping off for ${shortName(j.sender_full, "the sender")} · check their ID` : "Dropping off themselves · check their ID"}
                phone={people.dropoff_by === "other" ? people.dropoff_phone : null}
              />
            </div>
          )}
          <label htmlFor="c-weight" className={`${agentLabel} mt-6`}>Weight on the scale</label>
          <KgInput id="c-weight" value={weight} onChange={setWeight} side={`Booked ${booked} kg`} />
          {weight && tooHeavy && <p className="mt-2 font-body text-[14px] font-semibold text-[#A33327]">Heavier than booked. Refuse it, or ask the sender to rebook.</p>}
          <div className={`${card} mt-6 p-4`}>
            <ItemPhotosStrip requestId={req.id} label="Sender's photos: compare with what's in front of you" empty="The sender added no photos. Check against the description." />
          </div>
                    <YesNo value={match} onChange={setMatch} legend={<>Contents match the booking?{req.item_description && <span className="mt-1 block font-body text-[14px] normal-case tracking-normal text-slate">Booked: {req.item_description}</span>}</>} />
          {match === false && <p className="mt-2 font-body text-[14px] font-semibold text-[#A33327]">Don't seal it. Tap "Refuse it instead" and say what's different. The sender gets the traveler's part back; EBAN keeps its part.</p>}
          <p className={`${agentLabel} mt-6`}>Photos</p>
          <div className="grid grid-cols-3 gap-3">
            {photos.map(([k, l]) => <PhotoTile key={k} requestId={req.id} kind={k} label={l} done={kinds.includes(k)} onDone={load} />)}
          </div>
          <label htmlFor="c-seal" className={`${agentLabel} mt-6`}>Seal number</label>
          <input id="c-seal" value={seal} onChange={(e) => setSeal(e.target.value.toUpperCase())} className={`${agentInput} h-14 text-[18px] font-bold`} placeholder="EB-000123" autoCapitalize="characters" />
          <button
            type="button"
            className={`${agentBtnGold} mt-6`}
            disabled={busy || code.length !== 4 || !photosDone || !w || tooHeavy || match !== true || seal.trim().length < 3}
            onClick={async () => {
              const r = await run("agent_check_in", { p_request: req.id, p_code: code, p_weight: w, p_contents_match: true, p_seal: seal });
              if (r) { toast({ title: "Checked and sealed" }); await load(); setSheet("collect"); }
            }}
          >
            Checked and sealed →
          </button>
          {wrong && <p className="mt-2 text-center font-body text-[14px] font-semibold text-[#A33327]">Wrong code. Ask them to check it.</p>}
          {!photosDone && <Note>Take all 3 photos first.</Note>}
          <button type="button" onClick={() => setRefusing(true)} className="mt-2 min-h-11 w-full font-body text-[15px] font-bold text-[#A33327]">Refuse it instead</button>
        </>
      )}

      {(st === "awaiting_dropoff" || st === "checked") && refusing && (
        <>
          <SummaryCard stage="Refuse" item={item} sub={sub} />
          <H1>Refuse this parcel</H1>
          <label htmlFor="c-reason" className={`${agentLabel} mt-5`}>Why? The sender sees this</label>
          <textarea id="c-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className={`${agentInput} py-3`} placeholder="For example: contains medicine without a prescription" />
          <p className="mt-3 font-body text-[14px] text-slate">The booking is cancelled. The sender gets back the traveler's part{(req as { agreed_price?: number | null }).agreed_price != null ? ` ($${(req as { agreed_price?: number | null }).agreed_price})` : ""}; EBAN keeps its part for the check.</p>
          <button type="button" className="mt-5 min-h-[56px] w-full rounded-2xl bg-[#A33327] font-body font-bold text-paper disabled:opacity-50" disabled={busy || reason.trim().length < 3}
            onClick={async () => { const r = await run("agent_refuse", { p_request: req.id, p_reason: reason }); if (r) { toast({ title: "Refused. Refund the sender." }); setRefusing(false); load(); } }}>
            Refuse and refund
          </button>
          <button type="button" className={`${agentBtnLine} mt-2`} onClick={() => setRefusing(false)}>Back</button>
        </>
      )}

      {/* A5 · hand to the traveler */}
      {st === "checked" && !refusing && (
        <>
          <SummaryCard stage={`Hand to the traveler · ${check?.collect_at ? whenIn(check.collect_at, ACCRA) : "time not set"}`} item={item} sub={sub} />
          <TimeRow label="Collection" at={check?.collect_at} tz={ACCRA} place={check?.collect_place} onOpen={() => setSheet("collect")} cta={`Set when ${travFirst} collects it`} />
          {check?.collect_at && <MeetBar requestId={req.id} check={check} stage="collect" who={travFirst} onDone={load} />}
          <H1>Hand to {travFirst}</H1>
          <p className={`${agentLabel} mt-5`}>Traveler's collection code</p>
          <CodeBoxes value={code} onChange={setCode} length={4} big label="Traveler's collection code" />
          <div className="mt-3">
            <PersonCard name={j.traveler_full ?? j.traveler_name ?? "The traveler"} phone={j.traveler_phone} sub={j.traveler_verified ? <span className="font-semibold text-forest">ID verified on EBAN</span> : "ID not verified yet"}>
              <p className="mt-3 font-body text-[14px] text-slate">Check their ID matches their EBAN profile, then hand over the sealed parcel.</p>
            </PersonCard>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {[["Seal", check?.seal_number ?? "—"], ["Weight", `${check?.weight_kg ?? req.weight_kg} kg`]].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-paper-2 p-3"><p className="font-body text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate">{k}</p><p className="font-body text-[16px] font-bold">{v}</p></div>
            ))}
          </div>
          <button type="button" className={`${agentBtnGold} mt-6`} disabled={busy || code.length !== 4}
            onClick={async () => { const r = await run("agent_hand_to_traveler", { p_request: req.id, p_code: code }); if (r) { toast({ title: `Handed to ${travFirst}` }); load(); } }}>
            Handed to the traveler →
          </button>
          {wrong && <p className="mt-2 text-center font-body text-[14px] font-semibold text-[#A33327]">Wrong code. Ask them to check it.</p>}
          <Note>The sender is told it's on its way.</Note>
          <div className="mt-3 flex justify-center gap-6">
            <Link to={`/slip/${req.id}`} className="inline-flex min-h-11 items-center gap-1.5 font-body text-[14px] font-bold underline"><Printer className="h-4 w-4" aria-hidden /> Parcel slip</Link>
            <button type="button" onClick={() => setRefusing(true)} className="min-h-11 font-body text-[14px] font-bold text-[#A33327]">Refuse it instead</button>
          </div>
        </>
      )}

      {/* A7 · receive at arrivals (no code: seal check and photo) */}
      {st === "with_traveler" && (
        <>
          <SummaryCard stage={`Receive at arrivals${j.arrival_date ? ` · ${dateDay(j.arrival_date)}` : ""}`} item={item} sub={sub} />
          <MeetBar requestId={req.id} check={check} stage="arrivals" who={travFirst} onDone={load} />
          <H1>Receive from {travFirst}</H1>
          <YesNo value={sealOk} onChange={setSealOk} no="No, broken" legend={`Is seal ${check?.seal_number ?? ""} intact?`} />
          <label htmlFor="a-weight" className={`${agentLabel} mt-6`}>Weight now</label>
          <KgInput id="a-weight" value={weight} onChange={setWeight} side={`Checked ${check?.weight_kg ?? req.weight_kg} kg`} />
          <p className={`${agentLabel} mt-6`}>Photo at arrivals</p>
          <PhotoTile requestId={req.id} kind="arrival_photo" label="Seal showing" done={kinds.includes("arrival_photo")} onDone={load} tall />
          <button
            type="button"
            className={sealOk === false ? "mt-6 min-h-[56px] w-full rounded-2xl bg-[#A33327] font-body text-[16px] font-bold text-paper disabled:opacity-50" : `${agentBtnGold} mt-6`}
            disabled={busy || !kinds.includes("arrival_photo") || sealOk === null || !Number(weight)}
            onClick={async () => {
              const r = await run("agent_receive_at_arrivals", { p_request: req.id, p_seal_intact: sealOk, p_weight: Number(weight) });
              if (r) { toast({ title: r === "dispute" ? "Dispute opened. Keep the parcel." : `Received from ${travFirst}. Their payout is on its way.` }); await load(); if (r !== "dispute") setSheet("pickup"); }
            }}
          >
            {sealOk === false ? "Keep it and open a dispute" : "Received from the traveler →"}
          </button>
          <Note>If the seal is broken, keep the parcel and open a dispute.</Note>
          <TimeRow quiet label="Pick-up" at={check?.pickup_at} tz={MRU} place={check?.pickup_place} onOpen={() => setSheet("pickup")} cta="Set the pick-up time now (optional)" />
        </>
      )}

      {/* A9 · hand to the recipient */}
      {st === "at_arrivals" && (
        <>
          <SummaryCard stage={`Pick-up · ${check?.pickup_at ? whenIn(check.pickup_at, MRU) : "time not set"}`} item={item} sub={sub} />
          <TimeRow label="Pick-up" at={check?.pickup_at} tz={MRU} place={check?.pickup_place} onOpen={() => setSheet("pickup")} cta="Set the pick-up time" />
          {check?.pickup_at && <MeetBar requestId={req.id} check={check} stage="pickup" who={first(j.sender_full, "the sender")} onDone={load} />}
          <H1>Hand to {first(collector)}</H1>
          <div className="mt-4">
            <PersonCard
              name={collector}
              phone={people?.recipient_phone}
              sub={`${people?.pickup_by === "other" ? `Collecting for ${shortName(j.sender_full, "the sender")}` : "The sender"}${people?.recipient_phone ? ` · ${people.recipient_phone}` : ""}`}
            />
          </div>
          {!locked && (
            <>
              <p className={`${agentLabel} mt-5`}>Recipient's 4-digit code</p>
              <CodeBoxes value={code} onChange={(v) => { setCode(v); setWrong(false); }} length={4} big label="Recipient's 4-digit code" />
              {wrong && (
                <p className="mt-3 flex items-center gap-2 rounded-xl bg-[#F6DCD8] p-3 font-body text-[14px] font-bold text-[#A33327]">
                  <X className="h-4 w-4" aria-hidden /> Wrong code · {check?.code_attempts_left ?? "?"} tries left
                </p>
              )}
              <p className="mt-3 font-body text-[14px] text-slate">Check their ID matches the name above, then hand over the sealed parcel.</p>
              <button type="button" className={`${agentBtnGold} mt-5`} disabled={busy || code.length !== 4}
                onClick={async () => {
                  const r = await run("agent_hand_to_recipient", { p_request: req.id, p_code: code });
                  if (r) setDone({ to: collector, seal: check?.seal_number ?? "—", at: whenIn(new Date().toISOString(), MRU) });
                }}>
                Hand it over →
              </button>
            </>
          )}
          <div className="mt-5">
            <CodeLockPanel requestId={req.id} locked={locked} isAdmin={isAdmin} onDone={() => { setLockedNow(false); load(); }} />
          </div>
        </>
      )}

      {st === "refused" && (<><SummaryCard stage="Refused" item={item} sub={sub} /><p className="mt-4 font-body text-[15px]">Refused: {check?.refused_reason}</p></>)}
      {st === "seal_problem" && (<><SummaryCard stage="Seal problem" item={item} sub={sub} /><H1>Keep the parcel</H1><p className="mt-2 font-body text-[15px] text-slate">EBAN admins are looking into it in Disputes.</p></>)}
      {!st && <p className="font-body text-slate">This parcel isn't paid yet.</p>}

      </div>
      <aside className="lg:sticky lg:top-6">
      <div className="mt-10 lg:mt-0">
        <AgentChat requestId={req.id} senderId={req.sender_id} travelerUserId={travUser} />
      </div>
      <div className={`${card} mt-4 overflow-hidden`}>
        <EvidenceGallery requestId={req.id} refreshKey={kinds.join(",")} />
      </div>
      </aside>
      </div>

      {sheet === "dropoff" && <DropoffSheet job={j} open onClose={() => setSheet(null)} onSaved={load} place={pts.dropoff.name ?? "EBAN drop-off point, Accra"} />}
      {sheet === "collect" && <CollectSheet job={{ ...j, seal_number: check?.seal_number ?? j.seal_number, collect_at: check?.collect_at, collect_place: check?.collect_place, collect_maps_url: check?.collect_maps_url }} open onClose={() => setSheet(null)} onSaved={load} place={pts.departure.place ?? "Kotoka T3 departures"} />}
      {sheet === "pickup" && <PickupSheet job={{ ...j, pickup_at: check?.pickup_at, pickup_place: check?.pickup_place, pickup_maps_url: check?.pickup_maps_url }} open onClose={() => setSheet(null)} onSaved={load} place={pts.collection.place ?? "EBAN pick-up point, Port Louis"} />}
    </AgentShell>
  );
};

export default AgentParcel;
