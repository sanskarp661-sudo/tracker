-- Finance tracker database. Run once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- Every table holds one row per item, owned by one user. Row level security makes sure
-- each signed-in user can only read and change their own rows.

create extension if not exists pgcrypto;

-- ---------- profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  currency text not null default 'INR',
  created_at timestamptz not null default now()
);

-- ---------- accounts: banks, cards, credit lines, cash, wallets ----------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  type text not null check (type in ('Bank','Credit','Cash','Wallet')),
  opening_balance numeric(14,2) not null default 0,   -- Credit: amount owed / limit in use at start
  credit_limit numeric(14,2),
  statement_day smallint check (statement_day between 1 and 31),
  due_day smallint check (due_day between 1 and 31),
  limit_group text,                                    -- cards with the same value share one limit
  archived boolean not null default false,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);

-- ---------- categories ----------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'expense' check (kind in ('expense','income','transfer')),
  sort integer not null default 0,
  unique (user_id, name)
);

-- ---------- transactions ----------
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null default current_date,
  description text,
  type text not null check (type in ('Expense','Income','Refund','Transfer','Card Bill Payment','Investment')),
  category text,
  from_account_id uuid references public.accounts(id) on delete set null,
  to_account_id uuid references public.accounts(id) on delete set null,
  amount numeric(14,2) not null check (amount > 0),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists transactions_user_date on public.transactions (user_id, date desc);

-- ---------- card bills (statements) ----------
create table if not exists public.card_bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete cascade,
  statement_month date,
  statement_amount numeric(14,2),
  minimum_due numeric(14,2),
  due_date date,
  paid_amount numeric(14,2) not null default 0,
  notes text,
  created_at timestamptz not null default now()
);

-- ---------- EMIs and subscriptions ----------
create table if not exists public.recurring (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'Subscription' check (kind in ('EMI','Subscription')),
  account_id uuid references public.accounts(id) on delete set null,
  amount numeric(14,2) not null,
  frequency text not null default 'Monthly' check (frequency in ('Monthly','Quarterly','Half-yearly','Yearly')),
  debit_day smallint check (debit_day between 1 and 31),
  start_date date,
  end_date date,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);

-- ---------- investments ----------
create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  type text not null default 'Fixed Deposit',
  platform text,
  invested numeric(14,2) not null default 0,
  current_value numeric(14,2),            -- typed by the user for stocks/funds; FDs are calculated
  interest_rate numeric(7,5),             -- 0.065 = 6.5% a year
  monthly_sip numeric(14,2),
  start_date date,
  maturity_date date,
  notes text,
  created_at timestamptz not null default now()
);

-- ---------- money lent and borrowed ----------
create table if not exists public.ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date,
  person text not null,
  direction text not null check (direction in ('Lent','Borrowed')),
  amount numeric(14,2) not null,
  returned numeric(14,2) not null default 0,
  due_date date,
  notes text,
  created_at timestamptz not null default now()
);

-- ---------- monthly budgets ----------
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category text not null,
  monthly_limit numeric(14,2) not null default 0,
  unique (user_id, category)
);

-- ---------- row level security: each user sees only their own rows ----------
do $$
declare t text;
begin
  foreach t in array array['accounts','categories','transactions','card_bills','recurring','investments','ledger','budgets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());

-- ---------- new user setup: profile, default categories, budget rows ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  cats text[] := array['Food & Dining','Groceries','Fuel & Transport','Shopping','Bills & Utilities','Rent','Health','Entertainment',
                       'Travel','Education','Personal Care','EMI','Subscriptions','Gifts & Donations','Business','Other Expense'];
  inc text[] := array['Salary','Business Income','Interest','Cashback & Rewards','Other Income'];
  c text; i int := 0;
begin
  insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  foreach c in array cats loop
    i := i + 1;
    insert into public.categories (user_id, name, kind, sort) values (new.id, c, 'expense', i) on conflict do nothing;
    insert into public.budgets (user_id, category, monthly_limit) values (new.id, c, 0) on conflict do nothing;
  end loop;
  foreach c in array inc loop
    i := i + 1;
    insert into public.categories (user_id, name, kind, sort) values (new.id, c, 'income', i) on conflict do nothing;
  end loop;
  insert into public.categories (user_id, name, kind, sort) values (new.id, 'Transfer / Payment', 'transfer', 99) on conflict do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
