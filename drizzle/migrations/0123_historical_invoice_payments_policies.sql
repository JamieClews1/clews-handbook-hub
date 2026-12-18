DROP POLICY "Finance staff manage historical invoice payments" ON public.historical_invoice_payments;
DROP POLICY "Readers of an invoice's jobs see its payment" ON public.historical_invoice_payments;

CREATE POLICY "Finance and readers of an invoice's jobs see its payment"
  ON public.historical_invoice_payments FOR SELECT TO authenticated
  USING (
    (select public.is_finance_user((select auth.uid())))
    OR EXISTS (
      SELECT 1 FROM public.data_hub_jobs j
      WHERE j.invoice_number = historical_invoice_payments.invoice_number
    )
  );

CREATE POLICY "Finance staff record historical invoice payments"
  ON public.historical_invoice_payments FOR INSERT TO authenticated
  WITH CHECK ((select public.is_finance_user((select auth.uid()))));

CREATE POLICY "Finance staff change historical invoice payments"
  ON public.historical_invoice_payments FOR UPDATE TO authenticated
  USING ((select public.is_finance_user((select auth.uid()))))
  WITH CHECK ((select public.is_finance_user((select auth.uid()))));

CREATE POLICY "Finance staff remove historical invoice payments"
  ON public.historical_invoice_payments FOR DELETE TO authenticated
  USING ((select public.is_finance_user((select auth.uid()))));