ALTER TABLE public.banks
  ALTER COLUMN min_salaried_vintage_years TYPE numeric(5,2),
  ALTER COLUMN min_business_vintage_years TYPE numeric(5,2);

ALTER TABLE public.kyc_submissions
  ALTER COLUMN service_vintage_years TYPE numeric(5,2),
  ALTER COLUMN business_vintage_years TYPE numeric(5,2);

UPDATE public.onboarding_questions
SET
  label = 'Service vintage',
  help_text = 'Enter years and months in current job or continuous salaried employment.'
WHERE key = 'serviceVintageYears';

UPDATE public.onboarding_questions
SET
  label = 'Business vintage',
  help_text = 'Enter years and months your business or self-employed practice has been running.'
WHERE key = 'businessVintageYears';
