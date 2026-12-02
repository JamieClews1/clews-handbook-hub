import { supabase } from "@/integrations/supabase/client";

export interface TbtPerson { id: string; full_name: string | null; user_types: string[] | null }

/** Named people who can be asked to sign: current staff only, never shared accounts such as "Yard Team". */
export async function loadSigners(): Promise<{ people: TbtPerson[]; names: Record<string, string> }> {
  const [profiles, shared] = await Promise.all([
    supabase.from("profiles").select("id,full_name,user_types,is_archived,left_at").order("full_name"),
    supabase.from("tbt_settings").select("value").eq("key", "shared_accounts").maybeSingle(),
  ]);
  if (profiles.error) throw profiles.error;
  if (shared.error) throw shared.error;
  const sharedIds = Array.isArray(shared.data?.value) ? (shared.data.value as string[]) : [];
  const all = profiles.data ?? [];
  return {
    names: Object.fromEntries(all.map(p => [p.id, p.full_name ?? "Staff member"])),
    people: all
      .filter(p => !p.is_archived && !p.left_at && !sharedIds.includes(p.id) && (p.user_types ?? []).length > 0)
      .map(p => ({ id: p.id, full_name: p.full_name, user_types: p.user_types as string[] | null })),
  };
}

export const inGroups = (person: TbtPerson, groups: readonly string[]) => (person.user_types ?? []).some(g => groups.includes(g));
