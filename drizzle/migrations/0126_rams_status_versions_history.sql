ALTER TABLE public.rams
  ADD COLUMN status text NOT NULL DEFAULT 'published',
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD COLUMN review_period_months integer NOT NULL DEFAULT 12,
  ADD COLUMN last_reviewed_at timestamptz,
  ADD COLUMN last_reviewed_by uuid,
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN archived_by uuid;
ALTER TABLE public.rams ALTER COLUMN status SET DEFAULT 'draft';
ALTER TABLE public.rams ADD CONSTRAINT rams_status_check CHECK (status IN ('draft','published'));
ALTER TABLE public.rams ADD CONSTRAINT rams_review_period_check CHECK (review_period_months BETWEEN 1 AND 60);
CREATE INDEX IF NOT EXISTS rams_archived_at_idx ON public.rams (archived_at);

ALTER TABLE public.profiles ADD COLUMN is_shared_login boolean NOT NULL DEFAULT false;

ALTER TABLE public.rams_user_signatures
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD COLUMN language text,
  ADD COLUMN device text;
ALTER TABLE public.rams_user_signatures ADD CONSTRAINT rams_user_signatures_one_per_version UNIQUE (rams_id, user_id, version);
CREATE INDEX IF NOT EXISTS rams_user_signatures_user_idx ON public.rams_user_signatures (user_id);

CREATE TABLE public.rams_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rams_id uuid NOT NULL REFERENCES public.rams(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('created','reviewed','new_version','published','archived','restored')),
  version integer NOT NULL,
  note text,
  snapshot jsonb,
  actor_id uuid,
  actor_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rams_history_rams_idx ON public.rams_history (rams_id, created_at DESC);
GRANT SELECT ON public.rams_history TO authenticated;
GRANT ALL ON public.rams_history TO service_role;
ALTER TABLE public.rams_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff can view RAMS history" ON public.rams_history FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.rams_can_manage(_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(_uid, 'admin'::app_role) OR public.is_management(_uid)
$$;

CREATE OR REPLACE FUNCTION public.rams_log(_rams_id uuid, _event text, _version integer, _note text, _snapshot jsonb DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.rams_history (rams_id, event, version, note, snapshot, actor_id, actor_name)
  VALUES (_rams_id, _event, _version, _note, _snapshot, auth.uid(), (SELECT full_name FROM public.profiles WHERE id = auth.uid()));
$$;
REVOKE ALL ON FUNCTION public.rams_log(uuid, text, integer, text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rams_guard_signature() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.rams; today date := (now() AT TIME ZONE 'Europe/London')::date;
BEGIN
  SELECT * INTO r FROM public.rams WHERE id = NEW.rams_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RAMS not found'; END IF;
  IF r.archived_at IS NOT NULL THEN RAISE EXCEPTION '% is archived and cannot be signed.', r.reference_code; END IF;
  IF r.status = 'draft' THEN RAISE EXCEPTION '% is a draft. It can be signed once a manager publishes it.', r.reference_code; END IF;
  IF r.review_date < today THEN RAISE EXCEPTION '% is past its review date. Ask a manager to review it before anyone signs.', r.reference_code; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.user_id AND p.is_shared_login) THEN
    RAISE EXCEPTION 'Shared logins cannot sign RAMS. Each person must sign as themselves.';
  END IF;
  NEW.version := r.version;
  RETURN NEW;
END $$;
CREATE TRIGGER rams_guard_signature BEFORE INSERT ON public.rams_user_signatures FOR EACH ROW EXECUTE FUNCTION public.rams_guard_signature();

CREATE OR REPLACE FUNCTION public.rams_guard_delete() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.rams_user_signatures s WHERE s.rams_id = OLD.id) THEN
    RAISE EXCEPTION '% has signatures, so it cannot be deleted. Archive it instead.', OLD.reference_code;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER rams_guard_delete BEFORE DELETE ON public.rams FOR EACH ROW EXECUTE FUNCTION public.rams_guard_delete();

