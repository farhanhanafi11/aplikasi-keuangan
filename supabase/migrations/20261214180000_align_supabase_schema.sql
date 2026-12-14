alter table public.accounts
  add column if not exists include_in_budget boolean not null default true;

alter table public.user_settings
  add column if not exists mobile_grid_menus jsonb,
  add column if not exists mobile_bottom_menus jsonb;

alter table public.user_settings
  alter column budget_income_source set default 'current';

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'debts'
      and column_name = 'counterparty_name'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'debts'
      and column_name = 'person_name'
  ) then
    alter table public.debts rename column counterparty_name to person_name;
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'debts'
      and column_name = 'note'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'debts'
      and column_name = 'description'
  ) then
    alter table public.debts rename column note to description;
  end if;
end
$$;

create table if not exists public.debt_balance_adjustments (
  debt_id uuid primary key references public.debts (id) on delete cascade,
  was_adjusted boolean not null
);

create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  debt_id uuid not null references public.debts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid references public.accounts (id) on delete set null,
  amount numeric(18, 2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create index if not exists debt_payments_debt_created_idx
  on public.debt_payments (debt_id, created_at);

alter table public.debt_payments enable row level security;

drop policy if exists "Users view their debt payments" on public.debt_payments;
create policy "Users view their debt payments"
  on public.debt_payments
  for select
  to authenticated
  using (auth.uid() = user_id);

grant select on public.debt_payments to authenticated;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'debts'
      and column_name = 'adjust_balance'
  ) then
    execute $migration$
      insert into public.debt_balance_adjustments (debt_id, was_adjusted)
      select id, adjust_balance
      from public.debts
      on conflict (debt_id) do nothing
    $migration$;
    alter table public.debts drop column adjust_balance;
  else
    insert into public.debt_balance_adjustments (debt_id, was_adjusted)
    select id, true
    from public.debts
    on conflict (debt_id) do nothing;
  end if;

  alter table public.debts drop column if exists updated_at;
end
$$;

revoke all on table public.debt_balance_adjustments from public, anon, authenticated;

alter table public.recurring_bills drop column if exists updated_at;
alter table public.recurring_bills
  alter column due_day type integer using due_day::integer;

alter table public.household_assets
  add column if not exists updated_at timestamptz,
  alter column acquisition_value drop not null,
  alter column created_at drop not null;

