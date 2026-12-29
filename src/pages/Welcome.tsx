// Shown once, right after a new account is made (email or Google): pick how to use EBAN.
// One account can do both; this just picks where to start. It can be switched later in the profile.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { takeNext } from "@/lib/nextPage";
import { travelerPay, usePricing } from "@/lib/pricing";
import { Kente } from "@/components/AuthParts";
import { EbanWordmark } from "@/components/Brand";

type Side = "Sender" | "Traveller";

const Welcome = () => {
  const { profile, switchRole } = useAuth();
  const navigate = useNavigate();
  const pricing = usePricing();
  const [busy, setBusy] = useState<Side | null>(null);
  const [error, setError] = useState<string | null>(null);
  const first = (profile?.full_name ?? "").trim().split(/\s+/)[0];

  const choose = async (side: Side) => {
    setError(null);
    setBusy(side);
    if (profile?.role !== side && profile?.role !== "Admin") {
      const { error: err } = await switchRole(side);
      if (err) {
        setBusy(null);
        return setError("That didn't save. Check your connection and try again.");
      }
    }
    navigate(side === "Sender" ? "/verify?welcome=1" : takeNext("Traveller"), { replace: true });
  };

  const card = "group block w-full rounded-[22px] p-5 text-left transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brass disabled:opacity-70 md:p-6";

  return (
    <div className="min-h-screen bg-paper">
      <Kente />
      <main className="mx-auto max-w-md px-[22px] pb-12 pt-6 md:max-w-xl md:pt-10" style={{ paddingTop: "calc(24px + env(safe-area-inset-top))" }}>
        <Link to="/?view=site" aria-label="EBAN homepage" className="inline-flex min-h-11 items-center"><EbanWordmark className="h-10" /></Link>
        <p className="mt-6 font-body text-[11px] font-extrabold uppercase tracking-[0.16em] text-brass-deep">{first ? `Welcome, ${first}` : "Welcome to EBAN"}</p>
        <h1 className="mt-2 font-display text-[34px] leading-[1.08] text-ink md:text-[42px]">How will you use EBAN?</h1>
        <p className="mt-2 font-body text-[15px] text-slate">Pick one to start. You can switch later in your profile.</p>

        <div className="mt-7 space-y-3.5">
          <button type="button" disabled={!!busy} onClick={() => choose("Sender")} className={`${card} bg-ink text-paper`}>
            <span className="flex items-center justify-between">
              <span className="font-body text-[11px] font-extrabold uppercase tracking-[0.14em] text-brass">I'm sending</span>
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brass text-ink" aria-hidden><ArrowRight className="h-4 w-4" /></span>
            </span>
            <span className="mt-1.5 block font-display text-[26px] leading-[1.1]">{busy === "Sender" ? "Opening…" : "Send a parcel"}</span>
            <span className="mt-1 block font-body text-[14px] text-[#C9CED6]">Book space with someone flying Accra → Mauritius. We check, seal and hand it over.</span>
          </button>

          <button type="button" disabled={!!busy} onClick={() => choose("Traveller")} className={`${card} bg-forest text-paper`}>
            <span className="flex items-center justify-between">
              <span className="font-body text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#BFE3CC]">I'm flying</span>
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-paper text-forest" aria-hidden><ArrowRight className="h-4 w-4" /></span>
            </span>
            <span className="mt-1.5 block font-display text-[26px] leading-[1.1]">{busy === "Traveller" ? "Opening…" : "Carry and earn"}</span>
            <span className="mt-1 block font-body text-[14px] text-[#D7E6DD]">Post your trip and earn from ${Math.round(travelerPay(1, pricing))} with as little as 1 kg of spare space.</span>
          </button>
        </div>

        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 font-body text-[14px] text-red-800">{error}</p>}

        <p className="mt-5 text-center font-body text-[14px] text-slate">
          Not sure yet? <Link to="/?view=site" className="inline-flex min-h-11 items-center font-bold text-ink underline">Look around first</Link>
        </p>
      </main>
    </div>
  );
};

export default Welcome;
