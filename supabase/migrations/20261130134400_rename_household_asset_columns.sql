do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'household_assets'
      and column_name = 'asset_group'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'household_assets'
      and column_name = 'asset_class'
  ) then
    alter table public.household_assets rename column asset_group to asset_class;
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'household_assets'
      and column_name = 'subcategory'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'household_assets'
      and column_name = 'sub_category'
  ) then
    alter table public.household_assets rename column subcategory to sub_category;
  end if;
end
$$;
