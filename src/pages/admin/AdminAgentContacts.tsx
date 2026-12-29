// Team page: the name and phone number customers reach at each end (call and WhatsApp buttons).
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { card } from "@/components/MockupUI";
import { agentInput, agentLabel } from "@/pages/agent/AgentShell";

type Contact = { id: "Accra" | "Mauritius"; name: string; phone: string };
const WHEN = { Accra: "From payment until the traveler has the parcel", Mauritius: "From take-off until the parcel is collected" };
const clean = (p: string) => p.replace(/[^\d+ ]/g, "").replace(/\s+/g, " ").trim();
const okPhone = (p: string) => p === "" || /^\+\d[\d ]{7,19}$/.test(p);

export const AdminAgentContacts = () => {
  const [rows, setRows] = useState<Contact[]>([]);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    (supabase as any).from("eban_agent_contacts").select("id, name, phone").order("id").then(({ data }: { data: { id: Contact["id"]; name: string | null; phone: string | null }[] | null }) =>
      setRows((data ?? []).map((r) => ({ id: r.id, name: r.name ?? "", phone: r.phone ?? "" }))));
  }, []);

  const set = (id: string, patch: Partial<Contact>) => setRows((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const save = async (c: Contact) => {
    const phone = clean(c.phone);
    if (!okPhone(phone)) return toast({ title: "Check the number", description: "Start with the country code, like +233 or +230.", variant: "destructive" });
    setSaving(c.id);
    const { data, error } = await (supabase as any).from("eban_agent_contacts")
      .update({ name: c.name.trim() || null, phone: phone || null, updated_at: new Date().toISOString() }).eq("id", c.id).select("id");
    setSaving(null);
    if (error || !data?.length) return toast({ title: "Couldn't save", description: error ? errMsg(error) : "Enter your admin code and try again.", variant: "destructive" });
    set(c.id, { phone });
    toast({ title: `${c.id} agent saved`, description: phone ? "The call and WhatsApp buttons use this number now." : "No number, so calls go to the general EBAN line." });
  };

  if (!rows.length) return null;
  return (
    <section className={`${card} mt-6 p-5`} aria-labelledby="contacts-t">
      <h2 id="contacts-t" className="font-body text-[18px] font-bold text-ink">Who customers call</h2>
      <p className="mt-1 font-body text-[14px] text-slate">Senders and travelers see this name and reach this number. It changes by itself when the parcel leaves Accra.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {rows.map((c) => (
          <form key={c.id} onSubmit={(e) => { e.preventDefault(); save(c); }} className="rounded-2xl border border-line bg-paper p-4">
            <p className="font-body text-[16px] font-bold text-ink">{c.id}</p>
            <p className="font-body text-[13px] text-slate">{WHEN[c.id]}</p>
            <label htmlFor={`c-name-${c.id}`} className={`${agentLabel} mt-3`}>First name</label>
            <input id={`c-name-${c.id}`} maxLength={40} autoComplete="off" value={c.name} onChange={(e) => set(c.id, { name: e.target.value })} className={agentInput} />
            <label htmlFor={`c-phone-${c.id}`} className={`${agentLabel} mt-3`}>Phone, also on WhatsApp</label>
            <input id={`c-phone-${c.id}`} type="tel" inputMode="tel" maxLength={24} autoComplete="off" value={c.phone} onChange={(e) => set(c.id, { phone: e.target.value })} placeholder={c.id === "Accra" ? "+233 ..." : "+230 ..."} className={agentInput} />
            {!c.phone.trim() && <p className="mt-1 font-body text-[13px] font-bold text-[#A33327]">No number yet, so calls go to the general EBAN line.</p>}
            <button type="submit" disabled={saving !== null} className="mt-3 min-h-11 rounded-xl bg-brass px-5 font-body text-[14px] font-extrabold text-ink disabled:opacity-50">{saving === c.id ? "Saving…" : `Save ${c.id}`}</button>
          </form>
        ))}
      </div>
    </section>
  );
};
