// A traveler's page for an EBAN-checked parcel (mockups T4 to T10): one screen per stage,
// the parcel card on top with the EBAN agent, "Your steps" underneath. The traveler never talks to the sender.
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, MapPin, Phone, Plane } from "lucide-react";
import { EbanAgentBar, EbanChatSheet, MeetHere, telHref, useEbanAgent } from "@/components/EbanContact";
import { mapsHref } from "@/lib/maps";
import { ItemPhotosStrip } from "@/components/ItemPhotos";
import { DesktopBar, JourneyColumns, journeyMain } from "@/components/JourneyLayout";
import { pointsOf, type ParcelCheck } from "@/components/ParcelCheck";
import { ReportIssueButton } from "@/components/ReportIssueButton";
import { RateCounterparty } from "@/components/RateCounterparty";
import { useTravellerProfile } from "@/hooks/useTravellerProfile";
import { IN_FLIGHT } from "@/lib/marketplace";
import { card, code3, GreenNote, KenteBar, shortDay, smallCaps, StepsList, usd0 } from "@/components/MockupUI";
import { EbanWordmark } from "@/components/Brand";

type Req = { id: string; item_type: string; item_description?: string | null; weight_kg: number; item_value: number; status: string; origin_city: string; destination_city: string; preferred_date: string | null };
type Payout = { id: string; amount: number; status: string; received_confirmed_at: string | null; not_received_at: string | null };

type Props = {
  request: Req; matchStatus: string; price: number | null; check: ParcelCheck | null; payout: Payout | null; myRating: number | null;
  busy: boolean; onAccept: () => void; onDecline: () => void; onBoarding: () => void; onPayoutAnswer: (got: boolean) => void; reload: () => void;
};


