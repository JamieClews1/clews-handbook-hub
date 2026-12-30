CREATE OR REPLACE FUNCTION public.pricing_checker_skiptrak_repeat_prices(p_from date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE result jsonb;
BEGIN
  IF NOT public.has_pricing_checker_access() THEN
    RAISE EXCEPTION 'Pricing Checker access is not approved' USING ERRCODE = '42501';
  END IF;
  WITH j AS (
    SELECT d.job_number, d.job_date,
      lower(regexp_replace(regexp_replace(coalesce(d.customer, ''), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g')) AS c,
      lower(regexp_replace(regexp_replace(coalesce(d.site, ''), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g')) AS s,
      lower(regexp_replace(regexp_replace(coalesce(d.container_type, ''), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g')) AS ct,
      CASE WHEN btrim(d.raw->>'Haulage Cost') ~ '^\d+(\.\d+)?$' THEN btrim(d.raw->>'Haulage Cost')::numeric END AS h
    FROM public.data_hub_jobs d
    WHERE d.source = 'skiptrak'
  ), priced AS (
    SELECT * FROM j WHERE s <> '' AND ct <> '' AND h > 0
  ), counted AS (
    SELECT job_number, job_date, count(*) OVER (PARTITION BY c, s, ct, h) AS times FROM priced
  )
  SELECT coalesce(jsonb_object_agg(job_number, times), '{}'::jsonb) INTO result
  FROM counted WHERE job_date >= p_from AND times > 1;
  RETURN result;
END $function$;

REVOKE ALL ON FUNCTION public.pricing_checker_skiptrak_repeat_prices(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pricing_checker_skiptrak_repeat_prices(date) TO authenticated, service_role;