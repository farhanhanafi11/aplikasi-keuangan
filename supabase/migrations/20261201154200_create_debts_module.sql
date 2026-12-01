create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in ('receivable', 'payable')),
  counterparty_name text not null check (length(btrim(counterparty_name)) > 0),
  total_amount numeric(18, 2) not null check (total_amount > 0),
  paid_amount numeric(18, 2) not null default 0
    check (paid_amount >= 0 and paid_amount <= total_amount),
  account_id uuid references public.accounts (id) on delete set null,
  due_date date,
  note text,
  adjust_balance boolean not null default true,
  status text not null default 'active' check (status in ('active', 'settled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists debts_user_status_created_idx
  on public.debts (user_id, status, created_at desc);

alter table public.debts enable row level security;

drop policy if exists "Users manage their debts" on public.debts;
drop policy if exists "Users view their debts" on public.debts;
create policy "Users view their debts"
  on public.debts
  for select
  to authenticated
  using (auth.uid() = user_id);

grant select on public.debts to authenticated;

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
begin
  if v_user_id is null then
    raise exception 'Sesi pengguna tidak ditemukan.';
  end if;
  if p_type not in ('receivable', 'payable') then
    raise exception 'Jenis hutang atau piutang tidak valid.';
  end if;
  if p_counterparty_name is null or length(btrim(p_counterparty_name)) = 0 then
    raise exception 'Nama orang atau pihak wajib diisi.';
  end if;
  if p_total_amount is null or p_total_amount <= 0 then
    raise exception 'Nominal harus lebih dari Rp 0.';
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
    counterparty_name,
    total_amount,
    account_id,
    due_date,
    note,
    adjust_balance
  )
  values (
    v_user_id,
    p_type,
    btrim(p_counterparty_name),
    p_total_amount,
    p_account_id,
    p_due_date,
    nullif(btrim(coalesce(p_note, '')), ''),
    coalesce(p_adjust_balance, true)
  )
  returning id into v_debt_id;

  if coalesce(p_adjust_balance, true) then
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
      status = case when v_paid_amount >= total_amount then 'settled' else 'active' end,
      updated_at = now()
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

  if v_debt.adjust_balance and v_debt.account_id is not null then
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

revoke all on function public.create_debt_record(text, text, numeric, uuid, date, text, boolean) from public;
revoke all on function public.record_debt_payment(uuid, uuid, numeric) from public;
revoke all on function public.delete_debt_record(uuid) from public;

grant execute on function public.create_debt_record(text, text, numeric, uuid, date, text, boolean) to authenticated;
grant execute on function public.record_debt_payment(uuid, uuid, numeric) to authenticated;
grant execute on function public.delete_debt_record(uuid) to authenticated;
