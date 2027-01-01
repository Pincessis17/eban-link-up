import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useNavigate, Link, useSearchParams, useLocation } from "react-router-dom";
import { MessageCircle, Package, Wallet, PackageCheck, Plane, Trophy, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { TravelerNav } from "@/components/TravelerNav";
import { SignaturePad } from "@/components/SignaturePad";
import { ProfileLink } from "@/components/ProfileLink";
import { PayoutReminder } from "@/components/PayoutPrompt";
import { PriceChangeCard } from "@/components/PriceChangeCard";
import { RequestMessages } from "@/components/RequestMessages";
import { ItemPhotosStrip } from "@/components/ItemPhotos";
import { MeetingSummary } from "@/components/MeetingPlaces";
import { dayReached, useMeetings } from "@/lib/meetings";
import { useCalls } from "@/components/CallProvider";
import { CallButton } from "@/components/CallButton";
import { CantTakeParcel } from "@/components/CantTakeParcel";
import { EvidencePicker } from "@/components/EvidencePicker";
import { EvidenceGallery } from "@/components/EvidenceGallery";
import { RateCounterparty } from "@/components/RateCounterparty";
import { ReportIssueButton } from "@/components/ReportIssueButton";
import { IN_FLIGHT, CHAT_OPEN_STATUSES, errMsg, autoReleaseDate } from "@/lib/marketplace";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { usePricing } from "@/lib/pricing";
import { TravellerRecipientCard, DeliveryCodeForm } from "@/components/HandoverCard";
import { useParcelCheck, TravelerCollect, ArrivalsHandIn, CheckedReport } from "@/components/ParcelCheck";
import { useCurrency } from "@/lib/currency";
import { TravelerCheckedParcel } from "@/pages/traveler/TravelerCheckedParcel";
import { JourneyMap, StepPage, StepUnlocked, ChatScreen, useJustDone, journeyStates, PriceSplit, OpenChatButton, Note, type JourneyStep } from "@/components/Journey";

interface DeliveryRequest {
  id: string;
  delivered_at?: string | null;
  origin_country: string;
  origin_city: string;
  destination_country: string;
  destination_city: string;
  item_type: string;
  item_description?: string | null;
  weight_kg: number;
  item_value: number;
  preferred_date: string | null;
  status: string;
  special_handling_flags: string[];
  agreed_price: number | null;
  offered_price: number | null;
  handling_fee?: number | null;
  handover_mode?: "eban_checked" | "direct" | null;
}

interface Counterparty {
  first_name: string;
  my_rating: number | null;
}

interface MatchDetail {
  id: string;
  status: string;
  delivery_requests: DeliveryRequest | null;
}

interface Payout {
  id: string;
  amount: number;
  status: string;
  received_confirmed_at: string | null;
  not_received_at: string | null;
}

const PAID_PLUS = ["paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered", "completed"];
const COLLECTED = ["handed_to_traveller", "in_transit", "delivered", "completed"];
const DELIVERED = ["delivered", "completed"];

const btnGold = "w-full min-h-[52px] rounded-2xl bg-gold font-body font-bold text-[15px] text-ink hover:brightness-105 disabled:opacity-50";
const btnLine = "w-full min-h-[52px] rounded-2xl border border-border bg-card font-body font-bold text-[15px] text-ink hover:bg-secondary disabled:opacity-50";

const TravelerRequestDetail = () => {
  const pricing = usePricing();
  const { startCall } = useCalls();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { fmt } = useCurrency();
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showSignature, setShowSignature] = useState(false);
  const [counterparty, setCounterparty] = useState<Counterparty | null>(null);
  const [photoKinds, setPhotoKinds] = useState<string[]>([]);
  const [payout, setPayout] = useState<Payout | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const { data: matchData } = await supabase
      .from("matches")
      .select("id, status, delivery_requests(*)")
      .eq("id", id)
      .maybeSingle();
    setMatch(matchData as unknown as MatchDetail);

    if (matchData?.delivery_requests) {
      const reqId = (matchData.delivery_requests as unknown as DeliveryRequest).id;
      const [{ data: cp }, { data: ev }, { data: po }] = await Promise.all([
        supabase.rpc("get_request_counterparty", { p_request_id: reqId }),
        (supabase as any).from("request_evidence").select("kind").eq("request_id", reqId),
        (supabase as any).from("payouts").select("id, amount, status, received_confirmed_at, not_received_at").eq("request_id", reqId).maybeSingle(),
      ]);
      setCounterparty(cp?.[0] ?? null);
      setPhotoKinds(((ev ?? []) as { kind: string }[]).map((e) => e.kind));
      setPayout((po as Payout | null) ?? null);
    }
    setLoading(false);
  }, [id]);
  useLiveRefresh(load);

  useEffect(() => {
    load();
  }, [load]);

  const request = match?.delivery_requests;

  const handleAccept = async () => {
    if (!match || !request) return;
    setBusy(true);
    // The request first: it's the one with rules (photos needed), so a refusal leaves nothing half accepted.
    const { error: reqError } = await supabase.from("delivery_requests").update({ status: "accepted_by_traveller" }).eq("id", request.id);
    const { error: matchError } = reqError ? { error: null } : await supabase.from("matches").update({ status: "accepted" }).eq("id", match.id);
    setBusy(false);
    if (matchError || reqError) {
      toast({ title: "Couldn't accept", description: errMsg(reqError ?? matchError, "Try again."), variant: "destructive" });
      return;
    }
    load();
  };

  const handleDecline = async () => {
    if (!match) return;
    setBusy(true);
    const { error } = await supabase.rpc("decline_match", { p_match_id: match.id });
    setBusy(false);
    if (error) {
      toast({ title: "Error", description: errMsg(error, "Couldn't decline the request. Try again."), variant: "destructive" });
      return;
    }
    navigate("/traveler/requests");
  };

  const askPhoto = async () => {
    if (!request) return;
    setBusy(true);
    const { error } = await (supabase as any).rpc("ask_clearer_photo", { p_request: request.id });
    setBusy(false);
    if (error) return toast({ title: "Couldn't ask", description: errMsg(error), variant: "destructive" });
    toast({ title: "We asked the sender", description: "You'll get a notification when they add photos." });
  };

  const advanceStatus = async (nextStatus: string, extra: Record<string, unknown> = {}) => {
    if (!request) return;
    setBusy(true);
    const { error } = await supabase.from("delivery_requests").update({ status: nextStatus, ...extra }).eq("id", request.id);
    setBusy(false);
    if (error) {
      toast({ title: "Error", description: errMsg(error, "Couldn't update the status. Try again."), variant: "destructive" });
      return;
    }
    load();
  };

  const handleSignatureCapture = async (blob: Blob) => {
    if (!request || !user) return;
    setBusy(true);
    const path = `${user.id}/${request.id}-${Date.now()}.png`;
    const { error: uploadError } = await supabase.storage.from("handoff-signatures").upload(path, blob, {
      contentType: "image/png",
    });
    if (uploadError) {
      setBusy(false);
      toast({ title: "Error", description: "Couldn't save your signature. Try again.", variant: "destructive" });
      return;
    }
    setBusy(false);
    setShowSignature(false);
    await advanceStatus("handed_to_traveller", {
      handed_to_traveller_at: new Date().toISOString(),
      handoff_signature_url: path,
    });
  };

  const answerPayout = async (received: boolean) => {
    if (!payout) return;
    setBusy(true);
    const { error } = await (supabase as any).rpc("confirm_payout_received", { p_payout_id: payout.id, p_received: received });
    setBusy(false);
    if (error) {
      toast({ title: "Couldn't save that", description: errMsg(error), variant: "destructive" });
      return;
    }
    toast({ title: received ? "Great, all done!" : "Thanks. EBAN will check the transfer and get back to you." });
    load();
  };

  // ----- The journey -----
  const s = request?.status ?? "";
  const meetings = useMeetings(request?.id, request?.handover_mode === "direct" && CHAT_OPEN_STATUSES.includes(s));
  const stepParam = params.get("step");
  const name = counterparty?.first_name ?? "the sender";
  const Name = counterparty?.first_name ?? "The sender";
  const price = request ? request.agreed_price ?? request.offered_price : null;
  const handling = Number(request?.handling_fee ?? 0);
  const accepted = match?.status === "accepted";

  const checkedMode = request?.handover_mode === "eban_checked";
  const { check } = useParcelCheck(request?.id, checkedMode && PAID_PLUS.includes(s), s);
  const allSteps: JourneyStep[] = [
    { key: "chat", title: "Agree where to meet", sub: meetings.bothAgreed ? "Both places agreed" : `In the chat with ${name}`, done: meetings.bothAgreed || COLLECTED.includes(s), soft: true, icon: MessageCircle },
    { key: "accept", title: "Accept the parcel", sub: checkedMode ? "EBAN checks it for you" : "Check what's inside", done: accepted, icon: Package },
    { key: "pay", title: `${Name} pays`, sub: "EBAN holds the money", done: PAID_PLUS.includes(s), icon: Wallet },
    { key: "collect", title: "Collect the parcel", sub: "Check it, take a photo", done: COLLECTED.includes(s), icon: PackageCheck },
    { key: "deliver", title: "Deliver it", sub: "Photo and delivery code", done: DELIVERED.includes(s), icon: Plane },
    { key: "airport", title: "Collect at the airport", sub: s === "paid" ? "EBAN is checking it" : "From your EBAN agent", done: COLLECTED.includes(s), icon: ShieldCheck },
    { key: "fly", title: "Fly", sub: "Tap when you set off", done: ["in_transit", ...DELIVERED].includes(s), icon: Plane },
    { key: "arrivals", title: "Hand to EBAN at arrivals", sub: "Right after you land", done: DELIVERED.includes(s), icon: PackageCheck },
    { key: "paid", title: `Get paid ${fmt(price)}`, sub: payout?.received_confirmed_at ? "Received" : "The finish line", done: !!payout?.received_confirmed_at, icon: Trophy, finish: true },
  ];
  // No agent: the chat opens once the sender has paid, so it comes after that step.
  const steps = checkedMode
    ? allSteps.filter((x) => !["chat", "collect", "deliver"].includes(x.key))
    : ["accept", "pay", "chat", "collect", "deliver", "paid"].map((k) => allSteps.find((x) => x.key === k)!);
  const chatIdx = steps.findIndex((x) => x.key === "chat");
  const { states, current: currentIdx } = journeyStates(steps);
  const openIdx = stepParam ? Math.max(0, steps.findIndex((x) => x.key === stepParam)) : -1;
  // The chat is always reachable, whatever step you're on.
  const viewing = openIdx >= 0 && (states[openIdx] !== "locked" || steps[openIdx].key === "chat") ? openIdx : -1;
  const [justDone, clearJustDone] = useJustDone(!loading && viewing >= 0 ? steps[viewing].key : null, viewing >= 0 ? steps[viewing].done : false);

  const location = useLocation();
  const mapScroll = useRef(0);
  /**
   * Moving between the map and the steps. Steps opened from the map go on top of it in the history, and
   * "Back to map" goes back to that same entry, so the phone's back button never returns to the chat.
   * The map comes back where you left it.
   */
  const goTo = (i: number | null) => {
    clearJustDone();
    setShowSignature(false);
    const fromMap = viewing < 0;
    if (viewing < 0) mapScroll.current = window.scrollY;
    if (i == null) {
      if ((location.state as { fromMap?: boolean } | null)?.fromMap) navigate(-1);
      else setParams({}, { replace: true });
      return;
    }
    if (fromMap) setParams({ step: steps[i].key }, { state: { fromMap: true } });
    else setParams({ step: steps[i].key }, { replace: true, state: location.state });
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    if (viewing < 0 && !loading) window.requestAnimationFrame(() => window.scrollTo(0, mapScroll.current));
  }, [viewing, loading]);
  const nextHint = (i: number) => (states[i + 1] === "locked" ? `Opens after "${steps[currentIdx]?.title}"` : undefined);

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <TravelerNav />
        <div className="text-center py-16 font-body text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (!match || !request) {
    return (
      <div className="min-h-screen bg-background">
        <TravelerNav />
        <div className="text-center py-16 px-6 font-body text-muted-foreground">
          <p>We couldn't find this request. It may have been cancelled or taken by someone else.</p>
          <Link to="/traveler/requests" className="inline-flex items-center justify-center min-h-[44px] mt-4 px-5 rounded-lg border border-border text-foreground font-display text-sm font-semibold hover:bg-secondary transition-colors">
            Back to your bookings
          </Link>
        </div>
      </div>
    );
  }

  if (match.status === "rejected") {
    return (
      <div className="min-h-screen bg-background">
        <TravelerNav />
        <div className="text-center py-16 px-6 font-body text-muted-foreground">
          <p>You declined this request.</p>
          <Link to="/traveler/requests" className="inline-flex items-center justify-center min-h-[44px] mt-4 px-5 rounded-lg border border-border text-foreground font-display text-sm font-semibold hover:bg-secondary transition-colors">
            Back to your bookings
          </Link>
        </div>
      </div>
    );
  }

  // EBAN-checked parcels: one screen per stage, as in the mockups. No chat with the sender.
  if (checkedMode) {
    return (
      <div className="min-h-screen bg-[#FBF7EF]">
        <TravelerCheckedParcel
          request={request as any}
          matchStatus={match.status}
          price={price}
          check={check}
          payout={payout}
          myRating={counterparty?.my_rating ?? null}
          busy={busy}
          onAccept={handleAccept}
          onDecline={handleDecline}
          onBoarding={() => advanceStatus("in_transit")}
          onPayoutAnswer={answerPayout}
          reload={load}
        />
      </div>
    );
  }

  // In the corner on every page except the chat step itself; tapping it opens the chat step.
  const chat = viewing === chatIdx || !CHAT_OPEN_STATUSES.includes(request.status) ? null : (
    <RequestMessages requestId={request.id} status={request.status} otherName={counterparty?.first_name} raised={viewing >= 0} onOpenPage={() => goTo(chatIdx)} />
  );

  const parcelFacts = (
    <div className="rounded-2xl border border-border bg-card p-4 font-body">
      <div className="grid grid-cols-2 gap-3">
        <div><p className="text-xs text-muted-foreground">Item</p><p className="text-sm font-semibold text-ink capitalize">{request.item_type}</p></div>
        <div><p className="text-xs text-muted-foreground">Weight</p><p className="text-sm font-semibold text-ink">{request.weight_kg} kg</p></div>
        <div><p className="text-xs text-muted-foreground">Declared value</p><p className="text-sm font-semibold text-ink">${request.item_value}</p></div>
        <div><p className="text-xs text-muted-foreground">Needed by</p><p className="text-sm font-semibold text-ink">{request.preferred_date ? new Date(request.preferred_date).toLocaleDateString() : "Flexible"}</p></div>
      </div>
      {request.item_description && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-xs text-muted-foreground mb-1">What {name} says is inside</p>
          <p className="text-sm text-ink whitespace-pre-line">{request.item_description}</p>
        </div>
      )}
      {request.special_handling_flags?.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {request.special_handling_flags.map((f) => (
            <span key={f} className="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold bg-earth text-gold-light capitalize">{f.replace(/_/g, " ")}</span>
          ))}
        </div>
      )}
    </div>
  );

  const split = <PriceSplit view="traveler" price={price} total={null} senderName={counterparty?.first_name} />;
  const reportIssue = IN_FLIGHT.includes(request.status) && (
    <div className="text-center pt-2"><ReportIssueButton requestId={request.id} onDone={load} /></div>
  );

  // ----- The map -----
  if (viewing < 0) {
    const banner =
      request.status === "disputed" ? (
        <div className="rounded-2xl bg-[#3A1512] border border-[#B3261E] p-4 font-body text-sm">A dispute is open. The payment stays held while EBAN reviews it.</div>
      ) : request.status === "cancelled" ? (
        <div className="rounded-2xl bg-[#1C222E] border border-[#3A4150] p-4 font-body text-sm">This request was cancelled. Nothing more to do here.</div>
      ) : null;
    return (
      <div className="min-h-screen bg-ink">
        <TravelerNav />
        <JourneyMap
          backTo="/traveler/requests"
          backLabel="Back to your bookings"
          title={request.item_type}
          photo="suitcase"
          subtitle={`${request.weight_kg} kg · ${request.origin_city} → ${request.destination_city} · with ${Name}`}
          people={
            counterparty && (
              <div className="flex flex-wrap items-center gap-3 [&_a]:text-gold [&_button]:text-gold">
                <ProfileLink requestId={request.id} name={counterparty.first_name} />
                {CHAT_OPEN_STATUSES.includes(s) && <CallButton requestId={request.id} meetings={meetings} name={counterparty.first_name} />}
              </div>
            )
          }
          banner={banner}
          steps={steps}
          onOpen={(i) => goTo(i)}
          footer={IN_FLIGHT.includes(request.status) && <div className="[&_button]:text-[#B9B2A4]"><ReportIssueButton requestId={request.id} onDone={load} /></div>}
        />
        {chat}
      </div>
    );
  }

  // ----- One step -----
  const step = steps[viewing];
  const next = viewing + 1 < steps.length ? viewing + 1 : null;
  const nextOpen = next != null && states[next] !== "locked";
  const common = {
    index: viewing,
    total: steps.length,
    onMap: () => goTo(null),
    onNext: next != null ? () => goTo(next) : undefined,
    nextOpen,
  };

  let page: React.ReactNode;
  switch (step.key) {
    case "chat":
      page = (
        <ChatScreen
          name={counterparty?.first_name ?? "The sender"}
          index={viewing}
          total={steps.length}
          onMap={() => goTo(null)}
          onNext={next != null ? () => goTo(next) : undefined}
          nextOpen={nextOpen}
          nextHint={nextHint(viewing)}
          onCall={meetings.callsOpen ? () => startCall(request.id, counterparty?.first_name ?? "them") : undefined}
          callLocked={!meetings.callsOpen}
          callHint={meetings.callHint}
          priceBar={pricing.allowPriceChanges && <PriceChangeCard compact requestId={request.id} role="traveller" requestStatus={request.status} price={price} handling={handling} otherName={counterparty?.first_name} onChanged={load} />}
        >
          <RequestMessages requestId={request.id} status={request.status} otherName={counterparty?.first_name} variant="page" tripDate={request.preferred_date} />
        </ChatScreen>
      );
      break;
    case "accept":
      page = (
        <StepPage
          {...common}
          title="Accept the parcel"
          intro={accepted ? <>You accepted. Next, {name} pays EBAN.</> : <>Only accept what you're happy to carry.</>}
          primary={
            !accepted ? (
              <button type="button" onClick={handleAccept} disabled={busy} className="flex-1 min-h-[52px] rounded-2xl bg-gold font-body font-bold text-[15px] text-ink disabled:opacity-50">
                Accept parcel
              </button>
            ) : undefined
          }
        >
          <PayoutReminder />
          {parcelFacts}
          <div className="rounded-2xl border border-border bg-card p-4">
            <ItemPhotosStrip requestId={request.id} label={`${Name}'s photos of the items`} empty={`${Name} hasn't added photos yet. You can accept once they do.`} refreshKey={photoKinds.join(",")} />
            {!accepted && <button type="button" onClick={askPhoto} disabled={busy} className="mt-3 min-h-11 font-body text-[14px] font-bold text-brass-deep underline disabled:opacity-50">Ask for a clearer photo</button>}
          </div>
          {!accepted && <Note tone="gold" title="There is no EBAN agent on this parcel">You meet {name} and check everything yourself before you take it. Customs treats you as responsible for what is in your luggage.</Note>}
          {split}
          {!accepted && (
            <button type="button" onClick={handleDecline} disabled={busy} className={btnLine}>
              Decline
            </button>
          )}
        </StepPage>
      );
      break;
    case "pay":
      page = (
        <StepPage
          {...common}
          title={`${Name} pays`}
          intro={step.done ? <>{Name} has paid. EBAN is holding the money until the parcel arrives.</> : <>Waiting for {name} to pay EBAN. Don't take the parcel until this step is done.</>}
        >
          {split}
          {!step.done && <PriceChangeCard requestId={request.id} role="traveller" requestStatus={request.status} price={price} handling={handling} otherName={counterparty?.first_name} onChanged={load} />}
          {!step.done && <Note tone="gold" title="Nothing to do here yet">We'll send you a notification the moment EBAN confirms the payment. This step opens the next one by itself.</Note>}
          {!step.done && request.status === "accepted_by_traveller" && <CantTakeParcel requestId={request.id} paid={false} senderName={counterparty?.first_name} />}
          {step.done && <OpenChatButton name={counterparty?.first_name} />}
        </StepPage>
      );
      break;
    case "collect": {
      const canCollect = ["paid", "dropped_off"].includes(request.status);
      page = (
        <StepPage
          {...common}
          title="Collect the parcel"
          intro={step.done ? <>You have the parcel. Next, deliver it.</> : <>Check inside, take a photo, then sign to confirm you have it.</>}
        >
          {canCollect && (
            <Note tone="gold" title="Before you take it">
              <ul className="list-disc pl-5 space-y-1">
                <li>Ask {name} to open it, and look inside yourself.</li>
                <li>Check every item against the list and photos below. If something isn't on the list, don't take it.</li>
                <li>Check the weight: it should be about {request.weight_kg} kg.</li>
                <li>Don't take anything sealed that you can't check.</li>
              </ul>
            </Note>
          )}
          {canCollect && <MeetingSummary m={meetings} leg="dropoff" />}
          {canCollect && (
            <div className="rounded-2xl border border-border bg-card p-4">
              <p className="mb-3 font-body text-sm text-ink">{request.item_description}</p>
              <ItemPhotosStrip requestId={request.id} label={`${Name}'s photos of the items`} />
            </div>
          )}
          {canCollect && !photoKinds.includes("handover_photo") && (
            <EvidencePicker
              requestId={request.id}
              kind="handover_photo"
              title="1. Photo of the parcel"
              hint="Once you've checked it, take a clear photo showing its condition. The sender and EBAN get a copy, which protects you both."
              buttonLabel="Save photo"
              onUploaded={load}
            />
          )}
          {canCollect && photoKinds.includes("handover_photo") && !showSignature && (
            <button type="button" onClick={() => setShowSignature(true)} disabled={busy} className={btnGold}>
              2. I checked everything: sign to confirm
            </button>
          )}
          {canCollect && photoKinds.includes("handover_photo") && showSignature && (
            <SignaturePad onCapture={handleSignatureCapture} onCancel={() => setShowSignature(false)} />
          )}
          <EvidenceGallery requestId={request.id} refreshKey={photoKinds.join(",")} hideItemPhotos />
          {canCollect && <CantTakeParcel requestId={request.id} paid atDropOff={dayReached(meetings.find("dropoff", "agreed"))} senderName={counterparty?.first_name} />}
          {canCollect && <CallButton requestId={request.id} meetings={meetings} name={counterparty?.first_name} />}
          {reportIssue}
        </StepPage>
      );
      break;
    }
    case "airport":
      page = (
        <StepPage
          {...common}
          title="Collect at the airport"
          intro={step.done ? <>You have the sealed parcel.</> : request.status === "paid" ? <>EBAN is checking the parcel. Your code works once it's sealed.</> : <>Checked and sealed. Show your code to your EBAN agent.</>}
        >
          {!step.done && <TravelerCollect check={check} />}
          <CheckedReport check={check} slipFor={request.id} />
          {reportIssue}
        </StepPage>
      );
      break;
    case "fly":
      page = (
        <StepPage
          {...common}
          title="Fly"
          intro={step.done ? <>Safe flight! Hand it to EBAN when you land.</> : <>Keep it sealed. Tap when you set off.</>}
          primary={
            request.status === "handed_to_traveller" ? (
              <button type="button" onClick={() => advanceStatus("in_transit")} disabled={busy} className="flex-1 min-h-[52px] rounded-2xl bg-gold font-body font-bold text-[15px] text-ink disabled:opacity-50">
                I'm on my way
              </button>
            ) : undefined
          }
        >
          <ArrivalsHandIn check={check} />
          {reportIssue}
        </StepPage>
      );
      break;
    case "arrivals":
      page = (
        <StepPage
          {...common}
          title="Hand to EBAN at arrivals"
          intro={step.done ? <>EBAN has it. Your money is on its way.</> : <>EBAN checks the seal and weight, then pays you.</>}
        >
          <ArrivalsHandIn check={check} />
          {reportIssue}
        </StepPage>
      );
      break;
    case "deliver":
      page = (
        <StepPage
          {...common}
          title="Deliver it"
          intro={
            step.done ? <>Delivered. Well done!</> : request.status === "handed_to_traveller" ? <>When you set off on your trip, tell {name} you're on your way.</> : <>Hand the parcel to the recipient, take a photo, then enter the 4-digit code they give you.</>
          }
          primary={
            request.status === "handed_to_traveller" ? (
              <button type="button" onClick={() => advanceStatus("in_transit")} disabled={busy} className="flex-1 min-h-[52px] rounded-2xl bg-gold font-body font-bold text-[15px] text-ink disabled:opacity-50">
                I'm on my way
              </button>
            ) : undefined
          }
        >
          {!step.done && <MeetingSummary m={meetings} leg="pickup" />}
          <TravellerRecipientCard requestId={request.id} status={request.status} />
          {!step.done && <CallButton requestId={request.id} meetings={meetings} name={counterparty?.first_name} />}
          {request.status === "in_transit" &&
            (!photoKinds.includes("delivery_photo") ? (
              <EvidencePicker
                requestId={request.id}
                kind="delivery_photo"
                title="Photo at delivery"
                hint="Take a photo of the parcel as you hand it to the recipient. It's your proof of delivery."
                buttonLabel="Save photo"
                onUploaded={load}
              />
            ) : (
              <DeliveryCodeForm
                requestId={request.id}
                onDone={load}
                fallback={
                  <button onClick={() => advanceStatus("delivered")} disabled={busy} className={btnGold}>
                    Mark as delivered
                  </button>
                }
              />
            ))}
          <EvidenceGallery requestId={request.id} refreshKey={photoKinds.join(",")} />
          {reportIssue}
        </StepPage>
      );
      break;
    default: {
      // Get paid
      const amount = fmt(payout?.amount ?? price);
      page = (
        <StepPage {...common} title={`Get paid ${fmt(price)}`} intro={checkedMode ? <>EBAN pays you once it has the parcel at arrivals.</> : <>The finish line. EBAN sends your money once {name} confirms the parcel arrived.</>}>
          {!checkedMode && request.status === "delivered" && (
            <Note tone="gold" title={`Waiting for ${name} to confirm`}>
              Then {fmt(price)} is released to you.
              {autoReleaseDate(request.delivered_at) && <> If they don't respond, it's released automatically on {autoReleaseDate(request.delivered_at)}.</>}
            </Note>
          )}
          {(request.status === "completed" || (checkedMode && request.status === "delivered")) && (!payout || ["pending", "processing"].includes(payout.status)) && (
            <Note tone="gold" title={`EBAN is sending you ${amount}`}>
              {checkedMode ? "EBAN has the parcel." : `${Name} confirmed it arrived.`} EBAN sends it to your payout details, usually within 2 working days.{" "}
              <Link to="/traveler/earnings" className="underline text-ink">Check your payout details</Link>
            </Note>
          )}
          {payout?.status === "paid" && !payout.received_confirmed_at && !payout.not_received_at && (
            <div className="rounded-3xl bg-ink text-[#FAF6EE] p-5 font-body">
              <p className="text-xs font-bold tracking-[.08em] text-gold">EBAN SENT YOUR MONEY</p>
              <p className="font-display text-2xl mt-2">Did the {amount} reach you?</p>
              <p className="text-sm text-[#B9B2A4] mt-1">Check your mobile money or bank, then tell us.</p>
              <div className="flex gap-3 mt-5">
                <button type="button" onClick={() => answerPayout(true)} disabled={busy} className="flex-1 min-h-[52px] rounded-2xl bg-gold text-ink font-bold disabled:opacity-50">
                  Yes, I got it
                </button>
                <button type="button" onClick={() => answerPayout(false)} disabled={busy} className="flex-1 min-h-[52px] rounded-2xl border border-[#3A4150] font-bold disabled:opacity-50">
                  Not yet
                </button>
              </div>
            </div>
          )}
          {payout?.status === "paid" && payout.not_received_at && !payout.received_confirmed_at && (
            <Note tone="gold" title="EBAN is checking the transfer">
              You told us the money hasn't arrived. We'll check and message you. If it turns up, tell us here.
              <button type="button" onClick={() => answerPayout(true)} disabled={busy} className={`${btnGold} mt-3`}>
                It's arrived now
              </button>
            </Note>
          )}
          {payout?.status === "failed" && <Note tone="red" title="The transfer didn't go through">EBAN will fix it and try again. Check your payout details are right.</Note>}
          {payout?.received_confirmed_at && <Note tone="green" title="All done">You got {amount}. Thank you for carrying!</Note>}
          {request.status === "completed" && (
            <RateCounterparty requestId={request.id} existingRating={counterparty?.my_rating ?? null} who={counterparty?.first_name ?? "the sender"} onDone={load} />
          )}
          {reportIssue}
        </StepPage>
      );
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <TravelerNav />
      {page}
      {chat}
      {justDone && (
        <StepUnlocked
          title={`${step.title}: done`}
          nextTitle={next != null ? steps[next].title : undefined}
          onNext={next != null ? () => goTo(next) : undefined}
          onMap={() => goTo(null)}
        />
      )}
    </div>
  );
};

export default TravelerRequestDetail;
