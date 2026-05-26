DROP POLICY IF EXISTS "Admin delete apps" ON public.loan_applications;

CREATE POLICY "Admin delete apps" ON public.loan_applications
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid()::uuid,'admin'));
