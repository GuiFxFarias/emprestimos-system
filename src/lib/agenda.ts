import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, parseISO } from 'date-fns'
import { composicaoNegociado, separarRecebido } from '@/lib/recebimentos'
import type { EmprestimoCalculado, ObservacaoPagamento, PagamentoDestino } from '@/lib/types'

// Calendário de pagamentos esperados. Os vencimentos não existem como
// registros: são calculados a partir do empréstimo e do que já foi pago.
// Só as observações (anotadas numa data) são salvas no banco.

export type SituacaoEvento =
  | 'pago'      // verde
  | 'pendente'  // vermelho: não pago no mês atual
  | 'nao_pago'  // mês já virou: sem vermelho
  | 'previsto'  // mês futuro

export interface EventoAgenda {
  chave: string
  emprestimoId: string
  clienteId: string
  clienteNome: string
  data: string
  descricao: string
  valor: number | null
  juros: number            // parte de juros que ainda falta receber
  situacao: SituacaoEvento
  observacoes: ObservacaoPagamento[]
}

export type PagamentoAgenda = {
  emprestimo_id: string
  valor: number
  destino: PagamentoDestino | null
  data_pagamento: string
}

const iso = (d: Date) => format(d, 'yyyy-MM-dd')

export function situacaoEvento(pago: boolean, data: string, hoje: string): SituacaoEvento {
  if (pago) return 'pago'
  const mes = data.slice(0, 7)
  const mesAtual = hoje.slice(0, 7)
  return mes === mesAtual ? 'pendente' : mes < mesAtual ? 'nao_pago' : 'previsto'
}

type Vencimento = { data: string; descricao: string; valor: number; juros: number; pago: boolean }

// quanto da n-ésima cobrança de `valor` ainda falta, dado o total já pago
const faltaDaCobranca = (valor: number, n: number, pago: number) =>
  Math.round(Math.min(valor, Math.max(0, valor * (n + 1) - pago)) * 100) / 100

function vencimentosDoMes(e: EmprestimoCalculado, pags: PagamentoAgenda[], mes: string): Vencimento[] {
  const soma = (destino: PagamentoDestino) =>
    pags.filter(p => p.destino === destino).reduce((s, p) => s + p.valor, 0)
  const doMes = (v: Vencimento) => v.data.startsWith(mes)

  // acordo negociado: uma entrada por parcela
  if (e.valor_negociado != null && e.valor_negociado > 0) {
    if (!e.data_primeira_parcela) return []
    const total = e.parcelas_negociado ?? 1
    const pagoAcordo = soma('quitacao')
    const acordo = composicaoNegociado(e, pags)
    const parteJuros = acordo.total > 0 ? acordo.juros / acordo.total : 0
    return Array.from({ length: total }, (_, i) => ({
      data: iso(addMonths(parseISO(e.data_primeira_parcela!), i)),
      descricao: `Parcela ${i + 1}/${total}`,
      valor: e.valor_negociado!,
      juros: faltaDaCobranca(e.valor_negociado!, i, pagoAcordo) * parteJuros,
      pago: pagoAcordo >= e.valor_negociado! * (i + 1) - 0.005,
    })).filter(doMes)
  }

  const recorrente = !e.retroativo && e.valor_juros > 0
  const periodosPagos = recorrente ? Math.floor((soma('juros') + 0.005) / e.valor_juros) : 0
  const principalRestante = Math.max(0, e.valor_principal - soma('principal'))

  // até onde o empréstimo gera novos vencimentos
  const fimDoMes = iso(endOfMonth(parseISO(`${mes}-01`)))
  const vencimentos: Vencimento[] = []

  for (let n = 0; ; n++) {
    const data = iso(addDays(parseISO(e.data_vencimento), n * e.prazo_dias))
    if (data > fimDoMes) break
    if (n > 0 && !recorrente) break
    // juros congelados na negociação: não renova mais depois dessa data
    if (n > 0 && e.status === 'negociado' && e.data_negociacao && data > e.data_negociacao) break
    vencimentos.push({
      data,
      descricao: n === 0 ? 'Vencimento' : 'Renovação',
      valor: recorrente ? e.valor_juros : principalRestante || e.valor_principal,
      juros: recorrente ? faltaDaCobranca(e.valor_juros, n, soma('juros')) : 0,
      pago: recorrente ? n < periodosPagos : principalRestante <= 0.005,
    })
  }

  return vencimentos.filter(doMes)
}

