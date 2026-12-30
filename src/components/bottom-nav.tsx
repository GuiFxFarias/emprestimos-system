'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAcesso } from '@/components/acesso-provider'
import { TELAS } from '@/lib/permissoes'
import { LayoutDashboard, Users, HandCoins, Receipt, Settings, CalendarDays } from 'lucide-react'

const links = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/clientes', label: 'Clientes', icon: Users },
  { href: '/emprestimos', label: 'Empréstimos', icon: HandCoins },
  { href: '/agenda', label: 'Agenda', icon: CalendarDays },
  { href: '/cheques', label: 'Cheques', icon: Receipt },
  { href: '/configuracoes', label: 'Config', icon: Settings },
]

export function BottomNav() {
  const pathname = usePathname()
  const { pode } = useAcesso()
  const visiveis = links.filter(l => TELAS.some(t => t.href === l.href && pode(t.permissao)))

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 flex items-stretch border-t md:hidden z-50"
      style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
    >
      {visiveis.map(({ href, label, icon: Icon }) => {
        const active = pathname.startsWith(href)
        return (
          <Link
            key={href}
            href={href}
            className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-3 text-[10px] transition-all duration-150 cursor-pointer hover:bg-primary/5 hover:text-primary active:bg-primary/10 ${
              active ? 'text-primary' : 'text-muted-foreground'
            }`}
          >
            <Icon className="w-5 h-5" strokeWidth={active ? 2.5 : 1.8} />
            <span className={active ? 'font-semibold' : ''}>{label}</span>
          </Link>
        )
      })}
    </nav>
  )
}
