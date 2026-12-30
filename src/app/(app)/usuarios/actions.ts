'use server'

// Gestão de funcionários. Server Actions são acessíveis por POST direto, então
// cada uma confere de novo que quem chamou é o dono.

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAcesso } from '@/lib/acesso-server'
import { PERMISSOES } from '@/lib/permissoes'

export type Resultado = { erro?: string }

const nome = z.string().trim().min(2, 'Nome obrigatório')
const senha = z.string().min(8, 'A senha precisa de pelo menos 8 caracteres')
const permissoes = z.array(z.string()).transform(lista => PERMISSOES.filter(p => lista.includes(p)))

const novoSchema = z.object({ nome, email: z.email('Email inválido'), senha, permissoes })
const edicaoSchema = z.object({ userId: z.uuid(), nome, permissoes, ativo: z.boolean() })
const senhaSchema = z.object({ userId: z.uuid(), senha })

async function contexto() {
  const acesso = await getAcesso()
  if (!acesso.dono) return { erro: 'Só o dono pode gerenciar usuários' } as const
  const admin = createAdminClient()
  if (!admin) return { erro: 'Falta configurar SUPABASE_SERVICE_ROLE_KEY no servidor' } as const
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return { admin, donoId: user!.id } as const
}

export async function criarFuncionario(dados: z.input<typeof novoSchema>): Promise<Resultado> {
  const parsed = novoSchema.safeParse(dados)
  if (!parsed.success) return { erro: parsed.error.issues[0].message }
  const ctx = await contexto()
  if ('erro' in ctx) return ctx

  // sem a tabela não cria o login: ele ficaria solto, como se fosse um dono novo
  const { error: semTabela } = await ctx.admin.from('membros').select('user_id').limit(1)
  if (semTabela) return { erro: 'Rode a supabase_migration_usuarios.sql no banco antes' }

  const { email, senha, nome, permissoes } = parsed.data
  const { data, error } = await ctx.admin.auth.admin.createUser({ email, password: senha, email_confirm: true })
  if (error) {
    return { erro: error.code === 'email_exists' ? 'Já existe uma conta com esse email' : error.message }
  }

  const { error: erroMembro } = await ctx.admin
    .from('membros')
    .insert({ user_id: data.user.id, owner_id: ctx.donoId, nome, email, permissoes })
  if (erroMembro) {
    await ctx.admin.auth.admin.deleteUser(data.user.id)
    return { erro: erroMembro.message }
  }
  revalidatePath('/usuarios')
  return {}
}

export async function atualizarFuncionario(dados: z.input<typeof edicaoSchema>): Promise<Resultado> {
  const parsed = edicaoSchema.safeParse(dados)
  if (!parsed.success) return { erro: parsed.error.issues[0].message }
  const ctx = await contexto()
  if ('erro' in ctx) return ctx

  const { userId, ...campos } = parsed.data
  const { data, error } = await ctx.admin
    .from('membros')
    .update(campos)
    .eq('user_id', userId)
    .eq('owner_id', ctx.donoId) // só funcionários deste dono
    .select('user_id')
  if (error) return { erro: error.message }
  if (!data.length) return { erro: 'Funcionário não encontrado' }
  revalidatePath('/usuarios')
  return {}
}

export async function redefinirSenha(dados: z.input<typeof senhaSchema>): Promise<Resultado> {
  const parsed = senhaSchema.safeParse(dados)
  if (!parsed.success) return { erro: parsed.error.issues[0].message }
  const ctx = await contexto()
  if ('erro' in ctx) return ctx

  const { data: membro } = await ctx.admin
    .from('membros')
    .select('user_id')
    .eq('user_id', parsed.data.userId)
    .eq('owner_id', ctx.donoId)
    .maybeSingle()
  if (!membro) return { erro: 'Funcionário não encontrado' }

  const { error } = await ctx.admin.auth.admin.updateUserById(membro.user_id, { password: parsed.data.senha })
  return error ? { erro: error.message } : {}
}
