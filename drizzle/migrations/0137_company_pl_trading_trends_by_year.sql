CREATE OR REPLACE FUNCTION public.company_pl_trading_trends(_year integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET enable_nestloop TO 'off'
 SET jit TO 'off'
AS $function$
DECLARE cutoff date; year_end date := least(current_date, make_date(_year,12,31)); result jsonb;
BEGIN
SELECT min(latest) INTO cutoff FROM (SELECT source,max(job_date) latest FROM public.data_hub_jobs WHERE source IN ('skiptrak','midweigh') AND job_date>=make_date(_year,1,1) AND job_date<=year_end GROUP BY source) s HAVING count(*)=2;
IF cutoff IS NULL THEN RETURN jsonb_build_object('cutoff',NULL,'months','[]'::jsonb,'customers','[]'::jsonb); END IF;
WITH all_jobs AS (
SELECT job_number,source,job_date,customer,weight_t,raw->>'Cost' cost,raw->>'Status' status,job_type,movement_type,linked_skip_job,0 priority FROM public.data_hub_jobs WHERE source IN ('skiptrak','midweigh') AND job_date>=(date_trunc('year',cutoff)-interval '1 year')::date AND job_date<=cutoff
UNION ALL
SELECT job_number,source,job_date,customer,weight_t,raw->>'Cost',raw->>'Status',job_type,movement_type,raw->>'Skip job',1 FROM public.data_hub_jobs_archive WHERE source IN ('skiptrak','midweigh') AND job_date>=(date_trunc('year',cutoff)-interval '1 year')::date AND job_date<=cutoff
), unique_jobs AS MATERIALIZED (
SELECT DISTINCT ON (source,job_number) * FROM all_jobs ORDER BY source,job_number,priority
), eligible AS (
SELECT j.source,j.customer,j.job_date,extract(year FROM j.job_date)::int yr,extract(month FROM j.job_date)::int mo,
CASE WHEN j.source='midweigh' THEN coalesce(j.weight_t,0)/1000 ELSE coalesce(j.weight_t,0) END tonnes,
CASE WHEN regexp_replace(coalesce(j.cost,''),'[£,[:space:]]','','g') ~ '^-?[0-9]+(\.[0-9]+)?$' THEN regexp_replace(j.cost,'[£,[:space:]]','','g')::numeric ELSE NULL END value
FROM unique_jobs j LEFT JOIN (SELECT job_number FROM unique_jobs WHERE source='skiptrak') sk ON sk.job_number=j.linked_skip_job
LEFT JOIN public.data_hub_void_jobs v ON v.source=j.source AND v.job_number=j.job_number
WHERE v.job_number IS NULL AND ((j.source='skiptrak' AND upper(trim(j.status))='Y') OR (j.source='midweigh' AND upper(trim(j.job_type))='WASTEIN' AND upper(trim(j.movement_type))='INWARD' AND sk.job_number IS NULL))
), matched AS MATERIALIZED (
SELECT * FROM eligible WHERE (yr=extract(year FROM cutoff) AND job_date<=cutoff) OR (yr=extract(year FROM cutoff)-1 AND job_date<=(cutoff-interval '1 year')::date)
), monthly AS (
SELECT source,yr,mo,count(*) jobs,sum(tonnes) tonnes,coalesce(sum(value),0) value,count(*) FILTER(WHERE value IS NULL OR value=0) unpriced FROM matched GROUP BY source,yr,mo
), customer_totals AS (
SELECT source,coalesce(customer,'Unknown') customer,coalesce(sum(value) FILTER(WHERE yr=extract(year FROM cutoff)),0) current_value,coalesce(sum(value) FILTER(WHERE yr=extract(year FROM cutoff)-1),0) previous_value,coalesce(sum(tonnes) FILTER(WHERE yr=extract(year FROM cutoff)),0) current_tonnes,coalesce(sum(tonnes) FILTER(WHERE yr=extract(year FROM cutoff)-1),0) previous_tonnes FROM matched WHERE mo>=greatest(1,extract(month FROM cutoff)::int-1) GROUP BY source,customer
)
SELECT jsonb_build_object('cutoff',cutoff,'months',coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY yr,mo,source) FROM monthly m),'[]'::jsonb),'customers',coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM (SELECT * FROM customer_totals ORDER BY abs(current_value-previous_value) DESC LIMIT 12) c),'[]'::jsonb)) INTO result;
RETURN result;
END $function$;

REVOKE ALL ON FUNCTION public.company_pl_trading_trends(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.company_pl_trading_trends(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.get_company_pl_operational_trends()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE yr integer; this_year integer := extract(year FROM current_date)::int;
BEGIN
IF NOT public.has_company_pl_access(auth.uid()) THEN RAISE EXCEPTION 'Not permitted' USING ERRCODE='42501'; END IF;
-- Follow the latest year with an imported P&L, so its unreported months keep their trading evidence after the year ends.
SELECT max(2000+(m.hit)[2]::int) INTO yr
FROM public.company_pl_workbooks w,
     jsonb_array_elements(CASE WHEN jsonb_typeof(w.sheets->'Full set')='array' THEN w.sheets->'Full set' ELSE '[]'::jsonb END) r(cells),
     jsonb_array_elements_text(CASE WHEN jsonb_typeof(r.cells)='array' THEN r.cells ELSE '[]'::jsonb END) c(cell),
     regexp_match(trim(c.cell),'^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$','i') m(hit);
RETURN public.company_pl_trading_trends(least(coalesce(yr,this_year),this_year));
END $function$;