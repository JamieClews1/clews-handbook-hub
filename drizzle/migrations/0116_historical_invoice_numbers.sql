ALTER TABLE public.data_hub_jobs
  ADD COLUMN IF NOT EXISTS invoice_number text,
  ADD COLUMN IF NOT EXISTS invoice_ref text;

COMMENT ON COLUMN public.data_hub_jobs.invoice_number IS 'Primary sales invoice number recorded against the job in Skiptrak/Midweigh; one invoice can span both sources.';
COMMENT ON COLUMN public.data_hub_jobs.invoice_ref IS 'Invoice reference exactly as recorded in the upload (may include credit note or pro forma references).';

CREATE INDEX IF NOT EXISTS idx_data_hub_jobs_invoice_number
  ON public.data_hub_jobs (invoice_number) WHERE invoice_number IS NOT NULL;

CREATE OR REPLACE FUNCTION public.text_to_numeric_or_null(_v text)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN btrim(_v) ~ '^-?[0-9]+(\.[0-9]+)?$' THEN btrim(_v)::numeric END
$$;

-- Recorded net charge of an uploaded job: the total where present, otherwise haulage plus added cost.
CREATE OR REPLACE FUNCTION public.data_hub_job_net(_raw jsonb)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT COALESCE(
    public.text_to_numeric_or_null(_raw->>'Cost'),
    public.text_to_numeric_or_null(_raw->>'Total Price'),
    CASE WHEN public.text_to_numeric_or_null(_raw->>'Haulage Cost') IS NOT NULL
      THEN public.text_to_numeric_or_null(_raw->>'Haulage Cost') + COALESCE(public.text_to_numeric_or_null(_raw->>'Added cost'), 0)
    END
  )
$$;

