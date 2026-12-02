import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { tbtCan, type TbtAction, type TbtRole } from "@/lib/tbt/roles";

/** The signed-in person's Toolbox Talks permissions (they can only read their own). */
export function useTbtRoles() {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const query = useQuery({
    queryKey: ["tbt-roles", userId],
    enabled: !!userId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      if (!userId) return [];
      const { data, error } = await supabase.from("tbt_role_grants").select("role, languages").eq("user_id", userId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const roles = (query.data ?? []).map(r => r.role as TbtRole);
  return {
    roles,
    reviewLanguages: (query.data ?? []).flatMap(r => (r.role === "tbt_translation_reviewer" ? r.languages : [])),
    can: (action: TbtAction) => tbtCan(roles, action),
    isMember: roles.length > 0,
    loading: authLoading || (!!userId && query.isLoading),
    error: query.isError,
    refetch: query.refetch,
  };
}
