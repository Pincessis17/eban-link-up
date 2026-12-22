import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Check, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { loadEvidence } from "@/lib/evidence";
import { EvidencePicker } from "@/components/EvidencePicker";
import { EvidenceGallery } from "@/components/EvidenceGallery";
import { type ParcelCheck, when } from "@/components/ParcelCheck";
import { useAuth } from "@/hooks/useAuth";
import { AgentShell, agentInput, agentBtnGold, agentBtnGreen, agentBtnLine } from "./AgentShell";
import { CodeLockPanel } from "./CodeLockPanel";
import { DropoffSetter } from "./DropoffSetter";
import { PickupSetter } from "./PickupSetter";
import { AgentChat } from "./AgentChat";
import { useHandoverPeople } from "@/components/EbanContact";

interface Req {
  id: string;
  item_type: string | null;
  item_description: string | null;
  weight_kg: number;
  status: string;
  handover_mode?: string | null;
  sender_id: string;
  matched_traveller_id: string | null;
}

const STAGE: Record<string, string> = {
  awaiting_dropoff: "CHECK AND SEAL",
  checked: "HAND TO THE TRAVELER",
  with_traveler: "RECEIVE AT ARRIVALS",
  at_arrivals: "HAND TO THE RECIPIENT",
  collected: "DONE",
  refused: "REFUSED",
  seal_problem: "SEAL PROBLEM",
};

const Light = ({ children }: { children: ReactNode }) => <div className="rounded-3xl bg-[#FAF6EE] text-ink p-4 space-y-3">{children}</div>;
const Label = ({ htmlFor, children }: { htmlFor: string; children: ReactNode }) => (
  <label htmlFor={htmlFor} className="block font-body text-[13px] font-bold tracking-[.08em] text-[#B9B2A4] mb-1">{children}</label>
);

