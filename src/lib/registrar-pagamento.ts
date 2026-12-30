import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { anexarComprovante } from '@/lib/comprovantes'
import { getContaId } from '@/lib/conta'
import { calcularRestantes, type PagamentoFormValues } from '@/components/pagamento-dialog'
import type { EmprestimoCalculado, Pagamento } from '@/lib/types'

// Gravação de pagamento usada pela tela de empréstimos e pela agenda

export async function registrarPagamento(
  emprestimo: EmprestimoCalculado,
  pagamentos: Pagamento[],
  values: PagamentoFormValues,
  comprovante: File | null,
) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  // Negociado com valor: destino é sempre 'quitacao', mas isso não
  // significa que o pagamento quita tudo — só quita quando o valor
  // pago cobre o restante do acordo (senão é só mais uma parcela).
  const negociadoComValor = emprestimo.status === 'negociado' && emprestimo.valor_negociado != null
  const quitaTudo = negociadoComValor
    ? values.destino === 'quitacao'
      && values.valor >= calcularRestantes(emprestimo, pagamentos).total - 0.005
    : values.destino === 'quitacao'
  const tipo = quitaTudo ? 'quitacao' : 'parcial'

  const { data: pag, error: pagError } = await supabase.from('pagamentos').insert({
    owner_id: user!.id,
    emprestimo_id: emprestimo.id,
    valor: values.valor,
    data_pagamento: values.data_pagamento,
    tipo,
    destino: values.destino,
    observacoes: values.observacoes || null,
  }).select('id').single()
  if (pagError || !pag) throw new Error(pagError?.message ?? 'Erro desconhecido')

  if (quitaTudo) {
    const { error: updError } = await supabase.from('emprestimos').update({
      status: 'quitado',
      data_quitacao: values.data_pagamento,
      valor_quitado: values.valor,
    }).eq('id', emprestimo.id)
    if (updError) throw new Error(updError.message)
  }

  // o pagamento já está salvo: se o comprovante falhar, avisa e deixa
  // anexar depois pelo Histórico
  let comprovanteFalhou = false
  if (comprovante) {
    try {
      await anexarComprovante(await getContaId(user!.id), emprestimo.id, pag.id, comprovante)
    } catch {
      comprovanteFalhou = true
    }
  }
  return { quitaTudo, comprovanteFalhou }
}

export function avisarPagamento(
  result: { quitaTudo: boolean; comprovanteFalhou: boolean } | undefined,
  destino: PagamentoFormValues['destino'],
) {
  const msgs: Record<string, string> = {
    principal: 'Pagamento do principal registrado!',
    juros: 'Pagamento dos juros registrado!',
    atraso: 'Pagamento da mora registrado!',
  }
  toast.success(result?.quitaTudo ? 'Empréstimo quitado!' : (msgs[destino] ?? 'Pagamento registrado!'))
  if (result?.comprovanteFalhou) {
    toast.warning('O comprovante não foi enviado. Anexe de novo pelo Histórico do empréstimo.')
  }
}
