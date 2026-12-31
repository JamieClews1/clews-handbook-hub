
CREATE TABLE public.sage_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_ref text NOT NULL UNIQUE,
  name text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT sage_accounts_ref_chk CHECK (account_ref = upper(btrim(account_ref)) AND char_length(account_ref) BETWEEN 1 AND 8)
);

CREATE TABLE public.sage_nominal_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT sage_nominal_codes_code_chk CHECK (code = btrim(code) AND char_length(code) BETWEEN 1 AND 8)
);

CREATE TABLE public.sage_charge_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  charge_type text NOT NULL UNIQUE,
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  nominal_code text,
  department integer,
  tax_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT sage_charge_mappings_nominal_chk CHECK (nominal_code IS NULL OR (nominal_code = btrim(nominal_code) AND char_length(nominal_code) BETWEEN 1 AND 8)),
  CONSTRAINT sage_charge_mappings_department_chk CHECK (department IS NULL OR department BETWEEN 0 AND 999),
  CONSTRAINT sage_charge_mappings_tax_chk CHECK (tax_code IS NULL OR tax_code ~ '^T[0-9]{1,2}$')
);

CREATE TABLE public.sage_vat_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vat_treatment text NOT NULL,
  vat_rate numeric NOT NULL,
  tax_code text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT sage_vat_mappings_unique UNIQUE (vat_treatment, vat_rate),
  CONSTRAINT sage_vat_mappings_treatment_chk CHECK (vat_treatment IN ('standard','reduced','zero','exempt','outside_scope','reverse_charge')),
  CONSTRAINT sage_vat_mappings_rate_chk CHECK (vat_rate >= 0 AND vat_rate <= 100),
  CONSTRAINT sage_vat_mappings_tax_chk CHECK (tax_code ~ '^T[0-9]{1,2}$')
);

CREATE TABLE public.sage_mapping_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name text NOT NULL,
  record_id uuid,
  record_key text,
  action text NOT NULL,
  old_values jsonb,
  new_values jsonb,
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sage_mapping_changes_changed_at_idx ON public.sage_mapping_changes (changed_at DESC);
CREATE INDEX sage_mapping_changes_record_idx ON public.sage_mapping_changes (table_name, record_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.sage_accounts, public.sage_nominal_codes, public.sage_charge_mappings, public.sage_vat_mappings TO authenticated;
GRANT SELECT ON public.sage_mapping_changes TO authenticated;
GRANT ALL ON public.sage_accounts, public.sage_nominal_codes, public.sage_charge_mappings, public.sage_vat_mappings, public.sage_mapping_changes TO service_role;

ALTER TABLE public.sage_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sage_nominal_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sage_charge_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sage_vat_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sage_mapping_changes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Finance users read Sage accounts" ON public.sage_accounts FOR SELECT TO authenticated
  USING ((SELECT public.is_finance_user((SELECT auth.uid()))));
CREATE POLICY "Admin or finance add Sage accounts" ON public.sage_accounts FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));
CREATE POLICY "Admin or finance change Sage accounts" ON public.sage_accounts FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));
CREATE POLICY "Admin or finance remove Sage accounts" ON public.sage_accounts FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));

CREATE POLICY "Finance users read Sage nominal codes" ON public.sage_nominal_codes FOR SELECT TO authenticated
  USING ((SELECT public.is_finance_user((SELECT auth.uid()))));
CREATE POLICY "Admin or finance add Sage nominal codes" ON public.sage_nominal_codes FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));
CREATE POLICY "Admin or finance change Sage nominal codes" ON public.sage_nominal_codes FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));
CREATE POLICY "Admin or finance remove Sage nominal codes" ON public.sage_nominal_codes FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));

CREATE POLICY "Finance users read Sage charge mappings" ON public.sage_charge_mappings FOR SELECT TO authenticated
  USING ((SELECT public.is_finance_user((SELECT auth.uid()))));
CREATE POLICY "Admin or finance add Sage charge mappings" ON public.sage_charge_mappings FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));
CREATE POLICY "Admin or finance change Sage charge mappings" ON public.sage_charge_mappings FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));
CREATE POLICY "Admin or finance remove Sage charge mappings" ON public.sage_charge_mappings FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));

