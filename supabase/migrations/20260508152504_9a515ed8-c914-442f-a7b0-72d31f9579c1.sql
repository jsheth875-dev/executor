
CREATE OR REPLACE FUNCTION public.link_staff_to_user(_staff_id uuid, _email text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can link staff';
  END IF;

  IF _email IS NULL OR length(trim(_email)) = 0 THEN
    UPDATE public.staff SET user_id = NULL WHERE id = _staff_id;
    RETURN NULL;
  END IF;

  SELECT id INTO _uid FROM auth.users WHERE lower(email) = lower(trim(_email)) LIMIT 1;
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'No user found with email %', _email;
  END IF;

  UPDATE public.staff SET user_id = _uid WHERE id = _staff_id;
  RETURN _uid;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.link_staff_to_user(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_staff_to_user(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.staff_email(_user_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT email FROM auth.users WHERE id = _user_id;
$$;
REVOKE EXECUTE ON FUNCTION public.staff_email(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_email(uuid) TO authenticated;
