import { useCallback, useEffect, useState } from "react";
import { Pencil, Tag, Info, ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg, money } from "@/lib/marketplace";
import { ebanFee } from "@/lib/fees";
import { usePricing } from "@/lib/pricing";
import { useLiveTick } from "@/lib/liveRefresh";

type Change = { id: string; old_price: number; new_price: number; status: "pending" | "accepted" | "declined" | "replaced"; created_at: string };

/** Before payment, the parcel's price can change: the traveler enters the price they agreed in chat, the sender accepts or declines it. */
export const OPEN_FOR_PRICE_CHANGE = ["matched", "accepted_by_traveller"];

export const PriceChangeCard = ({
  requestId,
  role,
  requestStatus,
  price,
  otherName,
  onChanged,
  compact = false,
  handling = 0,
}: {
  requestId: string;
  role: "sender" | "traveller";
  requestStatus: string;
  price: number | null;
  otherName?: string | null;
  onChanged?: () => void;
  /** A slim bar for the top of the chat screen. A price waiting for the sender's answer still stands out. */
  compact?: boolean;
  /** EBAN handling (EBAN-checked parcels), added to what the sender pays. */
  handling?: number;
}) => {
  const pricing = usePricing();
  const fee = pricing.fee;
  const tick = useLiveTick();
  const [latest, setLatest] = useState<Change | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const other = otherName || (role === "traveller" ? "the sender" : "Your traveler");

  const load = useCallback(async () => {
    const { data } = await (supabase as any)
      .from("price_changes")
      .select("id, old_price, new_price, status, created_at")
      .eq("request_id", requestId)
      .neq("status", "replaced")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    setLatest((data as Change) ?? null);
  }, [requestId]);
  useEffect(() => {
    load();
  }, [load, tick]);

  // Prices are fixed by EBAN unless bargaining is switched on in the admin Fees page.
  const open = pricing.allowPriceChanges && OPEN_FOR_PRICE_CHANGE.includes(requestStatus);
  const pending = latest?.status === "pending" ? latest : null;
  const total = (p: number | null | undefined) => (p ? Number(p) + ebanFee(p, fee, Number(handling || 0)) + Number(handling || 0) : 0);

  const typed = Math.round(Number(value.replace(/[^0-9.]/g, "")) * 100) / 100;
  const typedOk = typed > 0 && typed <= 10000 && typed !== Number(price ?? 0);

  const send = async () => {
    if (!typedOk) return;
    setBusy(true);
    const { error } = await (supabase as any).rpc("propose_price", { p_request_id: requestId, p_price: typed });
    setBusy(false);
    if (error) return toast({ title: "Couldn't change the price", description: errMsg(error), variant: "destructive" });
    toast({ title: "New price sent", description: `${other} needs to accept ${money(typed)} before paying.` });
    setEditing(false);
    setValue("");
    load();
    onChanged?.();
  };

  const answer = async (accept: boolean) => {
    if (!pending) return;
    setBusy(true);
    const { error } = await (supabase as any).rpc("respond_price", { p_change_id: pending.id, p_accept: accept });
    setBusy(false);
    if (error) {
      load();
      return toast({ title: "Couldn't answer", description: errMsg(error), variant: "destructive" });
    }
    toast({ title: accept ? "New price accepted" : "Old price kept", description: accept ? `You'll pay ${money(total(pending.new_price))} in total.` : "You can keep talking in the chat." });
    load();
    onChanged?.();
  };

  const current = Number(price ?? 0);
  const startEdit = () => { setEditing(true); setValue(pending ? String(pending.new_price) : ""); };
  const editor = (
        <div className="p-5 bg-card space-y-4">
          <div>
            <label htmlFor="new-price" className="block text-sm font-semibold mb-2">New price for this parcel</label>
            <div className="flex items-center gap-1.5 h-16 rounded-2xl border-2 border-ink bg-background px-4">
              <span className="font-display text-3xl font-semibold text-muted-foreground" aria-hidden>$</span>
              <input
                id="new-price"
                autoFocus
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={current ? current.toFixed(2) : "0.00"}
                className="flex-1 min-w-0 bg-transparent outline-none font-display text-3xl font-semibold"
              />
              <span className="text-xs text-muted-foreground whitespace-nowrap">was <span className="line-through">{money(current)}</span></span>
            </div>
          </div>
          <div className="flex gap-2.5">
            <button onClick={send} disabled={busy || !typedOk} className="flex-1 min-h-[50px] rounded-xl bg-gold text-ink font-bold text-sm disabled:opacity-50">
              {typedOk ? `Send ${money(typed)} to ${otherName ?? "the sender"}` : "Enter the new price"}
            </button>
            <button onClick={() => { setEditing(false); setValue(""); }} disabled={busy} className="min-h-[50px] px-4 rounded-xl border border-border font-semibold text-sm">
              Cancel
            </button>
          </div>
          {typed > 0 && (
            <div className="rounded-2xl border border-border bg-background px-4 divide-y divide-border text-sm">
              <div className="flex justify-between py-3"><span>You get</span><strong className="text-emerald-700">{money(typed)}</strong></div>
              <div className="flex justify-between py-3 text-muted-foreground"><span>EBAN's service fee</span><span>{money(ebanFee(typed, fee, Number(handling || 0)))}</span></div>
              <div className="flex justify-between py-3"><span>{otherName ?? "The sender"} pays</span><strong>{money(total(typed))}</strong></div>
            </div>
          )}
          <p className="flex gap-2 text-sm text-muted-foreground">
            <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            {other} has to accept the new price before paying. You can change it again until they pay, then it's locked.
          </p>
        </div>
  );

  // ---------- Compact bars (top of the chat screen) ----------
  if (compact) {
    if (role === "sender") {
      if (open && pending) {
        const before = total(pending.old_price);
        const after = total(pending.new_price);
        return (
          <section aria-live="polite" className="bg-gold/20 border-b-2 border-gold px-4 py-3 group-data-[keyboard=true]:py-2 font-body">
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 font-semibold text-ink text-sm min-w-0">
                <span className="w-7 h-7 rounded-lg bg-gold flex items-center justify-center shrink-0"><Tag className="w-3.5 h-3.5 text-ink" aria-hidden /></span>
                <span className="truncate">{other} changed the price</span>
              </p>
              <p className="shrink-0 flex items-baseline gap-1.5">
                <span className="text-sm text-slate line-through">{money(before)}</span>
                <span className="font-display text-2xl text-ink leading-none">{money(after)}</span>
              </p>
            </div>
            <p className="mt-1 text-[12.5px] text-ink">
              {money(pending.new_price)} to {other} + {money(after - Number(pending.new_price))} EBAN fee
            </p>
            {/* While you're typing, the answer buttons fold into one "Answer" button that closes the keyboard and shows them. */}
            <button
              type="button"
              onClick={() => (document.activeElement as HTMLElement | null)?.blur()}
              className="hidden group-data-[keyboard=true]:flex mt-1.5 w-full min-h-11 items-center justify-center rounded-xl bg-ink text-paper font-bold text-sm"
            >
              Answer the new price
            </button>
            <div className="mt-2.5 flex gap-2 group-data-[keyboard=true]:hidden">
              <button onClick={() => answer(true)} disabled={busy} className="flex-1 min-h-11 rounded-xl bg-ink text-paper font-bold text-sm disabled:opacity-50">
                Accept {money(after)}
              </button>
              <button onClick={() => answer(false)} disabled={busy} className="min-h-11 px-4 rounded-xl border border-ink/20 bg-card font-semibold text-sm disabled:opacity-50">
                Not yet
              </button>
            </div>
          </section>
        );
      }
      if (!price) return null;
      return (
        <div className="flex items-center justify-between gap-3 bg-card border-b border-border px-4 py-2.5 font-body">
          <p className="text-[12px] leading-tight text-slate min-w-0">{other} {money(current)} + EBAN fee {money(ebanFee(current, fee, Number(handling || 0)))}{handling ? <><br />+ Handling {money(handling)}</> : null}</p>
          <p className="shrink-0 text-sm text-ink">You pay <strong className="font-display text-lg">{money(total(current))}</strong></p>
        </div>
      );
    }
    // Traveler
    if (editing) {
      // While editing, the editor takes the chat screen (the chat comes back on Send or Cancel).
      return <section className="price-editing bg-card border-b-2 border-gold font-body">{editor}</section>;
    }
    return (
      <section className="bg-card border-b border-border px-4 py-2.5 font-body">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-ink min-w-0">
            You get <strong className="font-display text-lg">{money(current)}</strong>
            <span className="text-slate text-[12.5px]"> · {otherName ?? "the sender"} pays {money(total(current))}</span>
          </p>
          {open && (
            <button onClick={startEdit} className="shrink-0 inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full bg-gold text-ink font-bold text-[13px] focus:outline-none focus-visible:ring-4 focus-visible:ring-ink/40">
              <Pencil className="w-3.5 h-3.5" aria-hidden /> {pending ? "Change again" : "Change"}
            </button>
          )}
        </div>
        {pending && (
          <p role="status" className="mt-1.5 text-[12.5px] text-ink">
            Waiting for {other} to accept <strong>{money(pending.new_price)}</strong> (was {money(pending.old_price)}).
          </p>
        )}
        {!pending && latest?.status === "declined" && (
          <p className="mt-1.5 text-[12.5px] text-slate">{other} kept the price at {money(latest.old_price)}.</p>
        )}
      </section>
    );
  }

  // ---------- Sender: a new price is waiting for an answer ----------
  if (role === "sender") {
    if (!open || !pending) return null;
    const before = total(pending.old_price);
    const after = total(pending.new_price);
    const diff = Math.round((before - after) * 100) / 100;
    return (
      <section aria-live="polite" className="mb-6 rounded-2xl border-2 border-gold bg-card p-5 font-body">
        <p className="flex items-center gap-2.5 font-semibold text-foreground">
          <span className="w-9 h-9 rounded-xl bg-gold flex items-center justify-center shrink-0"><Tag className="w-4 h-4 text-ink" aria-hidden /></span>
          {other} changed the price
        </p>
        <p className="mt-4 flex items-baseline gap-3">
          <span className="text-lg text-muted-foreground line-through">{money(before)}</span>
          <ArrowRight className="w-4 h-4 text-muted-foreground self-center" aria-hidden />
          <span className="font-display text-4xl font-semibold text-foreground leading-none">{money(after)}</span>
        </p>
        <p className="mt-3 text-sm text-muted-foreground">
          What you'd pay in total: {money(pending.new_price)} for the traveler plus EBAN's {money(after - Number(pending.new_price))} fee.{" "}
          {diff > 0 ? `You save ${money(diff)}.` : diff < 0 ? `That's ${money(-diff)} more than before.` : ""}
        </p>
        <div className="mt-4 flex gap-2.5">
          <button onClick={() => answer(true)} disabled={busy} className="flex-1 min-h-[48px] rounded-xl bg-ink text-paper font-semibold text-sm disabled:opacity-50">
            Accept {money(after)}
          </button>
          <button onClick={() => answer(false)} disabled={busy} className="min-h-[48px] px-4 rounded-xl border border-border bg-background font-semibold text-sm disabled:opacity-50">
            Not yet
          </button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Not yet keeps the old price. Answer before you pay: the payment uses the price you've accepted.</p>
      </section>
    );
  }

  // ---------- Traveler ----------
  if (!open) return null;
  return (
    <section className="mb-6 rounded-2xl overflow-hidden border border-border font-body">
      <div className="flex items-center justify-between gap-3 bg-ink text-paper px-5 py-4">
        <div>
          <p className="text-xs tracking-wider text-paper/70">YOUR PRICE FOR THIS PARCEL</p>
          <p className="font-display text-2xl font-semibold">{money(current)}</p>
        </div>
        {!editing && (
          <button onClick={startEdit} className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-gold text-ink font-bold text-sm">
            <Pencil className="w-4 h-4" aria-hidden /> {pending ? "Change again" : "Change price"}
          </button>
        )}
      </div>

      {!editing && pending && (
        <p role="status" className="px-5 py-3 text-sm bg-gold/10 text-foreground">
          Waiting for {other} to accept <strong>{money(pending.new_price)}</strong> (was {money(pending.old_price)}).
        </p>
      )}
      {!editing && !pending && latest?.status === "declined" && (
        <p className="px-5 py-3 text-sm bg-secondary text-muted-foreground">{other} kept the price at {money(latest.old_price)}. You can keep talking in the chat.</p>
      )}
      {!editing && !pending && latest?.status !== "declined" && (
        <p className="px-5 py-3 text-sm bg-gold/10 text-foreground">
          Agreed on a different price in the chat? Tap <strong>Change price</strong> so it updates for both of you.
        </p>
      )}

      {editing && editor}
    </section>
  );
};