export const TravelerCheckedParcel = (p: Props) => {
  const { request: r, check, payout } = p;
  const agent = useEbanAgent(r.id, check?.status);
  const { travellerProfile } = useTravellerProfile();
  const [chat, setChat] = useState(false);
  const pts = pointsOf(check);
  const s = r.status;
  const cs = check?.status ?? null;
  const earn = usd0(p.price);
  const bankLine = travellerProfile?.payout_account_number
    ? `${travellerProfile.payout_provider ?? "Your bank"} ••• ${String(travellerProfile.payout_account_number).slice(-4)}`
    : null;

  const current =
    p.matchStatus !== "accepted" ? 0
    : s === "accepted_by_traveller" ? 1
    : ["paid", "dropped_off"].includes(s) ? 2
    : s === "handed_to_traveller" ? 3
    : s === "in_transit" ? 4
    : 5;

  const steps = [
    { title: "Accept the parcel", sub: `${r.item_type} · ${r.weight_kg} kg` },
    { title: "Sender pays EBAN", sub: "EBAN holds the money" },
    { title: "Collect it from EBAN", sub: `${r.origin_city} airport, sealed` },
    { title: "Fly", sub: "Tap when you set off" },
    { title: "Hand it to EBAN", sub: `At arrivals in ${r.destination_city === "Port Louis" ? "Mauritius" : r.destination_city}` },
    { title: "Get paid", sub: `${earn} to your bank account` },
  ];

  // T4 · a new booking to answer
  if (p.matchStatus === "pending" && s === "matched") {
    return (
      <>
      <DesktopBar sub="Traveler" back="/traveler" backLabel="Your trips" />
      <main className="mx-auto max-w-md pb-10 md:max-w-xl lg:pt-10">
        <div className="lg:hidden"><KenteBar /></div>
        <div className="px-5 pt-3">
          <Link to="/traveler" aria-label="Back to your trips" className="-ml-2 flex h-11 w-11 items-center justify-center text-ink lg:hidden"><ArrowLeft className="h-6 w-6" /></Link>
          <span className="inline-block rounded-full bg-[#FFF3D6] px-2.5 py-1 font-body text-[12px] font-bold text-brass-deep">New booking · reply within 24 h</span>
          <h1 className="mt-2 font-display text-[30px] leading-tight text-ink">A parcel for your {shortDay(r.preferred_date)} flight</h1>
          <div className="mt-4 flex items-end justify-between rounded-2xl bg-ink p-4 text-paper">
            <div><p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass">YOU EARN</p><p className="font-display text-[40px] leading-none">{earn}</p></div>
            <p className="text-right font-body text-[13px] text-paper/80">Paid when EBAN<br />receives it in Mauritius</p>
          </div>
          <dl className={`${card} mt-3 divide-y divide-line px-4`}>
            {[["What it is", r.item_type], ["What's inside", r.item_description || "—"], ["Weight", `${r.weight_kg} kg`], ["Declared value", usd0(r.item_value)]].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-3 font-body text-[15px]"><dt className="text-slate">{k}</dt><dd className="text-right font-bold text-ink">{v}</dd></div>
            ))}
          </dl>
          <div className={`${card} mt-3 p-4`}><ItemPhotosStrip requestId={r.id} label="Sender's photos of the items" empty="The sender is adding photos of the items. You can accept once they're here." /></div>
          <p className="mt-3 rounded-2xl bg-[#E5F0E8] p-3 font-body text-[14px] text-ink">✓ EBAN opens it and checks it matches these photos, then seals it before it reaches you. You won't meet the sender.</p>
          <div className="mt-5 flex gap-3">
            <button type="button" disabled={p.busy} onClick={p.onDecline} className="h-[52px] flex-1 rounded-xl border-[1.5px] border-ink font-body text-[16px] font-extrabold text-ink disabled:opacity-60">Decline</button>
            <button type="button" disabled={p.busy} onClick={p.onAccept} className="flex h-[52px] flex-[2] items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink disabled:opacity-60">Accept <ArrowRight className="h-4 w-4" aria-hidden /></button>
          </div>
        </div>
      </main>
      </>
    );
  }

  // T10 · handed over
  if (["delivered", "completed"].includes(s)) {
    const status = payout?.received_confirmed_at ? "Received" : payout?.status === "paid" ? "Sent" : "On its way";
    return (
      <>
      <DesktopBar sub="Traveler" back="/traveler" backLabel="Your trips" />
      <main className="mx-auto max-w-md pb-10 text-center md:max-w-xl lg:pt-10">
        <div className="lg:hidden"><KenteBar /></div>
        <div className="flex items-center justify-between px-5 py-3 lg:hidden"><EbanWordmark className="h-9" label /><Link to="/traveler" className="min-h-11 font-body text-[14px] font-bold text-ink underline">Done</Link></div>
        <div className="px-5">
          <span className="mx-auto mt-6 flex h-24 w-24 items-center justify-center rounded-full bg-forest text-paper"><span className="text-[44px]" aria-hidden>✓</span></span>
          <h1 className="mt-5 font-display text-[32px] leading-tight text-ink">Handed over. Thank you!</h1>
          <p className="mt-2 font-body text-[15px] text-slate">EBAN has the parcel, seal intact. Your {earn} is on its way to your bank account.</p>
          <dl className={`${card} mt-5 divide-y divide-line px-4 text-left`}>
            <div className="flex justify-between py-3 font-body text-[15px]"><dt className="text-slate">Handed to EBAN</dt><dd className="font-bold text-ink">{check?.arrival_at ? new Date(check.arrival_at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Done"}</dd></div>
            <div className="flex justify-between py-3 font-body text-[15px]"><dt className="text-slate">Your payout</dt><dd className="font-bold text-forest">{earn}{bankLine ? ` → ${bankLine}` : ""}</dd></div>
            <div className="flex justify-between py-3 font-body text-[15px]"><dt className="text-slate">Status</dt><dd><span className="rounded-full bg-[#FFF3D6] px-2.5 py-1 text-[12px] font-bold text-brass-deep">{status}</span></dd></div>
          </dl>
          {!bankLine && <Link to="/traveler/earnings#payout" className="mt-3 block rounded-2xl border-2 border-brass bg-[#FFF3D6] p-3 font-body text-[14px] font-bold text-ink">Add your bank details so EBAN can pay you →</Link>}
          {payout?.status === "paid" && !payout.received_confirmed_at && !payout.not_received_at && (
            <div className="mt-4 rounded-2xl bg-ink p-4 text-left text-paper">
              <p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass">EBAN SENT YOUR MONEY</p>
              <p className="mt-1 font-display text-[22px]">Did the {earn} reach your bank?</p>
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={p.busy} onClick={() => p.onPayoutAnswer(true)} className="h-12 flex-1 rounded-xl bg-brass font-body font-bold text-ink">Yes, I got it</button>
                <button type="button" disabled={p.busy} onClick={() => p.onPayoutAnswer(false)} className="h-12 flex-1 rounded-xl border border-white/25 font-body font-bold">Not yet</button>
              </div>
            </div>
          )}
          {payout?.not_received_at && !payout.received_confirmed_at && <p className="mt-4 rounded-2xl bg-[#FFF3D6] p-3 font-body text-[14px] text-ink">EBAN is checking the transfer and will message you.</p>}
          {s === "completed" && <div className="mt-4 text-left"><RateCounterparty requestId={r.id} existingRating={p.myRating} who="the sender" onDone={p.reload} /></div>}
          <Link to="/traveler/earnings" className="mt-5 flex h-[52px] items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink">See my earnings <ArrowRight className="h-4 w-4" aria-hidden /></Link>
        </div>
      </main>
      </>
    );
  }

  let stage: React.ReactNode;
  if (s === "cancelled" || p.matchStatus === "rejected") {
    stage = <div className={`${card} p-4`}><p className="font-body text-[16px] font-bold text-ink">This booking was cancelled</p><p className="font-body text-[14px] text-slate">The space is back on your trip.</p></div>;
  } else if (s === "disputed" || cs === "seal_problem") {
    stage = <div className="rounded-2xl border-2 border-red-700/40 bg-red-50 p-4"><p className="font-body text-[16px] font-bold text-ink">EBAN is looking into this parcel</p><p className="font-body text-[14px] text-slate">Your EBAN agent will message you.</p></div>;
  } else if (cs === "refused") {
    stage = <div className={`${card} p-4`}><p className="font-body text-[16px] font-bold text-ink">EBAN couldn't take this parcel</p><p className="font-body text-[14px] text-slate">You don't need to do anything. The space is back on your trip.</p></div>;
  } else if (current === 1) {
    // T6
    stage = (
      <>
        <GreenNote title="You accepted it" sub="The sender is paying EBAN now." />
        <div className="rounded-2xl border-2 border-brass bg-white p-4">
          <p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass-deep">NEXT</p>
          <p className="mt-1 font-body text-[18px] font-bold text-ink">Waiting for the sender to pay</p>
          <p className="font-body text-[14px] text-slate">Once EBAN has the money and has checked the parcel, you collect it sealed at {r.origin_city} airport.</p>
        </div>
      </>
    );
  } else if (current === 2 && cs !== "checked") {
    stage = (
      <>
        <GreenNote title="The sender has paid" sub="EBAN holds the money." />
        <div className="rounded-2xl border-2 border-brass bg-white p-4">
          <p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass-deep">NEXT</p>
          <p className="mt-1 font-body text-[18px] font-bold text-ink">EBAN is checking the parcel</p>
          <p className="font-body text-[14px] text-slate">We open it, weigh it and seal it. Then we tell you when and where to collect it.</p>
        </div>
      </>
    );
  } else if (current === 2) {
    // T7 · collect it from EBAN
    stage = (
      <>
        <section className="rounded-3xl bg-ink p-5 text-paper">
          <p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass">COLLECT IT FROM EBAN</p>
          <p className="mt-1 font-display text-[26px] leading-tight">{check?.collect_at ? new Date(check.collect_at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Accra" }).replace(",", "") : pts.departure.note}</p>
          <p className="mt-1 flex items-start gap-1.5 font-body text-[14px] text-paper/80"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brass" aria-hidden />{check?.collect_place ?? pts.departure.place}</p>
          {(check?.collect_note ?? pts.departure.directions) && <p className="mt-1 pl-[22px] font-body text-[13px] text-paper/70">{check?.collect_note ?? pts.departure.directions}</p>}
          <a href={mapsHref(check?.collect_place ?? pts.departure.place ?? "Kotoka International Airport", check?.collect_place ? check?.collect_maps_url : pts.departure.maps_url)} target="_blank" rel="noreferrer" className="mt-4 flex h-12 items-center justify-center rounded-xl bg-brass font-body text-[14px] font-bold text-ink">Open in Maps</a>
          {check?.traveler_code && (
            <div className="mt-4 border-t border-white/10 pt-4">
              <p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass">YOUR COLLECTION CODE</p>
              <p className="mt-1 font-display text-[44px] leading-none tracking-[0.18em]">{check.traveler_code}</p>
              <p className="mt-1 font-body text-[13px] text-paper/70">Show it to your EBAN agent with your ID.</p>
            </div>
          )}
          {check?.status === "checked" && <MeetHere requestId={r.id} check={check} stage="collect" />}
        </section>
        <section>
          <p className={smallCaps}>At the handover</p>
          <ol className="mt-2">
            {[["Show your ID and code", "The EBAN agent checks it's you."], ["See it's sealed", `Seal ${check?.seal_number ?? "number"}, ${check?.weight_kg ?? r.weight_kg} kg. EBAN shows you the check photos.`], ["Take it with you", "The agent confirms the handover. Then check it in with your luggage."]].map(([a, b], i) => (
              <li key={a} className="flex gap-3 border-b border-line py-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink font-body text-[12px] font-bold text-brass">{i + 1}</span><span><b className="block font-body text-[16px] text-ink">{a}</b><span className="font-body text-[14px] text-slate">{b}</span></span></li>
            ))}
          </ol>
        </section>
      </>
    );
  } else if (current === 3) {
    // T8 · with you
    stage = (
      <>
        <GreenNote title="It's with you" sub={`Seal ${check?.seal_number ?? ""} · ${check?.weight_kg ?? r.weight_kg} kg`} />
        <section className="rounded-3xl bg-brass p-5">
          <p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-ink/80">HAVE A GOOD FLIGHT</p>
          <p className="mt-1 font-body text-[15px] text-ink">Tap when you board so EBAN knows it's on the way.</p>
          <button type="button" disabled={p.busy} onClick={p.onBoarding} className="mt-3 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-ink font-body text-[16px] font-extrabold text-paper disabled:opacity-60"><Plane className="h-4 w-4" aria-hidden /> I'm boarding</button>
        </section>
        <p className={`${card} p-4 font-body text-[14px] text-ink`}><b>Keep the seal intact.</b> If anything happens to the parcel, chat with your EBAN agent straight away.</p>
      </>
    );
  } else {
    // T9 · hand it to EBAN at arrivals (the agent checks the seal and takes a photo)
    stage = (
      <>
        <section className="rounded-3xl bg-ink p-5 text-paper">
          <p className="font-body text-[12px] font-extrabold tracking-[0.12em] text-brass">HAND IT TO EBAN</p>
          <p className="mt-1 font-display text-[26px] leading-tight">{pts.arrival.note}</p>
          <p className="mt-1 flex items-start gap-1.5 font-body text-[14px] text-paper/80"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brass" aria-hidden />{pts.arrival.place}</p>
          {pts.arrival.directions && <p className="mt-1 pl-[22px] font-body text-[13px] text-paper/70">{pts.arrival.directions}</p>}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <a href={mapsHref(pts.arrival.place ?? "SSR International Airport", pts.arrival.maps_url)} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center rounded-xl bg-brass font-body text-[14px] font-bold text-ink">Open in Maps</a>
            <a href={telHref(agent.phone)} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-white/10 font-body text-[14px] font-bold text-paper"><Phone className="h-4 w-4" aria-hidden /> {agent.named ? `Call ${agent.name}` : "Call the agent"}</a>
          </div>
          {check?.status === "with_traveler" && <MeetHere requestId={r.id} check={check} stage="arrivals" />}
        </section>
        <section>
          <p className={smallCaps}>At the handover</p>
          <ol className="mt-2">
            {[["Show your ID", "The EBAN agent checks it's you."], ["Hand over the sealed parcel", `The agent checks seal ${check?.seal_number ?? ""}, weighs it and takes a photo.`], ["You're paid", `${earn} goes to your bank account.`]].map(([a, b], i) => (
              <li key={a} className="flex gap-3 border-b border-line py-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink font-body text-[12px] font-bold text-brass">{i + 1}</span><span><b className="block font-body text-[16px] text-ink">{a}</b><span className="font-body text-[14px] text-slate">{b}</span></span></li>
            ))}
          </ol>
        </section>
      </>
    );
  }

  return (
    <>
    <DesktopBar sub="Traveler" back="/traveler" backLabel="Your trips" />
    <main className={journeyMain}>
      <div className="lg:hidden"><KenteBar /></div>
      <div className="flex items-center justify-between px-5 pb-1.5 pt-3 lg:hidden">
        <Link to="/traveler" aria-label="Back to your trips" className="-ml-2 flex h-11 w-11 items-center justify-center text-ink"><ArrowLeft className="h-6 w-6" /></Link>
        <span className="rounded-full bg-[#F5EFE3] px-2.5 py-1 font-body text-[12px] font-bold text-ink">Step {current + 1} of 6</span>
      </div>
      <JourneyColumns
        step={`Step ${current + 1} of 6`}
        summary={
        <section className={`${card} p-4`}>
          <div className="flex items-start justify-between">
            <div>
              <p className={smallCaps}>{r.item_type} · {r.weight_kg} kg{check?.seal_number ? " · sealed" : ""}</p>
              <p className="font-body text-[22px] font-bold text-ink">{code3(r.origin_city)} <span className="text-brass">→</span> {code3(r.destination_city)}</p>
              <p className="font-body text-[13px] text-slate">Your flight · {shortDay(r.preferred_date)}</p>
            </div>
            <div className="text-right"><p className={smallCaps}>You earn</p><p className="font-display text-[28px] leading-none text-forest">{earn}</p></div>
          </div>
          <div className="mt-3"><EbanAgentBar requestId={r.id} stage={check?.status} onChat={() => setChat(true)} /></div>
        </section>
        }
        main={<div className="mt-4 space-y-4 lg:mt-0">{stage}</div>}
        steps={<StepsList steps={steps} current={current} />}
        after={IN_FLIGHT.includes(s) ? <div className="mt-6 text-center"><ReportIssueButton requestId={r.id} onDone={p.reload} /></div> : null}
      />
      <EbanChatSheet requestId={r.id} open={chat} onOpenChange={setChat} />
    </main>
    </>
  );
};
