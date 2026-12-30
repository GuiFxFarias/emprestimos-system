import { Sidebar } from '@/components/sidebar'
import { BottomNav } from '@/components/bottom-nav'
import { AcessoProvider } from '@/components/acesso-provider'
import { SemAcesso } from '@/components/sem-acesso'
import { getAcesso } from '@/lib/acesso-server'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // sem login, getAcesso redireciona para /login
  const acesso = await getAcesso()

  if (!acesso.ativo) return <SemAcesso titulo="Seu acesso está bloqueado" />

  return (
    <AcessoProvider acesso={acesso}>
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="flex-1 min-w-0 pb-20 md:pb-0">
          {children}
        </main>
        <BottomNav />
      </div>
    </AcessoProvider>
  )
}
