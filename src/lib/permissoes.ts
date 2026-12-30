// Permissões dos funcionários. O dono tem todas. Quem faz valer é o banco
// (supabase_migration_usuarios.sql); aqui serve pra esconder telas e botões.

export type Acao = 'ver' | 'criar' | 'editar' | 'excluir'

export const MODULOS = [
  { id: 'dashboard', label: 'Dashboard', acoes: ['ver'] },
  { id: 'clientes', label: 'Clientes', acoes: ['ver', 'criar', 'editar', 'excluir'] },
  { id: 'emprestimos', label: 'Empréstimos', acoes: ['ver', 'criar', 'editar', 'excluir'] },
  // registrar pagamento (vale nas telas de Empréstimos e Agenda)
  { id: 'pagamentos', label: 'Pagamentos', acoes: ['criar'] },
  { id: 'agenda', label: 'Agenda', acoes: ['ver', 'criar', 'excluir'] },
  { id: 'cheques', label: 'Cheques', acoes: ['ver', 'criar', 'editar', 'excluir'] },
  { id: 'configuracoes', label: 'Configurações', acoes: ['ver', 'editar'] },
] as const satisfies readonly { id: string; label: string; acoes: readonly Acao[] }[]

export type Permissao =
  (typeof MODULOS)[number] extends infer M
    ? M extends { id: infer I extends string; acoes: readonly (infer A extends string)[] } ? `${I}.${A}` : never
    : never

export const PERMISSOES = MODULOS.flatMap(m => m.acoes.map(a => `${m.id}.${a}`)) as Permissao[]

export interface Acesso {
  dono: boolean
  // false = funcionário bloqueado pelo dono
  ativo: boolean
  permissoes: string[]
}

export const ACESSO_DONO: Acesso = { dono: true, ativo: true, permissoes: [] }

export function pode(acesso: Acesso, permissao: Permissao): boolean {
  return acesso.dono || (acesso.ativo && acesso.permissoes.includes(permissao))
}

// telas do menu, na ordem em que aparecem
export const TELAS: { href: string; permissao: Permissao }[] = [
  { href: '/dashboard', permissao: 'dashboard.ver' },
  { href: '/clientes', permissao: 'clientes.ver' },
  { href: '/emprestimos', permissao: 'emprestimos.ver' },
  { href: '/agenda', permissao: 'agenda.ver' },
  { href: '/cheques', permissao: 'cheques.ver' },
  { href: '/configuracoes', permissao: 'configuracoes.ver' },
]

export function primeiraTela(acesso: Acesso): string {
  return TELAS.find(t => pode(acesso, t.permissao))?.href ?? '/sem-acesso'
}