-- Fills invoice numbers on EXISTING jobs only. Never inserts a job.
CREATE OR REPLACE FUNCTION public.apply_job_invoice_numbers(_source text, _rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  _received integer;
  _matched integer;
  _updated integer;
BEGIN
  IF _source NOT IN ('skiptrak', 'midweigh') THEN
    RAISE EXCEPTION 'Unknown source %', _source;
  END IF;
  IF NOT (public.is_management(auth.uid()) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Only Admin or Management can apply invoice numbers';
  END IF;
  IF jsonb_typeof(_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(_rows) > 5000 THEN
    RAISE EXCEPTION 'Rows must be a list of at most 5000 entries';
  END IF;

  WITH incoming AS (
    SELECT DISTINCT ON (btrim(x->>'job_number'))
      btrim(x->>'job_number') AS jn,
      NULLIF(btrim(x->>'invoice_number'), '') AS inv,
      NULLIF(btrim(x->>'invoice_ref'), '') AS ref
    FROM jsonb_array_elements(_rows) x
    WHERE NULLIF(btrim(x->>'job_number'), '') IS NOT NULL
      AND NULLIF(btrim(x->>'invoice_number'), '') IS NOT NULL
  ),
  matched AS (
    SELECT j.id, i.inv, COALESCE(i.ref, i.inv) AS ref,
      (j.invoice_number IS DISTINCT FROM i.inv OR j.invoice_ref IS DISTINCT FROM COALESCE(i.ref, i.inv)) AS changed
    FROM incoming i
    JOIN public.data_hub_jobs j ON j.source = _source AND j.job_number = i.jn
  ),
  upd AS (
    UPDATE public.data_hub_jobs j
    SET invoice_number = m.inv, invoice_ref = m.ref
    FROM matched m
    WHERE j.id = m.id AND m.changed
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM incoming), (SELECT count(*) FROM matched), (SELECT count(*) FROM upd)
  INTO _received, _matched, _updated;

  RETURN jsonb_build_object(
    'received', _received,
    'matched', _matched,
    'updated', _updated,
    'not_found', _received - _matched
  );
END $$;

CREATE OR REPLACE FUNCTION public.search_historical_invoices(
  _q text DEFAULT NULL,
  _from date DEFAULT NULL,
  _to date DEFAULT NULL,
  _source text DEFAULT NULL,
  _limit integer DEFAULT 50,
  _offset integer DEFAULT 0
)
RETURNS TABLE (
  invoice_number text,
  invoice_refs text[],
  first_date date,
  last_date date,
  customers text[],
  sources text[],
  job_count bigint,
  net_total numeric,
  total_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _term text := NULLIF(btrim(COALESCE(_q, '')), '');
  _like text;
BEGIN
  IF NOT public.is_finance_user(auth.uid()) THEN
    RAISE EXCEPTION 'Finance access required';
  END IF;
  IF _term IS NOT NULL THEN
    _like := '%' || replace(replace(replace(_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  RETURN QUERY
  WITH hits AS (
    SELECT DISTINCT j.invoice_number AS inv
    FROM public.data_hub_jobs j
    WHERE j.invoice_number IS NOT NULL
      AND (
        _like IS NULL
        OR j.invoice_number ILIKE _like
        OR j.invoice_ref ILIKE _like
        OR j.job_number = _term
        OR j.customer ILIKE _like
        OR j.site ILIKE _like
        OR j.account_code ILIKE _like
        OR j.order_number_override ILIKE _like
        OR (j.raw->>'Order No') ILIKE _like
      )
  ),
  agg AS (
    SELECT
      j.invoice_number AS inv,
      array_agg(DISTINCT j.invoice_ref) FILTER (WHERE j.invoice_ref IS NOT NULL) AS refs,
      min(j.job_date) AS d1,
      max(j.job_date) AS d2,
      array_agg(DISTINCT j.customer) FILTER (WHERE j.customer IS NOT NULL) AS custs,
      array_agg(DISTINCT j.source) AS srcs,
      count(*) AS jobs,
      sum(public.data_hub_job_net(j.raw)) AS net
    FROM public.data_hub_jobs j
    JOIN hits h ON h.inv = j.invoice_number
    GROUP BY j.invoice_number
  ),
  filtered AS (
    SELECT * FROM agg a
    WHERE (_from IS NULL OR a.d2 >= _from)
      AND (_to IS NULL OR a.d1 <= _to)
      AND (
        _source IS NULL OR _source = 'all'
        OR (_source = 'both' AND cardinality(a.srcs) > 1)
        OR (_source IN ('skiptrak', 'midweigh') AND _source = ANY(a.srcs))
      )
  )
  SELECT f.inv, f.refs, f.d1, f.d2, f.custs, f.srcs, f.jobs, f.net, count(*) OVER ()
  FROM filtered f
  ORDER BY f.d2 DESC NULLS LAST, f.inv DESC
  LIMIT LEAST(GREATEST(COALESCE(_limit, 50), 1), 200)
  OFFSET GREATEST(COALESCE(_offset, 0), 0);
END $$;

CREATE OR REPLACE FUNCTION public.get_historical_invoice_jobs(_invoice_number text)
RETURNS TABLE (
  id uuid,
  source text,
  job_number text,
  job_date date,
  customer text,
  account_code text,
  site text,
  postcode text,
  movement_type text,
  job_type text,
  container_type text,
  waste_description text,
  ewc text,
  weight_t numeric,
  order_no text,
  net numeric,
  invoice_ref text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_finance_user(auth.uid()) THEN
    RAISE EXCEPTION 'Finance access required';
  END IF;
  RETURN QUERY
  SELECT j.id, j.source, j.job_number, j.job_date, j.customer, j.account_code, j.site, j.postcode,
    j.movement_type, j.job_type, j.container_type, j.waste_description, j.ewc, j.weight_t,
    COALESCE(NULLIF(btrim(j.order_number_override), ''), NULLIF(btrim(j.raw->>'Order No'), '')),
    public.data_hub_job_net(j.raw),
    j.invoice_ref
  FROM public.data_hub_jobs j
  WHERE j.invoice_number = _invoice_number
  ORDER BY j.job_date NULLS LAST, j.source, j.job_number;
END $$;

REVOKE ALL ON FUNCTION public.apply_job_invoice_numbers(text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.search_historical_invoices(text, date, date, text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_historical_invoice_jobs(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_job_invoice_numbers(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.search_historical_invoices(text, date, date, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_historical_invoice_jobs(text) TO authenticated;