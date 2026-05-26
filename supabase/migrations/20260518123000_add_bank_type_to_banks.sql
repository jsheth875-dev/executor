ALTER TABLE public.banks
  ADD COLUMN IF NOT EXISTS bank_type text NOT NULL DEFAULT 'private';

ALTER TABLE public.banks
  DROP CONSTRAINT IF EXISTS banks_bank_type_check;

ALTER TABLE public.banks
  ADD CONSTRAINT banks_bank_type_check
  CHECK (bank_type IN ('psu', 'private', 'nbfc', 'cooperative'));

UPDATE public.banks
SET bank_type = CASE
  WHEN lower(coalesce(slug, '') || ' ' || coalesce(name, '') || ' ' || coalesce(short_name, '')) ~
    '(sbi|state bank|pnb|punjab national|central bank|canara|baroda|bob|union bank|uco|indian bank|bank of india|bank of maharashtra|punjab and sind|iob|indian overseas)'
    THEN 'psu'
  WHEN lower(coalesce(slug, '') || ' ' || coalesce(name, '') || ' ' || coalesce(short_name, '')) ~
    '(bajaj|tata capital|piramal|lic housing|hfc|iifl|chola|mahindra finance|aditya birla|housing finance|finserv|finance|capital)'
    THEN 'nbfc'
  WHEN lower(coalesce(slug, '') || ' ' || coalesce(name, '') || ' ' || coalesce(short_name, '')) ~
    '(co-op|coop|cooperative|co-operative|saraswat|cosmos|shamrao|svc)'
    THEN 'cooperative'
  ELSE 'private'
END
WHERE bank_type IS NULL OR bank_type = 'private';
