-- =============================================================
-- Agenda: observações temporárias sobre um pagamento esperado,
-- ligadas a um empréstimo numa data (separadas das anotações).
-- Rode no SQL Editor do Supabase.
-- =============================================================

create table if not exists public.observacoes_pagamento (
  id             uuid primary key default uuid_generate_v4(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emprestimo_id  uuid not null references public.emprestimos(id) on delete cascade,
  data           date not null,
  texto          text not null check (char_length(trim(texto)) > 0),
  created_at     timestamptz not null default now()
);

create index if not exists idx_obs_pag_owner on public.observacoes_pagamento(owner_id);
create index if not exists idx_obs_pag_emp   on public.observacoes_pagamento(emprestimo_id);
create index if not exists idx_obs_pag_data  on public.observacoes_pagamento(data);

alter table public.observacoes_pagamento enable row level security;

create policy "obs_pag_select_own" on public.observacoes_pagamento for select using (owner_id = auth.uid());
create policy "obs_pag_insert_own" on public.observacoes_pagamento for insert with check (owner_id = auth.uid());
create policy "obs_pag_delete_own" on public.observacoes_pagamento for delete using (owner_id = auth.uid());
