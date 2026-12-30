CREATE OR REPLACE FUNCTION public.pricing_checker_price_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    'postcodes', (SELECT coalesce(jsonb_agg(jsonb_build_object('postcode_prefix', p.postcode_prefix, 'zone_code', p.zone_code, 'area', p.area) ORDER BY p.id), '[]'::jsonb) FROM public.pricing_zone_postcodes p),
    'fuel_rates', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'effective_from_date', to_char(f.effective_from_date, 'YYYY-MM-DD'),
        'vehicle_category', f.vehicle_category,
        'zone', f.zone,
        'surcharge_amount', f.surcharge_amount::text,
        'customer_match', f.customer_match) ORDER BY f.effective_from_date, f.id), '[]'::jsonb)
      FROM public.fuel_surcharge_rates f WHERE f.active),
    'fuel_zones', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'zone_name', z.zone_name, 'postcodes', z.postcodes) ORDER BY z.display_order, z.id), '[]'::jsonb)
      FROM public.postcode_zones z)
  );
END $function$;