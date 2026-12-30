-- Migration: usuários (dono e funcionários) com permissões por tela e ação
--
-- * Dono = qualquer usuário que NÃO está em public.membros. Os dados continuam
--   gravados com owner_id = id do dono; nada precisa ser migrado.
-- * Funcionário = linha em public.membros apontando para o dono. Enxerga a
--   conta do dono, limitado pelas permissões. Bloqueado (ativo = false) não
--   enxerga nada.
-- * As linhas de membros são gravadas só pelo servidor (service role).
--
-- Rode tudo de uma vez no SQL Editor. Pode rodar de novo sem problema.

begin;

create table if not exists public.membros (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  nome        text not null,
  email       text not null,
  ativo       boolean not null default true,
  permissoes  text[] not null default '{}',
  created_at  timestamptz not null default now(),
  check (user_id <> owner_id)
);
create index if not exists idx_membros_owner on public.membros(owner_id);

alter table public.membros enable row level security;
drop policy if exists "membros_select" on public.membros;
create policy "membros_select" on public.membros for select
  using (user_id = auth.uid() or owner_id = auth.uid());

-- conta cujos dados o usuário logado acessa (null = bloqueado ou deslogado)
create or replace function public.conta_id()
returns uuid language sql stable security definer set search_path = public as $$
  select case
    when m.user_id is null then auth.uid()
    when m.ativo then m.owner_id
  end
  from (select auth.uid() as uid) u
  left join public.membros m on m.user_id = u.uid
$$;

-- o usuário logado tem ALGUMA das permissões? (dono tem todas)
create or replace function public.pode(variadic perms text[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select m.ativo and m.permissoes && perms from public.membros m where m.user_id = auth.uid()),
    auth.uid() is not null
  )
$$;

-- todo registro pertence à conta (do dono), mesmo criado por funcionário,
-- e não muda de conta depois
create or replace function public.definir_conta()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.owner_id := public.conta_id();
    else
      new.owner_id := old.owner_id;
    end if;
  end if;
  return new;
end$$;

do $$
declare t text;
begin
  foreach t in array array[
    'clientes', 'configuracoes', 'emprestimos', 'pagamentos', 'anotacoes_emprestimo',
    'cheques', 'anotacoes_cheque', 'comprovantes_pagamento', 'observacoes_pagamento'
  ] loop
    execute format('drop trigger if exists trg_conta on public.%I', t);
    execute format(
      'create trigger trg_conta before insert or update on public.%I for each row execute function public.definir_conta()', t);
  end loop;
end$$;

-- quem só registra pagamento pode apenas QUITAR (quando há pagamento de
-- quitação), sem editar o restante do empréstimo
create or replace function public.limitar_edicao_emprestimo()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  -- data_vencimento é coluna gerada: ainda não existe em NEW num trigger BEFORE
  livres text[] := array['status', 'data_quitacao', 'valor_quitado', 'updated_at', 'data_vencimento'];
begin
  if auth.uid() is null or public.pode('emprestimos.editar') then
    return new;
  end if;
  if new.status = 'quitado'
     and (to_jsonb(new) - livres) = (to_jsonb(old) - livres)
     and exists (select 1 from public.pagamentos p where p.emprestimo_id = old.id and p.tipo = 'quitacao')
  then
    return new;
  end if;
  raise exception 'Sem permissão para editar empréstimo';
end$$;

drop trigger if exists trg_limitar_edicao on public.emprestimos;
create trigger trg_limitar_edicao before update on public.emprestimos
  for each row execute function public.limitar_edicao_emprestimo();

-- ── Regras de acesso das tabelas ──────────────────────────────
drop policy if exists "clientes_select_own" on public.clientes;
drop policy if exists "clientes_insert_own" on public.clientes;
drop policy if exists "clientes_update_own" on public.clientes;
drop policy if exists "clientes_delete_own" on public.clientes;
create policy "clientes_select_own" on public.clientes for select
  using (owner_id = (select public.conta_id())
    and (select public.pode('clientes.ver', 'emprestimos.ver', 'agenda.ver', 'dashboard.ver', 'cheques.ver')));
create policy "clientes_insert_own" on public.clientes for insert
  with check (owner_id = (select public.conta_id()) and (select public.pode('clientes.criar')));
-- quem só cria ainda precisa completar o cadastro (foto e documentos) logo depois
create policy "clientes_update_own" on public.clientes for update
  using (owner_id = (select public.conta_id())
    and ((select public.pode('clientes.editar'))
      or (created_at > now() - interval '10 minutes' and (select public.pode('clientes.criar')))))
  with check (owner_id = (select public.conta_id()));
