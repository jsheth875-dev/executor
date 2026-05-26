ALTER TABLE public.banks
  ADD COLUMN IF NOT EXISTS min_salaried_vintage_years numeric(5,2) NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS min_business_vintage_years numeric(5,2) NOT NULL DEFAULT 3;

ALTER TABLE public.banks
  DROP CONSTRAINT IF EXISTS banks_min_salaried_vintage_years_check;

ALTER TABLE public.banks
  DROP CONSTRAINT IF EXISTS banks_min_business_vintage_years_check;

ALTER TABLE public.banks
  ADD CONSTRAINT banks_min_salaried_vintage_years_check
  CHECK (min_salaried_vintage_years >= 0 AND min_salaried_vintage_years <= 50);

ALTER TABLE public.banks
  ADD CONSTRAINT banks_min_business_vintage_years_check
  CHECK (min_business_vintage_years >= 0 AND min_business_vintage_years <= 50);

UPDATE public.banks
SET
  min_salaried_vintage_years = CASE WHEN bank_type = 'nbfc' THEN 1 ELSE 2 END,
  min_business_vintage_years = CASE WHEN bank_type = 'nbfc' THEN 2 ELSE 3 END
WHERE min_salaried_vintage_years = 2 AND min_business_vintage_years = 3;

ALTER TABLE public.kyc_submissions
  ADD COLUMN IF NOT EXISTS service_vintage_years numeric(5,2),
  ADD COLUMN IF NOT EXISTS business_vintage_years numeric(5,2);

INSERT INTO public.onboarding_questions
  (key, step, sort_order, label, help_text, placeholder, field_type, options, required, is_builtin, validation_regex)
VALUES
  ('serviceVintageYears', 1, 2, 'Service vintage', 'Enter years and months in current job or continuous salaried employment.', '2', 'number', '[]', true, true, null),
  ('businessVintageYears', 1, 2, 'Business vintage', 'Enter years and months your business or self-employed practice has been running.', '3', 'number', '[]', true, true, null)
ON CONFLICT (key) DO UPDATE
SET
  step = EXCLUDED.step,
  sort_order = EXCLUDED.sort_order,
  label = EXCLUDED.label,
  help_text = EXCLUDED.help_text,
  placeholder = EXCLUDED.placeholder,
  field_type = EXCLUDED.field_type,
  options = EXCLUDED.options,
  required = EXCLUDED.required,
  is_builtin = EXCLUDED.is_builtin,
  active = true,
  updated_at = now();
