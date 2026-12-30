import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getAcesso, SEM_TABELA } from '@/lib/acesso-server'
import { primeiraTela } from '@/lib/permissoes'
import { UsuariosView, type Funcionario } from './usuarios-view'

export default async function UsuariosPage() {
  const acesso = await getAcesso()
  if (!acesso.dono) redirect(primeiraTela(acesso))

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('membros')
    .select('user_id, nome, email, ativo, permissoes')
    .eq('owner_id', user!.id)
    .order('nome')
  if (error && !SEM_TABELA.includes(error.code)) throw new Error(error.message)

  const aviso = error
    ? 'Falta rodar a supabase_migration_usuarios.sql no banco.'
    : !process.env.SUPABASE_SERVICE_ROLE_KEY
    ? 'Falta configurar a variável SUPABASE_SERVICE_ROLE_KEY no servidor.'
    : null

  return <UsuariosView funcionarios={(data ?? []) as Funcionario[]} aviso={aviso} />
}
