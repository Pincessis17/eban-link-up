// Admin notes: lists that work like a small spreadsheet, and docs for plans. Saves by itself as you type.
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Plus, Search, Sheet as SheetIcon, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { AdminPage, adminCard, adminLabel } from "@/components/AdminPage";
import { AdminDeleteButton } from "@/components/AdminDeleteButton";
import { errMsg } from "@/lib/marketplace";

type SheetContent = { columns: string[]; rows: string[][] };
type DocContent = { text: string };
type Note = { id: string; kind: "sheet" | "doc"; title: string; content: any; updated_at: string };

const blankSheet = (): SheetContent => ({ columns: ["Name", "Phone / WhatsApp", "Notes"], rows: [["", "", ""]] });
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

const AdminNotes = () => {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<"" | "saving" | "saved" | "error">("");
  const [filter, setFilter] = useState("");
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
    setFilter("");
  };

  // ----- list (sheet) editing -----
  const sheet = sel?.kind === "sheet" ? ({ columns: [], rows: [], ...(sel.content ?? {}) } as SheetContent) : null;
  const setSheet = (c: SheetContent) => sel && change({ ...sel, content: c });
  const setCell = (r: number, c: number, v: string) => sheet && setSheet({ ...sheet, rows: sheet.rows.map((row, i) => (i === r ? sheet.columns.map((_, j) => (j === c ? v : row[j] ?? "")) : row)) });
  const shownRows = sheet ? sheet.rows.map((row, i) => ({ row, i })).filter(({ row }) => !filter.trim() || row.some((v) => (v ?? "").toLowerCase().includes(filter.trim().toLowerCase()))) : [];

  return (
    <AdminPage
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
        <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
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
            <div className={`${adminCard} min-w-0 p-4 md:p-6`}>
              <div className="flex flex-wrap items-center gap-3">
                <input aria-label="Title" value={sel.title} maxLength={120} onChange={(e) => change({ ...sel, title: e.target.value })} className="min-w-0 flex-1 rounded-xl border-2 border-transparent bg-transparent px-2 py-1 font-display text-[28px] text-ink hover:border-line focus:border-ink focus:outline-none" />
                <span className={`font-body text-[12px] font-bold ${status === "error" ? "text-kente" : "text-slate"}`} aria-live="polite">
                  {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "error" ? "Not saved" : ""}
                </span>
                <AdminDeleteButton title={`Delete "${sel.title || "Untitled"}"?`} description="This note and everything in it will be permanently removed. This can't be undone." onConfirm={() => remove(sel)} />
              </div>

              {sheet ? (
                <>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <label className="relative block">
                      <span className="sr-only">Search this list</span>
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" aria-hidden />
                      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search" className="h-10 w-56 rounded-xl border border-line bg-paper pl-9 pr-3 font-body text-[14px] text-ink focus:border-ink focus:outline-none" />
                    </label>
                    <span className="font-body text-[13px] text-slate">{sheet.rows.length} row{sheet.rows.length === 1 ? "" : "s"}</span>
                  </div>
                  <div className="mt-3 overflow-x-auto rounded-2xl border border-line">
                    <table className="w-full min-w-[640px] border-collapse font-body text-[14px]">
                      <thead>
                        <tr className="bg-ink text-paper">
                          <th className="w-10 px-2 text-center text-[12px] font-bold text-paper/50">#</th>
                          {sheet.columns.map((c, j) => (
                            <th key={j} className="border-l border-white/10 p-0 text-left">
                              <div className="flex items-center">
                                <input aria-label={`Column ${j + 1} name`} value={c} maxLength={40} onChange={(e) => setSheet({ ...sheet, columns: sheet.columns.map((x, k) => (k === j ? e.target.value : x)) })} className="h-11 w-full min-w-[120px] bg-transparent px-3 font-bold text-paper placeholder:text-paper/40 focus:bg-white/10 focus:outline-none" placeholder="Column name" />
                                {sheet.columns.length > 1 && (
                                  <button type="button" aria-label={`Remove column ${c || j + 1}`} onClick={() => setSheet({ columns: sheet.columns.filter((_, k) => k !== j), rows: sheet.rows.map((r) => r.filter((_, k) => k !== j)) })} className="mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-paper/40 hover:bg-white/10 hover:text-[#FF9C8F]">
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                  </button>
                                )}
                              </div>
                            </th>
                          ))}
                          <th className="w-12 border-l border-white/10 p-0">
                            <button type="button" aria-label="Add a column" onClick={() => setSheet({ columns: [...sheet.columns, ""], rows: sheet.rows.map((r) => [...r, ""]) })} className="flex h-11 w-12 items-center justify-center text-brass hover:bg-white/10"><Plus className="h-4 w-4" aria-hidden /></button>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {shownRows.map(({ row, i }) => (
                          <tr key={i} className="group border-t border-line odd:bg-white even:bg-paper/50">
                            <td className="px-2 text-center text-[12px] text-slate">{i + 1}</td>
                            {sheet.columns.map((_, j) => (
                              <td key={j} className="border-l border-line p-0">
                                <input aria-label={`Row ${i + 1}, ${sheet.columns[j] || `column ${j + 1}`}`} value={row[j] ?? ""} maxLength={500} onChange={(e) => setCell(i, j, e.target.value)} className="h-11 w-full min-w-[120px] bg-transparent px-3 text-ink focus:bg-[#FFF8E6] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brass" />
                              </td>
                            ))}
                            <td className="border-l border-line p-0">
                              <button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => setSheet({ ...sheet, rows: sheet.rows.filter((_, k) => k !== i) })} className="flex h-11 w-12 items-center justify-center text-slate/50 hover:text-kente"><Trash2 className="h-4 w-4" aria-hidden /></button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button type="button" onClick={() => { setFilter(""); setSheet({ ...sheet, rows: [...sheet.rows, sheet.columns.map(() => "")] }); }} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-dashed border-line px-4 font-body text-[14px] font-bold text-ink hover:border-ink">
                    <Plus className="h-4 w-4" aria-hidden /> Add a row
                  </button>
                </>
              ) : (
                <>
                  <p className={`${adminLabel} mt-4`}>Doc</p>
                  <textarea
                    aria-label="Doc"
                    value={(sel.content as DocContent)?.text ?? ""}
                    onChange={(e) => change({ ...sel, content: { text: e.target.value } })}
                    placeholder="Write your plans, ideas, things to do…"
                    className="mt-2 min-h-[460px] w-full resize-y rounded-2xl border border-line bg-paper/40 p-5 font-body text-[16px] leading-relaxed text-ink focus:border-ink focus:bg-white focus:outline-none"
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
