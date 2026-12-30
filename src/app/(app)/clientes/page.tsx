import { exigirPermissao } from '@/lib/acesso-server'
import { serverFetchClientes, serverFetchEmprestimosCalculados } from '@/lib/supabase/server-queries'
import { ClientesView } from './clientes-view'

export default async function ClientesPage() {
  await exigirPermissao('clientes.ver')
  const [clientes, emprestimos] = await Promise.all([
    serverFetchClientes(),
    serverFetchEmprestimosCalculados(),
  ])
  return <ClientesView initialClientes={clientes} initialEmprestimos={emprestimos} />
}
