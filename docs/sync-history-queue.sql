-- History and queue sync: the two tables the app writes to.
--
-- Run once in the Supabase project the app is pointed at. Until it is run the
-- client notices the table is missing on its first sync, logs it once and stays
-- quiet instead of retrying forever -- nothing else breaks.
--
-- The shape is the same as the tables bookmarks, folders, settings and user
-- styles already use: one row per account, the whole document in `json`, and
-- `updated_at` as the version both devices merge against.

create table if not exists public.nou_queue (
  user_id uuid primary key references auth.users (id) on delete cascade,
  json jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.nou_history (
  user_id uuid primary key references auth.users (id) on delete cascade,
  json jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.nou_queue enable row level security;
alter table public.nou_history enable row level security;

drop policy if exists nou_queue_own on public.nou_queue;
create policy nou_queue_own on public.nou_queue
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists nou_history_own on public.nou_history;
create policy nou_history_own on public.nou_history
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- nou_put_doc is what does the writing, so it has to know these tables. If the
-- function only accepts a fixed list of table names, add 'nou_queue' and
-- 'nou_history' to it; if it writes to any table the caller names, the grants
-- below are enough.
--
--   select p_table from pg_get_functiondef('public.nou_put_doc(uuid,text,jsonb,text)'::regprocedure);
--
-- Either way the writer runs as the signed-in user, so the policies above are
-- what keeps one account's rows apart from another's.
grant select, insert, update, delete on public.nou_queue to authenticated;
grant select, insert, update, delete on public.nou_history to authenticated;
