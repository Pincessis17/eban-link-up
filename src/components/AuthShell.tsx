import { EbanLogo } from "@/components/AppNav";

export const authInput =
  "w-full h-12 bg-white border-[1.5px] border-line rounded-xl px-3.5 font-body text-sm text-ink placeholder:text-slate/60 focus:outline-none focus:border-brass focus:ring-2 focus:ring-brass/25 transition-colors";
export const authLabel = "font-body text-[13px] font-semibold text-ink mb-1.5 block";

/** Split sign-in layout: form on paper, airport photo on the right, kente along the top. */
export const AuthShell = ({ headline, children }: { headline: string; children: React.ReactNode }) => (
  <div className="min-h-screen bg-paper flex flex-col">
    <div className="kente-rail" />
    <div className="flex-1 grid lg:grid-cols-[minmax(420px,0.8fr)_1.2fr]">
      <div className="flex flex-col lg:px-16 lg:py-10">
        {/* Phones: sky photo header with the promise, the form on a card over it. */}
        <div className="relative overflow-hidden bg-teal text-white px-6 pt-7 pb-24 lg:hidden">
          <img src="/images/eban-sky.jpg" alt="" className="absolute inset-0 w-full h-full object-cover object-[70%_40%]" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#083C42]/85 via-[#083C42]/45 to-[#083C42]/15" />
          <div className="relative">
            <EbanLogo to="/?view=site" sub="Peer delivery" dark />
            <p className="font-display text-[30px] font-extrabold leading-[1.12] mt-6 max-w-[300px]">{headline}</p>
          </div>
        </div>
        <div className="hidden lg:block"><EbanLogo to="/?view=site" sub="Peer delivery" /></div>
        <div className="flex-1 flex items-start lg:items-center px-4 sm:px-8 lg:px-0 -mt-16 lg:mt-0 relative">
          <div className="rise w-full max-w-[420px] mx-auto lg:mx-0 rounded-3xl bg-white p-6 shadow-[0_16px_40px_rgba(16,40,48,0.12)] lg:max-w-[380px] lg:rounded-none lg:bg-transparent lg:p-0 lg:py-10 lg:shadow-none">
            {children}
            {/* The photo panel with this promise is desktop-only; keep the reassurance on phones too. */}
            <p className="lg:hidden mt-6 pt-4 border-t border-line font-body text-xs text-slate leading-relaxed">
              Every traveler is ID-checked. Every payment is held until the parcel arrives.
            </p>
          </div>
        </div>
      </div>
      <div className="relative hidden lg:block overflow-hidden bg-ink-2">
        <img src="/images/eban-sky.jpg" alt="" className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#083C42]/90 via-[#083C42]/40 to-transparent" />
        <div className="absolute left-12 right-12 bottom-14 text-paper">
          <p className="font-body text-[11px] font-semibold uppercase tracking-[0.14em] text-brass mb-3">Send · Carry · Deliver</p>
          <h2 className="font-display text-4xl leading-tight max-w-md">{headline}</h2>
          <p className="font-body text-paper/75 mt-3 max-w-md">Every traveler is ID-checked. Every payment is held until the parcel arrives.</p>
          <div className="flex gap-10 mt-8">
            {[["100%", "ID checked"], ["48h", "to pay after a match"], ["Escrow", "until receipt"]].map(([n, l]) => (
              <div key={l}>
                <p className="font-display text-2xl text-brass">{n}</p>
                <p className="font-body text-xs text-paper/65 mt-1">{l}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
);
