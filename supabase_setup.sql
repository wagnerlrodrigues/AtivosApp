-- PulseQuant — Schema PostgreSQL compatível entre Web e Android (Capacitor 6)
create table if not exists public.pulsequant_workspaces (
  workspace_id text primary key,
  user_id uuid references auth.users(id) on delete set null,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_pulsequant_workspaces_user_id
  on public.pulsequant_workspaces (user_id);

alter table public.pulsequant_workspaces enable row level security;

-- Política idempotente para usuários autenticados (user_<uid>) e modo rápido sem login (user_id is null)
-- Em produção com Auth obrigatório, remova "or user_id is null".
drop policy if exists "Users manage own PulseQuant workspace" on public.pulsequant_workspaces;

create policy "Users manage own PulseQuant workspace"
  on public.pulsequant_workspaces
  for all
  using (auth.uid() = user_id or user_id is null)
  with check (auth.uid() = user_id or user_id is null);
