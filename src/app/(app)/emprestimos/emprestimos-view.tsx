'use client'

import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  queryKeys,
  fetchEmprestimosCalculados,
  fetchClientes,
  fetchConfiguracoes,
  fetchClienteDetail,
  fetchAllPagamentos,
  type ClienteDetailData,
  type PagamentoResumo,
} from '@/lib/queries'
import { createClient } from '@/lib/supabase/client'
import { formatBRL } from '@/lib/format'
import { toast } from 'sonner'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ClienteEmprestimoCard, type ClienteEmprestimoStats } from '@/components/cliente-emprestimo-card'
import { EmprestimoTimeline } from '@/components/emprestimo-timeline'
import { NovoEmprestimoDialog, type EmprestimoFormValues } from '@/components/emprestimo-form'
import { PagamentoDialog, type PagamentoFormValues, calcularRestantes } from '@/components/pagamento-dialog'
import { EditarEmprestimoDialog, type EditEmprestimoFormValues } from '@/components/editar-emprestimo-dialog'
import { ClienteAvatar } from '@/components/cliente-avatar'
import { ArquivoDialog, type ArquivoAberto } from '@/components/arquivo-dialog'
import {
  BUCKET_COMPROVANTES,
  anexarComprovante,
  excluirComprovante,
  caminhosComprovantesDoEmprestimo,
  removerArquivosComprovante,
} from '@/lib/comprovantes'
import { HandCoins, Plus, ArrowLeft, Search } from 'lucide-react'
import { hojeLocal } from '@/lib/cheques'
import { proximaParcelaNegociado } from '@/lib/negociado'
import type { EmprestimoCalculado, Cliente, Configuracoes, AnotacaoEmprestimo, ComprovantePagamento } from '@/lib/types'

// data local (toISOString é UTC — depois das 21h já seria "amanhã")
const HOJE = hojeLocal()

interface Props {
  initialClientes: Cliente[]
  initialEmprestimos: EmprestimoCalculado[]
  initialConfig: Configuracoes | null
  initialPagamentos: PagamentoResumo[]
}

