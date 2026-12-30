import { exigirPermissao } from '@/lib/acesso-server'
import { serverFetchConfiguracoes } from '@/lib/supabase/server-queries'
import { ConfiguracoesView } from './configuracoes-view'

export default async function ConfiguracoesPage() {
  await exigirPermissao('configuracoes.ver')
  const config = await serverFetchConfiguracoes()
  return <ConfiguracoesView initialConfig={config} />
}
