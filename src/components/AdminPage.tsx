// Page frame for the admin side (mockups AD1-AD8): sidebar, kente strip, big title.
import type { ReactNode } from "react";
import { AdminNav, ADMIN_SIDEBAR_OFFSET_CLASS } from "@/components/AdminNav";
import { KenteBar } from "@/components/MockupUI";

export const AdminPage = ({ title, sub, action, children, wide = false }: { title: string; sub?: string; action?: ReactNode; children: ReactNode; wide?: boolean }) => (
  <div className="min-h-screen bg-paper">
    <AdminNav />
    <div className={ADMIN_SIDEBAR_OFFSET_CLASS}>
      <div className="hidden md:block"><KenteBar /></div>
      <main className={`mx-auto px-5 pb-16 pt-6 md:px-8 md:pt-8 ${wide ? "max-w-none" : "max-w-6xl"}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-[32px] leading-tight text-ink md:text-[38px]">{title}</h1>
            {sub && <p className="mt-1 font-body text-[14px] text-slate">{sub}</p>}
          </div>
          {action}
        </div>
        <div className="mt-6">{children}</div>
      </main>
    </div>
  </div>
);

export const adminCard = "rounded-2xl border border-line bg-white shadow-[0_1px_0_#E4DCCB,0_12px_28px_-18px_rgba(12,17,25,.35)]";
export const adminLabel = "font-body text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate";
export const usdAdmin = (n: number | string | null | undefined) => {
  const v = Number(n ?? 0);
  return `$${v % 1 === 0 ? v.toLocaleString("en-US") : v.toFixed(2)}`;
};
