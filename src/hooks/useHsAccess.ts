import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/** Who may manage Health & Safety records: admins and management (the database enforces the same rule). */
export function useHsAccess() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["hs-access", user?.id],
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const [roles, profile] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", user!.id).eq("role", "admin").maybeSingle(),
        supabase.from("profiles").select("full_name, user_types, signature_image, is_shared_login").eq("id", user!.id).maybeSingle(),
      ]);
      if (roles.error) throw roles.error;
      if (profile.error) throw profile.error;
      const isAdmin = !!roles.data;
      const isManagement = (profile.data?.user_types ?? []).includes("management");
      return { isSharedLogin: !!profile.data?.is_shared_login, isAdmin, isManagement, canManage: isAdmin || isManagement, fullName: profile.data?.full_name ?? null, savedSignature: profile.data?.signature_image ?? null };
    },
  });
  return { isSharedLogin: !!query.data?.isSharedLogin, user, loading: query.isLoading, error: query.error, isAdmin: !!query.data?.isAdmin, canManage: !!query.data?.canManage, fullName: query.data?.fullName ?? null, savedSignature: query.data?.savedSignature ?? null };
}
