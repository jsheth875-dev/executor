CREATE TABLE public.my_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  loan_type text NOT NULL,
  bank_name text NOT NULL,
  outstanding_amount numeric NOT NULL DEFAULT 0,
  roi numeric,
  status text NOT NULL DEFAULT 'active',
  source text NOT NULL DEFAULT 'manual',
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.my_loans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own loans" ON public.my_loans
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Users insert own loans" ON public.my_loans
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users update own loans" ON public.my_loans
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users delete own loans" ON public.my_loans
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

CREATE TRIGGER my_loans_touch_updated
  BEFORE UPDATE ON public.my_loans
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX idx_my_loans_user ON public.my_loans(user_id);