CREATE OR REPLACE FUNCTION public.get_invoice_letterhead()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'company', (
      SELECT jsonb_build_object(
        'company_name', c.company_name,
        'brand_logo_url', c.brand_logo_url,
        'registered_address', c.registered_address,
        'operational_address', c.operational_address,
        'telephone', c.telephone,
        'email', c.email,
        'website', c.website,
        'vat_number', c.vat_number,
        'company_registration_number', c.company_registration_number
      ) FROM public.company_profile c LIMIT 1
    ),
    'template', (
      SELECT jsonb_build_object(
        'invoice_logo_url', f.invoice_logo_url,
        'invoice_logo_width_mm', f.invoice_logo_width_mm,
        'invoice_show_logo', f.invoice_show_logo,
        'invoice_accent_color', f.invoice_accent_color
      ) FROM public.finance_settings f LIMIT 1
    )
  )
  WHERE auth.uid() IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.get_invoice_letterhead() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_invoice_letterhead() TO authenticated, service_role;