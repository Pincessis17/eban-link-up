import { Link } from "react-router-dom";
import { Check, Wallet, ChevronRight } from "lucide-react";
import { useTravellerProfile } from "@/hooks/useTravellerProfile";
import { EbanWordmark } from "@/components/Brand";

/** True once the traveler has told EBAN where to send their money (null while loading). */
export function useHasPayoutDetails(): boolean | null {
  const { travellerProfile, loading } = useTravellerProfile();
  if (loading || !travellerProfile) return null;
  return Boolean(travellerProfile.payout_method && travellerProfile.payout_account_number);
}

const STRIPE = { background: "repeating-linear-gradient(90deg,#A33327 0 18px,#D9A62A 18px 30px,#1F5B40 30px 44px,#0C1119 44px 50px)" };

/** Right after posting a trip (mockup T3): it's live, and the way to find parcels already waiting. */
export const TripLiveScreen = ({ route, onDone }: { route: string; onDone: () => void }) => {
  const has = useHasPayoutDetails();
  return (
    <div role="dialog" aria-modal="true" aria-label="Your trip is live" className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#FBF7EF] text-ink">
      <div className="h-1.5 shrink-0" style={STRIPE} />
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pb-8 pt-4">
        <div className="flex items-center justify-between py-1">
          <EbanWordmark className="h-9" label />
          <button type="button" onClick={onDone} className="min-h-11 font-body text-[14px] font-bold underline">Done</button>
        </div>
        <span className="mt-6 flex h-[70px] w-[70px] items-center justify-center rounded-full bg-forest text-paper"><Check className="h-8 w-8" strokeWidth={3} aria-hidden /></span>
        <h1 className="mt-5 font-display text-[32px] leading-tight">Your trip is live.</h1>
        <p className="mt-1 font-body text-[15px] text-slate">Senders on {route} can book your space now. We'll notify you when someone does.</p>
        {has === false && (
          <Link to="/traveler/earnings#payout" onClick={onDone} className="mt-5 flex items-center gap-3 rounded-2xl border-2 border-brass bg-[#FFF3D6] px-4 py-3 font-body">
            <Wallet className="h-5 w-5 shrink-0 text-brass-deep" aria-hidden />
            <span className="flex-1 text-[14px]"><b>Add your bank details</b><br /><span className="text-slate">So EBAN can pay you after your first parcel.</span></span>
            <ChevronRight className="h-5 w-5" aria-hidden />
          </Link>
        )}
        <div className="mt-5 flex items-center gap-3 rounded-2xl border border-line bg-white p-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FFF3D6] text-brass-deep" aria-hidden>🔍</span>
          <span className="font-body text-[14px]"><b className="block text-[15px]">Don't want to wait?</b><span className="text-slate">Parcels are already waiting for a traveler.</span></span>
        </div>
        <Link to="/traveler/browse" onClick={onDone} className="mt-4 flex h-[52px] items-center justify-center rounded-xl bg-ink font-body text-[16px] font-extrabold text-paper">Find parcels to carry →</Link>
        <button type="button" onClick={onDone} className="mt-2 min-h-11 font-body text-[14px] font-bold text-slate">See my trips</button>
      </div>
    </div>
  );
};

/** A small gold reminder until payout details exist. Renders nothing once they do. */
export const PayoutReminder = ({ className = "" }: { className?: string }) => {
  const has = useHasPayoutDetails();
  if (has !== false) return null;
  return (
    <Link
      to="/traveler/earnings#payout"
      className={`flex items-center gap-3 rounded-2xl bg-gold/15 border-2 border-gold px-4 min-h-[56px] font-body text-ink hover:bg-gold/25 ${className}`}
    >
      <Wallet className="w-5 h-5 text-gold-dark shrink-0" aria-hidden />
      <span className="flex-1 text-sm font-semibold">Add where we send your money</span>
      <ChevronRight className="w-5 h-5 shrink-0" aria-hidden />
    </Link>
  );
};
