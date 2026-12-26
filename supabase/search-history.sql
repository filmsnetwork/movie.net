-- Search history that follows the account. Each person can only see and change their own row.
create table if not exists public.search_history (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  terms text[] not null default '{}' check (cardinality(terms) <= 12 and length(array_to_string(terms, '')) <= 720),
  updated_at timestamptz not null default now()
);
alter table public.search_history enable row level security;
revoke all on public.search_history from anon;
grant select, insert, update, delete on public.search_history to authenticated;
create policy "Users manage own search history" on public.search_history
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
