ALTER TABLE public.loan_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kyc_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.my_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin delete apps" ON public.loan_applications;
CREATE POLICY "Admin delete apps" ON public.loan_applications
  FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admin delete kyc submissions" ON public.kyc_submissions;
CREATE POLICY "Admin delete kyc submissions" ON public.kyc_submissions
  FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admin delete user active loans" ON public.my_loans;
CREATE POLICY "Admin delete user active loans" ON public.my_loans
  FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admin delete user profiles" ON public.profiles;
CREATE POLICY "Admin delete user profiles" ON public.profiles
  FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admin delete user roles" ON public.user_roles;
CREATE POLICY "Admin delete user roles" ON public.user_roles
  FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admin unlink staff users" ON public.staff;
CREATE POLICY "Admin unlink staff users" ON public.staff
  FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admin read kyc files" ON storage.objects;
CREATE POLICY "Admin read kyc files" ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'kyc-docs'
    AND public.has_role(auth.uid(), 'admin'::public.app_role)
  );

DROP POLICY IF EXISTS "Admin delete kyc files" ON storage.objects;
CREATE POLICY "Admin delete kyc files" ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'kyc-docs'
    AND public.has_role(auth.uid(), 'admin'::public.app_role)
  );
