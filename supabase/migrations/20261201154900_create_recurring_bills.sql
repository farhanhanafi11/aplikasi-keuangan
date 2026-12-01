create table if not exists public.recurring_bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  amount numeric(18, 2) not null check (amount > 0),
  due_day smallint not null check (due_day between 1 and 31),
  category_id uuid references public.categories (id) on delete set null,
  account_id uuid references public.accounts (id) on delete set null,
  is_active boolean not null default true,
  last_paid_cycle text check (
    last_paid_cycle is null or last_paid_cycle ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists recurring_bills_user_active_idx
  on public.recurring_bills (user_id, is_active, due_day);

alter table public.recurring_bills enable row level security;

drop policy if exists "Users manage their recurring bills" on public.recurring_bills;
create policy "Users manage their recurring bills"
  on public.recurring_bills
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.recurring_bills to authenticated;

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
    p_paid_at,
    '[Tagihan Rutin] ' || v_bill.name
  );

  update public.recurring_bills
  set last_paid_cycle = p_cycle_key,
      updated_at = now()
  where id = v_bill.id and user_id = v_user_id;
end;
$$;

revoke all on function public.pay_recurring_bill(uuid, text, timestamptz) from public;
grant execute on function public.pay_recurring_bill(uuid, text, timestamptz) to authenticated;
