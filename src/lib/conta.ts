import { createClient } from '@/lib/supabase/client'

// id da conta dona dos dados: para o funcionário é o do dono. É também a
// pasta dos arquivos no Storage.
export async function getContaId(userId: string): Promise<string> {
  const { data, error } = await createClient().rpc('conta_id')
  // antes da migration de usuários a função não existe: a conta é o próprio usuário
  return !error && data ? (data as string) : userId
}
