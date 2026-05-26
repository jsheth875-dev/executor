CREATE OR REPLACE FUNCTION public.admin_delete_user_data(_user_id uuid)
RETURNS TABLE (
  deleted_profiles integer,
  deleted_kyc integer,
  deleted_applications integer,
  deleted_loans integer,
  deleted_roles integer,
  unlinked_staff integer,
  deleted_storage_objects integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  _requester uuid := auth.uid();
  _paths text[];
BEGIN
  IF _requester IS NULL THEN
    RAISE EXCEPTION 'Please sign in again before deleting user data.';
  END IF;

  IF NOT public.has_role(_requester, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only admins can delete user data.';
  END IF;

  IF _requester = _user_id THEN
    RAISE EXCEPTION 'Admins cannot delete their own account from this screen.';
  END IF;

  SELECT array_remove(ARRAY[
    pan_card_path,
    aadhaar_card_path,
    salary_slip_path,
    bank_statement_path,
    cibil_report_path
  ], NULL)
  INTO _paths
  FROM public.kyc_submissions
  WHERE user_id = _user_id;

  DELETE FROM public.loan_applications WHERE user_id = _user_id;
  GET DIAGNOSTICS deleted_applications = ROW_COUNT;

  DELETE FROM public.my_loans WHERE user_id = _user_id;
  GET DIAGNOSTICS deleted_loans = ROW_COUNT;

  DELETE FROM storage.objects
  WHERE bucket_id = 'kyc-docs'
    AND (
      name = ANY(COALESCE(_paths, ARRAY[]::text[]))
      OR name LIKE _user_id::text || '/%'
    );
  GET DIAGNOSTICS deleted_storage_objects = ROW_COUNT;

  DELETE FROM public.kyc_submissions WHERE user_id = _user_id;
  GET DIAGNOSTICS deleted_kyc = ROW_COUNT;

  DELETE FROM public.user_roles WHERE user_id = _user_id;
  GET DIAGNOSTICS deleted_roles = ROW_COUNT;

  UPDATE public.staff SET user_id = NULL WHERE user_id = _user_id;
  GET DIAGNOSTICS unlinked_staff = ROW_COUNT;

  DELETE FROM public.profiles WHERE id = _user_id;
  GET DIAGNOSTICS deleted_profiles = ROW_COUNT;

  IF deleted_profiles <> 1 THEN
    RAISE EXCEPTION 'Profile was not deleted. Check that the selected user still exists and rerun the admin delete policy migration.';
  END IF;

  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_delete_user_data(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user_data(uuid) TO authenticated;
