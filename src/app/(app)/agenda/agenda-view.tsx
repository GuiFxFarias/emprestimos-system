'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { addMonths, format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { toast } from 'sonner'
import { useAcesso } from '@/components/acesso-provider'
import { AlertCircle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, DollarSign, HandCoins, Loader2, StickyNote, Trash2, Wallet } from 'lucide-react'
import { MetricCard } from '@/components/metric-card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PagamentoDialog, type PagamentoFormValues } from '@/components/pagamento-dialog'
import { registrarPagamento, avisarPagamento } from '@/lib/registrar-pagamento'
import {
  queryKeys,
  fetchEmprestimosCalculados,
  fetchPagamentosAgenda,
  fetchObservacoesPagamento,
} from '@/lib/queries'
import { createClient } from '@/lib/supabase/client'
import { diasDoCalendario, eventosDoMes, totaisDaAgenda, type EventoAgenda, type SituacaoEvento } from '@/lib/agenda'
import { hojeLocal } from '@/lib/cheques'
import { formatBRL, formatDate } from '@/lib/format'
import { linkEmprestimo } from '@/lib/vencimento'
import type { EmprestimoCalculado, Pagamento } from '@/lib/types'

const SITUACAO: Record<SituacaoEvento, { label: string; color: string }> = {
  pendente: { label: 'A pagar', color: 'var(--destructive)' },
  pago:     { label: 'Pago',     color: '#00e5cc' },
  nao_pago: { label: 'Não pago', color: 'var(--muted-foreground)' },
  previsto: { label: 'Previsto', color: 'var(--primary)' },
}

const fundo = (color: string) => `color-mix(in srgb, ${color} 15%, transparent)`

