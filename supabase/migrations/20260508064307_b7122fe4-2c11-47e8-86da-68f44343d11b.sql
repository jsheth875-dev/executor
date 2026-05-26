
-- Roles
create type public.app_role as enum ('admin', 'user');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null default 'user',
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create policy "Users read own roles" on public.user_roles
  for select to authenticated using (user_id = auth.uid() or public.has_role(auth.uid(),'admin'));
create policy "Admins manage roles" on public.user_roles
  for all to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

-- Profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  phone text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "View own or admin" on public.profiles for select to authenticated
  using (id = auth.uid() or public.has_role(auth.uid(),'admin'));
create policy "Update own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy "Insert own" on public.profiles for insert to authenticated
  with check (id = auth.uid());

-- Auto profile + role on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (new.id, new.email, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'phone')
  on conflict (id) do nothing;
  insert into public.user_roles (user_id, role) values (new.id, 'user') on conflict do nothing;
  return new;
end; $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Banks / loan offers
create table public.banks (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  short_name text not null,
  bank_type text not null default 'private' check (bank_type in ('psu', 'private', 'nbfc', 'cooperative')),
  logo text not null default '',
  color text not null default '#000000',
  roi numeric(5,2) not null,
  roi_type text not null default 'Floating',
  processing_fee_pct numeric(5,2) not null default 0,
  processing_fee_min integer not null default 0,
  processing_fee_max integer not null default 0,
  max_tenure_years integer not null default 30,
  max_foir_pct numeric(5,2) not null default 55 check (max_foir_pct >= 20 and max_foir_pct <= 80),
  min_salaried_vintage_years numeric(5,2) not null default 2 check (min_salaried_vintage_years >= 0 and min_salaried_vintage_years <= 50),
  min_business_vintage_years numeric(5,2) not null default 3 check (min_business_vintage_years >= 0 and min_business_vintage_years <= 50),
  foreclosure_charges_pct numeric(5,2) not null default 0,
  prepayment_charges_pct numeric(5,2) not null default 0,
  insurance_required boolean not null default false,
  approval_days integer not null default 7,
  hidden_charges jsonb not null default '[]'::jsonb,
  perks jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.banks enable row level security;
create policy "Banks public read" on public.banks for select using (true);
create policy "Admins manage banks" on public.banks for all to authenticated
  using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

-- KYC
create table public.kyc_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade unique,
  pan text,
  aadhaar text,
  employment_type text,
  monthly_income numeric,
  service_vintage_years numeric,
  business_vintage_years numeric,
  bank_name text,
  salary_slip_path text,
  bank_statement_path text,
  property_type text,
  property_city text,
  property_value numeric,
  down_payment numeric,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.kyc_submissions enable row level security;
create policy "User read own kyc" on public.kyc_submissions for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(),'admin'));
create policy "User upsert own kyc" on public.kyc_submissions for insert to authenticated
  with check (user_id = auth.uid());
create policy "User update own kyc" on public.kyc_submissions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Admin update kyc" on public.kyc_submissions for update to authenticated
  using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

-- Applications
create type public.application_status as enum ('submitted','under_review','approved','rejected','disbursed');
create table public.loan_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  bank_id uuid references public.banks(id) on delete set null,
  loan_amount numeric not null,
  tenure_years integer not null,
  emi numeric,
  status public.application_status not null default 'submitted',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.loan_applications enable row level security;
create policy "User read own apps" on public.loan_applications for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(),'admin'));
create policy "User insert own apps" on public.loan_applications for insert to authenticated
  with check (user_id = auth.uid());
create policy "Admin update apps" on public.loan_applications for update to authenticated
  using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

-- updated_at triggers
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
create trigger banks_touch before update on public.banks for each row execute function public.touch_updated_at();
create trigger kyc_touch before update on public.kyc_submissions for each row execute function public.touch_updated_at();
create trigger apps_touch before update on public.loan_applications for each row execute function public.touch_updated_at();

-- Storage bucket for KYC docs (private)
insert into storage.buckets (id, name, public) values ('kyc-docs','kyc-docs', false)
  on conflict (id) do nothing;

create policy "User upload own kyc files" on storage.objects for insert to authenticated
  with check (bucket_id = 'kyc-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "User read own kyc files" on storage.objects for select to authenticated
  using (bucket_id = 'kyc-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role(auth.uid(),'admin')));
create policy "User update own kyc files" on storage.objects for update to authenticated
  using (bucket_id = 'kyc-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "User delete own kyc files" on storage.objects for delete to authenticated
  using (bucket_id = 'kyc-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role(auth.uid(),'admin')));
