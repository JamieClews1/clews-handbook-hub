CREATE TABLE public.customer_shared_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  description text,
  storage_path text NOT NULL UNIQUE,
  file_size bigint NOT NULL,
  mime_type text,
  uploaded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_shared_files_path_matches_customer CHECK (storage_path LIKE customer_id::text || '/%'),
  CONSTRAINT customer_shared_files_size_positive CHECK (file_size > 0)
);

CREATE INDEX customer_shared_files_customer_created_idx
  ON public.customer_shared_files (customer_id, created_at DESC, id);
CREATE INDEX customer_shared_files_uploaded_by_idx
  ON public.customer_shared_files (uploaded_by);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_shared_files TO authenticated;
GRANT ALL ON public.customer_shared_files TO service_role;

ALTER TABLE public.customer_shared_files ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Administrators and managers read shared files"
  ON public.customer_shared_files FOR SELECT TO authenticated
  USING (
    public.has_role((select auth.uid()), 'admin'::public.app_role)
    OR public.is_management((select auth.uid()))
  );

CREATE POLICY "Portal users read their customer's shared files"
  ON public.customer_shared_files FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.customer_portal_memberships m
    WHERE m.customer_id = customer_shared_files.customer_id
      AND m.user_id = (select auth.uid())
  ));

CREATE POLICY "Administrators and managers share files"
  ON public.customer_shared_files FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role((select auth.uid()), 'admin'::public.app_role)
    OR public.is_management((select auth.uid()))
  );

CREATE POLICY "Administrators and managers change shared files"
  ON public.customer_shared_files FOR UPDATE TO authenticated
  USING (
    public.has_role((select auth.uid()), 'admin'::public.app_role)
    OR public.is_management((select auth.uid()))
  )
  WITH CHECK (
    public.has_role((select auth.uid()), 'admin'::public.app_role)
    OR public.is_management((select auth.uid()))
  );

CREATE POLICY "Administrators and managers remove shared files"
  ON public.customer_shared_files FOR DELETE TO authenticated
  USING (
    public.has_role((select auth.uid()), 'admin'::public.app_role)
    OR public.is_management((select auth.uid()))
  );

CREATE POLICY "Authorised users download customer shared files"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'customer-shared-files'
    AND (
      public.has_role((select auth.uid()), 'admin'::public.app_role)
      OR public.is_management((select auth.uid()))
      OR EXISTS (
        SELECT 1 FROM public.customer_shared_files f
        WHERE f.storage_path = storage.objects.name
          AND EXISTS (
            SELECT 1 FROM public.customer_portal_memberships m
            WHERE m.customer_id = f.customer_id
              AND m.user_id = (select auth.uid())
          )
      )
    )
  );

CREATE POLICY "Administrators and managers upload customer shared files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'customer-shared-files'
    AND (
      public.has_role((select auth.uid()), 'admin'::public.app_role)
      OR public.is_management((select auth.uid()))
    )
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.id = ((storage.foldername(name))[1])::uuid
    )
  );

CREATE POLICY "Administrators and managers delete customer shared files"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'customer-shared-files'
    AND (
      public.has_role((select auth.uid()), 'admin'::public.app_role)
      OR public.is_management((select auth.uid()))
    )
  );