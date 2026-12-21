ALTER TABLE public.rams ADD COLUMN content_review_note text;
CREATE OR REPLACE FUNCTION public.rams_preserve_edit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE snap jsonb;
BEGIN
 IF OLD.status = 'published' AND NEW.status = 'published' AND (NEW.title, NEW.reference_code, NEW.applicable_to, NEW.notice_to_drivers, NEW.user_types, NEW.assigned_users) IS DISTINCT FROM (OLD.title, OLD.reference_code, OLD.applicable_to, OLD.notice_to_drivers, OLD.user_types, OLD.assigned_users) THEN
   snap := jsonb_build_object('rams', to_jsonb(OLD) - 'creator_signature', 'hazards', COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.display_order) FROM public.rams_hazards h WHERE h.rams_id = OLD.id), '[]'::jsonb));
   NEW.version := OLD.version + 1; NEW.status := 'draft';
   PERFORM public.rams_log(OLD.id, 'new_version', NEW.version, 'Editing started a new draft. Previous assessment and signatures retained.', snap);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rams_preserve_edit BEFORE UPDATE ON public.rams FOR EACH ROW EXECUTE FUNCTION public.rams_preserve_edit();
CREATE OR REPLACE FUNCTION public.rams_require_content_review() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF NEW.content_review_note IS NOT NULL AND (NEW.last_reviewed_at IS DISTINCT FROM OLD.last_reviewed_at OR (OLD.status='draft' AND NEW.status='published')) THEN
   RAISE EXCEPTION '% needs its content corrected before review or publishing: %', trim(NEW.reference_code), NEW.content_review_note;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rams_require_content_review BEFORE UPDATE ON public.rams FOR EACH ROW EXECUTE FUNCTION public.rams_require_content_review();