-- Add unique application_number to loan_applications
CREATE SEQUENCE IF NOT EXISTS public.loan_application_number_seq START 100001;

CREATE OR REPLACE FUNCTION public.generate_application_number()
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = public
AS $$
  SELECT 'LA-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.loan_application_number_seq')::text, 6, '0');
$$;

ALTER TABLE public.loan_applications
  ADD COLUMN IF NOT EXISTS application_number text UNIQUE;

CREATE OR REPLACE FUNCTION public.set_application_number()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.application_number IS NULL OR NEW.application_number = '' THEN
    NEW.application_number := public.generate_application_number();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_application_number_trg ON public.loan_applications;
CREATE TRIGGER set_application_number_trg
BEFORE INSERT ON public.loan_applications
FOR EACH ROW EXECUTE FUNCTION public.set_application_number();

-- Backfill existing rows
UPDATE public.loan_applications
SET application_number = public.generate_application_number()
WHERE application_number IS NULL;