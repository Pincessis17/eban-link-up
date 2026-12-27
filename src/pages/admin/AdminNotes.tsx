// Admin notes: lists that work like a small spreadsheet, and docs for plans. Saves by itself as you type.
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Maximize2, Minimize2, Sheet as SheetIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminPage, adminCard, adminLabel } from "@/components/AdminPage";
import { AdminDeleteButton } from "@/components/AdminDeleteButton";
import { errMsg } from "@/lib/marketplace";
import { NoteSheet, type SheetContent } from "@/components/NoteSheet";

type DocContent = { text: string };
type Note = { id: string; kind: "sheet" | "doc"; title: string; content: any; updated_at: string };

const blankSheet = (): SheetContent => ({ columns: ["Name", "Phone / WhatsApp", "Notes"], rows: [["", "", ""]] });
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

const AdminNotes = () => {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<"" | "saving" | "saved" | "error">("");
  const [full, setFull] = useState(false);
  const timer = useRef<number | null>(null);
  const pending = useRef<Note | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await (supabase as any).from("admin_notes").select("id, kind, title, content, updated_at").order("updated_at", { ascending: false });
    if (error) toast({ title: "Couldn't load notes", description: errMsg(error), variant: "destructive" });
    setNotes((data as Note[]) ?? []);
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const sel = notes.find((n) => n.id === selId) ?? notes[0] ?? null;

  // Save a second after the last change.
  const flush = useCallback(async () => {
    const n = pending.current;
    if (!n) return;
    pending.current = null;
    setStatus("saving");
    const { error } = await (supabase as any).from("admin_notes").update({ title: n.title.slice(0, 120) || "Untitled", content: n.content, updated_at: new Date().toISOString() }).eq("id", n.id);
    setStatus(error ? "error" : "saved");
    if (error) toast({ title: "Couldn't save", description: errMsg(error), variant: "destructive" });
  }, []);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); void flush(); }, [flush]);

  const change = (n: Note) => {
    setNotes((prev) => prev.map((x) => (x.id === n.id ? n : x)));
    pending.current = n;
    setStatus("saving");
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 900);
  };

  const create = async (kind: "sheet" | "doc") => {
    await flush();
    const content = kind === "sheet" ? blankSheet() : { text: "" };
    const { data, error } = await (supabase as any).from("admin_notes").insert({ kind, title: kind === "sheet" ? "New list" : "New doc", content }).select("id, kind, title, content, updated_at").single();
    if (error) return toast({ title: "Couldn't create it", description: errMsg(error), variant: "destructive" });
    setNotes((prev) => [data as Note, ...prev]);
    setSelId((data as Note).id);
  };

  const remove = async (n: Note): Promise<string | null> => {
    const { error } = await (supabase as any).from("admin_notes").delete().eq("id", n.id);
    if (error) return errMsg(error);
    setNotes((prev) => prev.filter((x) => x.id !== n.id));
    setSelId(null);
    return null;
  };

  const pick = async (id: string) => {
    await flush();
    setSelId(id);
  };

  // ----- list (sheet) editing -----
  const sheet = sel?.kind === "sheet" ? ({ columns: [], rows: [], ...(sel.content ?? {}) } as SheetContent) : null;
  const setSheet = (c: SheetContent) => sel && change({ ...sel, content: c });

  return (
    <AdminPage
      wide
      title="Notes"
      sub="Your own lists and docs: people to reach out to, plans, ideas. Only admins can see them."
      action={
        <div className="flex gap-2">
          <button type="button" onClick={() => create("sheet")} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-4 font-body text-[14px] font-bold text-paper"><SheetIcon className="h-4 w-4" aria-hidden /> New list</button>
          <button type="button" onClick={() => create("doc")} className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-ink px-4 font-body text-[14px] font-bold text-ink"><FileText className="h-4 w-4" aria-hidden /> New doc</button>
        </div>
      }
    >
      {loading ? (
        <p className="font-body text-sm text-slate">Loading…</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start">
          {/* All notes */}
          <nav aria-label="Your notes" className={`${adminCard} p-2`}>
            {notes.length === 0 && <p className="p-3 font-body text-[14px] text-slate">Nothing yet. Make a list or a doc.</p>}
            {notes.map((n) => {
              const on = sel?.id === n.id;
              const Icon = n.kind === "sheet" ? SheetIcon : FileText;
              return (
                <button key={n.id} type="button" onClick={() => pick(n.id)} className={`flex w-full items-center gap-3 rounded-xl p-3 text-left ${on ? "bg-[#FFF8E6]" : "hover:bg-paper"}`}>
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${n.kind === "sheet" ? "bg-forest/10 text-forest" : "bg-brass/15 text-brass-deep"}`}><Icon className="h-4 w-4" aria-hidden /></span>
                  <span className="min-w-0">
                    <span className="block truncate font-body text-[15px] font-bold text-ink">{n.title || "Untitled"}</span>
                    <span className="block font-body text-[12px] text-slate">{n.kind === "sheet" ? `List · ${(n.content?.rows ?? []).length} rows` : "Doc"} · {when(n.updated_at)}</span>
                  </span>
                </button>
              );
            })}
          </nav>

          {/* The open note */}
          {sel && (
            <div className={full ? "fixed inset-0 z-50 flex flex-col bg-white p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] md:p-6" : `${adminCard} min-w-0 p-4 md:p-6`} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? sel.title || "Note" : undefined}>
              <div className="flex flex-wrap items-center gap-3">
                <input aria-label="Title" value={sel.title} maxLength={120} onChange={(e) => change({ ...sel, title: e.target.value })} className="min-w-0 flex-1 rounded-xl border-2 border-transparent bg-transparent px-2 py-1 font-display text-[28px] text-ink hover:border-line focus:border-ink focus:outline-none" />
                <span className={`font-body text-[12px] font-bold ${status === "error" ? "text-kente" : "text-slate"}`} aria-live="polite">
                  {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "error" ? "Not saved" : ""}
                </span>
                <button type="button" onClick={() => setFull((f) => !f)} aria-pressed={full} className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-ink px-3 font-body text-[13px] font-bold text-ink hover:bg-ink hover:text-paper">
                  {full ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />} {full ? "Exit full page" : "Full page"}
                </button>
                <AdminDeleteButton title={`Delete "${sel.title || "Untitled"}"?`} description="This note and everything in it will be permanently removed. This can't be undone." onConfirm={() => remove(sel)} />
              </div>

              {sheet ? (
                <NoteSheet sheet={sheet} title={sel.title} onChange={setSheet} tall={full} />
              ) : (
                <>
                  <p className={`${adminLabel} mt-4`}>Doc</p>
                  <textarea
                    aria-label="Doc"
                    value={(sel.content as DocContent)?.text ?? ""}
                    onChange={(e) => change({ ...sel, content: { text: e.target.value } })}
                    placeholder="Write your plans, ideas, things to do…"
                    className={`mt-2 w-full resize-y rounded-2xl border border-line bg-paper/40 p-5 font-body text-[16px] leading-relaxed text-ink focus:border-ink focus:bg-white focus:outline-none ${full ? "min-h-0 flex-1" : "min-h-[460px]"}`}
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}
    </AdminPage>
  );
};

export default AdminNotes;
