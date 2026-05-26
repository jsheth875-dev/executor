
REVOKE EXECUTE ON FUNCTION public.is_assigned_staff(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.staff_can_view_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_assigned_staff(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_can_view_profile(uuid) TO authenticated;
