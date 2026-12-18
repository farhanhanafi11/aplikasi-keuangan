alter table public.transactions
  add column if not exists savings_goal_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'transactions_savings_goal_id_fkey'
      and conrelid = 'public.transactions'::regclass
  ) then
    alter table public.transactions
      add constraint transactions_savings_goal_id_fkey
      foreign key (savings_goal_id)
      references public.savings_goals (id)
      on delete set null;
  end if;
end
$$;

create index if not exists transactions_savings_goal_id_idx
  on public.transactions (savings_goal_id)
  where savings_goal_id is not null;

create or replace function public.delete_savings_goal(
  p_goal_id uuid,
  p_archive_transactions boolean
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_goal public.savings_goals%rowtype;
  v_transaction_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'Sesi pengguna tidak ditemukan.';
  end if;
  if p_archive_transactions is null then
    raise exception 'Pilihan penghapusan transaksi tidak valid.';
  end if;

  select *
  into v_goal
  from public.savings_goals
  where id = p_goal_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'Target tabungan tidak ditemukan.';
  end if;

  if p_archive_transactions then
    select count(*)::integer
    into v_transaction_count
    from public.transactions t
    where t.user_id = v_user_id
      and (
        t.savings_goal_id = v_goal.id
        or (
          t.savings_goal_id is null
          and (
            t.note ~* ('\[savings_goal:' || v_goal.id::text || '\]')
            or (
              t.type = 'expense'
              and (
                lower(btrim(coalesce(t.note, ''))) like 'setoran tabungan:%'
                or lower(btrim(coalesce(t.note, ''))) like 'tabungan:%'
              )
              and lower(
                btrim(
                  split_part(
                    regexp_replace(
                      coalesce(t.note, ''),
                      '^(setoran[[:space:]]+)?tabungan:[[:space:]]*',
                      '',
                      'i'
                    ),
                    ' - ',
                    1
                  )
                )
              ) = lower(v_goal.name)
            )
            or (
              t.type = 'transfer'
              and position(lower(v_goal.name) in lower(coalesce(t.note, ''))) > 0
            )
          )
        )
      );

    update public.transactions
    set savings_goal_id = null
    where user_id = v_user_id and savings_goal_id = v_goal.id;
  else
    delete from public.transactions t
    where t.user_id = v_user_id
      and (
        t.savings_goal_id = v_goal.id
        or (
          t.savings_goal_id is null
          and (
            t.note ~* ('\[savings_goal:' || v_goal.id::text || '\]')
            or (
              t.type = 'expense'
              and (
                lower(btrim(coalesce(t.note, ''))) like 'setoran tabungan:%'
                or lower(btrim(coalesce(t.note, ''))) like 'tabungan:%'
              )
              and lower(
                btrim(
                  split_part(
                    regexp_replace(
                      coalesce(t.note, ''),
                      '^(setoran[[:space:]]+)?tabungan:[[:space:]]*',
                      '',
                      'i'
                    ),
                    ' - ',
                    1
                  )
                )
              ) = lower(v_goal.name)
            )
            or (
              t.type = 'transfer'
              and position(lower(v_goal.name) in lower(coalesce(t.note, ''))) > 0
            )
          )
        )
      );
    get diagnostics v_transaction_count = row_count;
  end if;

  delete from public.savings_goals
  where id = v_goal.id and user_id = v_user_id;

  return v_transaction_count;
end;
$$;

revoke all on function public.delete_savings_goal(uuid, boolean) from public;
grant execute on function public.delete_savings_goal(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