export function EmprestimosView({ initialClientes, initialEmprestimos, initialConfig, initialPagamentos }: Props) {
  const queryClient = useQueryClient()

  const [search, setSearch] = useState('')
  const [selectedClienteId, setSelectedClienteId] = useState<string | null>(null)
  const [openNovo, setOpenNovo] = useState(false)
  const [pagamentoEmp, setPagamentoEmp] = useState<EmprestimoCalculado | null>(null)
  const [editandoEmp, setEditandoEmp] = useState<EmprestimoCalculado | null>(null)
  const [vendoComprovante, setVendoComprovante] = useState<ArquivoAberto | null>(null)

  // ── Queries ───────────────────────────────────────────────────
  const { data: clientes = [], isLoading: loadingClientes } = useQuery({
    queryKey: queryKeys.clientes(),
    queryFn: fetchClientes,
    initialData: initialClientes,
  })

  const { data: allEmprestimos = [], isLoading: loadingEmps } = useQuery({
    queryKey: queryKeys.emprestimosCalculados(),
    queryFn: fetchEmprestimosCalculados,
    initialData: initialEmprestimos,
  })

  const { data: config = null } = useQuery({
    queryKey: queryKeys.configuracoes(),
    queryFn: fetchConfiguracoes,
    initialData: initialConfig,
  })

  const { data: pagamentos = [] } = useQuery({
    queryKey: queryKeys.pagamentos(),
    queryFn: fetchAllPagamentos,
    initialData: initialPagamentos,
  })

  const loadingList = loadingClientes || loadingEmps

  const { data: detail, isLoading: loadingDetail } = useQuery({
    queryKey: queryKeys.clienteDetail(selectedClienteId ?? ''),
    queryFn: () => fetchClienteDetail(selectedClienteId!),
    enabled: !!selectedClienteId,
  })

  // ── Derived data ──────────────────────────────────────────────
  // Soma de pagamentos já registrados, por empréstimo (total e só juros)
  const pagosPorEmp = useMemo(() => {
    const map: Record<string, { total: number; juros: number; principal: number; quitacao: number }> = {}
    for (const p of pagamentos) {
      if (!map[p.emprestimo_id]) map[p.emprestimo_id] = { total: 0, juros: 0, principal: 0, quitacao: 0 }
      map[p.emprestimo_id].total += p.valor
      if (p.destino === 'juros') map[p.emprestimo_id].juros += p.valor
      if (p.destino === 'principal') map[p.emprestimo_id].principal += p.valor
      if (p.destino === 'quitacao') map[p.emprestimo_id].quitacao += p.valor
    }
    return map
  }, [pagamentos])

  const listaPagamentosPorEmp = useMemo(() => {
    const map: Record<string, PagamentoResumo[]> = {}
    for (const p of pagamentos) (map[p.emprestimo_id] ??= []).push(p)
    return map
  }, [pagamentos])

  const clienteStats = useMemo((): ClienteEmprestimoStats[] => {
    const statsMap: Record<string, { totalAtivo: number; totalDevido: number; totalJuros: number; totalJurosFixo: number; totalNegociado: number; temAtrasado: boolean; temNegociado: boolean; temVenceHoje: boolean; ativos: number }> = {}

    for (const e of allEmprestimos) {
      if (!statsMap[e.cliente_id]) {
        statsMap[e.cliente_id] = { totalAtivo: 0, totalDevido: 0, totalJuros: 0, totalJurosFixo: 0, totalNegociado: 0, temAtrasado: false, temNegociado: false, temVenceHoje: false, ativos: 0 }
      }
      if (e.status === 'ativo' || e.status === 'negociado') {
        statsMap[e.cliente_id].ativos++
      }
      const pago = pagosPorEmp[e.id] ?? { total: 0, juros: 0, principal: 0, quitacao: 0 }
      if (e.status === 'ativo') {
        statsMap[e.cliente_id].totalAtivo += e.valor_principal
        statsMap[e.cliente_id].totalDevido += Math.max(0, e.valor_principal - pago.principal)
        statsMap[e.cliente_id].totalJuros += Math.max(0, e.valor_juros * (1 + e.periodos_atraso) - pago.juros)
        // Juros fixo: valor do juro calculado sobre o emprestado, independente
        // de ter gerado (períodos de atraso) ou sido pago
        statsMap[e.cliente_id].totalJurosFixo += e.valor_juros
        if (e.situacao === 'atrasado') statsMap[e.cliente_id].temAtrasado = true
        if (e.situacao === 'em_dia' && e.data_vencimento === HOJE) statsMap[e.cliente_id].temVenceHoje = true
      } else if (e.status === 'negociado') {
        statsMap[e.cliente_id].temNegociado = true
        // valor_negociado é um acordo à parte: só pagamentos feitos como
        // "quitação" do acordo abatem — pagamentos antigos de juros/principal
        // de antes de negociar não contam mais aqui
        const pagoNegociado = e.valor_negociado != null ? pago.quitacao : pago.total
        statsMap[e.cliente_id].totalNegociado += Math.max(0, e.valor_total_devido - pagoNegociado)
        // parcela do acordo vencendo hoje / vencida também precisa avisar
        const parcela = proximaParcelaNegociado(e, listaPagamentosPorEmp[e.id] ?? [], HOJE)
        if (parcela?.situacao === 'atrasada') statsMap[e.cliente_id].temAtrasado = true
        if (parcela?.situacao === 'vence_hoje') statsMap[e.cliente_id].temVenceHoje = true
      }
    }

    return clientes.map(c => ({
      id: c.id,
      nome: c.nome,
      telefone: c.telefone,
      foto_url: c.foto_url,
      totalAtivo: statsMap[c.id]?.totalAtivo ?? 0,
      totalDevido: statsMap[c.id]?.totalDevido ?? 0,
      totalJuros: statsMap[c.id]?.totalJuros ?? 0,
      totalJurosFixo: statsMap[c.id]?.totalJurosFixo ?? 0,
      totalNegociado: statsMap[c.id]?.totalNegociado ?? 0,
      temAtrasado: statsMap[c.id]?.temAtrasado ?? false,
      temNegociado: statsMap[c.id]?.temNegociado ?? false,
      temVenceHoje: statsMap[c.id]?.temVenceHoje ?? false,
      emprestimosAtivos: statsMap[c.id]?.ativos ?? 0,
    }))
  }, [clientes, allEmprestimos, pagosPorEmp, listaPagamentosPorEmp])

  const filteredClientes = useMemo(() =>
    clienteStats.filter(c =>
      c.nome.toLowerCase().includes(search.toLowerCase()) ||
      (c.telefone ?? '').includes(search)
    ),
    [clienteStats, search]
  )

  const selectedCliente = selectedClienteId ? clientes.find(c => c.id === selectedClienteId) : null

  // ── Invalidation helper ───────────────────────────────────────
  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: queryKeys.emprestimosCalculados() })
    queryClient.invalidateQueries({ queryKey: queryKeys.clientes() })
    queryClient.invalidateQueries({ queryKey: queryKeys.pagamentos() })
    if (selectedClienteId) {
      queryClient.invalidateQueries({ queryKey: queryKeys.clienteDetail(selectedClienteId) })
    }
  }

  // ── Mutations ─────────────────────────────────────────────────
  const novoEmprestimoMutation = useMutation({
    mutationFn: async (values: EmprestimoFormValues) => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      const { error } = await supabase.from('emprestimos').insert({
        owner_id: user!.id,
        cliente_id: values.cliente_id,
        valor_principal: values.valor_principal,
        taxa_juros: values.taxa_juros,
        prazo_dias: values.prazo_dias,
        juros_mora_diario_reais: values.juros_mora_diario_reais,
        data_emprestimo: values.data_emprestimo,
        observacoes: values.observacoes || null,
        status: values.ja_quitado ? 'quitado' : 'ativo',
        data_quitacao: values.ja_quitado ? values.data_emprestimo : null,
        valor_quitado: values.ja_quitado ? values.valor_principal : null,
      })
      if (error) throw new Error(error.message)
    },
    onSuccess: () => {
      toast.success('Empréstimo criado!')
      setOpenNovo(false)
      invalidateAll()
    },
    onError: (err: Error) => toast.error('Erro ao criar empréstimo: ' + err.message),
  })

  const pagamentoMutation = useMutation({
    mutationFn: async ({ values, comprovante }: { values: PagamentoFormValues; comprovante: File | null }) => {
      if (!pagamentoEmp) return
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()

      // Negociado com valor: destino é sempre 'quitacao', mas isso não
      // significa que o pagamento quita tudo — só quita quando o valor
      // pago cobre o restante do acordo (senão é só mais uma parcela).
      const negociadoComValor = pagamentoEmp.status === 'negociado' && pagamentoEmp.valor_negociado != null
      const quitaTudo = negociadoComValor
        ? values.destino === 'quitacao'
          && values.valor >= calcularRestantes(pagamentoEmp, pagamentosPorEmp[pagamentoEmp.id] ?? []).total - 0.005
        : values.destino === 'quitacao'
      const tipo = quitaTudo ? 'quitacao' : 'parcial'

      const { data: pag, error: pagError } = await supabase.from('pagamentos').insert({
        owner_id: user!.id,
        emprestimo_id: pagamentoEmp.id,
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
        }).eq('id', pagamentoEmp.id)
        if (updError) throw new Error(updError.message)
      }

      // o pagamento já está salvo: se o comprovante falhar, avisa e deixa
      // anexar depois pelo Histórico
      let comprovanteFalhou = false
      if (comprovante) {
        try {
          await anexarComprovante(user!.id, pagamentoEmp.id, pag.id, comprovante)
        } catch {
          comprovanteFalhou = true
        }
      }
      return { quitaTudo, comprovanteFalhou }
    },
    onSuccess: (result, { values }) => {
      const msgs: Record<string, string> = {
        principal: 'Pagamento do principal registrado!',
        juros: 'Pagamento dos juros registrado!',
        atraso: 'Pagamento da mora registrado!',
      }
      toast.success(result?.quitaTudo ? 'Empréstimo quitado!' : (msgs[values.destino] ?? 'Pagamento registrado!'))
      if (result?.comprovanteFalhou) {
        toast.warning('O comprovante não foi enviado. Anexe de novo pelo Histórico do empréstimo.')
      }
      setPagamentoEmp(null)
      invalidateAll()
    },
    onError: (err: Error) => toast.error('Erro ao registrar pagamento: ' + err.message),
  })

  const deleteEmprestimoMutation = useMutation({
    mutationFn: async (empId: string) => {
      const supabase = createClient()
      // os registros dos comprovantes somem em cascata; os arquivos não
      const arquivos = await caminhosComprovantesDoEmprestimo(empId)
      const { error } = await supabase.from('emprestimos').delete().eq('id', empId)
      if (error) throw new Error(error.message)
      await removerArquivosComprovante(arquivos)
    },
    onSuccess: () => {
      toast.success('Empréstimo excluído!')
      invalidateAll()
    },
    onError: (err: Error) => toast.error('Erro ao excluir: ' + err.message),
  })

  const editEmprestimoMutation = useMutation({
    mutationFn: async (values: EditEmprestimoFormValues) => {
      if (!editandoEmp) return
      const supabase = createClient()
      const { error } = await supabase.from('emprestimos').update({
        valor_principal: values.valor_principal,
        taxa_juros: values.taxa_juros,
        prazo_dias: values.prazo_dias,
        juros_mora_diario_reais: values.juros_mora_diario_reais,
        data_emprestimo: values.data_emprestimo,
        observacoes: values.observacoes || null,
        status: values.ja_quitado ? 'quitado' : values.status,
        data_quitacao: values.ja_quitado
          ? values.data_emprestimo
          : values.status === 'quitado' ? (values.data_quitacao || null) : null,
        valor_quitado: values.ja_quitado
          ? values.valor_principal
          : values.status === 'quitado' ? (values.valor_quitado ?? null) : null,
        data_negociacao: !values.ja_quitado && values.status === 'negociado' && values.congelar_negociacao ? (values.data_negociacao || null) : null,
        valor_negociado: !values.ja_quitado && values.status === 'negociado' ? (values.valor_negociado ?? null) : null,
        parcelas_negociado: !values.ja_quitado && values.status === 'negociado' ? (values.parcelas_negociado ?? null) : null,
        data_primeira_parcela: !values.ja_quitado && values.status === 'negociado' ? (values.data_primeira_parcela || null) : null,
      }).eq('id', editandoEmp.id)
      if (error) throw new Error(error.message)
    },
    onSuccess: () => {
      toast.success('Empréstimo atualizado!')
      setEditandoEmp(null)
      invalidateAll()
    },
    onError: (err: Error) => toast.error('Erro ao salvar: ' + err.message),
  })

  // ── Anotações (optimistic via setQueryData) ───────────────────
  async function handleAddAnotacao(empId: string, texto: string) {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()

    const { data: nova, error } = await supabase
      .from('anotacoes_emprestimo')
      .insert({ owner_id: user!.id, emprestimo_id: empId, texto })
      .select()
      .single()

    if (error) { toast.error('Erro ao adicionar anotação: ' + error.message); return }

    if (nova && selectedClienteId) {
      queryClient.setQueryData<ClienteDetailData>(
        queryKeys.clienteDetail(selectedClienteId),
        old => {
          if (!old) return old
          return {
            ...old,
            anotacoesPorEmp: {
              ...old.anotacoesPorEmp,
              [empId]: [nova as AnotacaoEmprestimo, ...(old.anotacoesPorEmp[empId] ?? [])],
            },
          }
        }
      )
    }
  }

  async function handleDeleteAnotacao(anotId: string, empId: string) {
    const supabase = createClient()
    const { error } = await supabase.from('anotacoes_emprestimo').delete().eq('id', anotId)

    if (error) { toast.error('Erro ao excluir anotação: ' + error.message); return }

    if (selectedClienteId) {
      queryClient.setQueryData<ClienteDetailData>(
        queryKeys.clienteDetail(selectedClienteId),
        old => {
          if (!old) return old
          return {
            ...old,
            anotacoesPorEmp: {
              ...old.anotacoesPorEmp,
              [empId]: (old.anotacoesPorEmp[empId] ?? []).filter(a => a.id !== anotId),
            },
          }
        }
      )
    }
  }

  // ── Comprovantes ──────────────────────────────────────────────
  async function handleAnexarComprovantes(empId: string, files: File[], pagamentoId: string | null) {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { toast.error('Sessão expirada, entre novamente'); return }

    const novos: ComprovantePagamento[] = []
    let falhas = 0
    // um de cada vez: celular com 3G não aguenta 20 uploads em paralelo
    for (const file of files) {
      try {
        novos.push(await anexarComprovante(user.id, empId, pagamentoId, file))
      } catch {
        falhas++
      }
    }

    if (novos.length > 0) {
      toast.success(novos.length === 1 ? 'Comprovante anexado!' : `${novos.length} comprovantes anexados!`)
      if (selectedClienteId) {
        queryClient.setQueryData<ClienteDetailData>(
          queryKeys.clienteDetail(selectedClienteId),
          old => old && {
            ...old,
            comprovantesPorEmp: {
              ...old.comprovantesPorEmp,
              [empId]: [...(old.comprovantesPorEmp[empId] ?? []), ...novos],
            },
          }
        )
      }
    }
    if (falhas > 0) {
      toast.error(falhas === 1 ? 'Um comprovante não foi enviado. Tente de novo.' : `${falhas} comprovantes não foram enviados. Tente de novo.`)
    }
  }

  async function handleExcluirComprovante(c: ComprovantePagamento) {
    try {
      await excluirComprovante(c)
    } catch (err) {
      toast.error('Erro ao excluir comprovante: ' + (err as Error).message)
      return
    }
    toast.success('Comprovante excluído')
    if (selectedClienteId) {
      queryClient.setQueryData<ClienteDetailData>(
        queryKeys.clienteDetail(selectedClienteId),
        old => old && {
          ...old,
          comprovantesPorEmp: {
            ...old.comprovantesPorEmp,
            [c.emprestimo_id]: (old.comprovantesPorEmp[c.emprestimo_id] ?? []).filter(x => x.id !== c.id),
          },
        }
      )
    }
  }

  // ── CLIENT LIST VIEW ──────────────────────────────────────────
  if (!selectedClienteId) {
    return (
      <div className="p-4 md:p-8">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <HandCoins className="w-6 h-6" style={{ color: 'var(--primary)' }} />
            <h1 className="text-xl font-bold" style={{ color: 'var(--foreground)' }}>Empréstimos</h1>
          </div>
          <Button
            onClick={() => setOpenNovo(true)}
            size="sm"
            className="gap-2 font-semibold"
            style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Novo</span>
          </Button>
        </div>

        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: 'var(--muted-foreground)' }} />
          <Input
            placeholder="Buscar cliente..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9"
            style={{ background: 'var(--input)', borderColor: 'var(--border)', color: 'var(--foreground)' }}
          />
        </div>

        {loadingList ? (
          <div className="flex flex-col gap-3">
            {[1, 2, 3, 4].map(i => (
              <Skeleton key={i} className="h-20 rounded-2xl" style={{ background: 'var(--muted)' }} />
            ))}
          </div>
        ) : filteredClientes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <HandCoins className="w-12 h-12" style={{ color: 'var(--muted-foreground)' }} />
            <p style={{ color: 'var(--muted-foreground)' }}>
              {search ? 'Nenhum cliente encontrado' : 'Nenhum cliente cadastrado'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {filteredClientes.map(c => (
              <ClienteEmprestimoCard
                key={c.id}
                cliente={c}
                onClick={() => setSelectedClienteId(c.id)}
              />
            ))}
          </div>
        )}

        <NovoEmprestimoDialog
          open={openNovo}
          onOpenChange={setOpenNovo}
          clientes={clientes}
          config={config}
          onSubmit={async v => { novoEmprestimoMutation.mutate(v) }}
          saving={novoEmprestimoMutation.isPending}
        />
      </div>
    )
  }

  // ── CLIENT LOANS VIEW ─────────────────────────────────────────
  const emprestimos = detail?.emprestimos ?? []
  const pagamentosPorEmp = detail?.pagamentosPorEmp ?? {}
  const anotacoesPorEmp = detail?.anotacoesPorEmp ?? {}
  const comprovantesPorEmp = detail?.comprovantesPorEmp ?? {}

  const sorted = [...emprestimos].sort((a, b) => {
    const priority = (e: EmprestimoCalculado) => {
      const parcela = proximaParcelaNegociado(e, pagamentosPorEmp[e.id] ?? [], HOJE)
      if (e.situacao === 'atrasado' || parcela?.situacao === 'atrasada') return 0
      if ((e.situacao === 'em_dia' && e.data_vencimento === HOJE) || parcela?.situacao === 'vence_hoje') return 1
      if (e.situacao === 'em_dia') return 2
      return 3
    }
    return priority(a) - priority(b)
  })

  return (
    <div className="p-4 md:p-8">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            variant="ghost" size="icon"
            onClick={() => setSelectedClienteId(null)}
            className="shrink-0"
            style={{ color: 'var(--muted-foreground)' }}
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
          {selectedCliente && (
            <>
              <ClienteAvatar fotoPath={selectedCliente.foto_url} nome={selectedCliente.nome} size={36} />
              <div className="min-w-0">
                <h1 className="text-lg font-bold truncate" style={{ color: 'var(--foreground)' }}>
                  {selectedCliente.nome}
                </h1>
                <p className="text-xs" style={{ color: 'var(--muted-foreground)' }}>
                  {emprestimos.length} empréstimo{emprestimos.length !== 1 ? 's' : ''}
                  {emprestimos.filter(e => e.status === 'ativo').length > 0 && (
                    <> · {emprestimos.filter(e => e.status === 'ativo').length} ativo{emprestimos.filter(e => e.status === 'ativo').length !== 1 ? 's' : ''}</>
                  )}
                </p>
                <p className="text-xs font-medium" style={{ color: 'var(--color-warning)' }}>
                  Total pago {formatBRL(
                    Object.values(pagamentosPorEmp).reduce(
                      (s, pagtos) => s + pagtos.reduce((sp, p) => sp + p.valor, 0),
                      0
                    )
                  )}
                </p>
              </div>
            </>
          )}
        </div>
        <Button
          onClick={() => setOpenNovo(true)}
          size="sm"
          className="gap-2 font-semibold shrink-0"
          style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Novo empréstimo</span>
        </Button>
      </div>

      {loadingDetail ? (
        <div className="flex flex-col gap-4">
          {[1, 2].map(i => (
            <Skeleton key={i} className="h-48 rounded-2xl" style={{ background: 'var(--muted)' }} />
          ))}
        </div>
      ) : sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-3">
          <HandCoins className="w-12 h-12" style={{ color: 'var(--muted-foreground)' }} />
          <p style={{ color: 'var(--muted-foreground)' }}>Nenhum empréstimo para este cliente</p>
          <Button
            onClick={() => setOpenNovo(true)}
            variant="outline" size="sm"
            style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
          >
            Criar primeiro empréstimo
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {sorted.map(e => (
            <EmprestimoTimeline
              key={e.id}
              e={e}
              pagamentos={pagamentosPorEmp[e.id] ?? []}
              anotacoes={anotacoesPorEmp[e.id] ?? []}
              comprovantes={comprovantesPorEmp[e.id] ?? []}
              onPagamento={() => setPagamentoEmp(e)}
              onEdit={() => setEditandoEmp(e)}
              onDelete={async () => { deleteEmprestimoMutation.mutate(e.id) }}
              onAddAnotacao={texto => handleAddAnotacao(e.id, texto)}
              onDeleteAnotacao={anotId => handleDeleteAnotacao(anotId, e.id)}
              onAnexarComprovantes={(files, pagamentoId) => handleAnexarComprovantes(e.id, files, pagamentoId)}
              onExcluirComprovante={handleExcluirComprovante}
              onVerComprovante={(c, titulo) => setVendoComprovante({ path: c.arquivo_path, titulo })}
              hoje={HOJE}
            />
          ))}
        </div>
      )}

      <NovoEmprestimoDialog
        open={openNovo}
        onOpenChange={setOpenNovo}
        clientes={clientes}
        config={config}
        onSubmit={async v => { novoEmprestimoMutation.mutate(v) }}
        saving={novoEmprestimoMutation.isPending}
        defaultClienteId={selectedClienteId ?? undefined}
      />

      <PagamentoDialog
        emprestimo={pagamentoEmp}
        pagamentos={pagamentoEmp ? (pagamentosPorEmp[pagamentoEmp.id] ?? []) : []}
        onClose={() => setPagamentoEmp(null)}
        onSubmit={async (values, comprovante) => { pagamentoMutation.mutate({ values, comprovante }) }}
        saving={pagamentoMutation.isPending}
      />

      <EditarEmprestimoDialog
        emprestimo={editandoEmp}
        onClose={() => setEditandoEmp(null)}
        onSubmit={async v => { editEmprestimoMutation.mutate(v) }}
        saving={editEmprestimoMutation.isPending}
      />

      <ArquivoDialog
        bucket={BUCKET_COMPROVANTES}
        arquivo={vendoComprovante}
        onClose={() => setVendoComprovante(null)}
      />
    </div>
  )
}
