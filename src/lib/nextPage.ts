/**
 * Remembers where someone was heading before they had to sign up or sign in (for example
 * "Post a request" on the homepage), so they land there afterwards, even after confirming
 * their email in a new tab.
 */
const KEY = "eban-next";
const OK = /^\/(sender|traveler)\/[a-z0-9/-]*$/i;

export const rememberNext = (path: string | null | undefined) => {
  if (!path || !OK.test(path)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() })); } catch { /* ignore */ }
};

/** The remembered page if it suits this role (and is under a day old), else the role's home. */
export const takeNext = (role: string | null | undefined): string => {
  const home = role === "Admin" ? "/admin/bookings" : role === "Traveller" ? "/traveler" : "/sender/requests";
  let saved: { path?: string; at?: number } | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || "null");
    localStorage.removeItem(KEY);
  } catch { /* ignore */ }
  const p = saved?.path;
  if (!p || !OK.test(p) || Date.now() - (saved?.at ?? 0) > 86_400_000) return home;
  if (role === "Traveller" && p.startsWith("/traveler")) return p;
  if (role === "Sender" && p.startsWith("/sender")) return p;
  return home;
};

/** Like takeNext, but EBAN agents go straight to their jobs when nothing else was waiting. */
export const takeNextFor = async (role: string | null | undefined, uid: string | undefined): Promise<string> => {
  const next = takeNext(role);
  if (!uid || role === "Admin" || (next !== "/sender/requests" && next !== "/traveler")) return next;
  const { fetchAgentBase } = await import("@/hooks/useAgentBase");
  return (await fetchAgentBase(uid)).isAgent ? "/agent" : next;
};
