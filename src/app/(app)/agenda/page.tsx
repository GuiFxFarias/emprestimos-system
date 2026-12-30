import { exigirPermissao } from '@/lib/acesso-server'
import { serverFetchEmprestimosCalculados } from '@/lib/supabase/server-queries'
import { AgendaView } from './agenda-view'

export default async function AgendaPage() {
  await exigirPermissao('agenda.ver')
  const emprestimos = await serverFetchEmprestimosCalculados()
  return <AgendaView initialEmprestimos={emprestimos} />
}
