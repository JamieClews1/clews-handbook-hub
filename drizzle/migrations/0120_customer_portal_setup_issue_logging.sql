CREATE TABLE public.customer_portal_setup_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES public.customer_sites(id) ON DELETE CASCADE,
  issue_code text NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.customer_portal_setup_issues TO authenticated;
GRANT ALL ON public.customer_portal_setup_issues TO service_role;
ALTER TABLE public.customer_portal_setup_issues ENABLE ROW LEVEL SECURITY;

CREATE INDEX customer_portal_setup_issues_site_idx ON public.customer_portal_setup_issues(site_id, created_at DESC);
CREATE INDEX customer_portal_setup_issues_customer_idx ON public.customer_portal_setup_issues(customer_id, created_at DESC);

CREATE POLICY "Customers log setup issues for accessible sites"
ON public.customer_portal_setup_issues FOR INSERT TO authenticated
WITH CHECK (
  created_by = auth.uid()
  AND EXISTS (
    SELECT 1
    FROM public.customer_sites cs
    JOIN public.customer_portal_memberships m ON m.customer_id = cs.customer_id
    WHERE cs.id = customer_portal_setup_issues.site_id
      AND cs.customer_id = customer_portal_setup_issues.customer_id
      AND m.user_id = auth.uid()
      AND (
        EXISTS (SELECT 1 FROM public.customer_portal_site_access a WHERE a.membership_id = m.id AND a.site_id = cs.id)
        OR (m.contact_id IS NOT NULL AND cs.owner_contact_id = m.contact_id)
      )
  )
);

CREATE POLICY "Staff read customer portal setup issues"
ON public.customer_portal_setup_issues FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid()));