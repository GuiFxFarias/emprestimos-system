-- ================================================================
-- MIGRAÇÃO: Anotações por cheque
-- Cria a tabela 'anotacoes_cheque' (igual 'anotacoes_emprestimo': várias
-- anotações com data/hora em cada cheque).
-- Só ADICIONA tabela; não altera nenhum dado existente.
-- Cole este SQL no SQL Editor do Supabase e execute.
-- ================================================================

CREATE TABLE IF NOT EXISTS public.anotacoes_cheque (
  id          uuid primary key default uuid_generate_v4(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cheque_id   uuid not null references public.cheques(id) on delete cascade,
  texto       text not null check (char_length(trim(texto)) > 0),
  created_at  timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS idx_anot_cheque_owner  ON public.anotacoes_cheque(owner_id);
CREATE INDEX IF NOT EXISTS idx_anot_cheque_cheque ON public.anotacoes_cheque(cheque_id);

ALTER TABLE public.anotacoes_cheque ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anot_cheque_select_own" ON public.anotacoes_cheque;
DROP POLICY IF EXISTS "anot_cheque_insert_own" ON public.anotacoes_cheque;
DROP POLICY IF EXISTS "anot_cheque_delete_own" ON public.anotacoes_cheque;

CREATE POLICY "anot_cheque_select_own" ON public.anotacoes_cheque FOR SELECT USING (owner_id = auth.uid());
CREATE POLICY "anot_cheque_insert_own" ON public.anotacoes_cheque FOR INSERT WITH CHECK (owner_id = auth.uid());
CREATE POLICY "anot_cheque_delete_own" ON public.anotacoes_cheque FOR DELETE USING (owner_id = auth.uid());

-- ================================================================
-- FIM DA MIGRAÇÃO
-- ================================================================
