import { createClient } from '@/lib/supabase/client'
import { comprimirFoto } from '@/lib/fotos-cheque'
import { extensaoArquivo } from '@/lib/documentos-cliente'
import type { ComprovantePagamento } from '@/lib/types'

export const BUCKET_COMPROVANTES = 'comprovantes-pagamento'

// Foto é reduzida/convertida pra JPEG; PDF sobe como está. Nome com
// timestamp + sufixo aleatório: vários arquivos enviados no mesmo
// milissegundo (seleção múltipla) não colidem.
async function enviarArquivo(ownerId: string, emprestimoId: string, file: File): Promise<string> {
  const blob = file.type === 'application/pdf' ? file : await comprimirFoto(file)
  const sufixo = Math.random().toString(36).slice(2, 8)
  const path = `${ownerId}/${emprestimoId}/${Date.now()}-${sufixo}.${extensaoArquivo(blob)}`
  const { error } = await createClient()
    .storage.from(BUCKET_COMPROVANTES)
    .upload(path, blob, { contentType: blob.type || 'application/octet-stream' })
  if (error) throw new Error(error.message)
  return path
}

// Melhor esforço: se falhar, só sobra arquivo órfão no bucket
export async function removerArquivosComprovante(paths: string[]): Promise<void> {
  if (paths.length === 0) return
  await createClient().storage.from(BUCKET_COMPROVANTES).remove(paths)
}

// Sobe o arquivo e grava o registro. Se o registro falhar, apaga o arquivo.
export async function anexarComprovante(
  ownerId: string,
  emprestimoId: string,
  pagamentoId: string | null,
  file: File,
): Promise<ComprovantePagamento> {
  const path = await enviarArquivo(ownerId, emprestimoId, file)
  const { data, error } = await createClient()
    .from('comprovantes_pagamento')
    .insert({ owner_id: ownerId, emprestimo_id: emprestimoId, pagamento_id: pagamentoId, arquivo_path: path })
    .select()
    .single()
  if (error || !data) {
    await removerArquivosComprovante([path])
    throw new Error(error?.message ?? 'Erro ao salvar comprovante')
  }
  return data as ComprovantePagamento
}

export async function excluirComprovante(c: Pick<ComprovantePagamento, 'id' | 'arquivo_path'>): Promise<void> {
  const { error } = await createClient().from('comprovantes_pagamento').delete().eq('id', c.id)
  if (error) throw new Error(error.message)
  await removerArquivosComprovante([c.arquivo_path])
}

// Antes de excluir um empréstimo: os registros somem em cascata, mas os
// arquivos no Storage não — busca os caminhos pra apagar depois.
export async function caminhosComprovantesDoEmprestimo(emprestimoId: string): Promise<string[]> {
  const { data } = await createClient()
    .from('comprovantes_pagamento')
    .select('arquivo_path')
    .eq('emprestimo_id', emprestimoId)
  return (data ?? []).map(r => r.arquivo_path as string)
}
