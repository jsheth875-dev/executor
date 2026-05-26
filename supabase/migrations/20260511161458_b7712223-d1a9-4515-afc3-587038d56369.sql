ALTER TABLE public.kyc_submissions
  ADD COLUMN IF NOT EXISTS cibil_score integer,
  ADD COLUMN IF NOT EXISTS cibil_report_path text;