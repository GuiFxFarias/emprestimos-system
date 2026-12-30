'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Skeleton } from '@/components/ui/skeleton'
import { formatBRL, formatDate } from '@/lib/format'
import { entregueCheque } from '@/lib/cheques'
import { linkEmprestimo } from '@/lib/vencimento'
import type { MesCapital } from '@/lib/capital'
import type { ChequeComCliente } from '@/lib/types'

const BarChartMensal = dynamic(
  () => import('@/components/dashboard-charts').then(m => m.BarChartMensal),
  { ssr: false, loading: () => <Skeleton className="h-24 w-full rounded-xl" style={{ background: 'var(--muted)' }} /> }
)

// Gráfico + valor exato de cada mês; clicar num mês mostra quem compõe o total
export function CapitalMensal({ meses, cheques }: { meses: MesCapital[]; cheques: ChequeComCliente[] }) {
  const [aberto, setAberto] = useState<string | null>(null)
  const mes = meses.find(m => m.chave === aberto)
  const emCheques = mes
    ? cheques.filter(c => c.data_entrada.startsWith(mes.chave)).reduce((s, c) => s + entregueCheque(c), 0)
    : 0

  return (
    <>
      <BarChartMensal data={meses} />
      <div className="grid grid-cols-3 gap-1.5 mt-3">
        {meses.map(m => (
          <button
            key={m.chave}
            type="button"
            onClick={() => setAberto(aberto === m.chave ? null : m.chave)}
            className="rounded-lg px-2 py-1.5 text-left cursor-pointer border hover:border-primary/40"
            style={{ background: 'var(--muted)', borderColor: aberto === m.chave ? 'var(--primary)' : 'transparent' }}
          >
            <span className="block text-[10px]" style={{ color: 'var(--muted-foreground)' }}>{m.mes}</span>
            <span className="block text-xs font-semibold" style={{ color: 'var(--foreground)' }}>{formatBRL(m.total)}</span>
          </button>
        ))}
      </div>

      {mes && (
        <div className="mt-3 flex flex-col gap-1">
          {mes.itens.length === 0 && (
            <p className="text-xs" style={{ color: 'var(--muted-foreground)' }}>Nenhum empréstimo em {mes.mes}</p>
          )}
          {mes.itens.map(e => (
            <Link key={e.id} href={linkEmprestimo(e)} className="flex justify-between gap-2 text-xs py-1 hover:text-primary">
              <span className="truncate">{e.cliente_nome} · {formatDate(e.data_emprestimo)}</span>
              <span className="shrink-0 font-medium">{formatBRL(e.valor_principal)}</span>
            </Link>
          ))}
          {emCheques > 0 && (
            <p className="text-[11px] mt-1" style={{ color: 'var(--muted-foreground)' }}>
              Trocas de cheque no mês (fora do gráfico): {formatBRL(emCheques)}
            </p>
          )}
        </div>
      )}
    </>
  )
}
