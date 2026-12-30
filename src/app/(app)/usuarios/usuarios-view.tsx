'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Ban, KeyRound, Loader2, Pencil, Plus, UserCog } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { MODULOS, type Acao } from '@/lib/permissoes'
import { atualizarFuncionario, criarFuncionario, redefinirSenha, type Resultado } from './actions'

export interface Funcionario {
  user_id: string
  nome: string
  email: string
  ativo: boolean
  permissoes: string[]
}

const ACOES: { id: Acao; label: string }[] = [
  { id: 'ver', label: 'Ver' },
  { id: 'criar', label: 'Criar' },
  { id: 'editar', label: 'Editar' },
  { id: 'excluir', label: 'Excluir' },
]

const campo = { background: 'var(--input)', borderColor: 'var(--border)', color: 'var(--foreground)' }
const dialogo = { background: 'var(--card)', borderColor: 'var(--border)', color: 'var(--foreground)' }
const primario = { background: 'var(--primary)', color: 'var(--primary-foreground)' }

export function UsuariosView({ funcionarios, aviso }: { funcionarios: Funcionario[]; aviso: string | null }) {
  // undefined = fechado, null = novo
  const [editando, setEditando] = useState<Funcionario | null | undefined>(undefined)
  const [trocandoSenha, setTrocandoSenha] = useState<Funcionario | null>(null)
  const [pendente, iniciar] = useTransition()

  function executar(acao: () => Promise<Resultado>, sucesso: string, aoConcluir?: () => void) {
    iniciar(async () => {
      const { erro } = await acao()
      if (erro) {
        toast.error(erro)
        return
      }
      toast.success(sucesso)
      aoConcluir?.()
    })
  }

  return (
    <div className="p-4 md:p-8 max-w-3xl">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <UserCog className="w-6 h-6" style={{ color: 'var(--primary)' }} />
          <h1 className="text-xl font-bold" style={{ color: 'var(--foreground)' }}>Usuários</h1>
        </div>
        <Button size="sm" className="gap-2 font-semibold" style={primario} disabled={!!aviso} onClick={() => setEditando(null)}>
          <Plus className="w-4 h-4" /> Novo funcionário
        </Button>
      </div>

      {aviso && (
        <p className="rounded-xl p-3 mb-4 text-xs border" style={{ borderColor: 'var(--destructive)', color: 'var(--destructive)' }}>
          {aviso}
        </p>
      )}

      {funcionarios.length === 0 ? (
        <p className="text-sm text-center py-12" style={{ color: 'var(--muted-foreground)' }}>
          Nenhum funcionário cadastrado
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {funcionarios.map(f => (
            <div key={f.user_id} className="rounded-2xl border p-4 flex items-center gap-3 flex-wrap" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold" style={{ color: 'var(--foreground)' }}>{f.nome}</span>
                  <Badge
                    className="text-xs"
                    style={{ background: 'var(--muted)', color: f.ativo ? 'var(--primary)' : 'var(--destructive)', border: 'none' }}
                  >
                    {f.ativo ? 'Ativo' : 'Bloqueado'}
                  </Badge>
                </div>
                <p className="text-xs truncate" style={{ color: 'var(--muted-foreground)' }}>{f.email}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button size="sm" variant="ghost" className="gap-1.5 text-xs" onClick={() => setEditando(f)}>
                  <Pencil className="w-3.5 h-3.5" /> Permissões
                </Button>
                <Button size="sm" variant="ghost" className="gap-1.5 text-xs" onClick={() => setTrocandoSenha(f)}>
                  <KeyRound className="w-3.5 h-3.5" /> Senha
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1.5 text-xs"
                  disabled={pendente}
                  style={{ color: f.ativo ? 'var(--destructive)' : 'var(--primary)' }}
                  onClick={() => executar(
                    () => atualizarFuncionario({ userId: f.user_id, nome: f.nome, permissoes: f.permissoes, ativo: !f.ativo }),
                    f.ativo ? 'Funcionário bloqueado' : 'Funcionário desbloqueado',
                  )}
                >
                  <Ban className="w-3.5 h-3.5" /> {f.ativo ? 'Bloquear' : 'Desbloquear'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editando !== undefined && (
        <FuncionarioDialog
          key={editando?.user_id ?? 'novo'}
          funcionario={editando}
          salvando={pendente}
          onClose={() => setEditando(undefined)}
          onSubmit={({ nome, email, senha, permissoes }) => executar(
            () => editando
              ? atualizarFuncionario({ userId: editando.user_id, nome, permissoes, ativo: editando.ativo })
              : criarFuncionario({ nome, email, senha, permissoes }),
            editando ? 'Permissões salvas' : 'Funcionário criado',
            () => setEditando(undefined),
          )}
        />
      )}

      {trocandoSenha && (
        <SenhaDialog
          key={trocandoSenha.user_id}
          funcionario={trocandoSenha}
          salvando={pendente}
          onClose={() => setTrocandoSenha(null)}
          onSubmit={senha => executar(
            () => redefinirSenha({ userId: trocandoSenha.user_id, senha }),
            'Senha alterada',
            () => setTrocandoSenha(null),
          )}
        />
      )}
    </div>
  )
}

function FuncionarioDialog({
  funcionario,
  salvando,
  onClose,
  onSubmit,
}: {
  funcionario: Funcionario | null
  salvando: boolean
  onClose: () => void
  onSubmit: (dados: { nome: string; email: string; senha: string; permissoes: string[] }) => void
}) {
  const [nome, setNome] = useState(funcionario?.nome ?? '')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [permissoes, setPermissoes] = useState<string[]>(funcionario?.permissoes ?? [])

  // criar/editar/excluir exigem ver; tirar o ver tira o resto da tela
  function alternar(modulo: string, acao: Acao, temVer: boolean) {
    const chave = `${modulo}.${acao}`
    setPermissoes(atual => {
      if (atual.includes(chave)) {
        return atual.filter(p => acao === 'ver' ? !p.startsWith(`${modulo}.`) : p !== chave)
      }
      const novas = [...atual, chave]
      if (temVer && !novas.includes(`${modulo}.ver`)) novas.push(`${modulo}.ver`)
      return novas
    })
  }

  // registrar pagamento precisa de uma tela onde o botão apareça
  const semOndePagar = permissoes.includes('pagamentos.criar')
    && !permissoes.includes('emprestimos.ver') && !permissoes.includes('agenda.ver')

  return (
    <Dialog open onOpenChange={v => { if (!v) onClose() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto" style={dialogo}>
        <DialogHeader>
          <DialogTitle style={{ color: 'var(--foreground)' }}>
            {funcionario ? `Permissões — ${funcionario.email}` : 'Novo funcionário'}
          </DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={e => { e.preventDefault(); onSubmit({ nome, email, senha, permissoes }) }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="f-nome">Nome</Label>
            <Input id="f-nome" value={nome} onChange={e => setNome(e.target.value)} required style={campo} />
          </div>
          {!funcionario && (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="f-email">Email de acesso</Label>
                <Input id="f-email" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="off" style={campo} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="f-senha">Senha inicial (mínimo 8 caracteres)</Label>
                <Input id="f-senha" type="password" value={senha} onChange={e => setSenha(e.target.value)} required minLength={8} autoComplete="new-password" style={campo} />
              </div>
            </>
          )}

          <table className="w-full text-xs">
            <thead>
              <tr style={{ color: 'var(--muted-foreground)' }}>
                <th className="text-left font-medium py-1">Tela</th>
                {ACOES.map(a => <th key={a.id} className="font-medium py-1">{a.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {MODULOS.map(m => (
                <tr key={m.id} className="border-t" style={{ borderColor: 'var(--border)' }}>
                  <td className="py-2">{m.label}</td>
                  {ACOES.map(a => {
                    const acoes: readonly Acao[] = m.acoes
                    return (
                      <td key={a.id} className="text-center">
                        {acoes.includes(a.id) && (
                          <input
                            type="checkbox"
                            className="w-4 h-4 cursor-pointer accent-primary"
                            aria-label={`${a.label} ${m.label}`}
                            checked={permissoes.includes(`${m.id}.${a.id}`)}
                            onChange={() => alternar(m.id, a.id, acoes.includes('ver'))}
                          />
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px]" style={{ color: semOndePagar ? 'var(--destructive)' : 'var(--muted-foreground)' }}>
            {semOndePagar
              ? 'Para registrar pagamentos, marque também Ver em Empréstimos ou Agenda.'
              : '"Criar" em Pagamentos permite registrar pagamentos, inclusive quitar um empréstimo.'}
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={salvando} style={primario}>
              {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : funcionario ? 'Salvar' : 'Criar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function SenhaDialog({
  funcionario,
  salvando,
  onClose,
  onSubmit,
}: {
  funcionario: Funcionario
  salvando: boolean
  onClose: () => void
  onSubmit: (senha: string) => void
}) {
  const [senha, setSenha] = useState('')
  return (
    <Dialog open onOpenChange={v => { if (!v) onClose() }}>
      <DialogContent style={dialogo}>
        <DialogHeader>
          <DialogTitle style={{ color: 'var(--foreground)' }}>Nova senha — {funcionario.nome}</DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); onSubmit(senha) }}>
          <Input type="password" value={senha} onChange={e => setSenha(e.target.value)} required minLength={8} autoComplete="new-password" placeholder="Mínimo 8 caracteres" style={campo} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={salvando} style={primario}>
              {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Alterar senha'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
