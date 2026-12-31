/** Reads for the Sage 50 setup screens. Mapping changes are limited to admin and finance roles by the database. */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all";
import { useAuth } from "@/hooks/useAuth";

const sb = supabase as any;

export interface SageAccountRow { id: string; account_ref: string; name: string; is_active: boolean; last_seen_at: string | null; updated_at: string; updated_by: string | null }
export interface SageNominalRow { id: string; code: string; name: string; is_active: boolean; last_seen_at: string | null; updated_at: string; updated_by: string | null }
export interface SageChargeMappingRow { id: string; charge_type: string; label: string; sort_order: number; nominal_code: string | null; department: number | null; tax_code: string | null; updated_at: string; updated_by: string | null }
export interface SageVatMappingRow { id: string; vat_treatment: string; vat_rate: number; tax_code: string; is_active: boolean; updated_at: string; updated_by: string | null }
export interface SageChangeRow { id: string; table_name: string; record_key: string | null; action: string; old_values: any; new_values: any; changed_by: string | null; changed_at: string }

export const sageKeys = {
  accounts: ["sage", "accounts"] as const,
  nominals: ["sage", "nominals"] as const,
  charges: ["sage", "charge-mappings"] as const,
  vat: ["sage", "vat-mappings"] as const,
  changes: ["sage", "changes"] as const,
  people: ["sage", "people"] as const,
};

export const useSageAccounts = () => useQuery({ queryKey: sageKeys.accounts, queryFn: () => fetchAllRows<SageAccountRow>("sage_accounts", "*", "account_ref") });
export const useSageNominals = () => useQuery({ queryKey: sageKeys.nominals, queryFn: () => fetchAllRows<SageNominalRow>("sage_nominal_codes", "*", "code") });
export const useSageChargeMappings = () => useQuery({ queryKey: sageKeys.charges, queryFn: () => fetchAllRows<SageChargeMappingRow>("sage_charge_mappings", "*", "sort_order") });
export const useSageVatMappings = () => useQuery({ queryKey: sageKeys.vat, queryFn: () => fetchAllRows<SageVatMappingRow>("sage_vat_mappings", "*", "vat_rate") });
export const useSageChanges = () => useQuery({
  queryKey: sageKeys.changes,
  queryFn: async () => {
    const { data, error } = await sb.from("sage_mapping_changes").select("*").order("changed_at", { ascending: false }).limit(50);
    if (error) throw error;
    return (data ?? []) as SageChangeRow[];
  },
});

/** Staff names for "changed by"; a missing name simply shows as a dash. */
export const useStaffNames = () => useQuery({
  queryKey: sageKeys.people,
  staleTime: 5 * 60_000,
  queryFn: async () => {
    const rows = await fetchAllRows<{ id: string; full_name: string | null; email: string }>("profiles", "id, full_name, email", "id");
    return Object.fromEntries(rows.map((p) => [p.id, p.full_name || p.email])) as Record<string, string>;
  },
});

/** Only the admin and finance roles may change Sage mappings (management can read). Mirrors the database rules. */
export function useCanEditSageMappings() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["sage", "can-edit", user?.id ?? null],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await sb.from("user_roles").select("role").eq("user_id", user!.id);
      if (error) throw error;
      return (data ?? []).some((r: any) => ["admin", "finance"].includes(String(r.role)));
    },
  });
  return q.data === true;
}

export const whenChanged = (at: string | null | undefined, by: string | null | undefined, names: Record<string, string> | undefined) =>
  at ? `${new Date(at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}${by ? ` · ${names?.[by] ?? "Unknown user"}` : ""}` : "—";
