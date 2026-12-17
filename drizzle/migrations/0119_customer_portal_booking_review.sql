ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS service_type text,
  ADD COLUMN IF NOT EXISTS po_number text;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_service_type_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_service_type_check
  CHECK (service_type IS NULL OR service_type IN ('exchange', 'collection', 'delivery', 'wait_and_load'));

COMMENT ON COLUMN public.bookings.service_type IS 'Reviewed portal service: exchange, collection, delivery or wait_and_load.';
COMMENT ON COLUMN public.bookings.po_number IS 'Optional customer PO captured in the reviewed portal booking.';

CREATE OR REPLACE FUNCTION public.update_customer_portal_booking(
  p_booking_id uuid,
  p_collection_date date DEFAULT NULL,
  p_collection_time_slot text DEFAULT NULL,
  p_container_type text DEFAULT NULL,
  p_waste_type text DEFAULT NULL,
  p_po_number text DEFAULT NULL,
  p_special_instructions text DEFAULT NULL,
  p_service_type text DEFAULT NULL,
  p_site_id uuid DEFAULT NULL,
  p_cancel boolean DEFAULT false
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_booking public.bookings;
  updated_booking public.bookings;
  target_site uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in required';
  END IF;

  SELECT * INTO current_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR current_booking.source <> 'portal' OR current_booking.status <> 'pending' THEN
    RAISE EXCEPTION 'Only a pending portal booking can be changed or cancelled';
  END IF;

  target_site := COALESCE(p_site_id, current_booking.site_id);
  IF NOT EXISTS (
    SELECT 1
    FROM public.customer_sites cs
    JOIN public.customer_portal_memberships m ON m.customer_id = cs.customer_id
    WHERE cs.id = target_site
      AND m.user_id = auth.uid()
      AND (
        EXISTS (
          SELECT 1 FROM public.customer_portal_site_access a
          WHERE a.membership_id = m.id AND a.site_id = cs.id
        )
        OR (m.contact_id IS NOT NULL AND cs.owner_contact_id = m.contact_id)
      )
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.customer_sites cs
    JOIN public.customer_portal_memberships m ON m.customer_id = cs.customer_id
    WHERE cs.id = current_booking.site_id
      AND m.user_id = auth.uid()
      AND (
        EXISTS (
          SELECT 1 FROM public.customer_portal_site_access a
          WHERE a.membership_id = m.id AND a.site_id = cs.id
        )
        OR (m.contact_id IS NOT NULL AND cs.owner_contact_id = m.contact_id)
      )
  ) THEN
    RAISE EXCEPTION 'You cannot change this booking';
  END IF;

  IF p_cancel THEN
    UPDATE public.bookings SET status = 'cancelled' WHERE id = p_booking_id RETURNING * INTO updated_booking;
  ELSE
    IF p_collection_date IS NULL THEN RAISE EXCEPTION 'Choose a service date'; END IF;
    IF p_service_type NOT IN ('exchange', 'collection', 'delivery', 'wait_and_load') THEN RAISE EXCEPTION 'Choose a valid service'; END IF;
    IF length(btrim(COALESCE(p_po_number, ''))) > 120 THEN RAISE EXCEPTION 'PO number is too long'; END IF;
    UPDATE public.bookings SET
      collection_date = p_collection_date,
      collection_time_slot = NULLIF(btrim(COALESCE(p_collection_time_slot, '')), ''),
      container_type = NULLIF(btrim(COALESCE(p_container_type, '')), ''),
      waste_type = NULLIF(btrim(COALESCE(p_waste_type, '')), ''),
      po_number = NULLIF(btrim(COALESCE(p_po_number, '')), ''),
      special_instructions = NULLIF(btrim(COALESCE(p_special_instructions, '')), ''),
      service_type = p_service_type,
      site_id = target_site
    WHERE id = p_booking_id
    RETURNING * INTO updated_booking;
  END IF;

  RETURN updated_booking;
END;
$$;

REVOKE ALL ON FUNCTION public.update_customer_portal_booking(uuid, date, text, text, text, text, text, text, uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.update_customer_portal_booking(uuid, date, text, text, text, text, text, text, uuid, boolean) TO authenticated;