// ficha-ptbr-v1 (07/12/2026, pedido do dono): todo rótulo de campo da ficha passa por este mapa pt-BR.
// Chave sem tradução no mapa não aparece crua ("DIMENSIONS.WIDTH CM"): vira um rótulo legível em pt-BR
// e entra no log (console + window.__mdvRotulosFichaSemTraducao) para completar o mapa.
// Usado por: página do produto (PublicProductPage), card do catálogo (ProductDetailsModal) e comparação (CompareModal).

/** Campos nativos da página do produto (ordem = ordem de exibição dos campos nativos). */
export const PDP_NATIVE_SPEC_LABELS = {
  color: 'Cor', storage: 'Armazenamento', ram: 'Memória RAM',
  memoria_ram_virtual: 'Memória RAM Virtual',
  version: 'Versão', versao: 'Versão',
  battery_health: 'Saúde da Bateria', battery_mah: 'Bateria (mAh)',
  display: 'Display (pol)',
  peso_g: 'Peso (g)',
  piece_measurements: 'Medidas do produto',
  'dimensions.width_cm': 'Largura (cm)',
  'dimensions.height_cm': 'Altura (cm)',
  'dimensions.depth_cm': 'Profundidade (cm)',
  'dimensions.weight_kg': 'Peso (kg)',
  celular_slot_para_cartao: 'Slot para cartão',
  celular_biometria: 'Biometria',
  celular_tipo_de_protecao_de_tela: 'Proteção de tela',
  celular_fps_display: 'Display FPS',
  resolucao_tela: 'Resolução da tela',
  taxa_atualizacao_hz: 'Taxa de atualização',
  brilho_nits: 'Brilho',
  pontuacao_dxomak: 'Pontuação Dxomak',
  cam_principal_mpx: 'Câm. Principal (Mpx)',
  cam_selfie_mpx: 'Câm. Selfie (Mpx)',
  camera_principal_mpx: 'Câm. Principal (Mpx)',
  camera_selfie_mpx: 'Câm. Selfie (Mpx)',
  camera_ultrawide_mpx: 'Câm. Ultrawide (Mpx)',
  camera_macro_mpx: 'Câm. Macro (Mpx)',
  camera_depth_mpx: 'Câm. Profundidade (Mpx)',
  camera_teleobjetiva_mpx: 'Câm. Teleobjetiva (Mpx)',
  camera_periscopio_mpx: 'Câm. Periscópio (Mpx)',
  camera_traseira_mpx: 'Câm. Traseira (Mpx)',
  camera_frontal_mpx: 'Câm. Frontal (Mpx)',
  rede_operadora: 'Rede Operadora',
  tipo_de_tela: 'Formato de tela',
  tipo_de_display: 'Display de',
  entrada_fone_de_ouvido: 'Entrada de fone',
  antutu: 'Antutu',
  chipset: 'Chipset',
  processador: 'Processador',
  carregamento: 'Carregamento',
  carregamento_w: 'Carregamento (W)',
  gpu: 'GPU',
  cpu: 'CPU',
  litografia_nm: 'Litografia',
  nucleos_cpu: 'Núcleos da CPU',
  nfc: 'NFC',
  irda: 'IrDA',
  gps: 'GPS',
  bluetooth: 'Bluetooth',
  wifi: 'Wi-Fi',
  usb: 'USB',
  sim: 'SIM',
  rede: 'Rede',
  camera: 'Câmera',
  camera_traseira_video: 'Câmera traseira vídeo',
  camera_frontal_video: 'Câmera frontal vídeo',
};

