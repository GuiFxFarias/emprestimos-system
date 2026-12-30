import 'server-only'
import { createClient } from '@supabase/supabase-js'

// Cliente com a service role: ignora todas as regras de acesso. Só pode ser
// usado em Server Action, depois de conferir que quem chamou é o dono.
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return null
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
