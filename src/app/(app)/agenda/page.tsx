import { serverFetchEmprestimosCalculados } from '@/lib/supabase/server-queries'
import { AgendaView } from './agenda-view'

export default async function AgendaPage() {
  const emprestimos = await serverFetchEmprestimosCalculados()
  return <AgendaView initialEmprestimos={emprestimos} />
}