const AgentParcel = () => {
  const { id } = useParams<{ id: string }>();
  const [req, setReq] = useState<Req | null>(null);
  const [check, setCheck] = useState<ParcelCheck | null>(null);
  const [kinds, setKinds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [weight, setWeight] = useState("");
  const [match, setMatch] = useState(false);
  const [seal, setSeal] = useState("");
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [sealOk, setSealOk] = useState<boolean | null>(null);
  const [lockedNow, setLockedNow] = useState(false);
  const { profile } = useAuth();
  const isAdmin = profile?.role === "Admin";
  const people = useHandoverPeople(id);
  const [travUser, setTravUser] = useState<string | null>(null);
  useEffect(() => {
    if (!req?.matched_traveller_id) return;
    (supabase as any).from("traveller_profiles").select("user_id").eq("id", req.matched_traveller_id).maybeSingle().then(({ data }: any) => setTravUser(data?.user_id ?? null));
  }, [req?.matched_traveller_id]);

  const load = useCallback(async () => {
    if (!id) return;
    const [{ data: r }, { data: c }, ev] = await Promise.all([
      supabase.from("delivery_requests").select("*").eq("id", id).maybeSingle(),
      (supabase as any).rpc("get_parcel_check", { p_request: id }),
      loadEvidence(id),
    ]);
    setReq((r as unknown as Req) ?? null);
    setCheck((c as ParcelCheck) ?? null);
    setKinds(ev.map((e) => e.kind));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: string, args: Record<string, unknown>, ok: string) => {
    setBusy(true);
    const { data, error } = await (supabase as any).rpc(fn, args);
    setBusy(false);
    if (error) {
      toast({ title: "Couldn't do that", description: errMsg(error), variant: "destructive" });
      return null;
    }
    if (data === "wrong") toast({ title: "Wrong code", description: "Ask them to check it.", variant: "destructive" });
    else if (data === "locked") {
      setLockedNow(true);
      toast({ title: "Code locked", description: "Don't hand it over yet.", variant: "destructive" });
    }
    else toast({ title: data === "dispute" ? "Dispute opened. Keep the parcel." : ok });
    setCode("");
    load();
    return data;
  };

  if (!req) {
    return (
      <AgentShell back={{ to: "/agent", label: "Jobs" }}>
        <p className="font-body text-[#B9B2A4]">Loading…</p>
      </AgentShell>
    );
  }

  const st = check?.status ?? null;
  const photos = ["check_inside", "check_items", "check_sealed"] as const;
  const photoInfo: Record<(typeof photos)[number], [string, string]> = {
    check_inside: ["1. Open, inside", "Before you take anything out."],
    check_items: ["2. The items", "Everything laid out."],
    check_sealed: ["3. Sealed", "Packed again with the seal showing."],
  };
  const nextPhoto = photos.find((k) => !kinds.includes(k));
  const w = Number(weight);
  const tooHeavy = w > req.weight_kg * 1.1 + 0.2;

  return (
    <AgentShell back={{ to: "/agent", label: "Jobs" }}>
      <p className={`font-body text-[13px] font-bold tracking-[.12em] ${st === "seal_problem" || st === "refused" ? "text-[#F28B82]" : "text-gold"}`}>{st ? STAGE[st] : "NOT PAID YET"}</p>
      <h1 className="font-display text-[34px] leading-tight mt-1 break-words">{req.item_type ?? "Parcel"} · {req.weight_kg} kg</h1>
      {req.item_description && <p className="font-body text-[15px] text-[#B9B2A4] mt-1">{req.item_description}</p>}
      {check?.seal_number && <p className="font-body text-[15px] mt-2">Seal <strong className="text-gold">{check.seal_number}</strong> · checked {when(check.checked_at)}</p>}

      {people && (
        <div className="mt-3 rounded-2xl bg-white/5 border border-white/10 p-3 font-body text-[14px] space-y-1">
          <p><span className="text-[#B9B2A4]">Drops off in Accra:</span> <strong>{people.dropoff_by === "me" ? "The sender (check their ID)" : `${people.dropoff_name} · ${people.dropoff_phone}`}</strong></p>
          <p><span className="text-[#B9B2A4]">Collects in Mauritius:</span> <strong>{people.pickup_by === "me" ? "The sender" : people.recipient_name}{people.recipient_phone ? ` · ${people.recipient_phone}` : ""}</strong></p>
        </div>
      )}
      <div className="mt-6 space-y-4">
        {st === "awaiting_dropoff" && !refusing && (
          <>
            <DropoffSetter requestId={req.id} dropoffAt={check?.dropoff_at} dropoffNote={check?.dropoff_note} slot={check?.dropoff_slot} onSaved={load} />
            <div>
              <Label htmlFor="c-code">SENDER'S DROP-OFF CODE</Label>
              <input id="c-code" inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className={`${agentInput} text-2xl tracking-[.3em] font-display`} placeholder="····" />
            </div>
            <div className="flex gap-2" aria-label="Photos">
              {photos.map((k) => (
                <span key={k} className={`flex-1 min-h-11 rounded-xl flex items-center justify-center gap-1 font-body text-[13px] font-bold ${kinds.includes(k) ? "bg-[#1F7A4D] text-white" : "bg-white/5 text-[#B9B2A4]"}`}>
                  {kinds.includes(k) && <Check className="w-4 h-4" aria-hidden />} {photoInfo[k][0].split(".")[0]}
                </span>
              ))}
            </div>
            {nextPhoto && (
              <Light>
                <EvidencePicker requestId={req.id} kind={nextPhoto} title={photoInfo[nextPhoto][0]} hint={photoInfo[nextPhoto][1]} buttonLabel="Save photo" onUploaded={load} />
              </Light>
            )}
            <div>
              <Label htmlFor="c-weight">WEIGHT ON THE SCALE (KG)</Label>
              <input id="c-weight" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value.replace(/[^\d.]/g, ""))} className={agentInput} placeholder={`Booked ${req.weight_kg}`} />
              {weight && tooHeavy && <p className="font-body text-sm text-[#F28B82] mt-1">Heavier than booked. Refuse it, or ask the sender to rebook.</p>}
            </div>
            <label className="flex items-center gap-3 min-h-[52px] rounded-2xl bg-white/5 border border-white/15 px-4 cursor-pointer">
              <input type="checkbox" checked={match} onChange={(e) => setMatch(e.target.checked)} className="w-6 h-6 accent-[#1F7A4D]" />
              <span className="font-body text-[15px] font-semibold">Contents match the booking</span>
            </label>
            <div>
              <Label htmlFor="c-seal">SEAL NUMBER</Label>
              <input id="c-seal" value={seal} onChange={(e) => setSeal(e.target.value.toUpperCase())} className={agentInput} placeholder="EB-000123" autoCapitalize="characters" />
            </div>
            <button
              type="button"
              className={agentBtnGreen}
              disabled={busy || code.length !== 4 || !!nextPhoto || !w || tooHeavy || !match || seal.trim().length < 3}
              onClick={() => run("agent_check_in", { p_request: req.id, p_code: code, p_weight: w, p_contents_match: match, p_seal: seal }, "Checked and sealed")}
            >
              Approve and seal
            </button>
            <button type="button" className={agentBtnLine} onClick={() => setRefusing(true)}>Refuse</button>
          </>
        )}

        {(st === "awaiting_dropoff" || st === "checked") && refusing && (
          <>
            <div>
              <Label htmlFor="c-reason">WHY? THE SENDER SEES THIS</Label>
              <textarea id="c-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className={`${agentInput} py-3`} placeholder="For example: contains medicine without a prescription" />
            </div>
            <p className="font-body text-sm text-[#B9B2A4]">The booking is cancelled and EBAN refunds the sender.</p>
            <button type="button" className="w-full min-h-[56px] rounded-2xl bg-[#B3261E] text-white font-body font-bold disabled:opacity-50" disabled={busy || reason.trim().length < 3}
              onClick={async () => { await run("agent_refuse", { p_request: req.id, p_reason: reason }, "Refused. Refund the sender."); setRefusing(false); }}>
              Refuse and refund
            </button>
            <button type="button" className={agentBtnLine} onClick={() => setRefusing(false)}>Back</button>
          </>
        )}

        {st === "checked" && !refusing && (
          <>
            <div>
              <Label htmlFor="t-code">TRAVELER'S COLLECTION CODE</Label>
              <input id="t-code" inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className={`${agentInput} text-2xl tracking-[.3em] font-display`} placeholder="····" />
            </div>
            <p className="font-body text-sm text-[#B9B2A4]">Check their ID matches their EBAN profile, then hand over the sealed parcel.</p>
            <button type="button" className={agentBtnGold} disabled={busy || code.length !== 4} onClick={() => run("agent_hand_to_traveler", { p_request: req.id, p_code: code }, "Handed to the traveler")}>
              Hand it over
            </button>
            <Link to={`/slip/${req.id}`} className={`${agentBtnLine} inline-flex items-center justify-center gap-2`}><Printer className="w-5 h-5" aria-hidden /> Parcel slip</Link>
            <button type="button" className="w-full min-h-11 font-body text-sm text-[#B9B2A4] underline" onClick={() => setRefusing(true)}>Refuse it instead</button>
          </>
        )}

        {(st === "with_traveler" || st === "at_arrivals") && (
          <PickupSetter requestId={req.id} pickupAt={check?.pickup_at} pickupPlace={check?.pickup_place} pickupNote={check?.pickup_note} onSaved={load} />
        )}

        {st === "with_traveler" && (
          <>
            {!kinds.includes("arrival_photo") ? (
              <Light>
                <EvidencePicker requestId={req.id} kind="arrival_photo" title="Photo at arrivals" hint="The parcel as you receive it, seal showing." buttonLabel="Save photo" onUploaded={load} />
              </Light>
            ) : (
              <p className="font-body text-[15px] flex items-center gap-2"><Check className="w-5 h-5 text-[#4CC38A]" aria-hidden /> Arrival photo saved</p>
            )}
            <div>
              <Label htmlFor="a-weight">WEIGHT NOW (KG)</Label>
              <input id="a-weight" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value.replace(/[^\d.]/g, ""))} className={agentInput} placeholder={`Checked ${check?.weight_kg ?? req.weight_kg}`} />
            </div>
            <fieldset>
              <legend className="font-body text-[13px] font-bold tracking-[.08em] text-[#B9B2A4] mb-1">IS SEAL {check?.seal_number} INTACT?</legend>
              <div className="flex gap-2">
                <button type="button" aria-pressed={sealOk === true} onClick={() => setSealOk(true)} className={`flex-1 min-h-[52px] rounded-2xl font-body font-bold ${sealOk === true ? "bg-[#1F7A4D] text-white" : "bg-white/5 border border-white/15"}`}>Yes</button>
                <button type="button" aria-pressed={sealOk === false} onClick={() => setSealOk(false)} className={`flex-1 min-h-[52px] rounded-2xl font-body font-bold ${sealOk === false ? "bg-[#B3261E] text-white" : "bg-white/5 border border-white/15"}`}>No, broken</button>
              </div>
            </fieldset>
            <button
              type="button"
              className={sealOk === false ? "w-full min-h-[56px] rounded-2xl bg-[#B3261E] text-white font-body font-bold disabled:opacity-50" : agentBtnGreen}
              disabled={busy || !kinds.includes("arrival_photo") || sealOk === null || !Number(weight)}
              onClick={() => run("agent_receive_at_arrivals", { p_request: req.id, p_seal_intact: sealOk, p_weight: Number(weight) }, "Received. The traveler gets paid.")}
            >
              {sealOk === false ? "Open a dispute" : "Receive and pay the traveler"}
            </button>
          </>
        )}

        {st === "at_arrivals" && (
          <>
            {!(lockedNow || check?.code_attempts_left === 0) && (
            <>
            <div>
              <Label htmlFor="r-code">RECIPIENT'S 4-DIGIT CODE</Label>
              <input id="r-code" inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className={`${agentInput} text-2xl tracking-[.3em] font-display`} placeholder="····" />
            </div>
            <button type="button" className={agentBtnGold} disabled={busy || code.length !== 4} onClick={() => run("agent_hand_to_recipient", { p_request: req.id, p_code: code }, "Collected. All done!")}>
              Hand to the recipient
            </button>
            </>
            )}
            <CodeLockPanel
              requestId={req.id}
              locked={lockedNow || check?.code_attempts_left === 0}
              isAdmin={isAdmin}
              onDone={() => {
                setLockedNow(false);
                load();
              }}
            />
          </>
        )}

        {st === "collected" && <p className="font-display text-2xl text-[#4CC38A]">Collected {when(check?.collected_at)}</p>}
        {st === "refused" && <p className="font-body text-[15px]">Refused: {check?.refused_reason}</p>}
        {st === "seal_problem" && <p className="font-body text-[15px]">Keep the parcel. EBAN admins are looking into it in Disputes.</p>}

        <AgentChat requestId={req.id} senderId={req.sender_id} travelerUserId={travUser} />

        <div className="rounded-3xl bg-[#FAF6EE] text-ink overflow-hidden">
          <EvidenceGallery requestId={req.id} refreshKey={kinds.join(",")} />
        </div>
      </div>
    </AgentShell>
  );
};

export default AgentParcel;
