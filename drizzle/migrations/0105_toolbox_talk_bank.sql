CREATE TABLE public.toolbox_talk_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'Other',
  suggested_audience text[] NOT NULL DEFAULT '{}',
  duration_minutes integer,
  season text NOT NULL DEFAULT 'All year',
  default_mandatory boolean NOT NULL DEFAULT false,
  source text,
  source_ref text,
  status text NOT NULL DEFAULT 'ready' CHECK (status IN ('draft','ready','archived')),
  times_used integer NOT NULL DEFAULT 0,
  last_used_at date,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.toolbox_talk_templates TO authenticated;
GRANT ALL ON public.toolbox_talk_templates TO service_role;

ALTER TABLE public.toolbox_talk_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage toolbox talk bank"
ON public.toolbox_talk_templates
FOR ALL TO authenticated
USING (public.has_role((SELECT auth.uid()), 'admin'::app_role))
WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'::app_role));

CREATE TRIGGER update_toolbox_talk_templates_updated_at
BEFORE UPDATE ON public.toolbox_talk_templates
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.toolbox_talks
  ADD COLUMN template_id uuid REFERENCES public.toolbox_talk_templates(id) ON DELETE SET NULL,
  ADD COLUMN template_version_snapshot text,
  ADD COLUMN sign_off_due_date date,
  ADD COLUMN delivery_date date,
  ADD COLUMN presenter_id uuid,
  ADD COLUMN delivery_site text,
  ADD COLUMN scheduled_publish_date date,
  ADD COLUMN previous_version_id uuid REFERENCES public.toolbox_talks(id) ON DELETE SET NULL;

CREATE INDEX toolbox_talks_template_id_idx ON public.toolbox_talks(template_id);

-- Once anyone has signed a talk, its wording is fixed.
CREATE OR REPLACE FUNCTION public.toolbox_talk_lock_signed_body()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.title IS DISTINCT FROM OLD.title OR NEW.content IS DISTINCT FROM OLD.content)
     AND (EXISTS (SELECT 1 FROM public.toolbox_talk_signatures s WHERE s.toolbox_talk_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.toolbox_talk_guest_signatures g WHERE g.toolbox_talk_id = OLD.id)) THEN
    RAISE EXCEPTION 'This Toolbox Talk has been signed, so its wording is locked. Create a new version to change it.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER toolbox_talk_lock_signed_body
BEFORE UPDATE ON public.toolbox_talks
FOR EACH ROW EXECUTE FUNCTION public.toolbox_talk_lock_signed_body();

