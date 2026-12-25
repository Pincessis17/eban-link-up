// Admins: where senders send their money. Saved in platform_settings.payment_methods; senders see it straight away.
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { card } from "@/components/MockupUI";
import { detailParts, setPaymentMethodsCache, useAllPaymentMethods, type PayMethod } from "@/lib/paymentConfig";
import { agentBtnGold, agentInput, agentLabel } from "@/pages/agent/AgentShell";

type Line = { label: string; value: string };
type Row = { label: string; on: boolean; lines: Line[] };

const toRows = (list: PayMethod[]): Row[] =>
  list.map((m) => ({ label: m.label, on: m.on !== false, lines: m.details.length ? m.details.map(detailParts) : [{ label: "Number", value: "" }, { label: "Name", value: "" }] }));

export const AdminPayDetails = () => {
  const saved = useAllPaymentMethods();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (saved && !rows) setRows(toRows(saved));
  }, [saved, rows]);
  if (!rows) return null;

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setLine = (i: number, k: number, patch: Partial<Line>) => setRow(i, { lines: rows[i].lines.map((l, j) => (j === k ? { ...l, ...patch } : l)) });

  const save = async () => {
    const list: PayMethod[] = rows
      .map((r) => ({ label: r.label.trim(), on: r.on, details: r.lines.filter((l) => l.value.trim()).map((l) => (l.label.trim() ? `${l.label.trim()}: ${l.value.trim()}` : l.value.trim())) }))
      .filter((m) => m.label);
    if (!list.some((m) => m.on && m.details.length)) return toast({ title: "Turn on at least one way to pay, with its details filled in", variant: "destructive" });
    setBusy(true);
    const { error } = await (supabase as any).from("platform_settings").update({ payment_methods: list, updated_at: new Date().toISOString() }).eq("id", true);
    setBusy(false);
    if (error) return toast({ title: "Couldn't save the payment details", description: errMsg(error), variant: "destructive" });
    setPaymentMethodsCache(list);
    toast({ title: "Payment details saved", description: "Senders see them straight away." });
  };

  return (
    <section className={`${card} mt-8 p-5`} aria-labelledby="pay-t">
      <h2 id="pay-t" className="font-display text-2xl">Payment details</h2>
      <p className="mt-1 font-body text-sm text-slate">Where senders send their money. Only ways that are switched on and filled in are shown to senders.</p>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {rows.map((r, i) => (
          <div key={i} className={`rounded-2xl border-2 p-4 ${r.on ? "border-forest/40 bg-white" : "border-line bg-paper"}`}>
            <div className="flex items-end gap-3">
              <div className="min-w-0 flex-1">
                <label htmlFor={`pm-${i}`} className={agentLabel}>Way to pay</label>
                <input id={`pm-${i}`} maxLength={60} value={r.label} onChange={(e) => setRow(i, { label: e.target.value })} className={agentInput} placeholder="e.g. MCB Juice" />
              </div>
              <button type="button" role="switch" aria-checked={r.on} onClick={() => setRow(i, { on: !r.on })} className={`min-h-11 shrink-0 rounded-xl px-4 font-body text-[13px] font-extrabold ${r.on ? "bg-forest text-white" : "border border-line bg-white text-slate"}`}>
                {r.on ? "On" : "Off"}
              </button>
              <button type="button" aria-label={`Remove ${r.label || "this way to pay"}`} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-slate hover:text-kente">
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {r.lines.map((l, k) => (
                <div key={k} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto] gap-2">
                  <input aria-label="What this line is" maxLength={40} value={l.label} onChange={(e) => setLine(i, k, { label: e.target.value })} className={agentInput} placeholder="e.g. Number" />
                  <input aria-label={`${l.label || "Detail"} value`} maxLength={80} value={l.value} onChange={(e) => setLine(i, k, { value: e.target.value })} className={agentInput} placeholder="e.g. 5 123 4567" />
                  <button type="button" aria-label="Remove this line" onClick={() => setRow(i, { lines: r.lines.filter((_, j) => j !== k) })} className="flex h-11 w-11 items-center justify-center rounded-xl text-slate hover:text-kente">
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              ))}
              <button type="button" onClick={() => setRow(i, { lines: [...r.lines, { label: "", value: "" }] })} className="inline-flex min-h-10 items-center gap-1.5 font-body text-[13px] font-bold text-brass-deep">
                <Plus className="h-4 w-4" aria-hidden /> Add a line
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" onClick={() => setRows([...rows, { label: "", on: true, lines: [{ label: "Number", value: "" }, { label: "Name", value: "" }] }])} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-ink px-4 font-body text-[14px] font-bold text-ink">
          <Plus className="h-4 w-4" aria-hidden /> Add a way to pay
        </button>
        <button type="button" disabled={busy} onClick={save} className={agentBtnGold}>{busy ? "Saving…" : "Save payment details"}</button>
      </div>
    </section>
  );
};