CREATE POLICY "Finance users read Sage VAT mappings" ON public.sage_vat_mappings FOR SELECT TO authenticated
  USING ((SELECT public.is_finance_user((SELECT auth.uid()))));
CREATE POLICY "Admin or finance add Sage VAT mappings" ON public.sage_vat_mappings FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));
CREATE POLICY "Admin or finance change Sage VAT mappings" ON public.sage_vat_mappings FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));
CREATE POLICY "Admin or finance remove Sage VAT mappings" ON public.sage_vat_mappings FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'finance'::public.app_role)));

CREATE POLICY "Finance users read Sage mapping changes" ON public.sage_mapping_changes FOR SELECT TO authenticated
  USING ((SELECT public.is_finance_user((SELECT auth.uid()))));

CREATE FUNCTION public.sage_mapping_touch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END $$;

CREATE FUNCTION public.sage_mapping_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o jsonb; n jsonb; x jsonb;
  skip text[] := ARRAY['updated_at','updated_by','last_seen_at','created_at'];
BEGIN
  IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD) - skip; END IF;
  IF TG_OP <> 'DELETE' THEN n := to_jsonb(NEW) - skip; END IF;
  IF TG_OP = 'UPDATE' AND o = n THEN RETURN NULL; END IF;
  x := coalesce(n, o);
  INSERT INTO public.sage_mapping_changes (table_name, record_id, record_key, action, old_values, new_values, changed_by)
  VALUES (TG_TABLE_NAME, (x->>'id')::uuid,
    coalesce(x->>'account_ref', x->>'code', x->>'charge_type', (x->>'vat_treatment') || ' ' || (x->>'vat_rate')),
    lower(TG_OP), o, n, auth.uid());
  RETURN NULL;
END $$;

REVOKE EXECUTE ON FUNCTION public.sage_mapping_touch() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sage_mapping_audit() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER sage_accounts_touch BEFORE INSERT OR UPDATE ON public.sage_accounts FOR EACH ROW EXECUTE FUNCTION public.sage_mapping_touch();
CREATE TRIGGER sage_accounts_audit AFTER INSERT OR UPDATE OR DELETE ON public.sage_accounts FOR EACH ROW EXECUTE FUNCTION public.sage_mapping_audit();
CREATE TRIGGER sage_nominal_codes_touch BEFORE INSERT OR UPDATE ON public.sage_nominal_codes FOR EACH ROW EXECUTE FUNCTION public.sage_mapping_touch();
CREATE TRIGGER sage_nominal_codes_audit AFTER INSERT OR UPDATE OR DELETE ON public.sage_nominal_codes FOR EACH ROW EXECUTE FUNCTION public.sage_mapping_audit();
CREATE TRIGGER sage_charge_mappings_touch BEFORE INSERT OR UPDATE ON public.sage_charge_mappings FOR EACH ROW EXECUTE FUNCTION public.sage_mapping_touch();
CREATE TRIGGER sage_charge_mappings_audit AFTER INSERT OR UPDATE OR DELETE ON public.sage_charge_mappings FOR EACH ROW EXECUTE FUNCTION public.sage_mapping_audit();
CREATE TRIGGER sage_vat_mappings_touch BEFORE INSERT OR UPDATE ON public.sage_vat_mappings FOR EACH ROW EXECUTE FUNCTION public.sage_mapping_touch();
CREATE TRIGGER sage_vat_mappings_audit AFTER INSERT OR UPDATE OR DELETE ON public.sage_vat_mappings FOR EACH ROW EXECUTE FUNCTION public.sage_mapping_audit();

INSERT INTO public.sage_charge_mappings (charge_type, label, sort_order) VALUES
  ('haulage', 'Haulage', 1),
  ('waste_disposal', 'Waste disposal', 2),
  ('weighbridge_tipping', 'Weighbridge tipping', 3),
  ('added_items', 'Added items', 4),
  ('fuel_surcharge', 'Fuel surcharge', 5),
  ('container_rental', 'Container rental', 6),
  ('permits', 'Permits', 7),
  ('sale_of_recyclables', 'Sale of recyclables', 8);

