alter table public.user_settings
  add column if not exists mobile_grid_menus jsonb,
  add column if not exists mobile_bottom_menus jsonb;
