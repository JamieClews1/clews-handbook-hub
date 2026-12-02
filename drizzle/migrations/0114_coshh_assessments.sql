CREATE TABLE public.coshh_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code text UNIQUE,
  substance text NOT NULL,
  status text NOT NULL DEFAULT 'assessed' CHECK (status IN ('assessed','not_assessed','duplicate','archived')),
  sort_order integer NOT NULL DEFAULT 100,
  manufacturer text,
  description text,
  emergency_phone text,
  location text,
  activity text,
  process_description text,
  persons_at_risk text[] NOT NULL DEFAULT '{}',
  hazard_classes text[] NOT NULL DEFAULT '{}',
  routes_of_exposure text,
  exposure_limits text,
  risks_to_health text,
  control_measures text,
  ppe text[] NOT NULL DEFAULT '{}',
  first_aid text,
  storage_handling text,
  disposal text,
  fire_fighting text,
  exposure_controlled boolean,
  risk_rating text CHECK (risk_rating IN ('high','medium','low')),
  assessed_on date,
  review_due date,
  assessor text,
  version text,
  linked_rams text,
  review_note text,
  source_substance text,
  implied_by text,
  user_types text[] NOT NULL DEFAULT ARRAY['driver','yard']::text[],
  sds_path text,
  sds_name text,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coshh_assessments TO authenticated;
GRANT ALL ON public.coshh_assessments TO service_role;
ALTER TABLE public.coshh_assessments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff view COSHH assessments" ON public.coshh_assessments FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Managers add COSHH assessments" ON public.coshh_assessments FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.is_management(auth.uid()));
CREATE POLICY "Managers edit COSHH assessments" ON public.coshh_assessments FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.is_management(auth.uid())) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.is_management(auth.uid()));
CREATE POLICY "Admins delete COSHH assessments" ON public.coshh_assessments FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));
CREATE TRIGGER coshh_assessments_updated_at BEFORE UPDATE ON public.coshh_assessments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.coshh_signatures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id uuid NOT NULL REFERENCES public.coshh_assessments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  employee_name text,
  signature_image text NOT NULL,
  signed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX coshh_signatures_assessment_idx ON public.coshh_signatures (assessment_id);
CREATE INDEX coshh_signatures_user_idx ON public.coshh_signatures (user_id);
GRANT SELECT, INSERT, DELETE ON public.coshh_signatures TO authenticated;
GRANT ALL ON public.coshh_signatures TO service_role;
ALTER TABLE public.coshh_signatures ENABLE ROW LEVEL SECURITY;
CREATE POLICY "View own or managed COSHH sign-offs" ON public.coshh_signatures FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.is_management(auth.uid()));
CREATE POLICY "Staff sign COSHH for themselves" ON public.coshh_signatures FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.is_staff(auth.uid()));
CREATE POLICY "Admins delete COSHH sign-offs" ON public.coshh_signatures FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Staff read COSHH safety data sheets" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'coshh-documents' AND public.is_staff(auth.uid()));
CREATE POLICY "Managers upload COSHH safety data sheets" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'coshh-documents' AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.is_management(auth.uid())));
CREATE POLICY "Managers remove COSHH safety data sheets" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'coshh-documents' AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.is_management(auth.uid())));

CREATE POLICY "Management can view all toolbox talk signatures" ON public.toolbox_talk_signatures FOR SELECT TO authenticated USING (public.is_management(auth.uid()));
CREATE POLICY "Management can view all RAMS signatures" ON public.rams_user_signatures FOR SELECT TO authenticated USING (public.is_management(auth.uid()));