create policy "clientes_delete_own" on public.clientes for delete
  using (owner_id = (select public.conta_id()) and (select public.pode('clientes.excluir')));

drop policy if exists "config_select_own" on public.configuracoes;
drop policy if exists "config_insert_own" on public.configuracoes;
drop policy if exists "config_update_own" on public.configuracoes;
create policy "config_select_own" on public.configuracoes for select
  using (owner_id = (select public.conta_id()));
create policy "config_insert_own" on public.configuracoes for insert
  with check (owner_id = (select public.conta_id()) and (select public.pode('configuracoes.editar')));
create policy "config_update_own" on public.configuracoes for update
  using (owner_id = (select public.conta_id()) and (select public.pode('configuracoes.editar')))
  with check (owner_id = (select public.conta_id()));

drop policy if exists "emp_select_own" on public.emprestimos;
drop policy if exists "emp_insert_own" on public.emprestimos;
drop policy if exists "emp_update_own" on public.emprestimos;
drop policy if exists "emp_delete_own" on public.emprestimos;
create policy "emp_select_own" on public.emprestimos for select
  using (owner_id = (select public.conta_id())
    and (select public.pode('emprestimos.ver', 'agenda.ver', 'dashboard.ver', 'clientes.ver')));
create policy "emp_insert_own" on public.emprestimos for insert
  with check (owner_id = (select public.conta_id()) and (select public.pode('emprestimos.criar')));
create policy "emp_update_own" on public.emprestimos for update
  using (owner_id = (select public.conta_id())
    and (select public.pode('emprestimos.editar', 'pagamentos.criar')))
  with check (owner_id = (select public.conta_id()));
create policy "emp_delete_own" on public.emprestimos for delete
  using (owner_id = (select public.conta_id()) and (select public.pode('emprestimos.excluir')));

drop policy if exists "pag_select_own" on public.pagamentos;
drop policy if exists "pag_insert_own" on public.pagamentos;
drop policy if exists "pag_delete_own" on public.pagamentos;
create policy "pag_select_own" on public.pagamentos for select
  using (owner_id = (select public.conta_id())
    and (select public.pode('emprestimos.ver', 'agenda.ver', 'dashboard.ver')));
create policy "pag_insert_own" on public.pagamentos for insert
  with check (owner_id = (select public.conta_id()) and (select public.pode('pagamentos.criar')));
-- nenhum funcionário recebe 'pagamentos.excluir': só o dono apaga pagamento
create policy "pag_delete_own" on public.pagamentos for delete
  using (owner_id = (select public.conta_id()) and (select public.pode('pagamentos.excluir')));

drop policy if exists "anot_select_own" on public.anotacoes_emprestimo;
drop policy if exists "anot_insert_own" on public.anotacoes_emprestimo;
drop policy if exists "anot_delete_own" on public.anotacoes_emprestimo;
create policy "anot_select_own" on public.anotacoes_emprestimo for select
  using (owner_id = (select public.conta_id()) and (select public.pode('emprestimos.ver')));
create policy "anot_insert_own" on public.anotacoes_emprestimo for insert
  with check (owner_id = (select public.conta_id()) and (select public.pode('emprestimos.editar')));
create policy "anot_delete_own" on public.anotacoes_emprestimo for delete
  using (owner_id = (select public.conta_id()) and (select public.pode('emprestimos.editar')));

drop policy if exists "cheq_select_own" on public.cheques;
drop policy if exists "cheq_insert_own" on public.cheques;
drop policy if exists "cheq_update_own" on public.cheques;
drop policy if exists "cheq_delete_own" on public.cheques;
create policy "cheq_select_own" on public.cheques for select
  using (owner_id = (select public.conta_id()) and (select public.pode('cheques.ver', 'dashboard.ver')));
create policy "cheq_insert_own" on public.cheques for insert
  with check (owner_id = (select public.conta_id()) and (select public.pode('cheques.criar')));
create policy "cheq_update_own" on public.cheques for update
  using (owner_id = (select public.conta_id())
    and ((select public.pode('cheques.editar'))
      or (created_at > now() - interval '10 minutes' and (select public.pode('cheques.criar')))))
  with check (owner_id = (select public.conta_id()));
create policy "cheq_delete_own" on public.cheques for delete
  using (owner_id = (select public.conta_id()) and (select public.pode('cheques.excluir')));

