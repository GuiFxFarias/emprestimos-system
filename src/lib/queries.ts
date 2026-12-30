import { createClient } from '@/lib/supabase/client'
import type { EmprestimoCalculado, Cliente, Configuracoes, Pagamento, AnotacaoEmprestimo, PagamentoDestino, ChequeComCliente, ComprovantePagamento, AnotacaoCheque, ObservacaoPagamento } from '@/lib/types'
import type { PagamentoAgenda } from '@/lib/agenda'

// ── Query Keys ────────────────────────────────────────────────
export const queryKeys = {
  emprestimosCalculados: () => ['emprestimos_calculados'] as const,
  clienteDetail: (clienteId: string) => ['emprestimos_calculados', clienteId] as const,
  clientes: () => ['clientes'] as const,
  configuracoes: () => ['configuracoes'] as const,
  pagamentos: () => ['pagamentos'] as const,
  // prefixo 'pagamentos': invalidar os pagamentos atualiza a agenda junto
  pagamentosAgenda: () => ['pagamentos', 'agenda'] as const,
  observacoesPagamento: () => ['observacoes_pagamento'] as const,
  cheques: () => ['cheques'] as const,
  anotacoesCheque: () => ['anotacoes_cheque'] as const,
}

// nome do cliente vem junto via FK cheques.cliente_id → clientes
export const CHEQUES_SELECT = '*, cliente:clientes(nome, telefone)'

// ── Client-side fetchers ───────────────────────────────────────
export async function fetchEmprestimosCalculados(): Promise<EmprestimoCalculado[]> {
  const supabase = createClient()
  const { data } = await supabase.from('emprestimos_calculados').select('*')
  return (data ?? []) as EmprestimoCalculado[]
}

export async function fetchClientes(): Promise<Cliente[]> {
  const supabase = createClient()
  const { data } = await supabase.from('clientes').select('*').order('nome')
  return (data ?? []) as Cliente[]
}

export interface PagamentoResumo {
  id: string
  emprestimo_id: string
  valor: number
  destino: PagamentoDestino | null
}

export async function fetchAllPagamentos(): Promise<PagamentoResumo[]> {
  const supabase = createClient()
  const { data } = await supabase.from('pagamentos').select('id, emprestimo_id, valor, destino')
  return (data ?? []) as PagamentoResumo[]
}

export async function fetchPagamentosAgenda(): Promise<PagamentoAgenda[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from('pagamentos').select('emprestimo_id, valor, destino, data_pagamento')
  if (error) throw new Error(error.message)
  return data as PagamentoAgenda[]
}

export async function fetchObservacoesPagamento(): Promise<ObservacaoPagamento[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from('observacoes_pagamento').select('*').order('created_at')
  if (error) throw new Error(error.message)
  return data as ObservacaoPagamento[]
}

export async function fetchCheques(): Promise<ChequeComCliente[]> {
  const supabase = createClient()
  const { data } = await supabase.from('cheques').select(CHEQUES_SELECT).order('data_vencimento')
  return (data ?? []) as ChequeComCliente[]
}

export async function fetchAnotacoesCheque(): Promise<AnotacaoCheque[]> {
  const supabase = createClient()
  const { data } = await supabase.from('anotacoes_cheque').select('*').order('created_at', { ascending: false })
  return (data ?? []) as AnotacaoCheque[]
}

export async function fetchConfiguracoes(): Promise<Configuracoes | null> {
  const supabase = createClient()
  const { data, error } = await supabase.from('configuracoes').select('*').single()
  if (error) return null
  return data as Configuracoes
}

export interface ClienteDetailData {
  emprestimos: EmprestimoCalculado[]
  pagamentosPorEmp: Record<string, Pagamento[]>
  anotacoesPorEmp: Record<string, AnotacaoEmprestimo[]>
  comprovantesPorEmp: Record<string, ComprovantePagamento[]>
}

export async function fetchClienteDetail(clienteId: string): Promise<ClienteDetailData> {
  const supabase = createClient()
  const { data: emps } = await supabase
    .from('emprestimos_calculados')
    .select('*')
    .eq('cliente_id', clienteId)
    .order('data_emprestimo', { ascending: false })

  if (!emps?.length) return { emprestimos: [], pagamentosPorEmp: {}, anotacoesPorEmp: {}, comprovantesPorEmp: {} }

  const empIds = emps.map(e => e.id)
  const [{ data: pags }, { data: anots }, { data: comps }] = await Promise.all([
    supabase.from('pagamentos').select('*').in('emprestimo_id', empIds).order('data_pagamento'),
    supabase
      .from('anotacoes_emprestimo')
      .select('*')
      .in('emprestimo_id', empIds)
      .order('created_at', { ascending: false }),
    supabase.from('comprovantes_pagamento').select('*').in('emprestimo_id', empIds),
  ])

  const pagamentosPorEmp: Record<string, Pagamento[]> = {}
  for (const p of pags ?? []) {
    if (!pagamentosPorEmp[p.emprestimo_id]) pagamentosPorEmp[p.emprestimo_id] = []
    pagamentosPorEmp[p.emprestimo_id].push(p)
  }

  const anotacoesPorEmp: Record<string, AnotacaoEmprestimo[]> = {}
  for (const a of anots ?? []) {
    if (!anotacoesPorEmp[a.emprestimo_id]) anotacoesPorEmp[a.emprestimo_id] = []
    anotacoesPorEmp[a.emprestimo_id].push(a)
  }

  const comprovantesPorEmp: Record<string, ComprovantePagamento[]> = {}
  for (const c of comps ?? []) (comprovantesPorEmp[c.emprestimo_id] ??= []).push(c)

  return {
    emprestimos: emps as EmprestimoCalculado[],
    pagamentosPorEmp,
    anotacoesPorEmp,
    comprovantesPorEmp,
  }
}