/** Mapa completo chave -> rótulo pt-BR (vence o rótulo do cadastro). */
export const SPEC_LABELS_PTBR = {
  ...PDP_NATIVE_SPEC_LABELS,
  'dimensions.width': 'Largura (cm)',
  'dimensions.height': 'Altura (cm)',
  'dimensions.depth': 'Profundidade (cm)',
  'dimensions.length': 'Comprimento (cm)',
  'dimensions.length_cm': 'Comprimento (cm)',
  'dimensions.weight': 'Peso (kg)',
  width_cm: 'Largura (cm)', height_cm: 'Altura (cm)', depth_cm: 'Profundidade (cm)', length_cm: 'Comprimento (cm)',
  largura_cm: 'Largura (cm)', altura_cm: 'Altura (cm)', profundidade_cm: 'Profundidade (cm)', comprimento_cm: 'Comprimento (cm)',
  weight_kg: 'Peso (kg)', weight_g: 'Peso (g)', peso_kg: 'Peso (kg)',
  conteudo_da_caixa: 'Itens que acompanham',
  wifi_celulares: 'Wi-Fi',
  tipo_bluetooth_celular: 'Bluetooth',
  resolucao_video_celular: 'Resolução de vídeo',
  flash_camera_celular: 'Flash da câmera',
  resistencia: 'Resistência',
  network: 'Rede', network_type: 'Tipo de rede',
  processor: 'Processador',
  main_camera_mpx: 'Câm. Principal (Mpx)', selfie_camera_mpx: 'Câm. Selfie (Mpx)',
  capacity: 'Capacidade', size: 'Tamanho', kit: 'Kit', mah: 'Bateria (mAh)', mha: 'Bateria (mAh)',
  condition: 'Condição', model: 'Modelo', brand: 'Marca', material: 'Material', sensor: 'Sensor',
  charging: 'Carregamento', os: 'Sistema operacional', sensors: 'Sensores', audio: 'Áudio',
  warranty: 'Garantia', voltage: 'Voltagem', origin: 'Origem', certification: 'Certificação',
  memória: 'Memória', chip: 'Chip', iks: 'IKS', sks: 'SKS',
};

/** Medidas do produto que a página mostra na Logística (não são escondidas pelo rótulo). */
export const PUBLIC_DIMENSION_KEYS = new Set([
  'dimensions.width_cm', 'dimensions.height_cm', 'dimensions.depth_cm',
  'dimensions.width', 'dimensions.height', 'dimensions.depth',
]);

// Palavras de chave -> pt-BR, para montar um rótulo legível quando a chave não está no mapa.
const PALAVRAS = {
  width: 'Largura', largura: 'Largura', height: 'Altura', altura: 'Altura', depth: 'Profundidade', profundidade: 'Profundidade',
  length: 'Comprimento', comprimento: 'Comprimento', weight: 'Peso', peso: 'Peso', size: 'Tamanho', package: 'embalagem',
  screen: 'Tela', display: 'Tela', battery: 'Bateria', bateria: 'Bateria', capacity: 'capacidade', camera: 'Câmera', main: 'principal',
  front: 'frontal', rear: 'traseira', selfie: 'selfie', network: 'Rede', type: 'tipo', tipo: 'tipo', color: 'Cor', storage: 'Armazenamento',
  memory: 'Memória', memoria: 'Memória', charging: 'Carregamento', charger: 'Carregador', resolution: 'Resolução', resolucao: 'Resolução',
  refresh: 'atualização', rate: 'taxa', video: 'vídeo', processor: 'Processador', box: 'caixa', items: 'itens', included: 'inclusos',
  warranty: 'Garantia', brand: 'Marca', model: 'Modelo', material: 'Material', water: 'água', resistance: 'Resistência', resistencia: 'Resistência',
  fingerprint: 'Biometria', sensor: 'Sensor', sensors: 'Sensores', connectivity: 'Conectividade', celular: '', celulares: '', de: 'de', da: 'da', do: 'do',
  conteudo: 'Conteúdo', caixa: 'caixa', observacoes: 'Observações', tensao: 'Tensão', potencia: 'Potência', protecao: 'proteção', protecoes: 'Proteções',
  aplicacao: 'Aplicação', alimentacao: 'Alimentação', conexao: 'Conexão', dimensoes: 'Dimensões', diametro: 'Diâmetro', numero: 'Número', saida: 'saída',
};
const UNIDADES = { cm: '(cm)', mm: '(mm)', kg: '(kg)', g: '(g)', mah: '(mAh)', mpx: '(Mpx)', mp: '(MP)', w: '(W)', v: '(V)', hz: '(Hz)', gb: '(GB)', nm: '(nm)', mhz: '(MHz)', ohm: '(Ω)', vdc: '(Vdc)' };
// "Peso da embalagem", não "Peso embalagem": palavra-núcleo + "da" + complemento.
const COMPLEMENTOS = new Set(['embalagem', 'caixa']);

