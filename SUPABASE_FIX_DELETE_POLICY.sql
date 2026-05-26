-- Run this SQL in Supabase Dashboard > SQL Editor to fix the delete policy
-- ============================================================================

-- Step 1: View current policies on loan_applications (for debugging)
SELECT schemaname, tablename, policyname, cmd, qual FROM pg_policies 
WHERE tablename = 'loan_applications'
ORDER BY policyname;

-- Step 2: Drop all existing policies on loan_applications
DROP POLICY IF EXISTS "Admin delete apps" ON public.loan_applications;
DROP POLICY IF EXISTS "User read own apps" ON public.loan_applications;
DROP POLICY IF EXISTS "User insert own apps" ON public.loan_applications;
DROP POLICY IF EXISTS "Admin update apps" ON public.loan_applications;

-- Step 3: Recreate READ policy
CREATE POLICY "User read own apps" ON public.loan_applications 
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(),'admin'));

-- Step 4: Recreate INSERT policy
CREATE POLICY "User insert own apps" ON public.loan_applications 
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- Step 5: Recreate UPDATE policy
CREATE POLICY "Admin update apps" ON public.loan_applications 
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(),'admin')) 
  WITH CHECK (public.has_role(auth.uid(),'admin'));

-- Step 6: Create DELETE policy for admins
CREATE POLICY "Admin delete apps" ON public.loan_applications
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(),'admin'));
ENABLED = true; 
-- Step 7: Verify all policies are now in place
SELECT schemaname, tablename, policyname, cmd, qual FROM pg_policies 
WHERE tablename = 'loan_applications'
ORDER BY policyname;
