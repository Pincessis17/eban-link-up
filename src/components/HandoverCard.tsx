import { useCallback, useEffect, useState } from "react";
import { KeyRound, Phone, User, MapPin, Pencil, Copy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { useLiveRefresh } from "@/lib/liveRefresh";

export type Handover = {
  recipient_name: string | null;
  recipient_phone: string | null;
  pickup_note: string | null;
  delivery_code: string | null;
  code_confirmed: boolean;
  attempts_left: number;
  details_visible: boolean;
};

/** Recipient details and delivery code for one request. `available` is false until the database update is in. */
export function useHandover(requestId: string | undefined) {
  const [h, setH] = useState<Handover | null>(null);
  const [available, setAvailable] = useState(true);
  const load = useCallback(async () => {
    if (!requestId) return;
    const { data, error } = await (supabase as any).rpc("get_handover_details", { p_request_id: requestId });
    if (error) { setAvailable(false); return; }
    setAvailable(true);
    setH(((data as Handover[] | null) ?? [])[0] ?? null);
  }, [requestId]);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load);
  return { h, available, reload: load };
}

const field =
  "w-full h-11 bg-background border border-border rounded-xl px-3 font-body text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-gold/30";

const ACTIVE = ["submitted", "matched", "accepted_by_traveller", "paid", "dropped_off", "handed_to_traveller", "in_transit"];
const CODE_SHOWN = ["paid", "dropped_off", "handed_to_traveller", "in_transit"];