ALTER TABLE public.invoice_line_items ADD COLUMN IF NOT EXISTS charge_type text;
ALTER TABLE public.invoice_line_items ADD COLUMN IF NOT EXISTS vat_treatment text;
COMMENT ON COLUMN public.invoice_line_items.charge_type IS 'Optional Sage charge type (sage_charge_mappings.charge_type) used to find the nominal code and department on export.';
COMMENT ON COLUMN public.invoice_line_items.vat_treatment IS 'Optional portal VAT treatment (sage_vat_mappings.vat_treatment) used with vat_rate to find the Sage tax code.';

CREATE FUNCTION public.sage_set_customer_ref(p_customer_id uuid, p_ref text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v text := upper(btrim(coalesce(p_ref, '')));
  old_ref text;
  shared jsonb;
BEGIN
  IF NOT public.is_finance_user(auth.uid()) THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = '42501';
  END IF;
  IF p_customer_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.customers WHERE id = p_customer_id) THEN
    RAISE EXCEPTION 'Customer not found';
  END IF;
  IF char_length(v) < 1 OR char_length(v) > 8 THEN
    RAISE EXCEPTION 'A Sage account reference must be 1 to 8 characters';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sage_accounts WHERE account_ref = v AND is_active) THEN
    RAISE EXCEPTION 'Sage account % is not in the active Sage account list', v;
  END IF;
  SELECT accounting_customer_ref INTO old_ref FROM public.customer_finance_details WHERE customer_id = p_customer_id;
  INSERT INTO public.customer_finance_details (customer_id, accounting_customer_ref)
  VALUES (p_customer_id, v)
  ON CONFLICT (customer_id) DO UPDATE SET accounting_customer_ref = EXCLUDED.accounting_customer_ref;
  INSERT INTO public.sage_mapping_changes (table_name, record_id, record_key, action, old_values, new_values, changed_by)
  VALUES ('customer_finance_details', p_customer_id, v, 'confirm_customer_match',
    jsonb_build_object('accounting_customer_ref', old_ref), jsonb_build_object('accounting_customer_ref', v), auth.uid());
  SELECT coalesce(jsonb_agg(c.customer_name ORDER BY c.customer_name), '[]'::jsonb) INTO shared
  FROM public.customer_finance_details f JOIN public.customers c ON c.id = f.customer_id
  WHERE upper(btrim(f.accounting_customer_ref)) = v AND f.customer_id <> p_customer_id;
  RETURN jsonb_build_object('ref', v, 'shared_with', shared);
END $$;

CREATE FUNCTION public.sage_customer_activity(p_months integer DEFAULT 12) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  since date := (current_date - make_interval(months => greatest(1, least(coalesce(p_months, 12), 36))))::date;
  result jsonb;
BEGIN
  IF NOT public.is_finance_user(auth.uid()) THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) INTO result FROM (
    SELECT source::text AS source, max(btrim(customer)) AS customer_name, max(nullif(btrim(account_code), '')) AS account_code,
           NULL::uuid AS customer_id, count(*) AS jobs, max(job_date) AS last_date
    FROM public.data_hub_jobs
    WHERE job_date >= since AND coalesce(btrim(customer), '') <> ''
    GROUP BY source, lower(btrim(customer))
    UNION ALL
    SELECT 'routeone', max(btrim(customer_name)), max(nullif(btrim(account_code), '')), NULL::uuid, count(*), max(scheduled_date)
    FROM public.route_one_jobs
    WHERE scheduled_date >= since AND NOT coalesce(is_test, false) AND coalesce(btrim(customer_name), '') <> ''
    GROUP BY lower(btrim(customer_name))
    UNION ALL
    SELECT 'weighone', max(btrim(customer)), NULL::text, NULL::uuid, count(*), max(first_weigh_at)::date
    FROM public.weighbridge_transactions
    WHERE first_weigh_at >= since AND NOT coalesce(is_test, false) AND status::text <> 'voided' AND coalesce(btrim(customer), '') <> ''
    GROUP BY lower(btrim(customer))
    UNION ALL
    SELECT 'invoice', NULL::text, NULL::text, customer_id, count(*), max(issue_date)
    FROM public.invoices
    WHERE issue_date >= since
    GROUP BY customer_id
  ) x;
  RETURN result;
END $$;

REVOKE EXECUTE ON FUNCTION public.sage_set_customer_ref(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.sage_customer_activity(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sage_set_customer_ref(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sage_customer_activity(integer) TO authenticated, service_role;
