// etiqueta-texto-v1 (11/12/2026): lê o TEXTO da etiqueta no próprio celular (tesseract.js, sem IA e sem gastar token), para as caixas
// que vêm com o IMEI escrito e sem código de barras. O leitor (~7 MB) é do próprio site (/ocr, copiado no build por
// scripts/copy-ocr-assets.cjs) e só baixa na primeira vez que alguém toca em "Ler texto"; depois fica no cache do navegador.
type Worker = { recognize: (image: HTMLCanvasElement | Blob) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> };

let workerPromise: Promise<Worker> | null = null;

export function loadTextReader(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return (await createWorker('eng', 1, {
        workerPath: '/ocr/worker.min.js',
        corePath: '/ocr/',
        langPath: '/ocr/lang',
        gzip: true,
        logger: () => {},
      })) as unknown as Worker;
    })().catch(error => { workerPromise = null; throw error; });
  }
  return workerPromise;
}

/** Copia o quadro do vídeo (ou a imagem) em tons de cinza, com mais contraste, no tamanho certo para a leitura de texto. */
export function quadroParaTexto(source: CanvasImageSource, width: number, height: number, maxSide = 2200): HTMLCanvasElement | null {
  if (!width || !height) return null;
  const scale = Math.min(2, maxSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.filter = 'grayscale(1) contrast(1.4)';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Lê o texto de um quadro/foto. */
export async function lerTexto(image: HTMLCanvasElement | Blob): Promise<string> {
  const worker = await loadTextReader();
  const { data } = await worker.recognize(image);
  return String(data?.text || '');
}

/** Foto (arquivo) → quadro pronto para ler texto. */
export async function quadroDeArquivo(file: Blob, maxSide = 2200): Promise<HTMLCanvasElement | null> {
  const bitmap = await createImageBitmap(file);
  try { return quadroParaTexto(bitmap, bitmap.width, bitmap.height, maxSide); } finally { bitmap.close?.(); }
}
