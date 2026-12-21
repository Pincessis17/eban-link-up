import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ChevronLeft, Printer, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { type ParcelCheck, when } from "@/components/ParcelCheck";
import ebanSymbol from "@/assets/eban-symbol.png";

interface Req {
  id: string;
  item_type: string | null;
  item_description: string | null;
  weight_kg: number;
  origin_city: string | null;
  destination_country: string | null;
}

/** A one-page slip for a sealed parcel: what's in it, its weight and seal. For the airport and for printing. */
const ParcelSlip = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [req, setReq] = useState<Req | null>(null);
  const [check, setCheck] = useState<ParcelCheck | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!id) return;
    Promise.all([
      supabase.from("delivery_requests").select("*").eq("id", id).maybeSingle(),
      (supabase as any).rpc("get_parcel_check", { p_request: id }),
    ]).then(([{ data: r }, { data: c }]) => {
      setReq((r as unknown as Req) ?? null);
      setCheck((c as ParcelCheck) ?? null);
      setDone(true);
    });
  }, [id]);

  const ref = id ? id.slice(0, 8).toUpperCase() : "";

  return (
    <div className="min-h-screen bg-secondary print:bg-white py-4 px-4">
      <div className="mx-auto max-w-md flex items-center justify-between print:hidden">
        <button type="button" onClick={() => navigate(-1)} className="-ml-2 inline-flex items-center gap-1 min-h-11 px-2 font-body font-semibold text-ink">
          <ChevronLeft className="w-5 h-5" aria-hidden /> Back
        </button>
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 min-h-11 px-4 rounded-xl bg-ink text-[#FAF6EE] font-body font-bold">
          <Printer className="w-4 h-4" aria-hidden /> Print
        </button>
      </div>
      {!done ? (
        <p className="mx-auto max-w-md mt-6 font-body text-muted-foreground">Loading…</p>
      ) : !req || !check?.checked_at ? (
        <p className="mx-auto max-w-md mt-6 font-body text-ink">The slip is ready once EBAN has checked the parcel.</p>
      ) : (
        <article className="mx-auto max-w-md mt-4 bg-white text-ink rounded-3xl border-2 border-ink overflow-hidden">
          <div className="bg-ink text-[#FAF6EE] px-5 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <img src={ebanSymbol} alt="" className="w-8 h-8" />
              <span className="font-display text-2xl tracking-wide">EBAN</span>
            </div>
            <span className="font-body text-[12px] font-bold tracking-[.12em] text-gold">PARCEL SLIP</span>
          </div>
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="font-display text-[26px] leading-tight">{req.origin_city ?? "Accra"} → {req.destination_country ?? "Mauritius"}</p>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#1F7A4D] text-white px-2.5 py-1 font-body text-[11px] font-bold tracking-[.1em] shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden /> CHECKED
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-3 font-body">
              <div className="col-span-2"><dt className="text-[12px] font-bold tracking-[.08em] text-muted-foreground">CONTENTS</dt><dd className="text-[15px]">{req.item_type}{req.item_description ? `: ${req.item_description}` : ""}</dd></div>
              <div><dt className="text-[12px] font-bold tracking-[.08em] text-muted-foreground">WEIGHT</dt><dd className="font-display text-2xl">{check.weight_kg} kg</dd></div>
              <div className="min-w-0"><dt className="text-[12px] font-bold tracking-[.08em] text-muted-foreground">SEAL</dt><dd className="font-display text-2xl break-all">{check.seal_number}</dd></div>
              <div><dt className="text-[12px] font-bold tracking-[.08em] text-muted-foreground">REF</dt><dd className="text-[15px] font-semibold">{ref}</dd></div>
              <div><dt className="text-[12px] font-bold tracking-[.08em] text-muted-foreground">CHECKED</dt><dd className="text-[15px]">{check.checked_by ?? "EBAN"}, {when(check.checked_at)}</dd></div>
            </dl>
            <p className="font-body text-sm text-muted-foreground border-t border-border pt-3">
              Opened, checked, photographed and sealed by EBAN. Contents match the booking. Questions: ebancompany.com
            </p>
          </div>
        </article>
      )}
    </div>
  );
};

export default ParcelSlip;
