CREATE OR REPLACE FUNCTION public.link_staff_to_user(_staff_id uuid, _email text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid;
  _existing_staff_name text;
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

  SELECT name INTO _existing_staff_name
  FROM public.staff
  WHERE user_id = _uid AND active = true AND id <> _staff_id
  LIMIT 1;

  IF _existing_staff_name IS NOT NULL THEN
    RAISE EXCEPTION 'This user is already assigned as staff (%).', _existing_staff_name;
  END IF;

  UPDATE public.staff SET user_id = _uid WHERE id = _staff_id;
  RETURN _uid;
END;
$function$;