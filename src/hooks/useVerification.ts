import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useLiveRefresh } from "@/lib/liveRefresh";

export type CheckStatus = "none" | "pending" | "approved" | "rejected";

/** The person's two checks (ID document and face video), live. */
export function useVerification() {
  const { user } = useAuth();
  const [id, setId] = useState<CheckStatus | null>(null);
  const [face, setFace] = useState<CheckStatus | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const latest = (table: string) =>
      (supabase as any).from(table).select("status").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const [{ data: a }, { data: b }] = await Promise.all([latest("id_documents"), latest("identity_checks")]);
    setId(((a as { status?: string } | null)?.status as CheckStatus) ?? "none");
    setFace(((b as { status?: string } | null)?.status as CheckStatus) ?? "none");
  }, [user]);

  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load);

  const loaded = id !== null && face !== null;
  return {
    loaded,
    id: id ?? "none",
    face: face ?? "none",
    /** Both checks approved by the team. */
    verified: id === "approved" && face === "approved",
    /** Both checks at least sent in (approved or waiting for review). */
    submitted: (id === "approved" || id === "pending") && (face === "approved" || face === "pending"),
    reload: load,
  };
}
