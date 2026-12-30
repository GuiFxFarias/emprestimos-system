-- =============================================================
-- GESTÃO DE EMPRÉSTIMOS – Schema completo (Supabase / PostgreSQL 15+)
-- Cole TUDO isto no SQL Editor do Supabase e rode de uma vez.
-- =============================================================

-- 1) EXTENSÕES ------------------------------------------------
create extension if not exists "uuid-ossp";

-- 2) TIPOS (ENUMS) --------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'emprestimo_status') then
    create type emprestimo_status as enum ('ativo', 'negociado', 'quitado');
  end if;
  if not exists (select 1 from pg_type where typname = 'pagamento_tipo') then
    create type pagamento_tipo as enum ('parcial', 'quitacao');
  end if;
end$$;

-- 3) TABELAS --------------------------------------------------

-- 3.1 Clientes
create table if not exists public.clientes (
  id          uuid primary key default uuid_generate_v4(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome        text not null,
  telefone    text,
  documento   text,
  endereco    text,
  observacoes text,
  foto_url    text,
  cnh_url                    text,  -- caminhos no bucket 'documentos-clientes'
  comprovante_residencia_url text,
  holerite_url               text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 3.2 Configurações (UMA linha por usuário)
create table if not exists public.configuracoes (
  id                            uuid primary key default uuid_generate_v4(),
  owner_id                      uuid not null unique default auth.uid()
                                  references auth.users(id) on delete cascade,
  taxa_juros_padrao             numeric(6,3) not null default 0,
  prazo_padrao_dias             integer      not null default 30,
  juros_mora_diario_reais       numeric(10,2) not null default 0,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now()
);

-- 3.3 Empréstimos
create table if not exists public.emprestimos (
  id                            uuid primary key default uuid_generate_v4(),
  owner_id                      uuid not null default auth.uid()
                                  references auth.users(id) on delete cascade,
  cliente_id                    uuid not null references public.clientes(id) on delete restrict,
  valor_principal               numeric(14,2) not null check (valor_principal > 0),
  taxa_juros                    numeric(6,3)  not null default 0,
  prazo_dias                    integer       not null default 30 check (prazo_dias > 0),
  data_emprestimo               date          not null default current_date,
  data_vencimento               date          generated always as (data_emprestimo + prazo_dias) stored,
  juros_mora_diario_reais       numeric(10,2) not null default 0,
  status                        emprestimo_status not null default 'ativo',
  data_quitacao                 date,
  valor_quitado                 numeric(14,2),
  data_negociacao               date,
  valor_negociado               numeric(14,2),
  parcelas_negociado            integer check (parcelas_negociado is null or parcelas_negociado > 0),
  data_primeira_parcela         date,
  retroativo                    boolean not null default false,
  observacoes                   text,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now()
);

-- 3.4 Pagamentos
create table if not exists public.pagamentos (
  id             uuid primary key default uuid_generate_v4(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emprestimo_id  uuid not null references public.emprestimos(id) on delete cascade,
  valor          numeric(14,2) not null check (valor > 0),
  data_pagamento date not null default current_date,
  tipo           pagamento_tipo not null default 'quitacao',
  destino        text check (destino in ('atraso', 'juros', 'principal', 'quitacao')),
  observacoes    text,
  created_at     timestamptz not null default now()
);

-- 3.5 Anotações de empréstimo
create table if not exists public.anotacoes_emprestimo (
  id             uuid primary key default uuid_generate_v4(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emprestimo_id  uuid not null references public.emprestimos(id) on delete cascade,
  texto          text not null check (char_length(trim(texto)) > 0),
  created_at     timestamptz not null default now()
);

-- 3.6 Cheques (troca de cheque): 'valor' é o valor do cheque, recebido na
-- data_vencimento; os juros (taxa_juros %) são descontados na troca — o
-- cliente recebe valor − juros. Juros fixos, sem renovação nem mora
create table if not exists public.cheques (
  id                uuid primary key default uuid_generate_v4(),
  owner_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cliente_id        uuid not null references public.clientes(id) on delete restrict,
  valor             numeric(14,2) not null check (valor > 0),
  taxa_juros        numeric(6,3)  not null default 0 check (taxa_juros >= 0),
  data_entrada      date not null default current_date,
  data_vencimento   date not null,
  banco             text,
  numero            text,
  status            text not null default 'a_compensar'
                      check (status in ('a_compensar', 'compensado', 'devolvido')),
  data_compensacao  date,
  observacoes       text,
  foto_url          text,  -- caminho no bucket 'fotos-cheques'
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- 3.7 Anotações de cheque (igual anotacoes_emprestimo)
create table if not exists public.anotacoes_cheque (
  id          uuid primary key default uuid_generate_v4(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cheque_id   uuid not null references public.cheques(id) on delete cascade,
  texto       text not null check (char_length(trim(texto)) > 0),
  created_at  timestamptz not null default now()
);

-- 3.8 Comprovantes de pagamento: vários por empréstimo, cada um
-- opcionalmente ligado a um pagamento (null = comprovante avulso)
create table if not exists public.comprovantes_pagamento (
  id             uuid primary key default uuid_generate_v4(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emprestimo_id  uuid not null references public.emprestimos(id) on delete cascade,
  pagamento_id   uuid references public.pagamentos(id) on delete set null,
  arquivo_path   text not null,  -- caminho no bucket 'comprovantes-pagamento'
  created_at     timestamptz not null default now()
);

-- 3.9 Observações da agenda: sobre o pagamento esperado numa data
-- (separadas das anotações do empréstimo)
create table if not exists public.observacoes_pagamento (
  id             uuid primary key default uuid_generate_v4(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emprestimo_id  uuid not null references public.emprestimos(id) on delete cascade,
  data           date not null,
  texto          text not null check (char_length(trim(texto)) > 0),
  created_at     timestamptz not null default now()
);

-- 4) ÍNDICES --------------------------------------------------
create index if not exists idx_clientes_owner     on public.clientes(owner_id);
create index if not exists idx_emprestimos_owner   on public.emprestimos(owner_id);
create index if not exists idx_emprestimos_cliente on public.emprestimos(cliente_id);
create index if not exists idx_emprestimos_status  on public.emprestimos(status);
create index if not exists idx_pagamentos_owner    on public.pagamentos(owner_id);
create index if not exists idx_pagamentos_emp      on public.pagamentos(emprestimo_id);
create index if not exists idx_anotacoes_owner     on public.anotacoes_emprestimo(owner_id);
create index if not exists idx_anotacoes_emp       on public.anotacoes_emprestimo(emprestimo_id);
create index if not exists idx_cheques_owner       on public.cheques(owner_id);
create index if not exists idx_cheques_cliente     on public.cheques(cliente_id);
create index if not exists idx_cheques_vencimento  on public.cheques(data_vencimento);
create index if not exists idx_anot_cheque_owner   on public.anotacoes_cheque(owner_id);
create index if not exists idx_anot_cheque_cheque  on public.anotacoes_cheque(cheque_id);
create index if not exists idx_comprovantes_owner  on public.comprovantes_pagamento(owner_id);
create index if not exists idx_comprovantes_emp    on public.comprovantes_pagamento(emprestimo_id);
create index if not exists idx_comprovantes_pag    on public.comprovantes_pagamento(pagamento_id);

create index if not exists idx_obs_pag_owner       on public.observacoes_pagamento(owner_id);
create index if not exists idx_obs_pag_emp         on public.observacoes_pagamento(emprestimo_id);
create index if not exists idx_obs_pag_data        on public.observacoes_pagamento(data);

-- 5) VIEW DE CÁLCULO -----------------------------------------
-- 'negociado' com data_negociacao preenchida congela juros/mora/atraso
-- naquela data (data_ref deixa de ser current_date). Sem data_negociacao,
-- os cálculos seguem normalmente — só muda o rótulo/situação.
create or replace view public.emprestimos_calculados
with (security_invoker = on) as
select
  e.id,
  e.owner_id,
  e.cliente_id,
  c.nome                                   as cliente_nome,
  c.telefone                               as cliente_telefone,
  e.valor_principal,
  e.taxa_juros,
  e.prazo_dias,
  e.data_emprestimo,
  e.data_vencimento,
  e.juros_mora_diario_reais,
  e.status,
  e.data_quitacao,
  e.valor_quitado,
  e.data_negociacao,
  e.valor_negociado,
  e.parcelas_negociado,
  e.data_primeira_parcela,
  e.retroativo,
  e.observacoes,
  e.created_at,

  -- Juros do período original (fixo, para referência) — 0 se retroativo
  case when e.retroativo then 0
       else round(e.valor_principal * (e.taxa_juros / 100.0), 2)
  end                                                                        as valor_juros,

  -- Valor no vencimento original (sem atraso) — só o principal se retroativo
  case when e.retroativo then e.valor_principal
       else round(e.valor_principal * (1 + e.taxa_juros / 100.0), 2)
  end                                                                        as valor_no_vencimento,

  -- Dias de atraso do período ATUAL (reseta a cada prazo_dias vencido —
  -- mesma lógica já usada pela mora em R$ logo abaixo). Sem o módulo, um
  -- empréstimo vencido há vários meses acumulava todos os dias desde o
  -- primeiro vencimento (ex: "33 dias de atraso" em vez de "3 dias" no
  -- vencimento mensal mais próximo).
  -- Período já coberto por juros pago (vencimento efetivo >= data_ref) não
  -- tem atraso nem mora, mesmo que o vencimento original já tenha passado.
  case
    when e.status = 'quitado' or e.retroativo then 0
    when ref.data_ref > vef.vencimento_efetivo then (ref.data_ref - e.data_vencimento) % e.prazo_dias
    else 0
  end                                                                        as dias_atraso,

  -- Períodos de atraso (floor: só soma o próximo período de juros quando um
  -- prazo_dias completo se passou — antes disso é só mora diária)
  case
    when e.status = 'quitado' or e.retroativo or ref.data_ref <= e.data_vencimento then 0
    else floor((ref.data_ref - e.data_vencimento)::numeric / e.prazo_dias)::int
  end                                                                        as periodos_atraso,

  -- Multa removida — mantida zerada para compatibilidade
  0::numeric(10,2)                                                           as valor_multa,

  -- Mora diária: aplica-se apenas nos dias do período atual (incompleto)
  case
    when e.status <> 'quitado' and not e.retroativo and ref.data_ref > vef.vencimento_efetivo
      then round(e.juros_mora_diario_reais * ((ref.data_ref - e.data_vencimento) % e.prazo_dias), 2)
    else 0
  end                                                                        as valor_mora,

  -- atrasado só quando o vencimento EFETIVO (que avança a cada período de
  -- juros pago) já passou — não o vencimento original fixo. Assim, pagar
  -- o juros do período (e a mora do dia) tira o cliente do atraso, e a
  -- mora não volta a contar sozinha no dia seguinte.
  case
    when e.status = 'quitado'   then 'quitado'
    when e.status = 'negociado' then 'negociado'
    when e.retroativo then 'em_dia'
    when current_date > vef.vencimento_efetivo then 'atrasado'
    else 'em_dia'
  end                                                                        as situacao,

  -- Valor total devido: juros simples recorrentes a cada período vencido
  -- + mora diária do período atual (incompleto), calculado sobre data_ref
  -- retroativo (só principal) e valor_negociado manual têm prioridade.
  -- valor_negociado é o valor POR PARCELA — total = valor_negociado ×
  -- parcelas_negociado (sem parcelas_negociado = 1x, valor cheio)
  case
    when e.status = 'quitado' then 0
    when e.retroativo then e.valor_principal
    when e.status = 'negociado' and e.valor_negociado is not null
      then round(e.valor_negociado * coalesce(e.parcelas_negociado, 1), 2)
    when ref.data_ref <= e.data_vencimento then
      round(e.valor_principal * (1 + e.taxa_juros / 100.0), 2)
    else
      round(
        e.valor_principal * (1 + e.taxa_juros / 100.0)
        + e.valor_principal * (e.taxa_juros / 100.0)
          * floor((ref.data_ref - e.data_vencimento)::numeric / e.prazo_dias)
        + e.juros_mora_diario_reais
          * case when ref.data_ref > vef.vencimento_efetivo
                 then (ref.data_ref - e.data_vencimento) % e.prazo_dias
                 else 0 end
      , 2)
  end                                                                        as valor_total_devido,

  -- vencimento que vale hoje (avança a cada período de juros pago)
  vef.vencimento_efetivo
from public.emprestimos e
join public.clientes c on c.id = e.cliente_id
cross join lateral (
  select case
    when e.status = 'negociado' and e.data_negociacao is not null then e.data_negociacao
    else current_date
  end as data_ref
) ref
-- soma de tudo já pago como "juros" pra esse empréstimo
cross join lateral (
  select coalesce(sum(p.valor), 0) as pago_juros_total
  from public.pagamentos p
  where p.emprestimo_id = e.id and p.destino = 'juros'
) pj
-- vencimento efetivo: cada período de juros integralmente pago empurra
-- o vencimento um prazo_dias pra frente. Com taxa 0% não há juros pra
-- pagar/avançar período, então mantém o vencimento original.
cross join lateral (
  select case
    when round(e.valor_principal * (e.taxa_juros / 100.0), 2) > 0
      then e.data_vencimento
        + (floor(pj.pago_juros_total / round(e.valor_principal * (e.taxa_juros / 100.0), 2))::int * e.prazo_dias)
    else e.data_vencimento
  end as vencimento_efetivo
) vef;

-- 6) ROW LEVEL SECURITY (RLS) --------------------------------
alter table public.clientes      enable row level security;
alter table public.configuracoes enable row level security;
alter table public.emprestimos   enable row level security;
alter table public.pagamentos    enable row level security;
alter table public.anotacoes_emprestimo enable row level security;
alter table public.cheques       enable row level security;
alter table public.anotacoes_cheque       enable row level security;
alter table public.comprovantes_pagamento enable row level security;

create policy "clientes_select_own" on public.clientes for select using (owner_id = auth.uid());
create policy "clientes_insert_own" on public.clientes for insert with check (owner_id = auth.uid());
create policy "clientes_update_own" on public.clientes for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "clientes_delete_own" on public.clientes for delete using (owner_id = auth.uid());

create policy "config_select_own" on public.configuracoes for select using (owner_id = auth.uid());
create policy "config_insert_own" on public.configuracoes for insert with check (owner_id = auth.uid());
create policy "config_update_own" on public.configuracoes for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "emp_select_own" on public.emprestimos for select using (owner_id = auth.uid());
create policy "emp_insert_own" on public.emprestimos for insert with check (owner_id = auth.uid());
create policy "emp_update_own" on public.emprestimos for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "emp_delete_own" on public.emprestimos for delete using (owner_id = auth.uid());

create policy "pag_select_own" on public.pagamentos for select using (owner_id = auth.uid());
create policy "pag_insert_own" on public.pagamentos for insert with check (owner_id = auth.uid());
create policy "pag_delete_own" on public.pagamentos for delete using (owner_id = auth.uid());

create policy "anot_select_own" on public.anotacoes_emprestimo for select using (owner_id = auth.uid());
create policy "anot_insert_own" on public.anotacoes_emprestimo for insert with check (owner_id = auth.uid());
create policy "anot_delete_own" on public.anotacoes_emprestimo for delete using (owner_id = auth.uid());

create policy "cheq_select_own" on public.cheques for select using (owner_id = auth.uid());
create policy "cheq_insert_own" on public.cheques for insert with check (owner_id = auth.uid());
create policy "cheq_update_own" on public.cheques for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "cheq_delete_own" on public.cheques for delete using (owner_id = auth.uid());

create policy "anot_cheque_select_own" on public.anotacoes_cheque for select using (owner_id = auth.uid());
create policy "anot_cheque_insert_own" on public.anotacoes_cheque for insert with check (owner_id = auth.uid());
create policy "anot_cheque_delete_own" on public.anotacoes_cheque for delete using (owner_id = auth.uid());

create policy "comp_select_own" on public.comprovantes_pagamento for select using (owner_id = auth.uid());
create policy "comp_insert_own" on public.comprovantes_pagamento for insert with check (owner_id = auth.uid());
create policy "comp_delete_own" on public.comprovantes_pagamento for delete using (owner_id = auth.uid());

alter table public.observacoes_pagamento enable row level security;
create policy "obs_pag_select_own" on public.observacoes_pagamento for select using (owner_id = auth.uid());
create policy "obs_pag_insert_own" on public.observacoes_pagamento for insert with check (owner_id = auth.uid());
create policy "obs_pag_delete_own" on public.observacoes_pagamento for delete using (owner_id = auth.uid());

-- 7) TRIGGERS -------------------------------------------------

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end$$;

drop trigger if exists trg_clientes_updated on public.clientes;
create trigger trg_clientes_updated before update on public.clientes
  for each row execute function public.set_updated_at();

drop trigger if exists trg_config_updated on public.configuracoes;
create trigger trg_config_updated before update on public.configuracoes
  for each row execute function public.set_updated_at();

drop trigger if exists trg_emprestimos_updated on public.emprestimos;
create trigger trg_emprestimos_updated before update on public.emprestimos
  for each row execute function public.set_updated_at();

drop trigger if exists trg_cheques_updated on public.cheques;
create trigger trg_cheques_updated before update on public.cheques
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.configuracoes (owner_id)
  values (new.id)
  on conflict (owner_id) do nothing;
  return new;
end$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 8) STORAGE ---------------------------------------------------

-- Bucket privado para fotos de clientes
insert into storage.buckets (id, name, public)
values ('fotos-clientes', 'fotos-clientes', false)
on conflict (id) do nothing;

-- Políticas: cada usuário acessa apenas sua própria pasta (owner_id/cliente_id)
create policy "fotos_select_own" on storage.objects
  for select using (
    bucket_id = 'fotos-clientes'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "fotos_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'fotos-clientes'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "fotos_update_own" on storage.objects
  for update using (
    bucket_id = 'fotos-clientes'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "fotos_delete_own" on storage.objects
  for delete using (
    bucket_id = 'fotos-clientes'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- Bucket privado para fotos dos cheques (owner_id/cheque_id/arquivo.jpg)
insert into storage.buckets (id, name, public)
values ('fotos-cheques', 'fotos-cheques', false)
on conflict (id) do nothing;

create policy "fotos_cheques_select_own" on storage.objects
  for select using (
    bucket_id = 'fotos-cheques'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "fotos_cheques_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'fotos-cheques'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "fotos_cheques_update_own" on storage.objects
  for update using (
    bucket_id = 'fotos-cheques'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "fotos_cheques_delete_own" on storage.objects
  for delete using (
    bucket_id = 'fotos-cheques'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- Bucket privado para documentos dos clientes: CNH, comprovante de
-- residência e holerite (owner_id/cliente_id/tipo-timestamp.ext)
insert into storage.buckets (id, name, public)
values ('documentos-clientes', 'documentos-clientes', false)
on conflict (id) do nothing;

create policy "documentos_clientes_select_own" on storage.objects
  for select using (
    bucket_id = 'documentos-clientes'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "documentos_clientes_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'documentos-clientes'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "documentos_clientes_update_own" on storage.objects
  for update using (
    bucket_id = 'documentos-clientes'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "documentos_clientes_delete_own" on storage.objects
  for delete using (
    bucket_id = 'documentos-clientes'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- Bucket privado para comprovantes de pagamento dos empréstimos
-- (owner_id/emprestimo_id/timestamp.ext)
insert into storage.buckets (id, name, public)
values ('comprovantes-pagamento', 'comprovantes-pagamento', false)
on conflict (id) do nothing;

create policy "comprovantes_pagamento_select_own" on storage.objects
  for select using (
    bucket_id = 'comprovantes-pagamento'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "comprovantes_pagamento_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'comprovantes-pagamento'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "comprovantes_pagamento_update_own" on storage.objects
  for update using (
    bucket_id = 'comprovantes-pagamento'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "comprovantes_pagamento_delete_own" on storage.objects
  for delete using (
    bucket_id = 'comprovantes-pagamento'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- Bucket privado para dumps de backup do banco (gravado só pela service role,
-- via GitHub Actions — sem policies aqui de propósito: nenhum usuário comum
-- deve ler/escrever, só a service role, que sempre ignora RLS).
insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;

-- 9) USUÁRIOS E PERMISSÕES -----------------------------------
-- substitui as policies acima pelas regras de dono/funcionário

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

-- =============================================================
-- FIM DO SCHEMA
-- =============================================================
