'use client'

import { useState, useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Loader2, Paperclip, X } from 'lucide-react'
import { filtrarArquivosValidos } from '@/components/comprovantes-section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { addDays, parseISO } from 'date-fns'
import { formatBRL, formatDate } from '@/lib/format'
import { hojeLocal } from '@/lib/cheques'
import { parcelaAtualNegociado, proximaParcelaNegociado } from '@/lib/negociado'
import type { EmprestimoCalculado, Pagamento } from '@/lib/types'

type Destino = 'atraso' | 'juros' | 'principal' | 'quitacao'
// acordo negociado: as duas opções gravam destino 'quitacao' — só muda o
// valor sugerido (uma parcela ou o restante inteiro do acordo)
type OpcaoNegociado = 'parcela' | 'total'

const schema = z.object({
  destino: z.enum(['atraso', 'juros', 'principal', 'quitacao']),
  valor: z.number().min(0.01, 'Valor obrigatório'),
  data_pagamento: z.string().min(1, 'Data obrigatória'),
  observacoes: z.string().optional(),
})

export type PagamentoFormValues = z.infer<typeof schema>

function somarPorDestino(pagamentos: Pagamento[], destino: Destino): number {
  return pagamentos
    .filter(p => p.destino === destino)
    .reduce((s, p) => s + p.valor, 0)
}

interface Restantes {
  principal: number
  juros: number
  atraso: number
  total: number
  pagoJuros: number
  pagoAtraso: number
  pagoPrincipal: number
  negociadoComValor: boolean
  // true quando o período atual de juros já está quitado (nada vencido agora),
  // mas ainda é possível adiantar o próximo período antes do vencimento chegar
  jurosAntecipado: boolean
}

// Empréstimo negociado com valor manual (valor_negociado × parcelas_negociado)
// é um acordo à parte: pagamentos feitos ANTES da negociação (tags
// principal/juros/atraso da fórmula antiga) não abatem o valor combinado —
// só pagamentos com destino 'quitacao' (o único disponível depois de
// negociar) contam pro total do acordo.
export function calcularRestantes(emp: EmprestimoCalculado, pagamentos: Pagamento[]): Restantes {
  const negociadoComValor = emp.status === 'negociado' && emp.valor_negociado != null

  const jurosTotal = Number((emp.valor_juros * (1 + emp.periodos_atraso)).toFixed(2))
  const pagoJuros = somarPorDestino(pagamentos, 'juros')
  const pagoAtraso = somarPorDestino(pagamentos, 'atraso')
  const pagoPrincipal = somarPorDestino(pagamentos, 'principal')

  if (negociadoComValor) {
    const totalNegociado = emp.valor_negociado! * (emp.parcelas_negociado ?? 1)
    const pagoQuitacao = somarPorDestino(pagamentos, 'quitacao')
    return {
      principal: 0,
      juros: 0,
      atraso: 0,
      total: Math.max(0, Number((totalNegociado - pagoQuitacao).toFixed(2))),
      pagoJuros,
      pagoAtraso,
      pagoPrincipal,
      negociadoComValor: true,
      jurosAntecipado: false,
    }
  }

  const principal = Math.max(0, Number((emp.valor_principal - pagoPrincipal).toFixed(2)))
  const juros = Math.max(0, Number((jurosTotal - pagoJuros).toFixed(2)))
  const atraso = Math.max(0, Number((emp.valor_mora - pagoAtraso).toFixed(2)))

  // soma dos restantes por categoria: pagar a mais numa categoria (ex.: 3000
  // de juros quando só 1800 é devido) não abate o que falta nas outras
  const total = Math.round((principal + juros + atraso) * 100) / 100

  // período atual já quitado (juros === 0): ainda dá pra adiantar o próximo
  // período antes dele vencer, então a opção "Juros" continua disponível
  const jurosAntecipado = emp.status !== 'quitado' && emp.valor_juros > 0 && juros === 0

  return {
    principal,
    juros,
    atraso,
    total,
    pagoJuros,
    pagoAtraso,
    pagoPrincipal,
    negociadoComValor: false,
    jurosAntecipado,
  }
}