export function AgendaView({ initialEmprestimos }: { initialEmprestimos: EmprestimoCalculado[] }) {
  const queryClient = useQueryClient()
  const { pode } = useAcesso()
  const hoje = hojeLocal()
  const [mes, setMes] = useState(hoje.slice(0, 7))
  const [dia, setDia] = useState<string | null>(null)

  const { data: emprestimos = [] } = useQuery({
    queryKey: queryKeys.emprestimosCalculados(),
    queryFn: fetchEmprestimosCalculados,
    initialData: initialEmprestimos,
  })
  const { data: pagamentos = [], isLoading: carregandoPagamentos } = useQuery({
    queryKey: queryKeys.pagamentosAgenda(),
    queryFn: fetchPagamentosAgenda,
  })
  const { data: observacoes = [], error: erroObservacoes } = useQuery({
    queryKey: queryKeys.observacoesPagamento(),
    queryFn: fetchObservacoesPagamento,
    retry: false,
  })

  const eventos = useMemo(
    () => eventosDoMes(emprestimos, pagamentos, observacoes, mes, hoje),
    [emprestimos, pagamentos, observacoes, mes, hoje]
  )
  const totais = useMemo(
    () => totaisDaAgenda(emprestimos, pagamentos, eventos, mes),
    [emprestimos, pagamentos, eventos, mes]
  )
  const nomeMes = format(parseISO(`${mes}-01`), 'MMMM', { locale: ptBR })
  const emprestimosTexto = (n: number) => `${n} empréstimo${n !== 1 ? 's' : ''}`
  const porDia = useMemo(() => {
    const map: Record<string, EventoAgenda[]> = {}
    for (const ev of eventos) (map[ev.data] ??= []).push(ev)
    return map
  }, [eventos])
  // na visão do mês a lista traz só quem falta pagar; quem já pagou aparece
  // ao clicar no dia (o calendário mostra todos)
  const aPagar = eventos.filter(e => e.situacao !== 'pago')
  const visiveis = dia ? porDia[dia] ?? [] : aPagar

  const adicionar = useMutation({
    mutationFn: async (nova: { emprestimo_id: string; data: string; texto: string }) => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      const { error } = await supabase.from('observacoes_pagamento').insert({ owner_id: user!.id, ...nova })
      if (error) throw new Error(error.message)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.observacoesPagamento() }),
    onError: (err: Error) => toast.error('Erro ao salvar observação: ' + err.message),
  })

  const excluir = useMutation({
    mutationFn: async (id: string) => {
      const supabase = createClient()
      const { error } = await supabase.from('observacoes_pagamento').delete().eq('id', id)
      if (error) throw new Error(error.message)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.observacoesPagamento() }),
    onError: (err: Error) => toast.error('Erro ao excluir observação: ' + err.message),
  })

  const [pagando, setPagando] = useState<{ emprestimo: EmprestimoCalculado; pagamentos: Pagamento[] } | null>(null)
  const [abrindo, setAbrindo] = useState<string | null>(null)

  // busca na hora do clique: o resumo da dívida não pode sair de um cache velho
  async function abrirPagamento(ev: EventoAgenda) {
    setAbrindo(ev.chave)
    const supabase = createClient()
    const [emp, pags] = await Promise.all([
      supabase.from('emprestimos_calculados').select('*').eq('id', ev.emprestimoId).single(),
      supabase.from('pagamentos').select('*').eq('emprestimo_id', ev.emprestimoId).order('data_pagamento'),
    ])
    setAbrindo(null)
    const error = emp.error ?? pags.error
    if (error) return toast.error('Erro ao abrir o pagamento: ' + error.message)
    if (emp.data.status === 'quitado') {
      queryClient.invalidateQueries({ queryKey: queryKeys.emprestimosCalculados() })
      return toast.info('Esse empréstimo já está quitado')
    }
    setPagando({ emprestimo: emp.data as EmprestimoCalculado, pagamentos: pags.data as Pagamento[] })
  }

  const pagar = useMutation({
    mutationFn: async ({ values, comprovante }: { values: PagamentoFormValues; comprovante: File | null }) => {
      if (!pagando) return
      return registrarPagamento(pagando.emprestimo, pagando.pagamentos, values, comprovante)
    },
    onSuccess: (result, { values }) => {
      avisarPagamento(result, values.destino)
      setPagando(null)
      queryClient.invalidateQueries({ queryKey: queryKeys.emprestimosCalculados() })
      queryClient.invalidateQueries({ queryKey: queryKeys.clientes() })
      queryClient.invalidateQueries({ queryKey: queryKeys.pagamentos() })
    },
    onError: (err: Error) => toast.error('Erro ao registrar pagamento: ' + err.message),
  })

  function mudarMes(delta: number) {
    setMes(format(addMonths(parseISO(`${mes}-01`), delta), 'yyyy-MM'))
    setDia(null)
  }

  return (
    <div className="p-4 md:p-8">
      <div className="flex items-center gap-3 mb-4">
        <CalendarDays className="w-6 h-6" style={{ color: 'var(--primary)' }} />
        <h1 className="text-xl font-bold" style={{ color: 'var(--foreground)' }}>Agenda</h1>
      </div>

      {erroObservacoes && (
        <p className="rounded-xl p-3 mb-4 text-xs" style={{ background: fundo('var(--destructive)'), color: 'var(--destructive)' }}>
          Não foi possível carregar as observações. Confira se a migration
          supabase_migration_observacoes_pagamento.sql já rodou no banco.
        </p>
      )}

      {/* os mesmos valores do painel principal, que nem todo funcionário vê */}
      {pode('dashboard.ver') && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          {[
            {
              label: `Juros a receber em ${nomeMes}`,
              valor: totais.jurosAReceber,
              sub: 'vence no mês e falta pagar',
              icon: <DollarSign className="w-5 h-5" />,
              color: '#00e5cc',
            },
            {
              label: `Juros recebidos em ${nomeMes}`,
              valor: totais.jurosRecebidos,
              sub: `de ${formatBRL(totais.recebidoTotal)} recebidos no mês`,
              icon: <CheckCircle2 className="w-5 h-5" />,
              color: '#00e5cc',
            },
            {
              label: 'Capital na mesa',
              valor: totais.capitalNaMesa,
              sub: `hoje · ${emprestimosTexto(totais.qtdAbertos)}`,
              icon: <Wallet className="w-5 h-5" />,
              color: 'var(--primary)',
            },
            {
              label: 'Em atraso',
              valor: totais.jurosEmAtraso,
              sub: `hoje · ${emprestimosTexto(totais.qtdAtrasados)}`,
              icon: <AlertCircle className="w-5 h-5" />,
              color: 'var(--destructive)',
            },
          ].map(({ valor, ...m }) => (
            <MetricCard key={m.label} {...m} value={carregandoPagamentos ? '…' : formatBRL(valor)} />
          ))}
        </div>
      )}

      {/* no desktop: anotações à esquerda, calendário à direita; no celular o calendário fica em cima */}
      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)] lg:items-start">
      <div className="min-w-0 rounded-2xl border p-3 lg:order-2 lg:sticky lg:top-4" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
        <div className="flex items-center justify-between mb-2">
          <Button variant="ghost" size="icon" onClick={() => mudarMes(-1)} aria-label="Mês anterior">
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <span className="text-sm lg:text-lg font-semibold capitalize" style={{ color: 'var(--foreground)' }}>
            {format(parseISO(`${mes}-01`), "MMMM 'de' yyyy", { locale: ptBR })}
          </span>
          <Button variant="ghost" size="icon" onClick={() => mudarMes(1)} aria-label="Próximo mês">
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => (
            <span key={d} className="text-[10px] lg:text-xs" style={{ color: 'var(--muted-foreground)' }}>{d}</span>
          ))}
          {diasDoCalendario(mes).map((data, i) => {
            if (!data) return <span key={i} />
            const doDia = porDia[data] ?? []
            const notas = doDia.reduce((s, e) => s + e.observacoes.length, 0)
            const situacao = (['pendente', 'nao_pago', 'previsto', 'pago'] as const)
              .find(s => doDia.some(e => e.situacao === s))
            const color = situacao ? SITUACAO[situacao].color : null
            return (
              <button
                key={data}
                type="button"
                onClick={() => setDia(dia === data ? null : data)}
                className="h-14 lg:h-[clamp(5rem,12dvh,8rem)] min-w-0 overflow-hidden rounded-lg border flex flex-col items-center justify-start p-1 gap-0.5 cursor-pointer hover:border-primary/40"
                style={{
                  background: color ? fundo(color) : 'transparent',
                  borderColor: dia === data ? 'var(--primary)' : 'var(--border)',
                  borderWidth: dia === data || data === hoje ? 2 : 1,
                }}
              >
                <span className="flex flex-col lg:flex-row items-center lg:justify-between gap-0.5 w-full">
                  <span
                    className="text-xs lg:text-sm"
                    style={{ color: data === hoje ? 'var(--primary)' : 'var(--foreground)', fontWeight: data === hoje ? 700 : 400 }}
                  >
                    {Number(data.slice(8))}
                  </span>
                  <span className="flex flex-col lg:flex-row items-center gap-0.5 lg:gap-1.5">
                    {notas > 0 && (
                      <span className="flex items-center gap-0.5 text-[10px] lg:text-xs leading-none" style={{ color: 'var(--muted-foreground)' }}>
                        <StickyNote className="w-2.5 h-2.5 lg:w-3 lg:h-3" />{notas}
                      </span>
                    )}
                    {color && (
                      <span className="text-[11px] lg:text-sm font-bold leading-none" style={{ color }}>{doDia.length}</span>
                    )}
                  </span>
                </span>
                {/* só há largura para nomes em telas grandes */}
                <span className="hidden xl:flex flex-col gap-0.5 w-full min-w-0 text-left">
                  {doDia.slice(0, 2).map(ev => (
                    <span key={ev.chave} className="truncate text-[11px] leading-tight" style={{ color: SITUACAO[ev.situacao].color }}>
                      {ev.clienteNome}
                    </span>
                  ))}
                  {doDia.length > 2 && (
                    <span className="text-[10px] leading-tight" style={{ color: 'var(--muted-foreground)' }}>
                      +{doDia.length - 2}
                    </span>
                  )}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="min-w-0 lg:order-1">
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-xs" style={{ color: 'var(--muted-foreground)' }}>
          {dia ? formatDate(dia) : 'Falta pagar'} · {aPagar.length} a pagar, {eventos.length - aPagar.length} pago(s) no mês
        </p>
        {dia && (
          <Button variant="ghost" size="sm" className="text-xs h-7" onClick={() => setDia(null)}>
            Ver mês todo
          </Button>
        )}
      </div>

      {dia && pode('agenda.criar') && (
        <NovaObservacao
          key={dia}
          emprestimos={emprestimos.filter(e => e.status !== 'quitado')}
          saving={adicionar.isPending}
          onSave={(emprestimo_id, texto) => adicionar.mutateAsync({ emprestimo_id, data: dia, texto })}
        />
      )}

      {carregandoPagamentos ? (
        <Loader2 className="w-5 h-5 animate-spin mx-auto" style={{ color: 'var(--muted-foreground)' }} />
      ) : visiveis.length === 0 ? (
        <p className="text-sm text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
          {dia ? 'Nada nesse dia' : eventos.length ? 'Todos já pagaram nesse mês' : 'Nenhum pagamento nesse mês'}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {visiveis.map(ev => (
            <EventoCard
              key={ev.chave}
              ev={ev}
              onAdd={texto => adicionar.mutateAsync({ emprestimo_id: ev.emprestimoId, data: ev.data, texto })}
              onDelete={id => excluir.mutate(id)}
              saving={adicionar.isPending}
              onPagar={() => abrirPagamento(ev)}
              abrindo={abrindo === ev.chave}
            />
          ))}
        </div>
      )}
      </div>
      </div>

      <PagamentoDialog
        emprestimo={pagando?.emprestimo ?? null}
        pagamentos={pagando?.pagamentos ?? []}
        sugerirJuros={!pagando?.emprestimo.retroativo}
        onClose={() => setPagando(null)}
        onSubmit={async (values, comprovante) => { pagar.mutate({ values, comprovante }) }}
        saving={pagar.isPending}
      />
    </div>
  )
}

const campo = { background: 'var(--input)', borderColor: 'var(--border)', color: 'var(--foreground)' }

function CampoObservacao({
  onSave,
  saving,
  disabled,
}: {
  onSave: (texto: string) => Promise<void>
  saving: boolean
  disabled?: boolean
}) {
  const [texto, setTexto] = useState('')

  async function salvar() {
    try {
      await onSave(texto.trim())
      setTexto('')
    } catch {
      // o erro já aparece no toast; mantém o texto digitado
    }
  }

  return (
    <div className="flex gap-2">
      <Textarea
        rows={2}
        value={texto}
        onChange={e => setTexto(e.target.value)}
        placeholder="Observação sobre esse pagamento..."
        className="text-xs resize-none"
        style={campo}
      />
      <Button
        size="sm"
        disabled={!texto.trim() || saving || disabled}
        onClick={salvar}
        className="self-end shrink-0 h-8 px-3 text-xs font-semibold"
        style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}
      >
        Salvar
      </Button>
    </div>
  )
}

function NovaObservacao({
  emprestimos,
  onSave,
  saving,
}: {
  emprestimos: EmprestimoCalculado[]
  onSave: (emprestimoId: string, texto: string) => Promise<void>
  saving: boolean
}) {
  const [empId, setEmpId] = useState<string | null>(null)
  const itens = [...emprestimos]
    .sort((a, b) => a.cliente_nome.localeCompare(b.cliente_nome))
    .map(e => ({ value: e.id, label: `${e.cliente_nome} — ${formatBRL(e.valor_principal)}` }))

  return (
    <div className="rounded-2xl border p-3 mb-3 flex flex-col gap-2" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
      <p className="text-xs font-semibold" style={{ color: 'var(--muted-foreground)' }}>Anotar neste dia</p>
      <Select items={itens} value={empId} onValueChange={v => setEmpId(v as string)}>
        <SelectTrigger className="w-full" style={campo}>
          <SelectValue placeholder="Escolha o cliente / empréstimo" />
        </SelectTrigger>
        <SelectContent>
          {itens.map(i => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
        </SelectContent>
      </Select>
      <CampoObservacao saving={saving} disabled={!empId} onSave={texto => onSave(empId!, texto)} />
    </div>
  )
}

function EventoCard({
  ev,
  onAdd,
  onDelete,
  saving,
  onPagar,
  abrindo,
}: {
  ev: EventoAgenda
  onAdd: (texto: string) => Promise<void>
  onDelete: (id: string) => void
  saving: boolean
  onPagar: () => void
  abrindo: boolean
}) {
  const [anotando, setAnotando] = useState(false)
  const { pode } = useAcesso()
  const info = SITUACAO[ev.situacao]

  return (
    <div className="rounded-2xl border p-3" style={{ background: 'var(--card)', borderColor: 'var(--border)', borderLeft: `3px solid ${info.color}` }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            href={linkEmprestimo({ id: ev.emprestimoId, cliente_id: ev.clienteId })}
            className="text-sm font-semibold hover:underline"
            style={{ color: info.color }}
          >
            {ev.clienteNome}
          </Link>
          <p className="text-xs" style={{ color: 'var(--muted-foreground)' }}>
            {formatDate(ev.data)} · {ev.descricao}
          </p>
        </div>
        <div className="text-right shrink-0">
          {ev.valor != null && (
            <p className="text-sm font-bold" style={{ color: 'var(--foreground)' }}>{formatBRL(ev.valor)}</p>
          )}
          <Badge className="text-xs" style={{ background: fundo(info.color), color: info.color, border: 'none' }}>
            {info.label}
          </Badge>
        </div>
      </div>

      {ev.observacoes.map(o => (
        <div key={o.id} className="rounded-xl px-3 py-2 mt-2 flex items-start gap-2" style={{ background: 'var(--muted)' }}>
          <p className="text-xs flex-1 min-w-0" style={{ color: 'var(--foreground)', whiteSpace: 'pre-wrap' }}>{o.texto}</p>
          {pode('agenda.excluir') && (
            <button
              type="button"
              onClick={() => onDelete(o.id)}
              aria-label="Excluir observação"
              className="shrink-0 p-0.5 rounded hover:bg-destructive/10 cursor-pointer"
              style={{ color: 'var(--muted-foreground)' }}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      ))}

      {anotando && (
        <div className="mt-2">
          <CampoObservacao
            saving={saving}
            onSave={async texto => { await onAdd(texto); setAnotando(false) }}
          />
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2">
        {anotando || !pode('agenda.criar') ? <span /> : (
          <button
            type="button"
            onClick={() => setAnotando(true)}
            className="flex items-center gap-1 text-[11px] cursor-pointer hover:text-primary"
            style={{ color: 'var(--muted-foreground)' }}
          >
            <StickyNote className="w-3 h-3" /> Anotar
          </button>
        )}
        {ev.situacao !== 'pago' && pode('pagamentos.criar') && (
          <Button
            size="sm"
            disabled={abrindo}
            onClick={onPagar}
            className="h-7 px-3 text-xs font-semibold gap-1"
            style={{ background: '#00e5cc', color: '#040d1f' }}
          >
            {abrindo ? <Loader2 className="w-3 h-3 animate-spin" /> : <HandCoins className="w-3 h-3" />}
            Pagar
          </Button>
        )}
      </div>
    </div>
  )
}
