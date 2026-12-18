alter table public.user_settings
  add column if not exists budget_strategy_id text not null default 'balanced',
  add column if not exists budget_custom_ratios jsonb not null
    default '{"needs": 50, "wants": 30, "savings": 20}'::jsonb,
  add column if not exists manual_budget_overrides jsonb not null default '{}'::jsonb,
  add column if not exists budget_rollover_actions jsonb not null default '{}'::jsonb,
  add column if not exists legacy_budget_settings_migrated boolean not null default false;

create table if not exists public.recurring_bill_payments (
  bill_id uuid not null references public.recurring_bills (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  cycle_key text not null check (
    cycle_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  ),
  transaction_id uuid references public.transactions (id) on delete set null,
  paid_at timestamptz not null default now(),
  primary key (bill_id, cycle_key)
);

create index if not exists recurring_bill_payments_user_cycle_idx
  on public.recurring_bill_payments (user_id, cycle_key);

alter table public.recurring_bill_payments enable row level security;

drop policy if exists "Users view their recurring bill payments"
  on public.recurring_bill_payments;
create policy "Users view their recurring bill payments"
  on public.recurring_bill_payments
  for select
  to authenticated
  using (auth.uid() = user_id);

revoke all on table public.recurring_bill_payments from public, anon, authenticated;
grant select on public.recurring_bill_payments to authenticated;

drop function if exists public.pay_recurring_bill(uuid, text, timestamptz);

create or replace function public.pay_recurring_bill(
  p_bill_id uuid,
  p_cycle_key text,
  p_paid_date date
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_bill public.recurring_bills%rowtype;
  v_transaction_id uuid;
begin
  if v_user_id is null then
    raise exception 'Sesi pengguna tidak ditemukan.';
  end if;
  if p_cycle_key is null or p_cycle_key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Kunci periode siklus tagihan tidak valid.';
  end if;
  if p_paid_date is null then
    raise exception 'Tanggal pembayaran tidak valid.';
  end if;

  select *
  into v_bill
  from public.recurring_bills
  where id = p_bill_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'Tagihan rutin tidak ditemukan.';
  end if;
  if not v_bill.is_active then
    raise exception 'Tagihan rutin ini sedang tidak aktif.';
  end if;
  if v_bill.last_paid_cycle = p_cycle_key or exists (
    select 1
    from public.recurring_bill_payments
    where bill_id = v_bill.id and cycle_key = p_cycle_key
  ) then
    raise exception 'Tagihan ini sudah dibayar untuk siklus tersebut.';
  end if;
  if v_bill.category_id is null or not exists (
    select 1
    from public.categories
    where id = v_bill.category_id
      and user_id = v_user_id
      and type = 'expense'
  ) then
    raise exception 'Kategori pengeluaran tagihan tidak tersedia.';
  end if;
  if v_bill.account_id is null or not exists (
    select 1
    from public.accounts
    where id = v_bill.account_id and user_id = v_user_id
  ) then
    raise exception 'Dompet tagihan tidak tersedia.';
  end if;

  insert into public.transactions (
    user_id,
    type,
    amount,
    category_id,
    account_id,
    date,
    note
  )
  values (
    v_user_id,
    'expense',
    v_bill.amount,
    v_bill.category_id,
    v_bill.account_id,
    p_paid_date,
    '[Tagihan Rutin] ' || v_bill.name
  )
  returning id into v_transaction_id;

  insert into public.recurring_bill_payments (
    bill_id,
    user_id,
    cycle_key,
    transaction_id
  )
  values (
    v_bill.id,
    v_user_id,
    p_cycle_key,
    v_transaction_id
  );

  update public.recurring_bills
  set last_paid_cycle = greatest(coalesce(last_paid_cycle, p_cycle_key), p_cycle_key)
  where id = v_bill.id and user_id = v_user_id;
end;
$$;

revoke all on function public.pay_recurring_bill(uuid, text, date) from public;
grant execute on function public.pay_recurring_bill(uuid, text, date) to authenticated;

notify pgrst, 'reload schema';
