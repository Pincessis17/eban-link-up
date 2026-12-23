import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type AgentBase = { isAgent: boolean; base: "Accra" | "Mauritius" | null };
let cache: { uid: string; v: AgentBase } | null = null;

/** Is this person an EBAN agent (admins not counted), and at which base. */
export async function fetchAgentBase(uid: string): Promise<AgentBase> {
  if (cache?.uid === uid) return cache.v;
  const { data } = await (supabase as any).rpc("my_agent_base");
  const row = (data as { is_agent: boolean; base: string | null }[] | null)?.[0];
  const v: AgentBase = { isAgent: !!row?.is_agent, base: row?.base === "Mauritius" ? "Mauritius" : row?.base === "Accra" ? "Accra" : null };
  cache = { uid, v };
  return v;
}

export function useAgentBase(uid: string | undefined): AgentBase | null {
  const [v, setV] = useState<AgentBase | null>(cache && cache.uid === uid ? cache.v : null);
  useEffect(() => {
    if (!uid) return;
    let live = true;
    fetchAgentBase(uid).then((x) => live && setV(x));
    return () => { live = false; };
  }, [uid]);
  return v;
}