const normalizar = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Rótulo com cara de chave (vazio, com "." ou "_", ou igual à chave)? */
export function isRawSpecLabel(label, key = '') {
  const l = String(label ?? '').trim();
  if (!l) return true;
  if (/[._]/.test(l)) return true;
  const nl = normalizar(l).replace(/\s+/g, '_');
  const nk = normalizar(key).replace(/[.\s-]+/g, '_');
  return Boolean(nk) && nl === nk && l === l.toLowerCase();
}

/** Monta um rótulo legível em pt-BR a partir da chave (sem ".", sem "_"). */
export function humanizeSpecKey(key) {
  const tokens = normalizar(key).split(/[._\s-]+/).filter(Boolean);
  const semRaiz = tokens.filter((t) => !['dimensions', 'dimension', 'specs', 'spec'].includes(t));
  const usados = semRaiz.length ? semRaiz : tokens;
  const palavras = [];
  const unidades = [];
  for (const t of usados) {
    if (UNIDADES[t]) { unidades.push(UNIDADES[t]); continue; }
    const p = Object.prototype.hasOwnProperty.call(PALAVRAS, t) ? PALAVRAS[t] : t;
    if (p) palavras.push(p);
  }
  // Complemento antes da palavra-núcleo ("package weight") vira "Peso da embalagem".
  const idx = palavras.findIndex((p) => COMPLEMENTOS.has(p));
  if (idx >= 0 && idx < palavras.length - 1) {
    const [comp] = palavras.splice(idx, 1);
    palavras.splice(idx + 1, 0, 'da', comp);
  }
  let texto = palavras.join(' ').replace(/\s+/g, ' ').trim();
  if (!texto) texto = 'Informação';
  texto = texto.charAt(0).toUpperCase() + texto.slice(1).toLowerCase();
  // Mantém maiúsculas de siglas conhecidas.
  texto = texto.replace(/\b(nfc|gps|usb|sim|gpu|cpu|ram|led|ip|ks)\b/gi, (m) => m.toUpperCase());
  return unidades.length ? `${texto} ${unidades.join(' ')}` : texto;
}

const faltando = new Set();
/** Log das chaves sem tradução no mapa (para completar o SPEC_LABELS_PTBR). */
export function reportMissingSpecLabel(key) {
  const k = String(key ?? '');
  if (!k || faltando.has(k)) return;
  faltando.add(k);
  try {
    if (typeof window !== 'undefined') {
      window.__mdvRotulosFichaSemTraducao = Array.from(faltando);
      console.info('[ficha-ptbr] rótulo sem tradução no mapa:', k);
    }
  } catch { /* log nunca quebra a página */ }
}
export function getMissingSpecLabels() { return Array.from(faltando); }

/**
 * Rótulo pt-BR do campo: mapa > rótulo do cadastro (se não for cru) > rótulo montado da chave (com log).
 * @param {string} key chave do campo na ficha
 * @param {...string} candidates rótulos do cadastro (custom_fields, campo da categoria)
 */
export function resolveSpecLabel(key, ...candidates) {
  const k = String(key ?? '');
  const mapped = SPEC_LABELS_PTBR[k] || SPEC_LABELS_PTBR[k.toLowerCase()];
  if (mapped) return mapped;
  for (const c of candidates) {
    if (typeof c === 'string' && !isRawSpecLabel(c, k)) return c.trim();
  }
  reportMissingSpecLabel(k);
  return humanizeSpecKey(k);
}
