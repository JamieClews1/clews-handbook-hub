CREATE TABLE public.pricing_checker_job_reviews (
  source text NOT NULL DEFAULT 'skiptrak',
  job_number text NOT NULL,
  decision text NOT NULL DEFAULT 'Unreviewed' CHECK (decision = ANY (ARRAY['Real error','Not an error','Fixed','Unreviewed'])),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 5000),
  updated_by uuid NOT NULL REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, job_number)
);
CREATE INDEX pricing_checker_job_reviews_updated_by_idx ON public.pricing_checker_job_reviews (updated_by);
GRANT SELECT, INSERT, UPDATE ON public.pricing_checker_job_reviews TO authenticated;
GRANT ALL ON public.pricing_checker_job_reviews TO service_role;
ALTER TABLE public.pricing_checker_job_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY pricing_job_reviews_read ON public.pricing_checker_job_reviews FOR SELECT TO authenticated
  USING ((SELECT public.has_pricing_checker_access()));
CREATE POLICY pricing_job_reviews_insert ON public.pricing_checker_job_reviews FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_pricing_checker_access()) AND updated_by = (SELECT auth.uid()));
CREATE POLICY pricing_job_reviews_update ON public.pricing_checker_job_reviews FOR UPDATE TO authenticated
  USING ((SELECT public.has_pricing_checker_access()))
  WITH CHECK ((SELECT public.has_pricing_checker_access()) AND updated_by = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.pricing_checker_skiptrak_jobs(p_from date, p_offset integer, p_limit integer)
RETURNS TABLE (job_number text, job_date date, customer text, site text, postcode text, container_type text,
  movement_type text, waste_description text, ewc text, category text, dom_comm text,
  haulage text, added text, total text, invoice_number text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_pricing_checker_access() THEN
    RAISE EXCEPTION 'Pricing Checker access is not approved' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT j.job_number, j.job_date, j.customer, j.site, j.postcode, j.container_type, j.movement_type,
    j.waste_description, j.ewc, j.raw->>'Category', j.raw->>'Dom/ Comm',
    j.raw->>'Haulage Cost', coalesce(j.raw->>'Added cost', j.raw->>'Added Cost'), j.raw->>'Cost', j.invoice_number
  FROM public.data_hub_jobs j
  WHERE j.source = 'skiptrak' AND j.job_date >= p_from
  ORDER BY j.job_number, j.id
  OFFSET greatest(coalesce(p_offset, 0), 0)
  LIMIT least(greatest(coalesce(p_limit, 500), 1), 1000);
END $$;

CREATE OR REPLACE FUNCTION public.pricing_checker_skiptrak_counts(p_from date)
RETURNS TABLE (total bigint, earlier bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_pricing_checker_access() THEN
    RAISE EXCEPTION 'Pricing Checker access is not approved' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT count(*) FILTER (WHERE j.job_date >= p_from), count(*) FILTER (WHERE j.job_date < p_from OR j.job_date IS NULL)
  FROM public.data_hub_jobs j WHERE j.source = 'skiptrak';
END $$;

CREATE OR REPLACE FUNCTION public.pricing_checker_price_list()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_pricing_checker_access() THEN
    RAISE EXCEPTION 'Pricing Checker access is not approved' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'cards', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'customer_type', c.customer_type, 'name', c.name,
        'customer_id', c.customer_id, 'vat_inclusive', c.vat_inclusive, 'effective_date', c.effective_date, 'is_active', c.is_active,
        'customer_names', (SELECT coalesce(jsonb_agg(DISTINCT n), '[]'::jsonb) FROM public.customers cu,
            LATERAL unnest(ARRAY[cu.customer_name, cu.data_hub_customer]) n WHERE cu.id = c.customer_id AND coalesce(n, '') <> ''))
        ORDER BY c.name, c.id), '[]'::jsonb) FROM public.pricing_rate_cards c),
    'zones', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'card_id', z.card_id, 'zone_code', z.zone_code) ORDER BY z.id), '[]'::jsonb) FROM public.pricing_rate_card_zones z),
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'card_id', r.card_id, 'section', r.section, 'label', r.label, 'unit', r.unit, 'display_order', r.display_order) ORDER BY r.card_id, r.display_order, r.id), '[]'::jsonb) FROM public.pricing_rate_card_rows r),
    'values', (SELECT coalesce(jsonb_agg(jsonb_build_object('row_id', v.row_id, 'zone_id', v.zone_id, 'status', v.status, 'price', v.price::text) ORDER BY v.id), '[]'::jsonb) FROM public.pricing_rate_card_values v),
    'postcodes', (SELECT coalesce(jsonb_agg(jsonb_build_object('postcode_prefix', p.postcode_prefix, 'zone_code', p.zone_code, 'area', p.area) ORDER BY p.id), '[]'::jsonb) FROM public.pricing_zone_postcodes p)
  );
END $$;

REVOKE ALL ON FUNCTION public.pricing_checker_skiptrak_jobs(date, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pricing_checker_skiptrak_counts(date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pricing_checker_price_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pricing_checker_skiptrak_jobs(date, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pricing_checker_skiptrak_counts(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pricing_checker_price_list() TO authenticated;