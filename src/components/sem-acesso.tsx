'use client'

import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'

export function SemAcesso({ titulo }: { titulo: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()

  async function sair() {
    await createClient().auth.signOut()
    queryClient.clear()
    router.push('/login')
    router.refresh()
  }

  return (
    <div className="flex-1 min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center">
      <LockKeyhole className="w-10 h-10" style={{ color: 'var(--muted-foreground)' }} />
      <h1 className="text-lg font-bold" style={{ color: 'var(--foreground)' }}>{titulo}</h1>
      <p className="text-sm" style={{ color: 'var(--muted-foreground)' }}>Fale com o responsável pela conta.</p>
      <Button variant="outline" onClick={sair}>Sair</Button>
    </div>
  )
}
