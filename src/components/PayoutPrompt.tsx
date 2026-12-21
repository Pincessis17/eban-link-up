import { Link } from "react-router-dom";
import { Check, Wallet, ChevronRight } from "lucide-react";
import { useTravellerProfile } from "@/hooks/useTravellerProfile";

/** True once the traveler has told EBAN where to send their money (null while loading). */
export function useHasPayoutDetails(): boolean | null {
  const { travellerProfile, loading } = useTravellerProfile();
  if (loading || !travellerProfile) return null;
  return Boolean(travellerProfile.payout_method && travellerProfile.payout_account_number);
}

const STRIPE = { background: "repeating-linear-gradient(90deg, hsl(var(--ink)) 0 18px, #D4A017 18px 30px, #1F7A4D 30px 44px, #B3261E 44px 52px)" };

/** Right after posting a trip: a celebration, and (if missing) the one thing still needed — payout details. */
export const TripLiveScreen = ({ route, onDone }: { route: string; onDone: () => void }) => {
  const has = useHasPayoutDetails();
  return (
    <div role="dialog" aria-modal="true" aria-label="Your trip is live" className="fixed inset-0 z-50 bg-ink text-[#FAF6EE] flex flex-col overflow-y-auto">
      <div className="h-1.5 shrink-0" style={STRIPE} />
      <div className="flex-1 mx-auto w-full max-w-md px-6 pt-12 pb-8 flex flex-col gap-6">
        <div className="w-20 h-20 rounded-full bg-gold border-4 border-[#F3D57A] flex items-center justify-center self-center">
          <Check className="w-10 h-10 text-ink" strokeWidth={3} aria-hidden />
        </div>
        <div className="text-center">
          <h1 className="font-display text-[32px] leading-tight">Your trip is live</h1>
          <p className="font-body text-[15px] text-[#B9B2A4] mt-1">{route}</p>
        </div>
        {has === false && (
          <div className="rounded-3xl bg-[#FAF6EE] text-ink p-5 border-[3px] border-gold">
            <p className="font-body text-[12px] font-bold tracking-[0.12em] text-gold-dark">ONE MORE THING</p>
            <p className="font-display text-[24px] leading-tight mt-1">Where should we send your money?</p>
            <p className="font-body text-sm text-slate mt-2">Add it now and you're paid the moment a delivery is confirmed.</p>
          </div>
        )}
        <div className="mt-auto flex flex-col gap-2">
          {has === false ? (
            <>
              <Link to="/traveler/earnings#payout" onClick={onDone} className="min-h-[56px] rounded-2xl bg-gold text-ink font-body font-bold text-base flex items-center justify-center">
                Add payout details
              </Link>
              <button type="button" onClick={onDone} className="min-h-[48px] font-body font-semibold text-[#B9B2A4]">
                Later
              </button>
            </>
          ) : (
            <button type="button" onClick={onDone} className="min-h-[56px] rounded-2xl bg-gold text-ink font-body font-bold text-base">
              See my trips
            </button>
          )}
        </div>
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
