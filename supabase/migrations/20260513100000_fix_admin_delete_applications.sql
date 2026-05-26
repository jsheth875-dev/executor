-- Drop existing delete policy if it exists
DROP POLICY IF EXISTS "Admin delete apps" ON public.loan_applications;

-- Create admin delete policy with proper security
CREATE POLICY "Admin delete apps" ON public.loan_applications
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL 
    AND EXISTS (
      SELECT 1 FROM public.user_roles 
      WHERE user_id = auth.uid()::uuid 
      AND role = 'admin'
    )
  );

-- Ensure RLS is enabled
ALTER TABLE public.loan_applications ENABLE ROW LEVEL SECURITY;
