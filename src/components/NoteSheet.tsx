// A list in Admin Notes that works like a spreadsheet: resizable columns, wrapped text,
// sort, insert/move/delete rows and columns, paste from Excel, simple formulas, CSV download.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ClipboardEvent, KeyboardEvent, PointerEvent as RPointerEvent } from "react";
import { ArrowDownAZ, ArrowDownZA, ArrowLeft, ArrowRight, ChevronDown, Download, Plus, Search, Snowflake, Trash2, WrapText } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type SheetContent = { columns: string[]; rows: string[][]; widths?: number[]; wrap?: boolean; freeze?: boolean };

const DEFAULT_W = 220;
const MIN_W = 80;
const MAX_W = 900;
const NUM_W = 52;

export const colName = (j: number) => {
  let s = "";
  let n = j + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};
const colIndex = (letters: string) => letters.split("").reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;

const toNum = (v: number | string) => {
  if (typeof v === "number") return v;
  // Plain numbers only, with an optional currency sign and thousands commas. Phone numbers stay text.
  const t = v.trim().replace(/^(GH₵|₵|\$|Rs\.?|MUR|USD)\s?/i, "").replace(/,(?=\d{3}(\D|$))/g, "");
  if (!/^-?(\d+(\.\d+)?|\.\d+)%?$/.test(t)) return NaN;
  const n = t.endsWith("%") ? Number(t.slice(0, -1)) / 100 : Number(t);
  return Number.isFinite(n) ? n : NaN;
};

const FUNCS: Record<string, (a: number[]) => number> = {
  SUM: (a) => a.reduce((x, y) => x + y, 0),
  AVERAGE: (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0),
  AVG: (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0),
  MIN: (a) => (a.length ? Math.min(...a) : 0),
  MAX: (a) => (a.length ? Math.max(...a) : 0),
  COUNT: (a) => a.length,
  ROUND: (a) => {
    const d = Math.max(0, Math.min(10, Math.trunc(a[1] ?? 0)));
    return Math.round((a[0] ?? 0) * 10 ** d) / 10 ** d;
  },
};

// A small, safe formula reader: =A1+B2*2, =SUM(C1:C9), =AVERAGE(B2:B5, 10), =ROUND(A1/3, 2).
const evalFormula = (src: string, get: (r: number, c: number) => number | string): number => {
  const s = src.slice(1).replace(/\s+/g, "").toUpperCase();
  let p = 0;
  const ref = (): [number, number] | null => {
    const m = /^([A-Z]{1,3})(\d{1,5})/.exec(s.slice(p));
    if (!m) return null;
    p += m[0].length;
    return [Number(m[2]) - 1, colIndex(m[1])];
  };
  const args = (): number[] => {
    const out: number[] = [];
    if (s[p] === ")") return out;
    for (;;) {
      const save = p;
      const a = ref();
      if (a && s[p] === ":") {
        p++;
        const b = ref();
        if (!b) throw new Error("range");
        for (let r = Math.min(a[0], b[0]); r <= Math.max(a[0], b[0]); r++)
          for (let c = Math.min(a[1], b[1]); c <= Math.max(a[1], b[1]); c++) {
            const n = toNum(get(r, c));
            if (!Number.isNaN(n)) out.push(n);
          }
      } else {
        p = save;
        out.push(expr());
      }
      if (s[p] === ",") {
        p++;
        continue;
      }
      return out;
    }
  };
  const atom = (): number => {
    if (s[p] === "(") {
      p++;
      const v = expr();
      if (s[p++] !== ")") throw new Error(")");
      return v;
    }
    if (s[p] === "-") {
      p++;
      return -atom();
    }
    if (s[p] === "+") {
      p++;
      return atom();
    }
    const fm = /^([A-Z]+)\(/.exec(s.slice(p));
    if (fm && FUNCS[fm[1]]) {
      p += fm[0].length;
      const a = args();
      if (s[p++] !== ")") throw new Error(")");
      return FUNCS[fm[1]](a);
    }
    const r = ref();
    if (r) {
      const v = get(r[0], r[1]);
      if (v === "") return 0;
      const n = toNum(v);
      if (Number.isNaN(n)) throw new Error("text");
      return n;
    }
    const nm = /^(\d+(\.\d+)?|\.\d+)/.exec(s.slice(p));
    if (nm) {
      p += nm[0].length;
      return Number(nm[0]);
    }
    throw new Error("bad");
  };
  const term = (): number => {
    let v = atom();
    while (s[p] === "*" || s[p] === "/") {
      const op = s[p++];
      const b = atom();
      v = op === "*" ? v * b : v / b;
    }
    return v;
  };
  const expr = (): number => {
    let v = term();
    while (s[p] === "+" || s[p] === "-") {
      const op = s[p++];
      const b = term();
      v = op === "+" ? v + b : v - b;
    }
    return v;
  };
  const v = expr();
  if (p !== s.length) throw new Error("end");
  return v;
};

const fmt = (n: number) => (Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 4 }) : "#ERROR");