CREATE OR REPLACE FUNCTION public.rams_log_created() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.rams_log(NEW.id, 'created', NEW.version, 'Created as a draft', NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER rams_log_created AFTER INSERT ON public.rams FOR EACH ROW EXECUTE FUNCTION public.rams_log_created();

CREATE OR REPLACE FUNCTION public.rams_mark_reviewed(p_ids uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.rams; n integer := 0; today date := (now() AT TIME ZONE 'Europe/London')::date; next_date date;
BEGIN
  IF NOT public.rams_can_manage(auth.uid()) THEN RAISE EXCEPTION 'Only managers can review RAMS.'; END IF;
  FOR r IN SELECT * FROM public.rams WHERE id = ANY(p_ids) AND archived_at IS NULL AND status = 'published' FOR UPDATE LOOP
    next_date := (today + make_interval(months => r.review_period_months))::date;
    UPDATE public.rams SET review_date = next_date, last_reviewed_at = now(), last_reviewed_by = auth.uid(), updated_at = now() WHERE id = r.id;
    PERFORM public.rams_log(r.id, 'reviewed', r.version, 'Reviewed with no changes. Next review ' || to_char(next_date, 'FMDD Mon YYYY') || '.', NULL);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.rams_start_new_version(p_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.rams; snap jsonb;
BEGIN
  IF NOT public.rams_can_manage(auth.uid()) THEN RAISE EXCEPTION 'Only managers can start a new version.'; END IF;
  SELECT * INTO r FROM public.rams WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR r.archived_at IS NOT NULL THEN RAISE EXCEPTION 'RAMS not found.'; END IF;
  IF r.status = 'draft' THEN RETURN r.version; END IF;
  snap := jsonb_build_object('rams', to_jsonb(r) - 'creator_signature',
    'hazards', COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.display_order) FROM public.rams_hazards h WHERE h.rams_id = p_id), '[]'::jsonb));
  PERFORM public.rams_log(p_id, 'new_version', r.version + 1, 'Version ' || (r.version + 1) || ' started as a draft. Signatures stay with version ' || r.version || '.', snap);
  UPDATE public.rams SET status = 'draft', version = r.version + 1, updated_at = now() WHERE id = p_id;
  RETURN r.version + 1;
END $$;

CREATE OR REPLACE FUNCTION public.rams_publish(p_id uuid) RETURNS date
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.rams; today date := (now() AT TIME ZONE 'Europe/London')::date; next_date date;
BEGIN
  IF NOT public.rams_can_manage(auth.uid()) THEN RAISE EXCEPTION 'Only managers can publish RAMS.'; END IF;
  SELECT * INTO r FROM public.rams WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR r.archived_at IS NOT NULL THEN RAISE EXCEPTION 'RAMS not found.'; END IF;
  IF r.status <> 'draft' THEN RAISE EXCEPTION '% is already published.', r.reference_code; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.rams_hazards WHERE rams_id = p_id) THEN RAISE EXCEPTION 'Add at least one hazard before publishing.'; END IF;
  IF EXISTS (SELECT 1 FROM public.rams x WHERE x.id <> p_id AND x.archived_at IS NULL AND upper(regexp_replace(x.reference_code, '\s+', ' ', 'g')) = upper(regexp_replace(r.reference_code, '\s+', ' ', 'g')) AND x.status = 'published') THEN
    RAISE EXCEPTION 'Another live RAMS already uses the reference %.', trim(r.reference_code);
  END IF;
  next_date := (today + make_interval(months => r.review_period_months))::date;
  UPDATE public.rams SET status = 'published', review_date = next_date, last_reviewed_at = now(), last_reviewed_by = auth.uid(), updated_at = now() WHERE id = p_id;
  PERFORM public.rams_log(p_id, 'published', r.version, 'Version ' || r.version || ' published. Everyone in scope is asked to sign. Next review ' || to_char(next_date, 'FMDD Mon YYYY') || '.', NULL);
  RETURN next_date;
END $$;

CREATE OR REPLACE FUNCTION public.rams_set_archived(p_id uuid, p_archived boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.rams;
BEGIN
  IF NOT public.rams_can_manage(auth.uid()) THEN RAISE EXCEPTION 'Only managers can archive RAMS.'; END IF;
  SELECT * INTO r FROM public.rams WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'RAMS not found.'; END IF;
  IF p_archived AND r.archived_at IS NULL THEN
    UPDATE public.rams SET archived_at = now(), archived_by = auth.uid(), updated_at = now() WHERE id = p_id;
    PERFORM public.rams_log(p_id, 'archived', r.version, 'Archived. Signatures are kept for the audit trail.', NULL);
  ELSIF NOT p_archived AND r.archived_at IS NOT NULL THEN
    UPDATE public.rams SET archived_at = NULL, archived_by = NULL, updated_at = now() WHERE id = p_id;
    PERFORM public.rams_log(p_id, 'restored', r.version, 'Restored from the archive.', NULL);
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.rams_mark_reviewed(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rams_start_new_version(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rams_publish(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rams_set_archived(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rams_mark_reviewed(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rams_start_new_version(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rams_publish(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rams_set_archived(uuid, boolean) TO authenticated;