CREATE OR REPLACE FUNCTION public.publish_toolbox_talk_from_template(
  _template_id uuid,
  _title text,
  _content text,
  _user_types text[],
  _assigned_users uuid[],
  _is_mandatory boolean,
  _sign_off_due_date date,
  _delivery_date date,
  _presenter_id uuid,
  _delivery_site text,
  _publish_on date
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Europe/London')::date;
  _tpl public.toolbox_talk_templates%ROWTYPE;
  _next integer;
  _ref text;
  _id uuid;
  _live boolean;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'Only managers can publish Toolbox Talks';
  END IF;
  IF coalesce(btrim(_title), '') = '' OR coalesce(btrim(_content), '') = '' THEN
    RAISE EXCEPTION 'A title and talk wording are required';
  END IF;
  IF coalesce(array_length(_user_types, 1), 0) = 0 AND coalesce(array_length(_assigned_users, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Choose at least one audience group';
  END IF;
  IF NOT (coalesce(_user_types, '{}') <@ ARRAY['driver','yard','office','management']) THEN
    RAISE EXCEPTION 'Unknown audience group';
  END IF;

  SELECT * INTO _tpl FROM public.toolbox_talk_templates WHERE id = _template_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That banked talk no longer exists';
  END IF;
  IF _tpl.status = 'archived' THEN
    RAISE EXCEPTION 'That banked talk is archived';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('toolbox_talk_reference'));
  SELECT coalesce(max((substring(reference_code from 'TBT-(\d+)'))::integer), 0) + 1
    INTO _next FROM public.toolbox_talks;
  _ref := 'TBT-' || _next;
  _live := _publish_on IS NULL OR _publish_on <= _today;

  INSERT INTO public.toolbox_talks (
    reference_code, title, content, user_types, assigned_users, is_mandatory, is_published,
    created_date, template_id, template_version_snapshot, sign_off_due_date, delivery_date,
    presenter_id, delivery_site, scheduled_publish_date
  ) VALUES (
    _ref, btrim(_title), _content, coalesce(_user_types, '{}'), coalesce(_assigned_users, '{}'),
    coalesce(_is_mandatory, false), _live,
    CASE WHEN _live THEN _today ELSE _publish_on END,
    _tpl.id, _tpl.body, _sign_off_due_date, _delivery_date, _presenter_id,
    nullif(btrim(coalesce(_delivery_site, '')), ''),
    CASE WHEN _live THEN NULL ELSE _publish_on END
  ) RETURNING id INTO _id;

  UPDATE public.toolbox_talk_templates
     SET times_used = times_used + 1, last_used_at = _today
   WHERE id = _tpl.id;

  RETURN jsonb_build_object('id', _id, 'reference_code', _ref, 'is_published', _live);
END;
$$;

REVOKE ALL ON FUNCTION public.publish_toolbox_talk_from_template(uuid, text, text, text[], uuid[], boolean, date, date, uuid, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_toolbox_talk_from_template(uuid, text, text, text[], uuid[], boolean, date, date, uuid, text, date) TO authenticated;

-- New version of a signed talk: an unpublished copy, original and its signatures untouched.
CREATE OR REPLACE FUNCTION public.create_toolbox_talk_version(_talk_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _src public.toolbox_talks%ROWTYPE;
  _base text;
  _n integer;
  _ref text;
  _id uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'Only managers can create a new version';
  END IF;
  SELECT * INTO _src FROM public.toolbox_talks WHERE id = _talk_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Toolbox Talk not found';
  END IF;
  _base := coalesce(substring(_src.reference_code from '^(TBT-\d+)'), _src.reference_code);
  PERFORM pg_advisory_xact_lock(hashtext('toolbox_talk_reference'));
  SELECT count(*) + 1 INTO _n FROM public.toolbox_talks
   WHERE reference_code = _base OR reference_code LIKE _base || ' v%';
  _ref := _base || ' v' || _n;

  INSERT INTO public.toolbox_talks (
    reference_code, title, content, user_types, assigned_users, is_mandatory, is_published,
    template_id, template_version_snapshot, sign_off_due_date, delivery_date, presenter_id,
    delivery_site, previous_version_id
  ) VALUES (
    _ref, _src.title, _src.content, _src.user_types, _src.assigned_users, _src.is_mandatory, false,
    _src.template_id, _src.template_version_snapshot, _src.sign_off_due_date, _src.delivery_date,
    _src.presenter_id, _src.delivery_site, _src.id
  ) RETURNING id INTO _id;

  RETURN jsonb_build_object('id', _id, 'reference_code', _ref);
END;
$$;

REVOKE ALL ON FUNCTION public.create_toolbox_talk_version(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_toolbox_talk_version(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.publish_scheduled_toolbox_talks()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _count integer;
BEGIN
  UPDATE public.toolbox_talks
     SET is_published = true, created_date = scheduled_publish_date, scheduled_publish_date = NULL
   WHERE is_published = false
     AND scheduled_publish_date IS NOT NULL
     AND scheduled_publish_date <= (now() AT TIME ZONE 'Europe/London')::date;
  GET DIAGNOSTICS _count = ROW_COUNT;
  RETURN _count;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_scheduled_toolbox_talks() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('publish-scheduled-toolbox-talks', '10 0 * * *', $cron$SELECT public.publish_scheduled_toolbox_talks()$cron$);