type CellProps = {
  r: number;
  c: number;
  raw: string;
  shown: string;
  focused: boolean;
  wrap: boolean;
  width: number;
  label: string;
  onChange: (v: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
};

const Cell = ({ r, c, raw, shown, focused, wrap, width, label, onChange, onFocus, onBlur, onKeyDown, onPaste }: CellProps) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const value = focused ? raw : shown;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!wrap) {
      el.style.height = "44px";
      return;
    }
    el.style.height = "0px";
    el.style.height = `${Math.max(44, el.scrollHeight)}px`;
  }, [value, wrap, width]);
  const isFormula = raw.startsWith("=");
  return (
    <textarea
      ref={ref}
      data-cell={`${r}-${c}`}
      aria-label={label}
      value={value}
      rows={1}
      wrap={wrap ? "soft" : "off"}
      maxLength={5000}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      className={`block w-full resize-none overflow-hidden bg-transparent px-3 py-[11px] leading-[22px] text-ink focus:bg-[#FFF8E6] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brass ${
        !focused && isFormula ? "font-bold text-forest" : ""
      } ${wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre"}`}
    />
  );
};

type Props = { sheet: SheetContent; title: string; onChange: (s: SheetContent) => void; tall: boolean };

export const NoteSheet = ({ sheet, title, onChange, tall }: Props) => {
  const [filter, setFilter] = useState("");
  const [focus, setFocus] = useState<[number, number] | null>(null);
  const [live, setLive] = useState<Record<number, number>>({});
  const cols = sheet.columns;
  const rows = sheet.rows;
  const wrap = sheet.wrap ?? true;
  const freeze = sheet.freeze ?? false;
  const widths = cols.map((_, j) => live[j] ?? sheet.widths?.[j] ?? DEFAULT_W);
  const savedWidths = () => cols.map((_, j) => sheet.widths?.[j] ?? DEFAULT_W);

  const set = (patch: Partial<SheetContent>) => onChange({ ...sheet, ...patch });
  const fit = (rs: string[][], n: number) => rs.map((row) => Array.from({ length: n }, (_, j) => row[j] ?? ""));

  // Formula results, worked out once per change.
  const shownValue = useMemo(() => {
    const cache = new Map<string, number | string>();
    const value = (r: number, c: number, seen: Set<string>): number | string => {
      const key = `${r}:${c}`;
      const raw = rows[r]?.[c] ?? "";
      if (!raw.startsWith("=") || raw.length < 2) return raw;
      if (cache.has(key)) return cache.get(key)!;
      if (seen.has(key)) throw new Error("loop");
      const next = new Set(seen).add(key);
      const v = evalFormula(raw, (rr, cc) => value(rr, cc, next));
      cache.set(key, v);
      return v;
    };
    return (r: number, c: number) => {
      const raw = rows[r]?.[c] ?? "";
      if (!raw.startsWith("=") || raw.length < 2) return raw;
      try {
        const v = value(r, c, new Set());
        return typeof v === "number" ? fmt(v) : String(v);
      } catch {
        return "#ERROR";
      }
    };
  }, [rows]);

  const q = filter.trim().toLowerCase();
  const visible = rows.map((_, i) => i).filter((i) => !q || cols.some((_, j) => shownValue(i, j).toLowerCase().includes(q) || (rows[i][j] ?? "").toLowerCase().includes(q)));

  // ----- edits -----
  const setCell = (r: number, c: number, v: string) => set({ rows: rows.map((row, i) => (i === r ? cols.map((_, j) => (j === c ? v : row[j] ?? "")) : row)) });
  const insertRow = (at: number) => set({ rows: [...rows.slice(0, at), cols.map(() => ""), ...rows.slice(at)] });
  const deleteRow = (i: number) => set({ rows: rows.filter((_, k) => k !== i) });
  const insertCol = (at: number) =>
    set({
      columns: [...cols.slice(0, at), "", ...cols.slice(at)],
      rows: fit(rows, cols.length).map((row) => [...row.slice(0, at), "", ...row.slice(at)]),
      widths: [...savedWidths().slice(0, at), DEFAULT_W, ...savedWidths().slice(at)],
    });
  const deleteCol = (j: number) =>
    set({ columns: cols.filter((_, k) => k !== j), rows: rows.map((row) => row.filter((_, k) => k !== j)), widths: savedWidths().filter((_, k) => k !== j) });
  const moveCol = (j: number, d: -1 | 1) => {
    const t = j + d;
    if (t < 0 || t >= cols.length) return;
    const swap = <T,>(a: T[]) => {
      const b = [...a];
      [b[j], b[t]] = [b[t], b[j]];
      return b;
    };
    set({ columns: swap(cols), rows: fit(rows, cols.length).map(swap), widths: swap(savedWidths()) });
  };
  const sortBy = (j: number, dir: 1 | -1) => {
    const sorted = [...rows].sort((a, b) => {
      const x = a[j] ?? "";
      const y = b[j] ?? "";
      if (x === "" && y !== "") return 1;
      if (y === "" && x !== "") return -1;
      return dir * x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
    });
    set({ rows: sorted });
  };

  const focusCell = (r: number, c: number) => {
    window.setTimeout(() => (document.querySelector(`[data-cell="${r}-${c}"]`) as HTMLTextAreaElement | null)?.focus(), 30);
  };
  const go = (r: number, c: number, dRow: number, dCol: number, addAtEnd = false) => {
    const pos = visible.indexOf(r);
    const nc = Math.min(cols.length - 1, Math.max(0, c + dCol));
    const np = pos + dRow;
    if (np >= visible.length) {
      if (addAtEnd && !q) {
        insertRow(rows.length);
        focusCell(rows.length, nc);
      }
      return;
    }
    if (np < 0) return;
    focusCell(visible[np], nc);
  };
  const keys = (r: number, c: number) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
    const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
    if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      go(r, c, 1, 0, true);
    } else if (e.key === "ArrowDown" && atEnd) {
      e.preventDefault();
      go(r, c, 1, 0);
    } else if (e.key === "ArrowUp" && atStart) {
      e.preventDefault();
      go(r, c, -1, 0);
    } else if (e.key === "ArrowRight" && atEnd && c < cols.length - 1) {
      e.preventDefault();
      go(r, c, 0, 1);
    } else if (e.key === "ArrowLeft" && atStart && c > 0) {
      e.preventDefault();
      go(r, c, 0, -1);
    } else if (e.key === "Escape") {
      el.blur();
    }
  };

  // Paste a block copied from Excel or Google Sheets: it fills the cells from here, adding rows and columns.
  const paste = (r: number, c: number) => (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData("text/plain").replace(/\r/g, "").replace(/\n$/, "");
    if (!/[\t\n]/.test(text)) return;
    e.preventDefault();
    const block = text.split("\n").map((line) => line.split("\t"));
    const width = Math.max(cols.length, c + Math.max(...block.map((b) => b.length)));
    const height = Math.max(rows.length, r + block.length);
    const next = Array.from({ length: height }, (_, i) => Array.from({ length: width }, (_, j) => rows[i]?.[j] ?? ""));
    block.forEach((line, di) => line.forEach((v, dj) => (next[r + di][c + dj] = v.slice(0, 5000))));
    set({ columns: Array.from({ length: width }, (_, j) => cols[j] ?? ""), rows: next, widths: Array.from({ length: width }, (_, j) => sheet.widths?.[j] ?? DEFAULT_W) });
  };

  // Drag a column's right edge to make it wider or narrower.
  const startResize = (j: number) => (e: RPointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const w0 = widths[j];
    let last = w0;
    const move = (ev: PointerEvent) => {
      last = Math.min(MAX_W, Math.max(MIN_W, Math.round(w0 + ev.clientX - x0)));
      setLive((l) => ({ ...l, [j]: last }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setLive({});
      set({ widths: savedWidths().map((w, k) => (k === j ? last : w)) });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const nudgeWidth = (j: number) => (e: KeyboardEvent<HTMLSpanElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const w = Math.min(MAX_W, Math.max(MIN_W, widths[j] + (e.key === "ArrowRight" ? 20 : -20)));
    set({ widths: savedWidths().map((x, k) => (k === j ? w : x)) });
  };

  const downloadCsv = () => {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [cols, ...rows.map((_, i) => cols.map((__, j) => shownValue(i, j)))].map((line) => line.map((v) => esc(v ?? "")).join(","));
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(title || "list").replace(/[^\w\- ]+/g, "").trim() || "list"}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Excel-style summary of the column you are in.
  const summary = (() => {
    if (!focus) return null;
    const j = focus[1];
    const nums = visible.map((i) => toNum(shownValue(i, j))).filter((n) => !Number.isNaN(n));
    const filled = visible.filter((i) => (rows[i]?.[j] ?? "") !== "").length;
    return { name: cols[j] || colName(j), filled, nums };
  })();

  const total = NUM_W + widths.reduce((a, b) => a + b, 0) + 52;
  const stickyNum = "sticky left-0 z-10";
  const stickyFirst = freeze ? "sticky z-10" : "";
  const toggle = (on: boolean) =>
    `inline-flex min-h-10 items-center gap-2 rounded-xl border-2 px-3 font-body text-[13px] font-bold ${on ? "border-ink bg-ink text-paper" : "border-line text-ink hover:border-ink"}`;

  return (
    <div className={`flex min-h-0 flex-col ${tall ? "flex-1" : ""}`}>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="relative block">
          <span className="sr-only">Search this list</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" aria-hidden />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search" className="h-10 w-52 rounded-xl border border-line bg-paper pl-9 pr-3 font-body text-[14px] text-ink focus:border-ink focus:outline-none" />
        </label>
        <button type="button" aria-pressed={wrap} onClick={() => set({ wrap: !wrap })} className={toggle(wrap)}>
          <WrapText className="h-4 w-4" aria-hidden /> Wrap text
        </button>
        <button type="button" aria-pressed={freeze} onClick={() => set({ freeze: !freeze })} className={toggle(freeze)}>
          <Snowflake className="h-4 w-4" aria-hidden /> Freeze first column
        </button>
        <button type="button" onClick={downloadCsv} className={toggle(false)}>
          <Download className="h-4 w-4" aria-hidden /> Download for Excel
        </button>
        <span className="ml-auto font-body text-[13px] text-slate">
          {q ? `${visible.length} of ${rows.length}` : rows.length} row{rows.length === 1 ? "" : "s"} · {cols.length} column{cols.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className={`mt-3 overflow-auto rounded-2xl border border-line bg-white ${tall ? "min-h-0 flex-1" : "max-h-[70vh]"}`}>
        <table className="border-collapse font-body text-[14px]" style={{ tableLayout: "fixed", width: total, minWidth: "100%" }}>
          <colgroup>
            <col style={{ width: NUM_W }} />
            {widths.map((w, j) => (
              <col key={j} style={{ width: w }} />
            ))}
            <col style={{ width: 52 }} />
          </colgroup>
          <thead>
            <tr>
              <th className={`${stickyNum} top-0 z-30 bg-ink text-center text-[11px] font-bold text-paper/50`}>#</th>
              {cols.map((name, j) => (
                <th
                  key={j}
                  className={`sticky top-0 border-l border-white/10 bg-ink p-0 text-left align-top ${j === 0 && freeze ? "z-30" : "z-20"}`}
                  style={j === 0 && freeze ? { left: NUM_W } : undefined}
                >
                  <div className="relative">
                    <div className="flex items-center justify-between px-3 pt-1.5">
                      <span className="text-[11px] font-bold tracking-wide text-brass">{colName(j)}</span>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button type="button" aria-label={`Column ${colName(j)} options`} className="-mr-1 flex h-7 w-7 items-center justify-center rounded-md text-paper/60 hover:bg-white/10 hover:text-paper">
                            <ChevronDown className="h-4 w-4" aria-hidden />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="font-body">
                          <DropdownMenuItem onSelect={() => sortBy(j, 1)}><ArrowDownAZ className="mr-2 h-4 w-4" aria-hidden /> Sort A → Z</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => sortBy(j, -1)}><ArrowDownZA className="mr-2 h-4 w-4" aria-hidden /> Sort Z → A</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => insertCol(j)}><Plus className="mr-2 h-4 w-4" aria-hidden /> Insert column left</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => insertCol(j + 1)}><Plus className="mr-2 h-4 w-4" aria-hidden /> Insert column right</DropdownMenuItem>
                          <DropdownMenuItem disabled={j === 0} onSelect={() => moveCol(j, -1)}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Move left</DropdownMenuItem>
                          <DropdownMenuItem disabled={j === cols.length - 1} onSelect={() => moveCol(j, 1)}><ArrowRight className="mr-2 h-4 w-4" aria-hidden /> Move right</DropdownMenuItem>
                          {cols.length > 1 && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onSelect={() => deleteCol(j)} className="text-kente focus:text-kente"><Trash2 className="mr-2 h-4 w-4" aria-hidden /> Delete column</DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <input
                      aria-label={`Column ${colName(j)} name`}
                      value={name}
                      maxLength={60}
                      onChange={(e) => set({ columns: cols.map((x, k) => (k === j ? e.target.value : x)) })}
                      placeholder="Column name"
                      className="h-9 w-full bg-transparent px-3 pb-1 font-bold text-paper placeholder:text-paper/40 focus:bg-white/10 focus:outline-none"
                    />
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`Resize column ${colName(j)}`}
                      aria-valuenow={widths[j]}
                      aria-valuemin={MIN_W}
                      aria-valuemax={MAX_W}
                      tabIndex={0}
                      onPointerDown={startResize(j)}
                      onKeyDown={nudgeWidth(j)}
                      className="absolute -right-1.5 top-0 z-10 h-full w-3 cursor-col-resize touch-none after:absolute after:left-1/2 after:top-2 after:h-[calc(100%-16px)] after:w-[3px] after:-translate-x-1/2 after:rounded after:bg-white/0 hover:after:bg-brass focus:outline-none focus-visible:after:bg-brass"
                    />
                  </div>
                </th>
              ))}
              <th className="sticky top-0 z-20 border-l border-white/10 bg-ink p-0">
                <button type="button" aria-label="Add a column" onClick={() => insertCol(cols.length)} className="flex h-[66px] w-full items-center justify-center text-brass hover:bg-white/10">
                  <Plus className="h-4 w-4" aria-hidden />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((i, pos) => {
              const row = rows[i];
              const stripe = pos % 2 ? "bg-[#FBF9F4]" : "bg-white";
              return (
                <tr key={i} className="border-t border-line align-top">
                  <td className={`${stickyNum} ${stripe} p-0 text-center`}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" aria-label={`Row ${i + 1} options`} className={`h-11 w-full text-[12px] font-bold hover:bg-paper ${focus?.[0] === i ? "text-brass-deep" : "text-slate"}`}>
                          {i + 1}
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="font-body">
                        <DropdownMenuItem onSelect={() => insertRow(i)}><Plus className="mr-2 h-4 w-4" aria-hidden /> Insert row above</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => insertRow(i + 1)}><Plus className="mr-2 h-4 w-4" aria-hidden /> Insert row below</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => deleteRow(i)} className="text-kente focus:text-kente"><Trash2 className="mr-2 h-4 w-4" aria-hidden /> Delete row</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                  {cols.map((_, j) => (
                    <td key={j} className={`border-l border-line p-0 ${stripe} ${j === 0 ? stickyFirst : ""}`} style={j === 0 && freeze ? { left: NUM_W } : undefined}>
                      <Cell
                        r={i}
                        c={j}
                        raw={row[j] ?? ""}
                        shown={shownValue(i, j)}
                        focused={focus?.[0] === i && focus?.[1] === j}
                        wrap={wrap}
                        width={widths[j]}
                        label={`${cols[j] || `Column ${colName(j)}`}, row ${i + 1}`}
                        onChange={(v) => setCell(i, j, v)}
                        onFocus={() => setFocus([i, j])}
                        onBlur={() => setFocus((f) => (f && f[0] === i && f[1] === j ? null : f))}
                        onKeyDown={keys(i, j)}
                        onPaste={paste(i, j)}
                      />
                    </td>
                  ))}
                  <td className={`border-l border-line p-0 ${stripe}`}>
                    <button type="button" aria-label={`Delete row ${i + 1}`} onClick={() => deleteRow(i)} className="flex h-11 w-full items-center justify-center text-slate/40 hover:text-kente">
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => { setFilter(""); insertRow(rows.length); focusCell(rows.length, 0); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-dashed border-line px-4 font-body text-[14px] font-bold text-ink hover:border-ink">
          <Plus className="h-4 w-4" aria-hidden /> Add a row
        </button>
        <p className="font-body text-[12px] text-slate">
          Enter moves down · Shift+Enter new line · drag a column edge to resize · paste from Excel · formulas like <b>=SUM(B1:B9)</b>, <b>=A2*2</b>
        </p>
        {summary && (
          <p className="ml-auto font-body text-[13px] text-ink" aria-live="polite">
            <b>{summary.name}:</b> {summary.filled} filled
            {summary.nums.length > 0 && (
              <>
                {" · "}Sum {fmt(summary.nums.reduce((a, b) => a + b, 0))} · Average {fmt(summary.nums.reduce((a, b) => a + b, 0) / summary.nums.length)}
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
};
