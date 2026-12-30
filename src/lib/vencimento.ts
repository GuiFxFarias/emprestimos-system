import { addDays, format, parseISO } from 'date-fns'
import type { EmprestimoCalculado } from '@/lib/types'

type Base = Pick<EmprestimoCalculado, 'data_vencimento' | 'vencimento_efetivo' | 'prazo_dias' | 'periodos_atraso'>

// Vencimento que a tela deve mostrar: o maior entre o do período atual e o
// vencimento efetivo (juros pago adiantado empurra a data pra frente).
export function vencimentoAtual(e: Base): string {
  const doPeriodo = format(addDays(parseISO(e.data_vencimento), e.periodos_atraso * e.prazo_dias), 'yyyy-MM-dd')
  const efetivo = e.vencimento_efetivo ?? e.data_vencimento
  return efetivo > doPeriodo ? efetivo : doPeriodo
}

export function linkEmprestimo(e: { id: string; cliente_id: string }): string {
  return `/emprestimos?cliente=${e.cliente_id}&emprestimo=${e.id}`
}
