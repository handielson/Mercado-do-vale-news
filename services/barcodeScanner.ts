// Leitura de código de barras pela câmera do celular, direto no navegador.
// Android (Chrome) usa o leitor nativo (BarcodeDetector) quando existe; iPhone e o resto
// usam o zxing (WebAssembly), carregado só quando o leitor abre (~1 MB, do próprio site).

export interface ScannedRead {
  text: string;
  /** posição vertical na imagem, para ordenar de cima para baixo */
  y: number;
}

type Decoder = (source: ImageData) => Promise<ScannedRead[]>;

const ZXING_FORMATS = ['Code128', 'EAN13', 'EAN8', 'UPCA', 'Code39', 'DataMatrix', 'QRCode'] as const;
const NATIVE_FORMATS = ['code_128', 'ean_13', 'ean_8', 'upc_a', 'code_39', 'data_matrix', 'qr_code'];

let decoderPromise: Promise<Decoder> | null = null;

async function createNativeDecoder(): Promise<Decoder | null> {
  const Detector = (globalThis as unknown as { BarcodeDetector?: any }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const supported: string[] = typeof Detector.getSupportedFormats === 'function' ? await Detector.getSupportedFormats() : [];
    const formats = NATIVE_FORMATS.filter(format => supported.includes(format));
    if (!formats.includes('code_128')) return null;
    const detector = new Detector({ formats });
    return async (source: ImageData) => {
      const results: Array<{ rawValue?: string; boundingBox?: { y?: number } }> = await detector.detect(source);
      return results.filter(result => result.rawValue).map(result => ({ text: String(result.rawValue), y: Number(result.boundingBox?.y) || 0 }));
    };
  } catch {
    return null;
  }
}

async function createZxingDecoder(): Promise<Decoder> {
  const [zxing, wasm] = await Promise.all([
    import('zxing-wasm/reader'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  const wasmUrl = (wasm as { default: string }).default;
  // Usa o .wasm publicado junto com o site (sem depender de CDN externo).
  await zxing.prepareZXingModule({ overrides: { locateFile: () => wasmUrl }, fireImmediately: true });
  return async (source: ImageData) => {
    const results = await zxing.readBarcodes(source, {
      formats: [...ZXING_FORMATS],
      tryHarder: true,
      tryRotate: true,
      tryInvert: false,
      maxNumberOfSymbols: 8,
    });
    return results
      .filter(result => result.isValid && result.text)
      .map(result => ({ text: String(result.text), y: Number(result.position?.topLeft?.y) || 0 }));
  };
}

export function loadBarcodeDecoder(): Promise<Decoder> {
  if (!decoderPromise) {
    decoderPromise = (async () => (await createNativeDecoder()) || createZxingDecoder())().catch(error => {
      decoderPromise = null;
      throw error;
    });
  }
  return decoderPromise;
}

/** Reduz a imagem (lado maior até `maxSide`) e devolve os pixels para o leitor. */
export function imageDataFrom(source: CanvasImageSource, width: number, height: number, maxSide = 1600): ImageData | null {
  if (!width || !height) return null;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** Lê uma foto inteira (plano B quando a câmera ao vivo não abre). */
export async function decodeImageFile(file: File): Promise<ScannedRead[]> {
  const decode = await loadBarcodeDecoder();
  const bitmap = await createImageBitmap(file);
  try {
    const reads: ScannedRead[] = [];
    // Foto inteira e, se não achar nada, em resolução maior.
    for (const maxSide of [1600, 3000]) {
      const data = imageDataFrom(bitmap, bitmap.width, bitmap.height, maxSide);
      if (!data) break;
      reads.push(...await decode(data));
      if (reads.length) break;
    }
    return reads;
  } finally {
    bitmap.close?.();
  }
}

// ---------- camera-perto-v1 (11/12/2026) ----------
// Dono: "o celular está precisando ficar muito distante para ler a imagem, não conseguimos usar a câmera igual usamos no Gestão MDV?".
// No navegador a câmera abre sem foco de perto em muitos Android. Aqui: resolução maior, foco contínuo, zoom (começa em 2x quando
// o celular deixa: o código fica grande sem encostar), troca de lente traseira e leitura do meio da imagem em resolução cheia.
type TrackComZoom = MediaStreamTrack & { getCapabilities?: () => Record<string, any>; getSettings: () => Record<string, any> };
export type ZoomInfo = { min: number; max: number; atual: number };

export async function abrirCameraTraseira(deviceId?: string): Promise<MediaStream> {
  const base: MediaTrackConstraints = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } };
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...base, width: { ideal: 2560 }, height: { ideal: 1440 } } }); }
  catch { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...base, width: { ideal: 1920 }, height: { ideal: 1080 } } }); }
  const track = stream.getVideoTracks()[0] as TrackComZoom | undefined;
  try {
    const caps = track?.getCapabilities?.() || {};
    const adv: Record<string, unknown>[] = [];
    if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) adv.push({ focusMode: 'continuous' });
    if (caps.zoom && Number(caps.zoom.max) >= 2) adv.push({ zoom: Math.min(2, Number(caps.zoom.max)) });
    if (adv.length) await track!.applyConstraints({ advanced: adv as MediaTrackConstraintSet[] });
  } catch { /* celular sem esses ajustes */ }
  return stream;
}

