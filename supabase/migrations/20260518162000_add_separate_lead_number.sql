CREATE SEQUENCE IF NOT EXISTS public.loan_lead_number_seq START 500001;

CREATE OR REPLACE FUNCTION public.generate_lead_number()
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = public
AS $$
  SELECT 'LD-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.loan_lead_number_seq')::text, 6, '0');
$$;

ALTER TABLE public.loan_applications
  ADD COLUMN IF NOT EXISTS lead_number text UNIQUE,
  ADD COLUMN IF NOT EXISTS lead_created_at timestamptz;

CREATE OR REPLACE FUNCTION public.set_lead_number()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  note text := coalesce(NEW.notes, '');
BEGIN
  IF (NEW.lead_number IS NULL OR NEW.lead_number = '')
    AND (
      NEW.bank_id IS NOT NULL
      OR note LIKE '%FRESH_LEAD%'
      OR note LIKE '%BT_LEAD%'
      OR note LIKE '%BT_APPLY%'
    )
  THEN
    NEW.lead_number := public.generate_lead_number();
    NEW.lead_created_at := coalesce(NEW.lead_created_at, now());
  END IF;

  IF NEW.lead_number IS NOT NULL AND NEW.lead_number <> '' THEN
    NEW.lead_created_at := coalesce(NEW.lead_created_at, now());
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_lead_number_trg ON public.loan_applications;
CREATE TRIGGER set_lead_number_trg
BEFORE INSERT OR UPDATE ON public.loan_applications
FOR EACH ROW EXECUTE FUNCTION public.set_lead_number();

UPDATE public.loan_applications
SET lead_number = public.generate_lead_number(),
    lead_created_at = coalesce(lead_created_at, created_at, now())
WHERE lead_number IS NULL
  AND (
    bank_id IS NOT NULL
    OR coalesce(notes, '') LIKE '%FRESH_LEAD%'
    OR coalesce(notes, '') LIKE '%BT_LEAD%'
    OR coalesce(notes, '') LIKE '%BT_APPLY%'
  );