/** Sender side: who receives the parcel, and the code they give the traveller. */
export const SenderHandoverCard = ({ requestId, status }: { requestId: string; status: string }) => {
  const { h, available, reload } = useHandover(requestId);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", note: "" });

  if (!available || !h) return null;
  if (!ACTIVE.includes(status) && !h.code_confirmed && status !== "delivered") return null;

  const canEdit = ACTIVE.includes(status);
  const missing = !h.recipient_name || !h.recipient_phone;

  const startEdit = () => {
    setForm({ name: h.recipient_name ?? "", phone: h.recipient_phone ?? "", note: h.pickup_note ?? "" });
    setEditing(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || form.phone.replace(/\D/g, "").length < 7) {
      toast({ title: "Add the recipient's name and a phone number", variant: "destructive" });
      return;
    }
    setSaving(true);
    const { error } = await (supabase as any).rpc("save_handover_details", {
      p_request_id: requestId,
      p_recipient_name: form.name.trim(),
      p_recipient_phone: form.phone.trim(),
      p_pickup_note: form.note.trim() || null,
    });
    setSaving(false);
    if (error) { toast({ title: "Couldn't save that", description: errMsg(error), variant: "destructive" }); return; }
    toast({ title: "Recipient details saved" });
    setEditing(false);
    reload();
  };

  return (
    <section aria-label="Delivery" className="bg-card rounded-2xl border border-border/80 p-6 mb-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-xl font-medium text-foreground">Who receives it</h3>
          <p className="font-body text-sm text-muted-foreground mt-1">
            The traveller sees these details only after your payment is confirmed.
          </p>
        </div>
        {canEdit && !editing && !missing && (
          <button onClick={startEdit} aria-label="Edit recipient details" className="inline-flex items-center gap-1.5 min-h-11 px-2 -mr-2 font-body text-sm font-semibold text-gold-dark hover:underline">
            <Pencil className="w-4 h-4" aria-hidden /> Edit
          </button>
        )}
      </div>

      {editing ? (
        <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="ho-name" className="block font-body text-xs font-semibold text-foreground mb-1">Recipient's name</label>
            <input id="ho-name" className={field} value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </div>
          <div>
            <label htmlFor="ho-phone" className="block font-body text-xs font-semibold text-foreground mb-1">Recipient's phone</label>
            <input id="ho-phone" type="tel" inputMode="tel" className={field} value={form.phone} maxLength={30} placeholder="+233 20 000 0000" onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="ho-note" className="block font-body text-xs font-semibold text-foreground mb-1">Where to meet (optional)</label>
            <input id="ho-note" className={field} value={form.note} maxLength={200} placeholder="e.g. Kotoka arrivals hall, or East Legon" onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </div>
          <div className="sm:col-span-2 flex gap-3">
            <button type="submit" disabled={saving} className="min-h-11 bg-gradient-gold text-accent-foreground font-body font-semibold text-sm px-5 rounded-xl disabled:opacity-50">
              {saving ? "Saving..." : "Save recipient"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="min-h-11 border border-border font-body text-sm px-5 rounded-xl">Cancel</button>
          </div>
        </form>
      ) : missing ? (
        <div className="mt-4 rounded-xl border border-gold/40 bg-gold/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="font-body text-sm text-foreground">Add who will collect the parcel so the traveller knows who to hand it to.</p>
          {canEdit && (
            <button onClick={startEdit} className="min-h-11 bg-gradient-gold text-accent-foreground font-body font-semibold text-sm px-5 rounded-xl whitespace-nowrap">
              Add recipient
            </button>
          )}
        </div>
      ) : (
        <ul className="mt-4 space-y-2 font-body text-sm text-foreground">
          <li className="flex items-center gap-2"><User className="w-4 h-4 text-gold-dark" aria-hidden />{h.recipient_name}</li>
          <li className="flex items-center gap-2"><Phone className="w-4 h-4 text-gold-dark" aria-hidden />{h.recipient_phone}</li>
          {h.pickup_note && <li className="flex items-center gap-2"><MapPin className="w-4 h-4 text-gold-dark" aria-hidden />{h.pickup_note}</li>}
        </ul>
      )}

      {h.code_confirmed ? (
        <p className="mt-5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 font-body text-sm text-emerald-700">
          The delivery code was given at the hand-over.
        </p>
      ) : h.delivery_code && CODE_SHOWN.includes(status) ? (
        <div className="mt-5 rounded-xl border border-border bg-secondary/50 p-4 flex items-center gap-4">
          <KeyRound className="w-6 h-6 text-gold-dark shrink-0" aria-hidden />
          <div className="flex-1">
            <p className="font-body text-xs uppercase tracking-wider text-muted-foreground">Delivery code</p>
            <p className="font-mono text-3xl font-bold tracking-[0.3em] text-foreground">{h.delivery_code}</p>
            <p className="font-body text-sm text-muted-foreground mt-1">
              Send this code to {h.recipient_name || "the person receiving it"} now. They read it out to the traveller only once the parcel is in their hands. Never give it to the traveller yourself.
            </p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(h.delivery_code ?? "");
                  toast({ title: "Code copied", description: `Paste it into a message to ${h.recipient_name || "the recipient"}.` });
                } catch {
                  toast({ title: "Couldn't copy", description: "Write the 4 digits down and send them by message instead.", variant: "destructive" });
                }
              }}
              className="mt-3 inline-flex items-center gap-1.5 min-h-11 px-4 rounded-xl border border-border font-body text-sm font-semibold text-foreground hover:bg-secondary"
            >
              <Copy className="w-4 h-4" aria-hidden /> Copy code
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
};

/** Traveller side: who to hand it to (after payment). */
export const TravellerRecipientCard = ({ requestId, status }: { requestId: string; status: string }) => {
  const { h, available } = useHandover(requestId);
  if (!available || !h || !["paid", "dropped_off", "handed_to_traveller", "in_transit", "delivered"].includes(status)) return null;
  if (!h.details_visible) return null;
  return (
    <div className="bg-secondary rounded-lg p-4 mb-6 font-body text-sm text-foreground">
      <p className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Hand it to</p>
      {h.recipient_name ? (
        <ul className="space-y-1.5">
          <li className="flex items-center gap-2"><User className="w-4 h-4 text-gold-dark" aria-hidden />{h.recipient_name}</li>
          {h.recipient_phone && (
            <li className="flex items-center gap-2"><Phone className="w-4 h-4 text-gold-dark" aria-hidden /><a className="underline" href={`tel:${h.recipient_phone.replace(/[^\d+]/g, "")}`}>{h.recipient_phone}</a></li>
          )}
          {h.pickup_note && <li className="flex items-center gap-2"><MapPin className="w-4 h-4 text-gold-dark" aria-hidden />{h.pickup_note}</li>}
        </ul>
      ) : (
        <p className="text-muted-foreground">The sender hasn't added the recipient yet. Ask them in Messages.</p>
      )}
    </div>
  );
};

/** Traveller side: enter the code the recipient reads out. Returns null if the database update isn't in yet. */
export const DeliveryCodeForm = ({ requestId, onDone, fallback }: { requestId: string; onDone: () => void; fallback: React.ReactNode }) => {
  const { h, available, reload } = useHandover(requestId);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  if (!available) return <>{fallback}</>;
  if (!h) return null;
  const locked = h.attempts_left <= 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.replace(/\D/g, "").length !== 4) { toast({ title: "The code has 4 digits", variant: "destructive" }); return; }
    setBusy(true);
    const { data, error } = await (supabase as any).rpc("confirm_delivery_code", { p_request_id: requestId, p_code: code });
    setBusy(false);
    if (error) { toast({ title: "Couldn't do that", description: errMsg(error), variant: "destructive" }); return; }
    if (data === "ok") { toast({ title: "Delivered. Thank you for carrying!" }); onDone(); return; }
    setCode("");
    reload();
    if (data === "locked") toast({ title: "Too many wrong codes", description: "Delivery confirmation is locked. Message the sender or report an issue so Eban can help.", variant: "destructive" });
    else toast({ title: "That code isn't right", description: "Check it with the recipient and try again.", variant: "destructive" });
  };

  if (locked) {
    return (
      <p className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 font-body text-sm text-destructive">
        Too many wrong codes. Message the sender, or report an issue below so Eban can confirm the delivery.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-border p-4 space-y-3">
      <label htmlFor="dl-code" className="block font-display text-base font-semibold text-foreground">Delivery code</label>
      <p className="font-body text-sm text-muted-foreground">Ask the recipient for the 4-digit code the sender gave them, then enter it here.</p>
      <input
        id="dl-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{4}"
        maxLength={4}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
        className="w-40 h-14 text-center font-mono text-2xl tracking-[0.4em] bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-gold/30"
      />
      {h.attempts_left < 5 && <p className="font-body text-xs text-muted-foreground">{h.attempts_left} tries left.</p>}
      <button
        type="submit"
        disabled={busy || code.length !== 4}
        className="w-full bg-gradient-gold text-accent-foreground font-display font-semibold py-3 rounded-lg text-sm hover:opacity-90 disabled:opacity-50"
      >
        {busy ? "Checking..." : "Confirm delivery"}
      </button>
    </form>
  );
};