export function zoomDe(stream: MediaStream | null): ZoomInfo | null {
  const track = stream?.getVideoTracks()[0] as TrackComZoom | undefined;
  try {
    const caps = track?.getCapabilities?.() || {};
    if (!caps.zoom || !(Number(caps.zoom.max) > Number(caps.zoom.min))) return null;
    return { min: Number(caps.zoom.min), max: Number(caps.zoom.max), atual: Number(track!.getSettings().zoom) || Number(caps.zoom.min) };
  } catch { return null; }
}

export async function aplicarZoom(stream: MediaStream | null, zoom: number): Promise<void> {
  const track = stream?.getVideoTracks()[0];
  if (!track) return;
  try { await track.applyConstraints({ advanced: [{ zoom } as MediaTrackConstraintSet] }); } catch { /* sem zoom */ }
}

/** Câmeras traseiras (para "Trocar câmera"). Sem nome (antes da permissão), devolve todas. */
export async function camerasTraseiras(): Promise<MediaDeviceInfo[]> {
  try {
    const todas = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    const traseiras = todas.filter(d => /back|tras|rear|environment|traseira/i.test(d.label));
    return traseiras.length ? traseiras : todas;
  } catch { return []; }
}

/** Meio da imagem (onde fica o quadro) em resolução cheia: lê código pequeno sem encostar o celular. */
export function recorteDoMeio(video: HTMLVideoElement, fracao = 0.55, maxSide = 1600): ImageData | null {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return null;
  const cw = Math.round(w * fracao), ch = Math.round(h * fracao);
  const scale = Math.min(1, maxSide / Math.max(cw, ch));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(cw * scale); canvas.height = Math.round(ch * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, Math.round((w - cw) / 2), Math.round((h - ch) / 2), cw, ch, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

// foto-etiqueta-v1: todos os códigos de barras da foto (foto do app de câmera, resolução cheia), sem parar no primeiro tamanho.
export async function lerTodosCodigosDaFoto(file: Blob): Promise<ScannedRead[]> {
  const decode = await loadBarcodeDecoder();
  const bitmap = await createImageBitmap(file);
  try {
    const reads: ScannedRead[] = [];
    for (const maxSide of [1600, 3000, 4200]) {
      const data = imageDataFrom(bitmap, bitmap.width, bitmap.height, maxSide);
      if (!data) continue;
      for (const r of await decode(data).catch(() => [] as ScannedRead[])) if (!reads.some(x => x.text === r.text)) reads.push({ text: r.text, y: r.y / data.height });
      if (Math.max(bitmap.width, bitmap.height) <= maxSide) break;
    }
    return reads;
  } finally {
    bitmap.close?.();
  }
}
