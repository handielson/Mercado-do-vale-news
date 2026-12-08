// imagens-complementares-v1 (08/12/2026): tipos e chamadas da API das imagens complementares dos anúncios do ML.
import { vpsClient } from '@/services/vpsClient';

export type VersaoImagem = { versao: number; url: string; largura: number | null; altura: number | null; bytes: number | null; por: string | null; em: string | null };
export type VagaImagem = {
  id: number; slug: string; nome: string; conectores: string[]; palavras: string[]; ativo: boolean; ordem: number;
  url: string | null; versao: number; largura: number | null; altura: number | null; atualizadoEm: string | null; por: string | null; historico: VersaoImagem[];
};
export type PainelImagens = { vagas: VagaImagem[]; conectores: string[]; minPx: number; recomendadoPx: number };

export const errorText = (err: unknown) => {
  const text = err instanceof Error ? err.message : String(err);
  const detail = text.split(' — ').slice(1).join(' — ');
  try { return JSON.parse(detail).error || detail || text; } catch { return detail || text; }
};

/** Lê largura e altura no navegador antes de enviar (o servidor confere de novo). */
export function medirImagem(file: File): Promise<{ largura: number; altura: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve({ largura: img.naturalWidth, altura: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { reject(new Error('Não consegui abrir a imagem.')); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

export const imagensApi = {
  painel: () => vpsClient.get<PainelImagens>('/admin/imagens-complementares'),
  criar: (body: { nome: string; conectores: string[]; palavras: string }) => vpsClient.post<{ ok: boolean; id: number }>('/admin/imagens-complementares', body),
  salvar: (id: number, body: Record<string, unknown>) => vpsClient.put<{ ok: boolean }>(`/admin/imagens-complementares/${id}`, body),
  enviarFoto: (id: number, file: File) => {
    const form = new FormData();
    form.append('file', file, file.name); // original, sem compressão: o ML gosta de imagem grande (zoom)
    return vpsClient.upload<{ ok: boolean; url: string; versao: number; largura: number; altura: number; aviso: string }>(`/admin/imagens-complementares/${id}/foto`, form);
  },
  voltarVersao: (id: number, versao: number) => vpsClient.post<{ ok: boolean }>(`/admin/imagens-complementares/${id}/versao`, { versao }),
};
