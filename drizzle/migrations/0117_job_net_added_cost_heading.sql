CREATE OR REPLACE FUNCTION public.data_hub_job_net(_raw jsonb)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    public.text_to_numeric_or_null(_raw->>'Cost'),
    public.text_to_numeric_or_null(_raw->>'Total Price'),
    CASE WHEN public.text_to_numeric_or_null(_raw->>'Haulage Cost') IS NOT NULL
      THEN public.text_to_numeric_or_null(_raw->>'Haulage Cost')
        + COALESCE(public.text_to_numeric_or_null(_raw->>'Added cost'), public.text_to_numeric_or_null(_raw->>'Added Cost'), 0)
    END
  )
$function$;