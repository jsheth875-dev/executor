
ALTER TABLE public.staff
  ADD COLUMN user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX idx_staff_user_id ON public.staff(user_id);
CREATE INDEX idx_loan_applications_assigned_staff ON public.loan_applications(assigned_staff_id);

-- Helper: is the current user assigned (via staff) to this application?
CREATE OR REPLACE FUNCTION public.is_assigned_staff(_app_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.loan_applications a
    JOIN public.staff s ON s.id = a.assigned_staff_id
    WHERE a.id = _app_id AND s.user_id = auth.uid() AND s.active = true
  )
$$;

CREATE POLICY "Staff read assigned apps" ON public.loan_applications
  FOR SELECT TO authenticated
  USING (public.is_assigned_staff(id));

CREATE POLICY "Staff update assigned apps" ON public.loan_applications
  FOR UPDATE TO authenticated
  USING (public.is_assigned_staff(id))
  WITH CHECK (public.is_assigned_staff(id));

-- Allow staff to see profile basics of users whose apps are assigned to them
CREATE OR REPLACE FUNCTION public.staff_can_view_profile(_profile_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.loan_applications a
    JOIN public.staff s ON s.id = a.assigned_staff_id
    WHERE a.user_id = _profile_id AND s.user_id = auth.uid() AND s.active = true
  )
$$;

CREATE POLICY "Staff view assigned profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.staff_can_view_profile(id));
