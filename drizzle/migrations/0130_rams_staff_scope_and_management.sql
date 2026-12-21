CREATE POLICY "Management can update RAMS" ON public.rams FOR UPDATE TO authenticated USING ((SELECT public.is_management((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_management((SELECT auth.uid()))));
CREATE POLICY "Management can manage RAMS hazards" ON public.rams_hazards FOR ALL TO authenticated USING ((SELECT public.is_management((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_management((SELECT auth.uid()))));
CREATE OR REPLACE FUNCTION public.rams_person_scope_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.rams; p public.profiles;
BEGIN
 SELECT * INTO r FROM public.rams WHERE id=NEW.rams_id;
 SELECT * INTO p FROM public.profiles WHERE id=NEW.user_id;
 IF NOT FOUND OR p.is_archived OR p.left_at IS NOT NULL THEN RAISE EXCEPTION 'Only active named staff can sign RAMS.'; END IF;
 IF NOT (NEW.user_id = ANY(COALESCE(r.assigned_users,'{}'::uuid[]))) AND NOT EXISTS (
  SELECT 1 FROM unnest(r.user_types) rt CROSS JOIN unnest(p.user_types) pt WHERE regexp_replace(lower(trim(rt)), 's$', '') = regexp_replace(lower(trim(pt::text)), 's$', '')
 ) THEN RAISE EXCEPTION 'This RAMS does not apply to this person.'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rams_person_scope_guard BEFORE INSERT ON public.rams_user_signatures FOR EACH ROW EXECUTE FUNCTION public.rams_person_scope_guard();
CREATE OR REPLACE FUNCTION public.profile_shared_login_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.is_shared_login IS DISTINCT FROM OLD.is_shared_login AND auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(),'admin'::app_role) THEN
  RAISE EXCEPTION 'Only administrators can change the shared-login setting.';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER profile_shared_login_guard BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profile_shared_login_guard();