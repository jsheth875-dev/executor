ALTER TABLE public.banks
  ADD COLUMN IF NOT EXISTS max_foir_pct numeric(5,2) NOT NULL DEFAULT 55;

ALTER TABLE public.banks
  DROP CONSTRAINT IF EXISTS banks_max_foir_pct_check;

ALTER TABLE public.banks
  ADD CONSTRAINT banks_max_foir_pct_check
  CHECK (max_foir_pct >= 20 AND max_foir_pct <= 80);

UPDATE public.banks
SET max_foir_pct = CASE
  WHEN bank_type = 'psu' THEN 60
  WHEN bank_type = 'nbfc' THEN 65
  WHEN bank_type = 'cooperative' THEN 50
  ELSE 55
END
WHERE max_foir_pct IS NULL OR max_foir_pct = 55;
