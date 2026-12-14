create table if not exists public.household_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  asset_class text not null check (asset_class in ('liquid', 'investment', 'fixed', 'liability')),
  sub_category text not null,
  name text not null,
  current_value numeric(18, 2) not null default 0 check (current_value >= 0),
  acquisition_value numeric(18, 2) default 0 check (acquisition_value >= 0),
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz
);

create index if not exists household_assets_user_class_idx
  on public.household_assets (user_id, asset_class);

alter table public.household_assets enable row level security;

drop policy if exists "Users manage their household assets" on public.household_assets;

create policy "Users manage their household assets"
  on public.household_assets
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.household_assets to authenticated;
