import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { ACESSO_DONO, pode, primeiraTela, type Acesso, type Permissao } from '@/lib/permissoes'

// tabela ainda não existe (migration não rodou): todo mundo segue como dono
export const SEM_TABELA = ['42P01', 'PGRST205']

// uma consulta por requisição, mesmo chamado no layout e na página
export const getAcesso = cache(async (): Promise<Acesso> => {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data, error } = await supabase
    .from('membros')
    .select('ativo, permissoes')
    .eq('user_id', user.id)
    .maybeSingle()
  if (error) {
    if (SEM_TABELA.includes(error.code)) return ACESSO_DONO
    throw new Error('Erro ao carregar permissões: ' + error.message)
  }
  if (!data) return ACESSO_DONO
  return { dono: false, ativo: data.ativo, permissoes: data.permissoes }
})

export async function exigirPermissao(permissao: Permissao) {
  const acesso = await getAcesso()
  if (!pode(acesso, permissao)) redirect(primeiraTela(acesso))
}
