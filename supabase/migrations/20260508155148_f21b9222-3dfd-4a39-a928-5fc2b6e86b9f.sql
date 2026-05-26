CREATE POLICY "Staff read assigned kyc"
ON public.kyc_submissions
FOR SELECT
TO authenticated
USING (public.staff_can_view_profile(user_id));