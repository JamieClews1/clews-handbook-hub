CREATE TABLE public.historical_invoice_payments (
  invoice_number text PRIMARY KEY,
  paid_on date NOT NULL,
  note text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.historical_invoice_payments TO authenticated;
GRANT ALL ON public.historical_invoice_payments TO service_role;

ALTER TABLE public.historical_invoice_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Finance staff manage historical invoice payments"
  ON public.historical_invoice_payments FOR ALL TO authenticated
  USING (public.is_finance_user(auth.uid()))
  WITH CHECK (public.is_finance_user(auth.uid()));

-- Paid status is visible to whoever can already read a job on that invoice
-- (the job read is itself subject to data_hub_jobs row-level security).
CREATE POLICY "Readers of an invoice's jobs see its payment"
  ON public.historical_invoice_payments FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.data_hub_jobs j
    WHERE j.invoice_number = historical_invoice_payments.invoice_number
  ));

INSERT INTO public.historical_invoice_payments (invoice_number, paid_on, note) VALUES
  ('1538085', '2026-12-18', 'Suez payment of £5,089.32 received 18/12/2026'),
  ('1538940', '2026-12-18', 'Suez payment of £5,089.32 received 18/12/2026'),
  ('1539067', '2026-12-18', 'Suez payment of £5,089.32 received 18/12/2026');