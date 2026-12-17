DROP POLICY IF EXISTS "Customers log setup issues for accessible sites" ON public.customer_portal_setup_issues;
DROP POLICY IF EXISTS "Staff read customer portal setup issues" ON public.customer_portal_setup_issues;

CREATE POLICY "Customers log setup issues for accessible sites"
ON public.customer_portal_setup_issues FOR INSERT TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.customer_sites cs
    JOIN public.customer_portal_memberships m ON m.customer_id = cs.customer_id
    WHERE cs.id = customer_portal_setup_issues.site_id
      AND cs.customer_id = customer_portal_setup_issues.customer_id
      AND m.user_id = (SELECT auth.uid())
      AND (
        EXISTS (SELECT 1 FROM public.customer_portal_site_access a WHERE a.membership_id = m.id AND a.site_id = cs.id)
        OR (m.contact_id IS NOT NULL AND cs.owner_contact_id = m.contact_id)
      )
  )
);

CREATE POLICY "Staff read customer portal setup issues"
ON public.customer_portal_setup_issues FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid())));