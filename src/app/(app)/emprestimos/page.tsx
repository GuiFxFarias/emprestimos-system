import { exigirPermissao } from '@/lib/acesso-server'
import {
  serverFetchClientes,
  serverFetchEmprestimosCalculados,
  serverFetchConfiguracoes,
  serverFetchAllPagamentos,
} from '@/lib/supabase/server-queries'
import { EmprestimosView } from './emprestimos-view'

export default async function EmprestimosPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  await exigirPermissao('emprestimos.ver')
  const params = await searchParams
  const clienteId = typeof params.cliente === 'string' ? params.cliente : null
  const emprestimoId = typeof params.emprestimo === 'string' ? params.emprestimo : null
  const [clientes, emprestimos, config, pagamentos] = await Promise.all([
    serverFetchClientes(),
    serverFetchEmprestimosCalculados(),
    serverFetchConfiguracoes(),
    serverFetchAllPagamentos(),
  ])
  return (
    <EmprestimosView
      key={`${clienteId ?? 'lista'}-${emprestimoId ?? ''}`}
      initialClienteId={clienteId}
      destaqueEmprestimoId={emprestimoId}
      initialClientes={clientes}
      initialEmprestimos={emprestimos}
      initialConfig={config}
      initialPagamentos={pagamentos}
    />
  )
}
