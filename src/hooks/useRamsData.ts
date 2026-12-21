import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { RamsPerson, RamsSignatureRow } from "@/lib/rams";

export const RAMS_LIST_COLUMNS = "id, reference_code, title, applicable_to, user_types, assigned_users, is_mandatory, review_date, created_date, status, version, archived_at, last_reviewed_at, review_period_months, updated_at, content_review_note";

export interface RamsRow {
  id: string; reference_code: string; title: string; applicable_to: string[]; user_types: string[]; assigned_users: string[] | null;
  content_review_note: string | null;
  is_mandatory: boolean; review_date: string; created_date: string; status: string; version: number; archived_at: string | null;
  last_reviewed_at: string | null; review_period_months: number; updated_at: string;
}

export const ramsKeys = {
  list: ["rams", "list"] as const,
  signatures: (scope: string) => ["rams", "signatures", scope] as const,
  people: ["rams", "people"] as const,
  history: (id: string) => ["rams", "history", id] as const,
};

export function useRamsList() {
  return useQuery({
    queryKey: ramsKeys.list,
    queryFn: async () => {
      const { data, error } = await supabase.from("rams").select(RAMS_LIST_COLUMNS).limit(1000);
      if (error) throw error;
      return (data ?? []) as unknown as RamsRow[];
    },
  });
}

/** Managers read every signature; everyone else can only read their own (row security decides). */
export function useRamsSignatures(scope: string, enabled = true) {
  return useQuery({
    queryKey: ramsKeys.signatures(scope),
    enabled,
    queryFn: async () => {
      const rows: RamsSignatureRow[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("rams_user_signatures").select("id, rams_id, user_id, version, signed_at").order("id").range(from, from + 999);
        if (error) throw error;
        rows.push(...((data ?? []) as RamsSignatureRow[]));
        if (!data || data.length < 1000) break;
      }
      return rows;
    },
  });
}

export function useRamsPeople(enabled: boolean) {
  return useQuery({
    queryKey: ramsKeys.people,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("id, full_name, user_types, is_archived, left_at, is_shared_login").order("full_name").limit(2000);
      if (error) throw error;
      return (data ?? []) as RamsPerson[];
    },
  });
}
