import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { BankTalk, BankUse, StaffMember } from "@/lib/toolbox-talk-bank";

export const BANK_KEY = ["toolbox-talk-bank"] as const;
export const BANK_USES_KEY = ["toolbox-talk-bank", "uses"] as const;
export const BANK_STAFF_KEY = ["toolbox-talk-bank", "staff"] as const;

/** Banked talks. Only managers can read them; everyone else gets nothing. */
export function useBankTalks(enabled: boolean) {
  return useQuery({
    queryKey: BANK_KEY,
    enabled,
    queryFn: async (): Promise<BankTalk[]> => {
      const { data, error } = await supabase
        .from("toolbox_talk_templates")
        .select("id, title, summary, body, category, suggested_audience, duration_minutes, season, default_mandatory, source, source_ref, status, times_used, last_used_at, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as BankTalk[];
    },
  });
}

/** Live talks that were published from the bank. */
export function useBankUses(enabled: boolean) {
  return useQuery({
    queryKey: BANK_USES_KEY,
    enabled,
    queryFn: async (): Promise<BankUse[]> => {
      const { data, error } = await supabase
        .from("toolbox_talks")
        .select("id, reference_code, template_id, created_date")
        .not("template_id", "is", null);
      if (error) throw error;
      return (data ?? []) as BankUse[];
    },
  });
}

/** Current staff (not archived, not left), for audience counts and the presenter list. */
export function useBankStaff(enabled: boolean) {
  return useQuery({
    queryKey: BANK_STAFF_KEY,
    enabled,
    queryFn: async (): Promise<StaffMember[]> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, user_types")
        .not("is_archived", "is", true)
        .is("left_at", null)
        .order("full_name");
      if (error) throw error;
      return (data ?? []) as StaffMember[];
    },
  });
}
