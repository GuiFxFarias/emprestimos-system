'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ehPdf, validarArquivoDocumento } from '@/lib/documentos-cliente'
import { formatDate } from '@/lib/format'
import type { ComprovantePagamento } from '@/lib/types'
import { FileText, ImageIcon, Loader2, Paperclip, Trash2 } from 'lucide-react'

// quantos aparecem antes do "ver todos" — cliente antigo pode ter 20+
const VISIVEIS = 3

export interface PagamentoRef {
  label: string
  data: string
}

// Só os arquivos aceitos (foto ou PDF dentro do limite); avisa dos recusados
export function filtrarArquivosValidos(files: FileList | File[]): File[] {
  const validos: File[] = []
  for (const f of Array.from(files)) {
    const erro = validarArquivoDocumento(f)
    if (erro) toast.error(`${f.name}: ${erro}`)
    else validos.push(f)
  }
  return validos
}

interface Props {
  comprovantes: ComprovantePagamento[]
  // pagamento_id → descrição do pagamento, pra rotular os comprovantes ligados
  pagamentosRef: Record<string, PagamentoRef>
  onAnexar: (files: File[]) => Promise<void>
  onExcluir: (c: ComprovantePagamento) => Promise<void>
  onVer: (c: ComprovantePagamento, titulo: string) => void
  podeAnexar?: boolean
  podeExcluir?: boolean
}

export function ComprovantesSection({ comprovantes, pagamentosRef, onAnexar, onExcluir, onVer, podeAnexar = true, podeExcluir = true }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [enviando, setEnviando] = useState(false)
  const [verTodos, setVerTodos] = useState(false)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [excluindoId, setExcluindoId] = useState<string | null>(null)

  async function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const files = filtrarArquivosValidos(e.target.files ?? [])
    e.target.value = '' // permite escolher o mesmo arquivo de novo
    if (files.length === 0) return
    setEnviando(true)
    await onAnexar(files)
    setEnviando(false)
  }

  async function excluir(c: ComprovantePagamento) {
    setExcluindoId(c.id)
    await onExcluir(c)
    setExcluindoId(null)
    setConfirmId(null)
  }

  // mais recentes primeiro: ligado a pagamento usa a data do pagamento,
  // avulso usa a data em que foi anexado
  const dataRef = (c: ComprovantePagamento) =>
    (c.pagamento_id && pagamentosRef[c.pagamento_id]?.data) || c.created_at.slice(0, 10)
  const ordenados = [...comprovantes].sort((a, b) =>
    dataRef(b).localeCompare(dataRef(a)) || b.created_at.localeCompare(a.created_at)
  )
  const lista = verTodos ? ordenados : ordenados.slice(0, VISIVEIS)

  return (
    <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="hidden"
        onChange={escolher}
      />
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-1.5">
          <Paperclip className="w-3.5 h-3.5" style={{ color: 'var(--muted-foreground)' }} />
          <span className="text-xs font-semibold" style={{ color: 'var(--muted-foreground)' }}>
            Comprovantes {comprovantes.length > 0 && `(${comprovantes.length})`}
          </span>
        </div>
        {podeAnexar && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={enviando}
            onClick={() => inputRef.current?.click()}
            className="h-7 px-2.5 text-xs gap-1"
            style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
          >
            {enviando
              ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Enviando...</>
              : <><Paperclip className="w-3.5 h-3.5" /> Anexar</>}
          </Button>
        )}
      </div>

      {comprovantes.length === 0 ? (
        <p className="text-[11px]" style={{ color: 'var(--muted-foreground)' }}>
          Nenhum comprovante. Anexe fotos ou PDFs — dá pra escolher vários de uma vez, ou anexar direto em cada pagamento no Histórico.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {lista.map(c => {
            const pag = c.pagamento_id ? pagamentosRef[c.pagamento_id] : undefined
            const titulo = pag ? pag.label : 'Comprovante avulso'
            const sub = pag
              ? `Pago em ${formatDate(pag.data)}`
              : `Anexado em ${new Date(c.created_at).toLocaleString('pt-BR', {
                  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
                })}`
            const Icone = ehPdf(c.arquivo_path) ? FileText : ImageIcon
            return (
              <div
                key={c.id}
                className="rounded-xl px-3 py-2 flex items-center gap-2"
                style={{ background: 'var(--muted)' }}
              >
                <button
                  type="button"
                  onClick={() => onVer(c, titulo)}
                  className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer hover:opacity-80"
                >
                  <Icone className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-2, #00e5cc)' }} />
                  <div className="min-w-0">
                    <p className="text-xs truncate" style={{ color: 'var(--foreground)' }}>{titulo}</p>
                    <p className="text-[10px]" style={{ color: 'var(--muted-foreground)' }}>{sub}</p>
                  </div>
                </button>
                {confirmId === c.id ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[11px] font-medium" style={{ color: '#ff5470' }}>Excluir?</span>
                    <Button
                      size="sm" disabled={excluindoId === c.id} onClick={() => excluir(c)}
                      className="h-6 px-2 text-[11px] font-semibold"
                      style={{ background: '#ff5470', color: '#fff' }}
                    >
                      {excluindoId === c.id ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Sim'}
                    </Button>
                    <Button
                      size="sm" variant="ghost" disabled={excluindoId === c.id} onClick={() => setConfirmId(null)}
                      className="h-6 px-2 text-[11px]" style={{ color: 'var(--muted-foreground)' }}
                    >
                      Não
                    </Button>
                  </div>
                ) : podeExcluir && (
                  <button
                    type="button"
                    onClick={() => setConfirmId(c.id)}
                    title="Excluir comprovante"
                    className="shrink-0 p-1 rounded hover:bg-destructive/10"
                    style={{ color: 'var(--muted-foreground)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )
          })}
          {ordenados.length > VISIVEIS && (
            <button
              type="button"
              onClick={() => setVerTodos(v => !v)}
              className="text-xs font-medium self-start cursor-pointer hover:opacity-80"
              style={{ color: 'var(--primary)' }}
            >
              {verTodos ? 'Mostrar menos' : `Ver todos (${ordenados.length})`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
