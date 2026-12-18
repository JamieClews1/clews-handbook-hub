DROP POLICY "Administrators and managers read shared files" ON public.customer_shared_files;
DROP POLICY "Portal users read their customer's shared files" ON public.customer_shared_files;

CREATE POLICY "Authorised users read customer shared files"
  ON public.customer_shared_files FOR SELECT TO authenticated
  USING (
    (select public.has_role((select auth.uid()), 'admin'::public.app_role))
    OR (select public.is_management((select auth.uid())))
    OR customer_id IN (
      SELECT m.customer_id FROM public.customer_portal_memberships m
      WHERE m.user_id = (select auth.uid())
    )
  );

DROP POLICY "Administrators and managers share files" ON public.customer_shared_files;
CREATE POLICY "Administrators and managers share files"
  ON public.customer_shared_files FOR INSERT TO authenticated
  WITH CHECK (
    (select public.has_role((select auth.uid()), 'admin'::public.app_role))
    OR (select public.is_management((select auth.uid())))
  );

DROP POLICY "Administrators and managers change shared files" ON public.customer_shared_files;
CREATE POLICY "Administrators and managers change shared files"
  ON public.customer_shared_files FOR UPDATE TO authenticated
  USING (
    (select public.has_role((select auth.uid()), 'admin'::public.app_role))
    OR (select public.is_management((select auth.uid())))
  )
  WITH CHECK (
    (select public.has_role((select auth.uid()), 'admin'::public.app_role))
    OR (select public.is_management((select auth.uid())))
  );

DROP POLICY "Administrators and managers remove shared files" ON public.customer_shared_files;
CREATE POLICY "Administrators and managers remove shared files"
  ON public.customer_shared_files FOR DELETE TO authenticated
  USING (
    (select public.has_role((select auth.uid()), 'admin'::public.app_role))
    OR (select public.is_management((select auth.uid())))
  );

DROP POLICY "Authorised users download customer shared files" ON storage.objects;
CREATE POLICY "Authorised users download customer shared files"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'customer-shared-files'
    AND (
      (select public.has_role((select auth.uid()), 'admin'::public.app_role))
      OR (select public.is_management((select auth.uid())))
      OR EXISTS (
        SELECT 1 FROM public.customer_shared_files f
        WHERE f.storage_path = storage.objects.name
          AND f.customer_id IN (
            SELECT m.customer_id FROM public.customer_portal_memberships m
            WHERE m.user_id = (select auth.uid())
          )
      )
    )
  );

DROP POLICY "Administrators and managers upload customer shared files" ON storage.objects;
CREATE POLICY "Administrators and managers upload customer shared files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'customer-shared-files'
    AND (
      (select public.has_role((select auth.uid()), 'admin'::public.app_role))
      OR (select public.is_management((select auth.uid())))
    )
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.id = ((storage.foldername(name))[1])::uuid
    )
  );

DROP POLICY "Administrators and managers delete customer shared files" ON storage.objects;
CREATE POLICY "Administrators and managers delete customer shared files"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'customer-shared-files'
    AND (
      (select public.has_role((select auth.uid()), 'admin'::public.app_role))
      OR (select public.is_management((select auth.uid())))
    )
  );