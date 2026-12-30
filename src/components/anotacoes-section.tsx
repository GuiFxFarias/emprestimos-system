'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Loader2, MessageSquarePlus, Trash2 } from 'lucide-react'

export interface AnotacaoItem {
  id: string
  texto: string
  created_at: string
}

interface Props {
  anotacoes: AnotacaoItem[]
  onAdd: (texto: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
  // false = só leitura
  podeEditar?: boolean
}

// Lista de anotações com data/hora + campo pra adicionar nova.
// Usado no card do empréstimo e no card do cheque.
export function AnotacoesSection({ anotacoes, onAdd, onDelete, podeEditar = true }: Props) {
  const [nova, setNova] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  async function handleAdd() {
    const texto = nova.trim()
    if (!texto) return
    setSalvando(true)
    await onAdd(texto)
    setNova('')
    setSalvando(false)
  }

  async function handleDelete(id: string) {
    setDeletingId(id)
    await onDelete(id)
    setDeletingId(null)
  }

  const ordenadas = [...anotacoes].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )

  return (
    <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
      <div className="flex items-center gap-1.5 mb-3">
        <MessageSquarePlus className="w-3.5 h-3.5" style={{ color: 'var(--muted-foreground)' }} />
        <span className="text-xs font-semibold" style={{ color: 'var(--muted-foreground)' }}>
          Anotações {anotacoes.length > 0 && `(${anotacoes.length})`}
        </span>
      </div>

      {podeEditar && (
      <div className="flex gap-2 mb-3">
        <Textarea
          rows={2}
          value={nova}
          onChange={e => setNova(e.target.value)}
          placeholder="Adicionar anotação..."
          className="text-xs resize-none"
          style={{ background: 'var(--input)', borderColor: 'var(--border)', color: 'var(--foreground)' }}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleAdd()
          }}
        />
        <Button
          size="sm"
          disabled={!nova.trim() || salvando}
          onClick={handleAdd}
          className="self-end shrink-0 h-8 px-3 text-xs font-semibold"
          style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}
        >
          {salvando ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Salvar'}
        </Button>
      </div>
      )}

      {ordenadas.length > 0 && (
        <div className="flex flex-col gap-2">
          {ordenadas.map(a => (
            <div
              key={a.id}
              className="rounded-xl px-3 py-2 flex items-start gap-2 group"
              style={{ background: 'var(--muted)' }}
            >
              <div className="flex-1 min-w-0">
                <p className="text-xs" style={{ color: 'var(--foreground)', whiteSpace: 'pre-wrap' }}>
                  {a.texto}
                </p>
                <p className="text-[10px] mt-0.5" style={{ color: 'var(--muted-foreground)' }}>
                  {new Date(a.created_at).toLocaleString('pt-BR', {
                    day: '2-digit', month: '2-digit', year: 'numeric',
                    hour: '2-digit', minute: '2-digit',
                  })}
                </p>
              </div>
              {podeEditar && (
                <button
                  type="button"
                  onClick={() => handleDelete(a.id)}
                  disabled={deletingId === a.id}
                  className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-destructive/10"
                  style={{ color: 'var(--destructive)' }}
                >
                  {deletingId === a.id
                    ? <Loader2 className="w-3 h-3 animate-spin" />
                    : <Trash2 className="w-3 h-3" />
                  }
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