create or replace function public.create_debt_record(
  p_type text,
  p_counterparty_name text,
  p_total_amount numeric,
  p_account_id uuid,
  p_due_date date default null,
  p_note text default null,
  p_adjust_balance boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_debt_id uuid;
  v_adjust_balance boolean := coalesce(p_adjust_balance, true);
begin
  if v_user_id is null then
    raise exception 'Sesi pengguna tidak ditemukan.';
  end if;
  if p_type is null or p_type not in ('receivable', 'payable') then
    raise exception 'Jenis hutang atau piutang tidak valid.';
  end if;
  if p_counterparty_name is null or length(btrim(p_counterparty_name)) = 0 then
    raise exception 'Nama orang atau pihak wajib diisi.';
  end if;
  if p_total_amount is null or p_total_amount <= 0 then
    raise exception 'Nominal harus lebih dari Rp 0.';
  end if;
  if p_account_id is null then
    raise exception 'Dompet tidak ditemukan atau bukan milik pengguna ini.';
  end if;

  perform 1
  from public.accounts
  where id = p_account_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'Dompet tidak ditemukan atau bukan milik pengguna ini.';
  end if;

  insert into public.debts (
    user_id,
    type,
    person_name,
    description,
    total_amount,
    paid_amount,
    account_id,
    due_date,
    status,
    created_at
  )
  values (
    v_user_id,
    p_type,
    btrim(p_counterparty_name),
    nullif(btrim(coalesce(p_note, '')), ''),
    p_total_amount,
    0,
    p_account_id,
    p_due_date,
    'active',
    now()
  )
  returning id into v_debt_id;

  insert into public.debt_balance_adjustments (debt_id, was_adjusted)
  values (v_debt_id, v_adjust_balance);

  if v_adjust_balance then
    update public.accounts
    set balance = coalesce(balance, 0) +
      case when p_type = 'receivable' then -p_total_amount else p_total_amount end
    where id = p_account_id and user_id = v_user_id;
  end if;

  return v_debt_id;
end;
$$;

create or replace function public.record_debt_payment(
  p_debt_id uuid,
  p_account_id uuid,
  p_amount numeric
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_debt public.debts%rowtype;
  v_paid_amount numeric(18, 2);
begin
  if v_user_id is null then
    raise exception 'Sesi pengguna tidak ditemukan.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal pembayaran harus lebih dari Rp 0.';
  end if;

  select *
  into v_debt
  from public.debts
  where id = p_debt_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'Catatan hutang atau piutang tidak ditemukan.';
  end if;
  if v_debt.status <> 'active' then
    raise exception 'Catatan ini sudah lunas.';
  end if;
  if p_amount > v_debt.total_amount - v_debt.paid_amount then
    raise exception 'Nominal pembayaran melebihi sisa tagihan.';
  end if;

  perform 1
  from public.accounts
  where id = p_account_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'Dompet tidak ditemukan atau bukan milik pengguna ini.';
  end if;

  update public.accounts
  set balance = coalesce(balance, 0) +
    case when v_debt.type = 'receivable' then p_amount else -p_amount end
  where id = p_account_id and user_id = v_user_id;

  insert into public.debt_payments (debt_id, user_id, account_id, amount)
  values (v_debt.id, v_user_id, p_account_id, p_amount);

  v_paid_amount := v_debt.paid_amount + p_amount;
  update public.debts
  set paid_amount = v_paid_amount,
      status = case when v_paid_amount >= total_amount then 'settled' else 'active' end
  where id = v_debt.id and user_id = v_user_id;
end;
$$;

create or replace function public.delete_debt_record(p_debt_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_debt public.debts%rowtype;
  v_payment record;
  v_was_adjusted boolean;
begin
  if v_user_id is null then
    raise exception 'Sesi pengguna tidak ditemukan.';
  end if;

  select *
  into v_debt
  from public.debts
  where id = p_debt_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'Catatan hutang atau piutang tidak ditemukan.';
  end if;

  select was_adjusted
  into v_was_adjusted
  from public.debt_balance_adjustments
  where debt_id = v_debt.id;

  if coalesce(v_was_adjusted, true) and v_debt.account_id is not null then
    update public.accounts
    set balance = coalesce(balance, 0) +
      case when v_debt.type = 'receivable' then v_debt.total_amount else -v_debt.total_amount end
    where id = v_debt.account_id and user_id = v_user_id;
  end if;

  for v_payment in
    select account_id, amount
    from public.debt_payments
    where debt_id = v_debt.id and user_id = v_user_id
  loop
    if v_payment.account_id is not null then
      update public.accounts
      set balance = coalesce(balance, 0) +
        case when v_debt.type = 'receivable' then -v_payment.amount else v_payment.amount end
      where id = v_payment.account_id and user_id = v_user_id;
    end if;
  end loop;

  delete from public.debts
  where id = v_debt.id and user_id = v_user_id;
end;
$$;

create or replace function public.pay_recurring_bill(
  p_bill_id uuid,
  p_cycle_key text,
  p_paid_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_bill public.recurring_bills%rowtype;
begin
  if v_user_id is null then
    raise exception 'Sesi pengguna tidak ditemukan.';
  end if;
  if p_cycle_key is null or p_cycle_key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Kunci periode siklus tagihan tidak valid.';
  end if;
  if p_paid_at is null then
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
  if v_bill.last_paid_cycle = p_cycle_key then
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
    p_paid_at::date,
    '[Tagihan Rutin] ' || v_bill.name
  );

  update public.recurring_bills
  set last_paid_cycle = p_cycle_key
  where id = v_bill.id and user_id = v_user_id;
end;
$$;

revoke all on function public.create_debt_record(text, text, numeric, uuid, date, text, boolean) from public;
revoke all on function public.record_debt_payment(uuid, uuid, numeric) from public;
revoke all on function public.delete_debt_record(uuid) from public;
revoke all on function public.pay_recurring_bill(uuid, text, timestamptz) from public;

grant execute on function public.create_debt_record(text, text, numeric, uuid, date, text, boolean) to authenticated;
grant execute on function public.record_debt_payment(uuid, uuid, numeric) to authenticated;
grant execute on function public.delete_debt_record(uuid) to authenticated;
grant execute on function public.pay_recurring_bill(uuid, text, timestamptz) to authenticated;

notify pgrst, 'reload schema';