export function eventosDoMes(
  emprestimos: EmprestimoCalculado[],
  pagamentos: PagamentoAgenda[],
  observacoes: ObservacaoPagamento[],
  mes: string,
  hoje: string,
): EventoAgenda[] {
  const pagsPorEmp: Record<string, PagamentoAgenda[]> = {}
  for (const p of pagamentos) (pagsPorEmp[p.emprestimo_id] ??= []).push(p)

  const eventos = new Map<string, EventoAgenda>()
  const base = (e: EmprestimoCalculado, data: string) => ({
    chave: `${e.id}|${data}`,
    emprestimoId: e.id,
    clienteId: e.cliente_id,
    clienteNome: e.cliente_nome,
    data,
  })

  // o calendário é só de quem ainda está pagando
  const abertos = emprestimos.filter(e => e.status !== 'quitado')

  for (const e of abertos) {
    for (const v of vencimentosDoMes(e, pagsPorEmp[e.id] ?? [], mes)) {
      eventos.set(`${e.id}|${v.data}`, {
        ...base(e, v.data),
        descricao: v.descricao,
        valor: v.valor,
        juros: v.juros,
        situacao: situacaoEvento(v.pago, v.data, hoje),
        observacoes: [],
      })
    }
  }

  const porId = new Map(abertos.map(e => [e.id, e]))
  for (const o of observacoes) {
    if (!o.data.startsWith(mes)) continue
    const e = porId.get(o.emprestimo_id)
    if (!e) continue
    const chave = `${e.id}|${o.data}`
    let evento = eventos.get(chave)
    if (!evento) {
      // observação numa data sem vencimento (ex.: prometeu pagar dia 15):
      // fica verde se houve qualquer pagamento naquele mês
      const pago = (pagsPorEmp[e.id] ?? []).some(p => p.data_pagamento.startsWith(mes))
      evento = {
        ...base(e, o.data),
        descricao: 'Combinado',
        valor: null,
        juros: 0,
        situacao: situacaoEvento(pago, o.data, hoje),
        observacoes: [],
      }
      eventos.set(chave, evento)
    }
    evento.observacoes.push(o)
  }

  return [...eventos.values()].sort(
    (a, b) => a.data.localeCompare(b.data) || a.clienteNome.localeCompare(b.clienteNome)
  )
}

export interface TotaisAgenda {
  jurosAReceber: number    // vence no mês exibido e falta pagar
  jurosRecebidos: number   // pago no mês exibido
  recebidoTotal: number    // juros + capital pagos no mês exibido
  capitalNaMesa: number    // emprestado hoje
  qtdAbertos: number
  jurosEmAtraso: number    // atrasado hoje
  qtdAtrasados: number
}

export function totaisDaAgenda(
  emprestimos: EmprestimoCalculado[],
  pagamentos: PagamentoAgenda[],
  eventos: EventoAgenda[],
  mes: string,
): TotaisAgenda {
  const pagsPorEmp: Record<string, PagamentoAgenda[]> = {}
  for (const p of pagamentos) (pagsPorEmp[p.emprestimo_id] ??= []).push(p)
  const soma = (ns: number[]) => Math.round(ns.reduce((s, n) => s + n, 0) * 100) / 100

  // recebido no mês = acumulado até o fim dele menos o acumulado antes dele;
  // inclui os já quitados, porque o dinheiro entrou
  const recebidos = emprestimos.map(e => {
    const pags = pagsPorEmp[e.id] ?? []
    const ate = separarRecebido(e, pags.filter(p => p.data_pagamento.slice(0, 7) <= mes))
    const antes = separarRecebido(e, pags.filter(p => p.data_pagamento.slice(0, 7) < mes))
    return { juros: ate.juros - antes.juros, capital: ate.capital - antes.capital }
  })

  const abertos = emprestimos.filter(e => e.status !== 'quitado')
  const atrasados = abertos.filter(e => e.situacao === 'atrasado')

  return {
    jurosAReceber: soma(eventos.map(ev => ev.juros)),
    jurosRecebidos: soma(recebidos.map(r => r.juros)),
    recebidoTotal: soma(recebidos.map(r => r.juros + r.capital)),
    capitalNaMesa: soma(abertos.map(e => e.valor_principal)),
    qtdAbertos: abertos.length,
    jurosEmAtraso: soma(atrasados.map(e => {
      const pago = soma((pagsPorEmp[e.id] ?? []).filter(p => p.destino === 'juros').map(p => p.valor))
      return Math.max(0, e.valor_juros * (1 + e.periodos_atraso) - pago)
    })),
    qtdAtrasados: atrasados.length,
  }
}

// células do calendário: semanas de domingo a sábado, null fora do mês
export function diasDoCalendario(mes: string): (string | null)[] {
  const inicio = parseISO(`${mes}-01`)
  const total = differenceInCalendarDays(endOfMonth(inicio), inicio) + 1
  const celulas: (string | null)[] = Array(inicio.getDay()).fill(null)
  for (let i = 0; i < total; i++) celulas.push(iso(addDays(inicio, i)))
  while (celulas.length % 7 !== 0) celulas.push(null)
  return celulas
}