drop policy if exists "anot_cheque_select_own" on public.anotacoes_cheque;
drop policy if exists "anot_cheque_insert_own" on public.anotacoes_cheque;
drop policy if exists "anot_cheque_delete_own" on public.anotacoes_cheque;
create policy "anot_cheque_select_own" on public.anotacoes_cheque for select
  using (owner_id = (select public.conta_id()) and (select public.pode('cheques.ver')));
create policy "anot_cheque_insert_own" on public.anotacoes_cheque for insert
  with check (owner_id = (select public.conta_id()) and (select public.pode('cheques.editar')));
create policy "anot_cheque_delete_own" on public.anotacoes_cheque for delete
  using (owner_id = (select public.conta_id()) and (select public.pode('cheques.editar')));

drop policy if exists "comp_select_own" on public.comprovantes_pagamento;
drop policy if exists "comp_insert_own" on public.comprovantes_pagamento;
drop policy if exists "comp_delete_own" on public.comprovantes_pagamento;
create policy "comp_select_own" on public.comprovantes_pagamento for select
  using (owner_id = (select public.conta_id()) and (select public.pode('emprestimos.ver', 'agenda.ver')));
create policy "comp_insert_own" on public.comprovantes_pagamento for insert
  with check (owner_id = (select public.conta_id())
    and (select public.pode('pagamentos.criar', 'emprestimos.editar')));
create policy "comp_delete_own" on public.comprovantes_pagamento for delete
  using (owner_id = (select public.conta_id()) and (select public.pode('emprestimos.editar')));

drop policy if exists "obs_pag_select_own" on public.observacoes_pagamento;
drop policy if exists "obs_pag_insert_own" on public.observacoes_pagamento;
drop policy if exists "obs_pag_delete_own" on public.observacoes_pagamento;
create policy "obs_pag_select_own" on public.observacoes_pagamento for select
  using (owner_id = (select public.conta_id()) and (select public.pode('agenda.ver')));
create policy "obs_pag_insert_own" on public.observacoes_pagamento for insert
  with check (owner_id = (select public.conta_id()) and (select public.pode('agenda.criar')));
create policy "obs_pag_delete_own" on public.observacoes_pagamento for delete
  using (owner_id = (select public.conta_id()) and (select public.pode('agenda.excluir')));

-- ── Arquivos (pasta = id da conta) ────────────────────────────
do $$
declare
  r record;
  dono_da_pasta constant text := '(select public.conta_id())::text = (storage.foldername(name))[1]';
  regra text;
begin
  for r in
    select * from (values
      -- prefixo das policies, bucket, quem vê, quem envia, quem apaga
      ('fotos', 'fotos-clientes',
        '''clientes.ver'', ''emprestimos.ver'', ''agenda.ver'', ''dashboard.ver'', ''cheques.ver''',
        '''clientes.criar'', ''clientes.editar''',
        '''clientes.editar'', ''clientes.excluir'''),
      ('fotos_cheques', 'fotos-cheques',
        '''cheques.ver'', ''dashboard.ver''',
        '''cheques.criar'', ''cheques.editar''',
        '''cheques.criar'', ''cheques.editar'', ''cheques.excluir'''),
      ('documentos_clientes', 'documentos-clientes',
        '''clientes.ver''',
        '''clientes.criar'', ''clientes.editar''',
        '''clientes.criar'', ''clientes.editar'', ''clientes.excluir'''),
      ('comprovantes_pagamento', 'comprovantes-pagamento',
        '''emprestimos.ver'', ''agenda.ver''',
        '''pagamentos.criar'', ''emprestimos.editar''',
        '''emprestimos.editar'', ''emprestimos.excluir''')
    ) as b(prefixo, bucket, ver, enviar, apagar)
  loop
    execute format('drop policy if exists %I on storage.objects', r.prefixo || '_select_own');
    execute format('drop policy if exists %I on storage.objects', r.prefixo || '_insert_own');
    execute format('drop policy if exists %I on storage.objects', r.prefixo || '_update_own');
    execute format('drop policy if exists %I on storage.objects', r.prefixo || '_delete_own');

    regra := format('bucket_id = %L and %s and (select public.pode(', r.bucket, dono_da_pasta);
    execute format('create policy %I on storage.objects for select using (%s%s)))',
      r.prefixo || '_select_own', regra, r.ver);
    execute format('create policy %I on storage.objects for insert with check (%s%s)))',
      r.prefixo || '_insert_own', regra, r.enviar);
    execute format('create policy %I on storage.objects for update using (%s%s)))',
      r.prefixo || '_update_own', regra, r.enviar);
    execute format('create policy %I on storage.objects for delete using (%s%s)))',
      r.prefixo || '_delete_own', regra, r.apagar);
  end loop;
end$$;

commit;
