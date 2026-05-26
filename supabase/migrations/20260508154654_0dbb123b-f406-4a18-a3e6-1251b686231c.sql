-- Prevent duplicate active staff records for the same user
-- Deactivate older duplicates first, keeping the most recently updated one
WITH ranked AS (
  SELECT id, user_id,
         ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY updated_at DESC, created_at DESC) AS rn
  FROM public.staff
  WHERE user_id IS NOT NULL AND active = true
)
UPDATE public.staff s
SET active = false, user_id = NULL
FROM ranked r
WHERE s.id = r.id AND r.rn > 1;

-- Partial unique index: a user_id can appear at most once among active staff
CREATE UNIQUE INDEX IF NOT EXISTS staff_user_id_active_unique
  ON public.staff (user_id)
  WHERE user_id IS NOT NULL AND active = true;