-- Keep existing EMI as a built-in, required onboarding question.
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
    ('monthlyIncome', 1, 2, 'Monthly income (INR)', null, '95000', 'number', '[]', true, true, null),
    ('existingEmi', 1, 3, 'Existing EMI (INR/month)', 'Total of all current loan EMIs. Enter 0 if none.', '0', 'number', '[]', true, true, null),
    ('bankName', 1, 4, 'Salary bank', null, 'HDFC Bank', 'text', '[]', true, true, null),
    ('salarySlip', 2, 1, 'Latest salary slip', 'PDF or image', null, 'file', '[]', true, true, null),
    ('bankStatement', 2, 2, '6-month bank statement', 'PDF only', null, 'file', '[]', true, true, null),
    ('propertyType', 3, 1, 'Property type', null, null, 'segmented',
      '[{"label":"Apartment","value":"Apartment"},{"label":"Independent House","value":"Independent House"},{"label":"Plot","value":"Plot"},{"label":"Under Construction","value":"Under Construction"}]',
      true, true, null),
    ('propertyCity', 3, 2, 'City', null, 'Bengaluru', 'text', '[]', true, true, null),
    ('propertyValue', 3, 3, 'Property value (INR)', null, '8500000', 'number', '[]', true, true, null),
    ('downPayment', 3, 4, 'Down payment (INR)', null, '1700000', 'number', '[]', true, true, null);
END;
$$;

INSERT INTO public.onboarding_questions
  (key, step, sort_order, label, help_text, placeholder, field_type, options, required, active, is_builtin, validation_regex)
VALUES
  ('existingEmi', 1, 3, 'Existing EMI (INR/month)', 'Total of all current loan EMIs. Enter 0 if none.', '0', 'number', '[]', true, true, true, null)
ON CONFLICT (key) DO UPDATE SET
  step = EXCLUDED.step,
  sort_order = EXCLUDED.sort_order,
  label = EXCLUDED.label,
  help_text = EXCLUDED.help_text,
  placeholder = EXCLUDED.placeholder,
  field_type = EXCLUDED.field_type,
  options = EXCLUDED.options,
  required = true,
  active = true,
  is_builtin = true,
  validation_regex = null;

UPDATE public.onboarding_questions
SET sort_order = 4
WHERE key = 'bankName' AND step = 1 AND sort_order < 4;
