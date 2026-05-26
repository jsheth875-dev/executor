
-- Onboarding questions configuration
CREATE TABLE public.onboarding_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  step int NOT NULL DEFAULT 0,
  sort_order int NOT NULL DEFAULT 0,
  label text NOT NULL,
  help_text text,
  placeholder text,
  field_type text NOT NULL DEFAULT 'text', -- text|number|tel|select|file|segmented
  options jsonb NOT NULL DEFAULT '[]'::jsonb, -- for select/segmented: [{label,value}]
  required boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  is_builtin boolean NOT NULL DEFAULT false,
  validation_regex text,
  min_value numeric,
  max_value numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.onboarding_questions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read questions" ON public.onboarding_questions
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admins manage questions" ON public.onboarding_questions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER trg_onboarding_questions_touch
  BEFORE UPDATE ON public.onboarding_questions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Add extra_data for custom answers
ALTER TABLE public.kyc_submissions
  ADD COLUMN IF NOT EXISTS extra_data jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Function to seed/reset defaults
CREATE OR REPLACE FUNCTION public.reset_onboarding_questions_to_defaults()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can reset onboarding questions';
  END IF;

  DELETE FROM public.onboarding_questions;

  INSERT INTO public.onboarding_questions (key, step, sort_order, label, help_text, placeholder, field_type, options, required, is_builtin, validation_regex) VALUES
    ('pan', 0, 1, 'PAN number', 'Format: ABCDE1234F', 'ABCDE1234F', 'text', '[]', true, true, '^[A-Z]{5}[0-9]{4}[A-Z]$'),
    ('aadhaar', 0, 2, 'Aadhaar number', '12-digit UID, never shared with banks without consent', '1234 5678 9012', 'text', '[]', true, true, '^\d{12}$'),
    ('employmentType', 1, 1, 'Employment type', null, null, 'segmented',
      '[{"label":"Salaried","value":"Salaried"},{"label":"Self-employed","value":"Self-employed"},{"label":"Business","value":"Business"}]',
      true, true, null),
    ('monthlyIncome', 1, 2, 'Monthly income (₹)', null, '95000', 'number', '[]', true, true, null),
    ('bankName', 1, 3, 'Salary bank', null, 'HDFC Bank', 'text', '[]', true, true, null),
    ('salarySlip', 2, 1, 'Latest salary slip', 'PDF or image', null, 'file', '[]', true, true, null),
    ('bankStatement', 2, 2, '6-month bank statement', 'PDF only', null, 'file', '[]', true, true, null),
    ('propertyType', 3, 1, 'Property type', null, null, 'segmented',
      '[{"label":"Apartment","value":"Apartment"},{"label":"Independent House","value":"Independent House"},{"label":"Plot","value":"Plot"},{"label":"Under Construction","value":"Under Construction"}]',
      true, true, null),
    ('propertyCity', 3, 2, 'City', null, 'Bengaluru', 'text', '[]', true, true, null),
    ('propertyValue', 3, 3, 'Property value (₹)', null, '8500000', 'number', '[]', true, true, null),
    ('downPayment', 3, 4, 'Down payment (₹)', null, '1700000', 'number', '[]', true, true, null);
END;
$$;

-- Seed initial defaults (bypass admin check for first seed)
INSERT INTO public.onboarding_questions (key, step, sort_order, label, help_text, placeholder, field_type, options, required, is_builtin, validation_regex) VALUES
  ('pan', 0, 1, 'PAN number', 'Format: ABCDE1234F', 'ABCDE1234F', 'text', '[]', true, true, '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  ('aadhaar', 0, 2, 'Aadhaar number', '12-digit UID, never shared with banks without consent', '1234 5678 9012', 'text', '[]', true, true, '^\d{12}$'),
  ('employmentType', 1, 1, 'Employment type', null, null, 'segmented',
    '[{"label":"Salaried","value":"Salaried"},{"label":"Self-employed","value":"Self-employed"},{"label":"Business","value":"Business"}]',
    true, true, null),
  ('monthlyIncome', 1, 2, 'Monthly income (₹)', null, '95000', 'number', '[]', true, true, null),
  ('bankName', 1, 3, 'Salary bank', null, 'HDFC Bank', 'text', '[]', true, true, null),
  ('salarySlip', 2, 1, 'Latest salary slip', 'PDF or image', null, 'file', '[]', true, true, null),
  ('bankStatement', 2, 2, '6-month bank statement', 'PDF only', null, 'file', '[]', true, true, null),
  ('propertyType', 3, 1, 'Property type', null, null, 'segmented',
    '[{"label":"Apartment","value":"Apartment"},{"label":"Independent House","value":"Independent House"},{"label":"Plot","value":"Plot"},{"label":"Under Construction","value":"Under Construction"}]',
    true, true, null),
  ('propertyCity', 3, 2, 'City', null, 'Bengaluru', 'text', '[]', true, true, null),
  ('propertyValue', 3, 3, 'Property value (₹)', null, '8500000', 'number', '[]', true, true, null),
  ('downPayment', 3, 4, 'Down payment (₹)', null, '1700000', 'number', '[]', true, true, null)
ON CONFLICT (key) DO NOTHING;
