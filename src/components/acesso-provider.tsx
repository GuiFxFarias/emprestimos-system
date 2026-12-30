'use client'

import { createContext, useContext } from 'react'
import { ACESSO_DONO, pode, type Acesso, type Permissao } from '@/lib/permissoes'

const AcessoContext = createContext<Acesso>(ACESSO_DONO)

export function AcessoProvider({ acesso, children }: { acesso: Acesso; children: React.ReactNode }) {
  return <AcessoContext.Provider value={acesso}>{children}</AcessoContext.Provider>
}

export function useAcesso() {
  const acesso = useContext(AcessoContext)
  return { dono: acesso.dono, pode: (permissao: Permissao) => pode(acesso, permissao) }
}
