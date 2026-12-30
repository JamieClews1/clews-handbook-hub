import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { withTimeout } from '@/lib/with-timeout';
export function usePricingCheckerAccess() {
  const {user}=useAuth();
  const query=useQuery({queryKey:['pricing-checker-access',user?.id],enabled:!!user,queryFn:async()=>{
    const [a,m]=await withTimeout(Promise.all([supabase.rpc('has_pricing_checker_access'),supabase.rpc('can_manage_pricing_checker')]),12000,'Pricing Checker access');
    if(a.error)throw a.error;if(m.error)throw m.error;return {allowed:a.data===true,manager:m.data===true};
  },retry:false,staleTime:30000});
  return {...query,allowed:!!user&&query.data?.allowed===true,manager:!!user&&query.data?.manager===true};
}
