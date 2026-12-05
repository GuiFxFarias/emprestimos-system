import { serverFetchAnotacoesCheque, serverFetchCheques, serverFetchClientes } from '@/lib/supabase/server-queries'
import { ChequesView } from './cheques-view'

export default async function ChequesPage() {
  const [cheques, clientes, anotacoes] = await Promise.all([
    serverFetchCheques(),
    serverFetchClientes(),
    serverFetchAnotacoesCheque(),
  ])
  return <ChequesView initialCheques={cheques} initialClientes={clientes} initialAnotacoes={anotacoes} />
}
