ALTER TABLE public.banks REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.banks;