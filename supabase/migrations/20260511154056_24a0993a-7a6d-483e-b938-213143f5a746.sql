ALTER TABLE public.kyc_submissions
  ADD COLUMN IF NOT EXISTS dob date,
  ADD COLUMN IF NOT EXISTS kyc_full_name text,
  ADD COLUMN IF NOT EXISTS kyc_address text,
  ADD COLUMN IF NOT EXISTS pan_card_path text,
  ADD COLUMN IF NOT EXISTS aadhaar_card_path text;