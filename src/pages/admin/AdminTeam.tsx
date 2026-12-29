import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { useAuth } from "@/hooks/useAuth";
import { AdminNav, ADMIN_SIDEBAR_OFFSET_CLASS } from "@/components/AdminNav";
import { KenteBar, card } from "@/components/MockupUI";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { agentBtnGold, agentInput, agentLabel } from "@/pages/agent/AgentShell";
import { AdminPlaces } from "@/pages/agent/AdminPlaces";
import { AdminPayDetails } from "@/pages/admin/AdminPayDetails";
import { AdminAgentContacts } from "@/pages/admin/AdminAgentContacts";

type Member = { user_id: string; full_name: string | null; email: string | null; is_admin: boolean; is_agent: boolean; base: string | null; two_step: boolean; protected: boolean };
type Kind = "Agent" | "Admin";
type Confirm = { kind: "add-admin" | "remove-admin" | "remove-agent"; email: string; name: string } | null;

const initials = (n?: string | null) => (n ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
const shortName = (n?: string | null) => {
  const w = (n ?? "").trim().split(/\s+/).filter(Boolean);
  return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0] ?? "No name";
};

const AdminTeam = () => {
  const { user } = useAuth();
  const [team, setTeam] = useState<Member[] | null>(null);
  const [codeEntered, setCodeEntered] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [kind, setKind] = useState<Kind>("Agent");
  const [base, setBase] = useState("Accra");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [hours, setHours] = useState("");
  const [savingHours, setSavingHours] = useState(false);

  const load = useCallback(async () => {
    const [{ data, error }, { data: sec }, { data: h }] = await Promise.all([
      (supabase as any).rpc("admin_team"),
      (supabase as any).rpc("my_admin_security"),
      (supabase as any).rpc("get_support_hours"),
    ]);
    setTeam(error ? [] : ((data ?? []) as Member[]));
    setCodeEntered(Boolean(sec?.[0]?.code_entered));
    setHours((h as string | null) ?? "");
  }, []);
  useEffect(() => { load(); }, [load]);

  const call = async (fn: string, args: Record<string, unknown>, ok: string) => {
    setBusy(true);
    const { data, error } = await (supabase as any).rpc(fn, args);
    setBusy(false);
    setConfirm(null);
    if (error) { toast({ title: "Couldn't save", description: errMsg(error), variant: "destructive" }); return false; }
    toast({ title: data === "already" ? "Nothing to change" : ok });
    load();
    return true;
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const em = email.trim();
    if (!em.includes("@")) return;
    if (kind === "Admin") return setConfirm({ kind: "add-admin", email: em, name: em });
    if (await call("admin_set_agent", { p_email: em, p_base: base, p_on: true }, `${em} is now an EBAN agent in ${base}`)) setEmail("");
  };

  const saveHours = async () => {
    setSavingHours(true);
    const { error } = await (supabase as any).rpc("admin_set_support_hours", { p_hours: hours });
    setSavingHours(false);
    if (error) return toast({ title: "Couldn't save", description: errMsg(error), variant: "destructive" });
    toast({ title: hours.trim() ? "Support hours saved" : "Support hours cleared" });
  };

  return (
    <div className="min-h-screen bg-paper">
      <AdminNav />
      <main className={`${ADMIN_SIDEBAR_OFFSET_CLASS}`}>
        <KenteBar />
        <div className="mx-auto max-w-6xl px-5 py-7 md:px-8">
          <h1 className="font-display text-[34px] leading-tight text-ink">Team</h1>
          <p className="mt-1 font-body text-[14px] text-slate">Admins and EBAN agents. Admins are agents already.</p>

          <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_380px]">
            <section className={`${card} self-start overflow-hidden`} aria-label="Team members">
              <div className="hidden grid-cols-[1fr_120px_160px_auto] gap-3 border-b border-line px-5 py-3 font-body text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate md:grid">
                <span>Person</span><span>Role</span><span>Base · 2-step</span><span className="w-20" />
              </div>
              {team === null ? (
                <p className="p-5 font-body text-slate">Loading…</p>
              ) : team.length === 0 ? (
                <p className="p-5 font-body text-slate">No one yet.</p>
              ) : (
                <ul>
                  {team.map((m) => {
                    const me = m.user_id === user?.id;
                    return (
                      <li key={m.user_id} className="grid grid-cols-[1fr_auto] items-center gap-3 border-b border-line px-5 py-3.5 last:border-0 md:grid-cols-[1fr_120px_160px_auto]">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brass font-body text-[13px] font-extrabold text-ink" aria-hidden>{initials(m.full_name ?? m.email)}</span>
                          <div className="min-w-0">
                            <p className="truncate font-body text-[15px] font-bold text-ink">{shortName(m.full_name)}{me && <span className="font-normal text-slate"> (you)</span>}</p>
                            <p className="truncate font-body text-[13px] text-slate">{m.email}</p>
                          </div>
                        </div>
                        <div className="order-3 col-span-2 flex flex-wrap items-center gap-2 md:order-none md:col-span-1">
                          <span className={`rounded-full px-2.5 py-1 font-body text-[12px] font-bold ${m.is_admin ? "bg-ink text-brass" : "bg-paper-2 text-ink"}`}>{m.is_admin ? "Admin" : "Agent"}</span>
                          {m.protected && <span className="font-body text-[12px] text-slate">Main admin</span>}
                        </div>
                        <div className="order-4 col-span-2 font-body text-[13px] text-slate md:order-none md:col-span-1">
                          {m.base && <span className={`mr-2 rounded-full px-2.5 py-1 text-[12px] font-bold ${m.base === "Mauritius" ? "bg-[#F5E3B5] text-[#7A5A10]" : "bg-ink text-paper"}`}>{m.base}</span>}
                          {m.is_admin && <span className={m.two_step ? "text-forest" : "text-[#A33327]"}>{m.two_step ? "2-step on" : "2-step not set up"}</span>}
                        </div>
                        <div className="w-20 text-right">
                          {m.is_admin ? (
                            !m.protected && !me && (
                              <button type="button" onClick={() => setConfirm({ kind: "remove-admin", email: m.email ?? "", name: shortName(m.full_name) })} className="min-h-11 font-body text-[14px] font-bold text-[#A33327]">Remove</button>
                            )
                          ) : (
                            <button type="button" onClick={() => setConfirm({ kind: "remove-agent", email: m.email ?? "", name: shortName(m.full_name) })} className="min-h-11 font-body text-[14px] font-bold text-[#A33327]">Remove</button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <div className="space-y-5">
              <form onSubmit={add} className={`${card} p-5`} aria-labelledby="add-t">
                <h2 id="add-t" className="font-body text-[18px] font-bold text-ink">Add to the team</h2>
                <label htmlFor="t-email" className={`${agentLabel} mt-4`}>Email</label>
                <input id="t-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={agentInput} />
                <p className={`${agentLabel} mt-4`} id="t-role">Role</p>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-paper-2 p-1" role="group" aria-labelledby="t-role">
                  {(["Agent", "Admin"] as Kind[]).map((k) => (
                    <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`min-h-11 rounded-lg font-body text-[15px] font-bold ${kind === k ? "bg-ink text-paper" : "text-ink"}`}>{k}</button>
                  ))}
                </div>
                {kind === "Agent" ? (
                  <>
                    <p className={`${agentLabel} mt-4`} id="t-base">Base</p>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-paper-2 p-1" role="group" aria-labelledby="t-base">
                      {["Accra", "Mauritius"].map((b) => (
                        <button key={b} type="button" aria-pressed={base === b} onClick={() => setBase(b)} className={`min-h-11 rounded-lg font-body text-[15px] font-bold ${base === b ? "bg-ink text-paper" : "text-ink"}`}>{b}</button>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="mt-4 rounded-xl bg-[#FBEFD3] p-3 font-body text-[13px] text-ink">
                    Admins can see every user, confirm payments and send payouts. They must set up an authenticator code before the admin pages open.
                    {codeEntered === false && <><br /><b>You need to enter your own authenticator code first.</b> <Link to="/admin/security" className="font-bold underline">Security page</Link></>}
                  </p>
                )}
                <button type="submit" disabled={busy || !email.includes("@") || (kind === "Admin" && codeEntered === false)} className={`${agentBtnGold} mt-5`}>Add {kind.toLowerCase()}</button>
                <p className="mt-2 font-body text-[12px] text-slate">They need an EBAN account with this email first. Ask them to sign up on the site.</p>
              </form>

              <section className={`${card} p-5`} aria-labelledby="hours-t">
                <h2 id="hours-t" className="font-body text-[18px] font-bold text-ink">Support hours shown to users</h2>
                <label htmlFor="t-hours" className="sr-only">Support hours</label>
                <input id="t-hours" maxLength={60} value={hours} onChange={(e) => setHours(e.target.value)} placeholder="e.g. 8:00–20:00" className={`${agentInput} mt-3`} />
                <p className="mt-1 font-body text-[12px] text-slate">Shows as "Here to help, 8:00–20:00" on the EBAN agent bar. Leave empty to hide.</p>
                <button type="button" onClick={saveHours} disabled={savingHours} className="mt-3 min-h-11 rounded-xl border border-ink px-4 font-body text-[14px] font-bold text-ink disabled:opacity-50">{savingHours ? "Saving…" : "Save hours"}</button>
              </section>
            </div>
          </div>

          <AdminAgentContacts />
          <AdminPlaces />
          <AdminPayDetails />
          <p className="mt-6 flex items-center gap-2 font-body text-[13px] text-slate"><ShieldCheck className="h-4 w-4 text-forest" aria-hidden /> Every change here is recorded in the <Link to="/admin/audit" className="font-bold underline">audit log</Link>.</p>
        </div>
      </main>

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <AlertDialogContent className="max-w-[calc(100vw-2rem)] rounded-2xl sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl">
              {confirm?.kind === "add-admin" ? "Make them an admin?" : confirm?.kind === "remove-admin" ? `Remove ${confirm.name} as admin?` : `Remove ${confirm?.name} as agent?`}
            </AlertDialogTitle>
            <AlertDialogDescription className="font-body text-[15px]">
              {confirm?.kind === "add-admin"
                ? `${confirm.email} will be able to see every user, confirm payments and send payouts. They'll set up an authenticator code first.`
                : confirm?.kind === "remove-admin"
                  ? "They lose admin access straight away. Their account stays, as a normal account."
                  : "They can't open agent jobs any more. Their account stays."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={busy} className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className={`min-h-11 ${confirm?.kind === "add-admin" ? "" : "bg-[#A33327] hover:bg-[#8a2a20]"}`}
              onClick={async (e) => {
                e.preventDefault();
                if (!confirm) return;
                if (confirm.kind === "add-admin") { if (await call("admin_set_admin", { p_email: confirm.email, p_on: true }, `${confirm.email} is now an admin`)) setEmail(""); }
                else if (confirm.kind === "remove-admin") await call("admin_set_admin", { p_email: confirm.email, p_on: false }, `${confirm.name} is no longer an admin`);
                else await call("admin_set_agent", { p_email: confirm.email, p_base: "", p_on: false }, `${confirm.name} is no longer an agent`);
              }}
            >
              {busy ? "Saving…" : confirm?.kind === "add-admin" ? "Make admin" : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminTeam;
