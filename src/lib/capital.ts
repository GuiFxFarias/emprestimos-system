import { format, parseISO, subMonths } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import type { EmprestimoCalculado } from '@/lib/types'

type Base = Pick<EmprestimoCalculado, 'id' | 'cliente_id' | 'cliente_nome' | 'valor_principal' | 'data_emprestimo'>

export interface MesCapital {
  chave: string        // yyyy-MM
  mes: string          // "dez/26"
  total: number
  itens: Base[]        // empréstimos que compõem o total
}

// Capital emprestado nos últimos `meses` meses (incluindo o atual), em ordem
// cronológica. Mês sem empréstimo aparece zerado.
export function capitalPorMes(emprestimos: Base[], hoje: string, meses = 6): MesCapital[] {
  return Array.from({ length: meses }, (_, i) => {
    const data = subMonths(parseISO(`${hoje.slice(0, 7)}-01`), meses - 1 - i)
    const chave = format(data, 'yyyy-MM')
    const itens = emprestimos
      .filter(e => e.data_emprestimo.startsWith(chave))
      .sort((a, b) => a.data_emprestimo.localeCompare(b.data_emprestimo))
    // soma em centavos pra não acumular erro de ponto flutuante
    const total = itens.reduce((s, e) => s + Math.round(e.valor_principal * 100), 0) / 100
    return { chave, mes: format(data, 'MMM/yy', { locale: ptBR }), total, itens }
  })
}
