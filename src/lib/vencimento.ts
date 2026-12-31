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

// Valor que "Atenção imediata" mostra para quem vence nos próximos dias.
// null = não entra na lista: o que já venceu está pago e o próximo vencimento
// é de outro mês (sem isso o cliente em dia aparecia zerado).
export function valorVenceEmBreve(
  e: Base & Pick<EmprestimoCalculado, 'valor_juros' | 'valor_principal'>,
  pagoJuros: number,
  pagoPrincipal: number,
  hoje: string,
): number | null {
  const centavos = (n: number) => Math.round(n * 100)
  const juros = centavos(e.valor_juros)
  // retroativo ou taxa zero: o que se espera receber é o principal
  if (juros <= 0) {
    const falta = centavos(e.valor_principal) - centavos(pagoPrincipal)
    return falta > 0 ? falta / 100 : null
  }
  const vencido = juros * (1 + e.periodos_atraso) - centavos(pagoJuros)
  if (vencido > 0) return vencido / 100
  if (!vencimentoAtual(e).startsWith(hoje.slice(0, 7))) return null
  return (juros - (centavos(pagoJuros) % juros)) / 100
}

export function linkEmprestimo(e: { id: string; cliente_id: string }): string {
  return `/emprestimos?cliente=${e.cliente_id}&emprestimo=${e.id}`
}
