-- ================================================================
-- MIGRAÇÃO: Comprovantes de pagamento por empréstimo
-- Cria a tabela 'comprovantes_pagamento' (vários comprovantes por
-- empréstimo, cada um opcionalmente ligado a um pagamento) e o bucket
-- privado 'comprovantes-pagamento'. Cada usuário só acessa a própria
-- pasta (owner_id/emprestimo_id/arquivo).
-- Só ADICIONA tabela/bucket; não altera nenhum dado existente.
-- Cole este SQL no SQL Editor do Supabase e execute.
-- ================================================================

CREATE TABLE IF NOT EXISTS public.comprovantes_pagamento (
  id             uuid primary key default uuid_generate_v4(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emprestimo_id  uuid not null references public.emprestimos(id) on delete cascade,
  -- pagamento a que o comprovante se refere; null = comprovante avulso do empréstimo
  pagamento_id   uuid references public.pagamentos(id) on delete set null,
  arquivo_path   text not null,  -- caminho no bucket 'comprovantes-pagamento'
  created_at     timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS idx_comprovantes_owner ON public.comprovantes_pagamento(owner_id);
CREATE INDEX IF NOT EXISTS idx_comprovantes_emp   ON public.comprovantes_pagamento(emprestimo_id);
CREATE INDEX IF NOT EXISTS idx_comprovantes_pag   ON public.comprovantes_pagamento(pagamento_id);

ALTER TABLE public.comprovantes_pagamento ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "comp_select_own" ON public.comprovantes_pagamento;
DROP POLICY IF EXISTS "comp_insert_own" ON public.comprovantes_pagamento;
DROP POLICY IF EXISTS "comp_delete_own" ON public.comprovantes_pagamento;

CREATE POLICY "comp_select_own" ON public.comprovantes_pagamento FOR SELECT USING (owner_id = auth.uid());
CREATE POLICY "comp_insert_own" ON public.comprovantes_pagamento FOR INSERT WITH CHECK (owner_id = auth.uid());
CREATE POLICY "comp_delete_own" ON public.comprovantes_pagamento FOR DELETE USING (owner_id = auth.uid());

INSERT INTO storage.buckets (id, name, public)
VALUES ('comprovantes-pagamento', 'comprovantes-pagamento', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "comprovantes_pagamento_select_own" ON storage.objects;
DROP POLICY IF EXISTS "comprovantes_pagamento_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "comprovantes_pagamento_update_own" ON storage.objects;
DROP POLICY IF EXISTS "comprovantes_pagamento_delete_own" ON storage.objects;

CREATE POLICY "comprovantes_pagamento_select_own" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'comprovantes-pagamento'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "comprovantes_pagamento_insert_own" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'comprovantes-pagamento'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "comprovantes_pagamento_update_own" ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'comprovantes-pagamento'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "comprovantes_pagamento_delete_own" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'comprovantes-pagamento'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- ================================================================
-- FIM DA MIGRAÇÃO
-- ================================================================