interface Props {
  emprestimo: EmprestimoCalculado | null
  pagamentos: Pagamento[]
  onClose: () => void
  // comprovante opcional, anexado ao pagamento depois de registrá-lo
  onSubmit: (values: PagamentoFormValues, comprovante: File | null) => Promise<void>
  saving: boolean
  // abre já em "Juros" em vez de "Quitação total" (usado pela agenda, onde o
  // card mostra o juros do período)
  sugerirJuros?: boolean
}

export function PagamentoDialog({ emprestimo, pagamentos, onClose, onSubmit, saving, sugerirJuros }: Props) {
  const [destino, setDestino] = useState<Destino>('quitacao')
  const [opcaoNegociado, setOpcaoNegociado] = useState<OpcaoNegociado>('parcela')
  const [comprovante, setComprovante] = useState<File | null>(null)
  const comprovanteRef = useRef<HTMLInputElement>(null)

  const form = useForm<PagamentoFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      destino: 'quitacao',
      valor: emprestimo?.valor_total_devido ?? 0,
      data_pagamento: hojeLocal(),
      observacoes: '',
    },
  })

  useEffect(() => {
    if (!emprestimo) return
    const r = calcularRestantes(emprestimo, pagamentos)
    const parcela = r.negociadoComValor ? parcelaAtualNegociado(emprestimo, pagamentos) : null
    // acordo em parcelas: já abre sugerindo a parcela, não o total
    const sugereParcela = !!parcela && parcela.valor < r.total - 0.005
    const abreEmJuros = !!sugerirJuros && !r.negociadoComValor && (r.juros > 0 || r.jurosAntecipado)
    setDestino(abreEmJuros ? 'juros' : 'quitacao')
    setOpcaoNegociado(sugereParcela ? 'parcela' : 'total')
    setComprovante(null)
    form.reset({
      destino: abreEmJuros ? 'juros' : 'quitacao',
      valor: abreEmJuros ? (r.juros || emprestimo.valor_juros) : sugereParcela ? parcela!.valor : r.total,
      data_pagamento: hojeLocal(),
      observacoes: '',
    })
  }, [emprestimo?.id])

  if (!emprestimo) return null

  const r = calcularRestantes(emprestimo, pagamentos)
  const parcelaAtual = r.negociadoComValor ? parcelaAtualNegociado(emprestimo, pagamentos) : null
  const proximaParcela = r.negociadoComValor ? proximaParcelaNegociado(emprestimo, pagamentos, hojeLocal()) : null
  // só faz sentido oferecer "parcela" quando ela é menor que o restante
  const temOpcaoParcela = !!parcelaAtual && parcelaAtual.valor < r.total - 0.005
  const jurosTotal = Number((emprestimo.valor_juros * (1 + emprestimo.periodos_atraso)).toFixed(2))
  const totalNegociado = emprestimo.valor_negociado != null
    ? emprestimo.valor_negociado * (emprestimo.parcelas_negociado ?? 1)
    : 0

  const valorJurosPeriodo = emprestimo.valor_juros

  function getRestante(d: Destino): number {
    switch (d) {
      case 'atraso': return r.atraso
      case 'juros': return r.juros > 0 ? r.juros : (r.jurosAntecipado ? valorJurosPeriodo : 0)
      case 'principal': return r.principal
      case 'quitacao': return r.total
    }
  }

  const maxValor = r.negociadoComValor
    ? (opcaoNegociado === 'parcela' && temOpcaoParcela ? parcelaAtual!.valor : r.total)
    : getRestante(destino)
  const valorAtual = form.watch('valor')

  // preview do adiantamento: mesma conta da view emprestimos_calculados
  // (vencimento_efetivo) — só avança se este pagamento completar um período
  // inteiro de juros que ainda não tinha sido pago
  const periodosJaPagos = emprestimo.valor_juros > 0 ? Math.floor(r.pagoJuros / emprestimo.valor_juros) : 0
  const periodosComEstePagamento = emprestimo.valor_juros > 0
    ? Math.floor((r.pagoJuros + (destino === 'juros' ? (valorAtual || 0) : 0)) / emprestimo.valor_juros)
    : 0
  const novoVencimento = destino === 'juros' && r.jurosAntecipado && periodosComEstePagamento > periodosJaPagos
    ? addDays(parseISO(emprestimo.data_vencimento), periodosComEstePagamento * emprestimo.prazo_dias)
    : null
  // Negociado com valor: só existe a opção "quitação" (pagamento avulso contra
  // o acordo) — só considera "quitar o empréstimo" quando o valor cobre o
  // restante inteiro, senão é só mais uma parcela paga.
  const isQuitacao = r.negociadoComValor
    ? valorAtual >= r.total - 0.005
    : destino === 'quitacao'
  const temAtraso = emprestimo.dias_atraso > 0 && emprestimo.valor_mora > 0

  function handleDestinoChange(newDestino: Destino) {
    setDestino(newDestino)
    form.setValue('destino', newDestino)
    form.setValue('valor', getRestante(newDestino))
    form.clearErrors('valor')
  }

  function handleOpcaoNegociadoChange(opcao: OpcaoNegociado) {
    setOpcaoNegociado(opcao)
    form.setValue('valor', opcao === 'parcela' && parcelaAtual ? parcelaAtual.valor : r.total)
    form.clearErrors('valor')
  }

  const rowStyle = { color: 'var(--muted-foreground)' }
  const inputStyle = { background: 'var(--input)', borderColor: 'var(--border)', color: 'var(--foreground)' }

  return (
    <Dialog open={!!emprestimo} onOpenChange={v => { if (!v) onClose() }}>
      <DialogContent style={{ background: 'var(--card)', borderColor: 'var(--border)', color: 'var(--foreground)' }}>
        <DialogHeader>
          <DialogTitle style={{ color: 'var(--foreground)' }}>
            Registrar pagamento — {emprestimo.cliente_nome}
          </DialogTitle>
        </DialogHeader>

        {/* Breakdown */}
        <div className="rounded-xl p-3 border" style={{ background: 'rgba(0,229,204,0.05)', borderColor: 'rgba(0,229,204,0.2)' }}>
          <p className="text-xs font-semibold mb-2" style={rowStyle}>Resumo da dívida</p>
          <div className="flex flex-col gap-1">

            {r.negociadoComValor ? (
              <>
                <div className="flex justify-between text-sm">
                  <span style={{ color: 'var(--muted-foreground)' }}>
                    Valor negociado{emprestimo.parcelas_negociado ? ` (${emprestimo.parcelas_negociado}x de ${formatBRL(emprestimo.valor_negociado ?? 0)})` : ''}
                  </span>
                  <span style={{ color: '#8b5cf6', fontWeight: 500 }}>{formatBRL(totalNegociado)}</span>
                </div>
                {totalNegociado - r.total > 0.005 && (
                  <div className="flex justify-between text-sm">
                    <span style={{ color: 'var(--muted-foreground)' }}>Já pago</span>
                    <span style={{ color: '#00e5cc' }}>− {formatBRL(totalNegociado - r.total)}</span>
                  </div>
                )}
                {parcelaAtual && parcelaAtual.total > 1 && (
                  <div className="flex justify-between text-sm">
                    <span style={{ color: 'var(--muted-foreground)' }}>
                      Parcela em aberto ({parcelaAtual.numero}/{parcelaAtual.total})
                      {proximaParcela && ` · vence ${formatDate(proximaParcela.data)}`}
                    </span>
                    <span style={{ color: 'var(--foreground)' }}>{formatBRL(parcelaAtual.valor)}</span>
                  </div>
                )}
              </>
            ) : (
              <>
                <BreakdownRow
                  label="Principal"
                  total={emprestimo.valor_principal}
                  pago={r.pagoPrincipal}
                  restante={r.principal}
                />

                {jurosTotal > 0 && (
                  <BreakdownRow
                    label={emprestimo.periodos_atraso > 0
                      ? `Juros (${1 + emprestimo.periodos_atraso}× ${emprestimo.taxa_juros}%)`
                      : `Juros (${emprestimo.taxa_juros}%)`}
                    total={jurosTotal}
                    pago={r.pagoJuros}
                    restante={r.juros}
                  />
                )}

                {temAtraso && (
                  <BreakdownRow
                    label={`Mora (${emprestimo.dias_atraso} dia${emprestimo.dias_atraso > 1 ? 's' : ''})`}
                    total={emprestimo.valor_mora}
                    pago={r.pagoAtraso}
                    restante={r.atraso}
                    danger
                  />
                )}
              </>
            )}

            <div
              className="flex justify-between text-sm font-bold border-t mt-1 pt-1.5"
              style={{ borderColor: 'rgba(0,229,204,0.2)' }}
            >
              <span style={{ color: 'var(--foreground)' }}>
                {r.total < emprestimo.valor_total_devido ? 'Restante' : 'Total devido'}
              </span>
              <span style={{ color: '#00e5cc' }}>{formatBRL(r.total)}</span>
            </div>

          </div>
        </div>

        <form onSubmit={form.handleSubmit(v => onSubmit(v, comprovante))} className="flex flex-col gap-4">
          {r.negociadoComValor && temOpcaoParcela && (
            <div className="flex flex-col gap-1.5">
              <Label style={rowStyle}>O que o cliente está pagando</Label>
              <Select
                items={[
                  { value: 'parcela', label: `Parcela ${parcelaAtual!.numero}/${parcelaAtual!.total} — ${formatBRL(parcelaAtual!.valor)}` },
                  { value: 'total', label: `Quitação total do acordo — ${formatBRL(r.total)}` },
                ]}
                value={opcaoNegociado}
                onValueChange={v => handleOpcaoNegociadoChange(v as OpcaoNegociado)}
              >
                <SelectTrigger className="w-full" style={inputStyle}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="parcela">
                    Parcela {parcelaAtual!.numero}/{parcelaAtual!.total} — {formatBRL(parcelaAtual!.valor)}
                  </SelectItem>
                  <SelectItem value="total">Quitação total do acordo — {formatBRL(r.total)}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {!r.negociadoComValor && (
            <div className="flex flex-col gap-1.5">
              <Label style={rowStyle}>Destinação do pagamento</Label>
              <Select
                items={[
                  { value: 'quitacao', label: `Quitação total — ${formatBRL(r.total)}` },
                  ...(r.principal > 0 ? [{ value: 'principal', label: `Principal (dívida) — ${formatBRL(r.principal)}` }] : []),
                  ...(r.juros > 0
                    ? [{ value: 'juros', label: `Juros — ${formatBRL(r.juros)}` }]
                    : r.jurosAntecipado
                      ? [{ value: 'juros', label: `Juros (adiantar próximo período) — ${formatBRL(emprestimo.valor_juros)}` }]
                      : []),
                  ...(temAtraso && r.atraso > 0 ? [{ value: 'atraso', label: `Mora / Atraso (${emprestimo.dias_atraso} dia${emprestimo.dias_atraso > 1 ? 's' : ''}) — ${formatBRL(r.atraso)}` }] : []),
                ]}
                value={destino}
                onValueChange={v => handleDestinoChange(v as Destino)}
              >
                <SelectTrigger className="w-full" style={inputStyle}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="quitacao">Quitação total — {formatBRL(r.total)}</SelectItem>
                  {r.principal > 0 && (
                    <SelectItem value="principal">Principal (dívida) — {formatBRL(r.principal)}</SelectItem>
                  )}
                  {r.juros > 0 && (
                    <SelectItem value="juros">Juros — {formatBRL(r.juros)}</SelectItem>
                  )}
                  {r.juros === 0 && r.jurosAntecipado && (
                    <SelectItem value="juros">
                      Juros (adiantar próximo período) — {formatBRL(emprestimo.valor_juros)}
                    </SelectItem>
                  )}
                  {temAtraso && r.atraso > 0 && (
                    <SelectItem value="atraso">
                      Mora / Atraso ({emprestimo.dias_atraso} dia{emprestimo.dias_atraso > 1 ? 's' : ''}) — {formatBRL(r.atraso)}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
          )}

          {destino === 'juros' && r.jurosAntecipado && (
            <div
              className="rounded-lg p-2.5 text-xs border"
              style={{ background: 'rgba(0,198,255,0.08)', borderColor: 'rgba(0,198,255,0.25)', color: '#00c6ff' }}
            >
              Pagamento antecipado — não há juros vencido no momento, este valor adianta o próximo período.
              {novoVencimento && (
                <> O vencimento passa para <strong>{formatDate(novoVencimento)}</strong>.</>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label style={rowStyle}>Valor pago (R$)</Label>
              <span className="text-xs" style={rowStyle}>Sugerido: {formatBRL(maxValor)}</span>
            </div>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              style={inputStyle}
              {...form.register('valor', { valueAsNumber: true })}
            />
            {form.formState.errors.valor && (
              <p className="text-xs" style={{ color: '#ff5470' }}>
                {form.formState.errors.valor.message}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label style={rowStyle}>Data do pagamento</Label>
            <Input type="date" {...form.register('data_pagamento')} style={inputStyle} />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label style={rowStyle}>Observações</Label>
            <Textarea
              rows={2}
              placeholder="Alguma anotação sobre este pagamento..."
              {...form.register('observacoes')}
              style={inputStyle}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label style={rowStyle}>Comprovante (opcional)</Label>
            <input
              ref={comprovanteRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={ev => {
                const [file] = filtrarArquivosValidos(ev.target.files ?? [])
                ev.target.value = ''
                if (file) setComprovante(file)
              }}
            />
            {comprovante ? (
              <div className="flex items-center gap-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
                <Paperclip className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-2, #00e5cc)' }} />
                <span className="text-xs flex-1 min-w-0 truncate" style={{ color: 'var(--foreground)' }}>{comprovante.name}</span>
                <button
                  type="button"
                  onClick={() => setComprovante(null)}
                  title="Tirar comprovante"
                  className="shrink-0 p-0.5 rounded hover:bg-destructive/10"
                  style={{ color: 'var(--muted-foreground)' }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => comprovanteRef.current?.click()}
                className="gap-1.5 self-start"
                style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
              >
                <Paperclip className="w-3.5 h-3.5" /> Anexar comprovante
              </Button>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={saving}
              style={{
                background: isQuitacao ? '#00e5cc' : 'var(--primary)',
                color: isQuitacao ? '#040d1f' : 'var(--primary-foreground)',
              }}
            >
              {saving
                ? <Loader2 className="w-4 h-4 animate-spin" />
                : isQuitacao ? 'Quitar empréstimo' : 'Confirmar pagamento'
              }
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface BreakdownRowProps {
  label: string
  total: number
  pago: number
  restante: number
  danger?: boolean
}

function BreakdownRow({ label, total, pago, restante, danger }: BreakdownRowProps) {
  const baseColor = danger ? '#ff5470' : 'var(--foreground)'
  const temParcial = pago > 0

  return (
    <div className="flex justify-between text-sm">
      <span style={{ color: 'var(--muted-foreground)' }}>{label}</span>
      <div className="flex items-center gap-1.5">
        {temParcial && (
          <span className="text-xs line-through" style={{ color: 'var(--muted-foreground)' }}>
            {formatBRL(total)}
          </span>
        )}
        <span style={{ color: baseColor }}>{formatBRL(restante)}</span>
      </div>
    </div>
  )
}
