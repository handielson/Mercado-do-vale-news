import React, { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { vpsClient } from '@/services/vpsClient';
import { pdvDisplayService } from '@/services/pdvDisplayService';

// tv-loja-v1 (14/12/2026): página da TV da loja (app MdV TV). Catálogo por marca girando sozinho e a tela de um celular
// quando o operador escolhe no admin (Admin > TV da loja); volta sozinha ao catálogo em 2 min. Tema Natal azul aprovado.
export type TvCor = { nome: string; hex: string; foto: string };
export type TvVariacao = { curta: string; longa: string; pix: number; cartao: { parcelas: number; parcela: number; total: number } | null; cores: TvCor[] };
// tv-loja-v8: ficha técnica do cadastro do modelo (fonte da verdade); corDestaque = cor escolhida no admin
export type TvFichaItem = { chave: string; rotulo: string; valor: string; detalhe: string };
export type TvModelo = { id: string; marca: string; nome: string; foto: string; variacoes: TvVariacao[]; video?: string; especificacoes?: Array<{ titulo: string; texto: string }>; ficha?: TvFichaItem[]; corDestaque?: string; fotoPai?: string; modeloDbId?: string; blueprintHash?: string; blueprintAtual?: string };
// tv-loja-v3: programação (Admin → TV da loja)
export type TvProgramacao = { modo: 'intercalado' | 'aparelhos' | 'paginas'; segModelo: number; segCatalogo: number; cardsPorTela: number; marcas: string[]; ocultos: string[]; tema: string; destaques: string[]; corFoto: Record<string, string> };
export const PROG_PADRAO: TvProgramacao = { modo: 'aparelhos', segModelo: 12, segCatalogo: 15, cardsPorTela: 6, marcas: [], ocultos: [], tema: 'natal-azul', destaques: ['nfc'], corFoto: {} };
export type TvCatalogo = { atualizadoEm: string; tema: string; instagram: string; site: string; marcas: Array<{ marca: string; modelos: TvModelo[] }>; programacao?: TvProgramacao; campos?: Array<{ chave: string; rotulo: string }>; clima?: TvClima[] };
type TvEstado = { modo: 'catalogo' | 'modelo' | 'comparar'; modelo: string | null; modelos?: string[]; exibir?: 'aparelho' | 'specs' | 'video' | 'comparar'; ate: number; agora: number };

const AZUL = '#0B1B8F'; const LARANJA = '#C25A00'; const CINZA = '#3A4580';

export const TOKEN_TV = '@mdv_tv_display_token'; // tv-loja-v2: a TV pareia igual ao totem (Displays Android)
const lerToken = () => { try { return localStorage.getItem(TOKEN_TV) || ''; } catch { return ''; } };
const gravarToken = (t: string) => { try { if (t) localStorage.setItem(TOKEN_TV, t); else localStorage.removeItem(TOKEN_TV); } catch { /* sem armazenamento */ } };
const codigoNormal = (v: string) => { const d = v.replace(/\D/g, '').slice(0, 6); return d.length <= 3 ? d : `${d.slice(0, 3)}-${d.slice(3)}`; };
// tv-loja-v5 (dono: "coloque as cores que remeta a marca, por exemplo xiaomi é laranja, veja o contraste"): cor de cada marca nas abas
export function corDaMarca(marca: string): { fundo: string; texto: string } {
  const m = marca.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/poco/.test(m)) return { fundo: '#FFD100', texto: '#111111' };
  if (/xiaomi|redmi/.test(m)) return { fundo: '#FF6900', texto: '#FFFFFF' };
  if (/realme/.test(m)) return { fundo: '#FFC915', texto: '#111111' };
  if (/samsung|galaxy/.test(m)) return { fundo: '#1428A0', texto: '#FFFFFF' };
  if (/motorola|moto/.test(m)) return { fundo: '#5C92FA', texto: '#FFFFFF' };
  if (/apple|iphone/.test(m)) return { fundo: '#111111', texto: '#FFFFFF' };
  if (/infinix/.test(m)) return { fundo: '#2BB673', texto: '#FFFFFF' };
  return { fundo: '#0B1B8F', texto: '#FFFFFF' };
}
export const real = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const corHex = (c: TvCor) => c.hex || '#D5DDF0';

function usePalco() {
  const [escala, setEscala] = useState(1);
  useEffect(() => {
    // tv-loja-v2: no WebView da TV a largura vem 0 no primeiro instante e o resize nem sempre chega (escala 0 = tela preta).
    // Usa a maior medida disponível e confere de novo a cada 2 s.
    const f = () => {
      const w = window.innerWidth || document.documentElement.clientWidth || window.screen.width || 1920;
      const h = window.innerHeight || document.documentElement.clientHeight || window.screen.height || 1080;
      const e = Math.min(w / 1920, h / 1080);
      setEscala(e > 0.05 ? e : 1);
    };
    f(); window.addEventListener('resize', f); const t = setInterval(f, 2000);
    return () => { window.removeEventListener('resize', f); clearInterval(t); };
  }, []);
  return escala;
}

/** tv-loja-v8: campos escolhidos no admin (ex.: NFC) que aparecem no card junto com os valores. Pura. */
export function destaquesDe(m: TvModelo, chaves: string[] = []) {
  return chaves.map((k) => (m.ficha || []).find((f) => f.chave === k)).filter((f): f is TvFichaItem => !!f);
}
function Chips({ itens, tam }: { itens: TvFichaItem[]; tam: number }) {
  if (!itens.length) return null;
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {itens.map((f) => <span key={f.chave} style={{ fontSize: tam, fontWeight: 800, background: '#FFF1E3', color: LARANJA, borderRadius: 999, padding: `${Math.round(tam / 5)}px ${Math.round(tam / 1.6)}px`, whiteSpace: 'nowrap' }}>{f.rotulo}: {f.valor}</span>)}
    </div>
  );
}

function Bolinha({ c }: { c: TvCor }) {
  return <span title={c.nome} style={{ width: 14, height: 14, borderRadius: '50%', background: corHex(c), border: '2px solid #D5DDF0', boxSizing: 'border-box', display: 'inline-block' }} />;
}

function Card({ m, destaques }: { m: TvModelo; destaques: string[] }) {
  return (
    <div style={{ background: '#FFFFFF', borderRadius: 18, padding: '10px 12px 10px 8px', display: 'flex', gap: 10, boxSizing: 'border-box', height: 232, boxShadow: '0 8px 22px rgba(11,27,143,0.10)', overflow: 'hidden' }}>
      {m.foto ? <img src={m.foto} alt={m.nome} style={{ width: 112, height: 212, objectFit: 'contain', flex: 'none', mixBlendMode: 'multiply' }} /> : <div style={{ width: 112, flex: 'none' }} />}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ fontSize: 20, fontWeight: 900, lineHeight: 1.1 }}>{m.nome}</div>
        <Chips itens={destaquesDe(m, destaques)} tam={13} />
        {m.variacoes.slice(0, 3).map((v) => (
          <div key={v.curta} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 10px', background: '#F1F6FD', borderRadius: 10 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 14, fontWeight: 800, whiteSpace: 'nowrap' }}>{v.curta}</span>
              <span style={{ fontSize: 19, fontWeight: 900, whiteSpace: 'nowrap' }}>{real(v.pix)}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ display: 'flex', gap: 4 }}>{v.cores.map((c) => <Bolinha key={c.nome} c={c} />)}</span>
              {v.cartao && <span style={{ fontSize: 12, fontWeight: 800, color: LARANJA, whiteSpace: 'nowrap' }}>{v.cartao.parcelas}x {real(v.cartao.parcela)} <span style={{ fontWeight: 600, color: CINZA }}>({real(v.cartao.total)})</span></span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Card grande (até 8 por tela): ocupa a altura da linha. tv-loja-v3 ("na tv ficou pequeno esses cards"). */
function CardGrande({ m, altura, largura, destaques }: { m: TvModelo; altura: number; largura: number; destaques: string[] }) {
  const vars = m.variacoes.slice(0, 3);
  // tv-loja-v7 (dono: "quando o aparelho não tem variação ele fica meio perdido na tela branca enorme"): card grande cresce
  // pela largura e pela altura; a foto ocupa ~38% do card
  const k = Math.min(2.1, Math.max(0.8, Math.min(altura / 340, largura / 520) * (vars.length === 1 ? 1.15 : 1)));
  const fotoL = Math.round(Math.min(largura * 0.34, altura - 40)); // tv-loja-v7b: foto ocupa o card
  return (
    <div style={{ background: '#FFFFFF', borderRadius: 24, padding: 16, display: 'flex', gap: 16, boxSizing: 'border-box', height: altura, boxShadow: '0 10px 28px rgba(11,27,143,0.12)', overflow: 'hidden' }}>
      {m.foto ? <img src={m.foto} alt={m.nome} style={{ width: fotoL, height: altura - 32, objectFit: 'contain', flex: 'none', mixBlendMode: 'multiply' }} /> : <div style={{ width: 140, flex: 'none' }} />}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: vars.length > 2 ? 6 : Math.round(8 * k) }}>
        <div style={{ fontSize: Math.round(28 * k), fontWeight: 900, lineHeight: 1.05 }}>{m.nome}</div>
        <Chips itens={destaquesDe(m, destaques)} tam={Math.max(18, Math.round(15 * k))} />
        {vars.map((v) => (
          <div key={v.curta} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: `${vars.length > 2 ? 4 : Math.round(6 * k)}px 12px`, background: '#F1F6FD', borderRadius: 14 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ fontSize: Math.round(18 * k), fontWeight: 800, whiteSpace: 'nowrap' }}>{v.curta}</span>
              <span style={{ fontSize: Math.round((vars.length > 2 ? 22 : 25) * k), fontWeight: 900, whiteSpace: 'nowrap' }}>{real(v.pix)}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ display: 'flex', gap: 6 }}>{v.cores.map((c) => <span key={c.nome} title={c.nome} style={{ width: Math.round(18 * k), height: Math.round(18 * k), borderRadius: '50%', background: corHex(c), border: '3px solid #D5DDF0', boxSizing: 'border-box', display: 'inline-block' }} />)}</span>
              {v.cartao && <span style={{ fontSize: Math.max(22, Math.round(14 * k)), fontWeight: 800, color: LARANJA, whiteSpace: 'nowrap' }}>{v.cartao.parcelas}x {real(v.cartao.parcela)} <span style={{ fontWeight: 600, color: CINZA }}>({real(v.cartao.total)})</span></span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Catalogo({ cat, pagina, porTela, destaques }: { cat: TvCatalogo; pagina: { marca: string; modelos: TvModelo[]; n: number; total: number }; porTela: number; destaques: string[] }) {
  // marca com poucos aparelhos: os cards crescem para ocupar a tela (2 = lado a lado, 3–4 = 2×2)
  const n = Math.min(porTela, Math.max(1, pagina.modelos.length));
  const cols = n <= 2 ? n : n <= 4 ? 2 : n <= 6 ? 3 : 4;
  const linhas = Math.ceil(n / cols);
  // tv-loja-v4 (dono: "pode colocar por cima do fundo, que coloquei"): mesmo fundo da tela do aparelho (logo no canto), sem o título; cards mais altos
  const altura = Math.floor((1080 - 236 - 44 - (linhas - 1) * 18) / linhas);
  return (
    <>
      <img src="/tv-loja-arte/fundo-natal-modelo.webp" alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      <div style={{ position: 'absolute', left: 150, top: 150, width: 1380, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            {cat.marcas.filter((b) => b.modelos.length).map((b) => (
              <span key={b.marca} style={{ fontSize: 26, fontWeight: 900, padding: '8px 22px', borderRadius: 12, boxShadow: '0 4px 12px rgba(11,27,143,0.18)', ...(b.marca === pagina.marca ? { background: corDaMarca(b.marca).fundo, color: corDaMarca(b.marca).texto, transform: 'scale(1.12)' } : { color: AZUL, background: '#FFFFFF', border: `3px solid ${corDaMarca(b.marca).fundo}` }) }}>{b.marca}</span>
            ))}
          </div>
          {pagina.total > 1 && <span style={{ fontSize: 18, fontWeight: 800 }}>{pagina.n}/{pagina.total}</span>}
        </div>
        <div style={{ fontSize: 22, fontWeight: 800, color: AZUL, textAlign: 'right', background: 'rgba(255,255,255,0.88)', borderRadius: 14, padding: '8px 16px' }}>Preço no Pix · ou em 12x no cartão<br />Peça no balcão para ver em detalhes</div>
      </div>
      <div style={{ position: 'absolute', left: 150, top: 236, width: 1620, display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 18 }}>
        {pagina.modelos.map((m) => (linhas <= 2 ? <CardGrande key={m.id} m={m} altura={altura} largura={Math.floor((1620 - (cols - 1) * 18) / cols)} destaques={destaques} /> : <Card key={m.id} m={m} destaques={destaques} />))}
      </div>
    </>
  );
}

const FUNDO = '/tv-loja-arte/fundo-natal-modelo.webp';
/** tv-loja-v10 (dono: "deixe fixo no canto inferior esquerdo no lugar da frase 'peça para ver o aparelho no balcão' coloque o instagram
 * com QR Code para ir ao instagram e no canto inferior direito o site"). */
type Faixa = { left: number; width: number };
function Rodape({ instagram, site, esq, dir }: { instagram: string; site: string; esq?: Faixa; dir?: Faixa }) {
  const user = String(instagram || '').replace(/^@/, '').trim();
  return (
    <>
      {user && (
        // v13 (dono: "centralize esse texto"): com faixa, fica no meio da coluna
        <div style={{ position: 'absolute', bottom: 28, ...(esq ? { left: esq.left + esq.width / 2, transform: 'translateX(-50%)' } : { left: 36 }), display: 'flex', alignItems: 'center', gap: 16, background: 'rgba(255,255,255,0.95)', borderRadius: 20, padding: '10px 22px 10px 10px', boxShadow: '0 8px 22px rgba(11,27,143,0.12)' }}>
          <QRCodeSVG value={`https://www.instagram.com/${user}/`} size={108} fgColor={AZUL} level="M" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <svg role="img" aria-label="Instagram" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke={AZUL} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill={AZUL} stroke="none" /></svg>
              <span style={{ fontSize: 30, fontWeight: 900 }}>@{user}</span>
            </div>
            <span style={{ fontSize: 20, fontWeight: 600, color: CINZA }}>Aponte a câmera e siga a gente</span>
          </div>
        </div>
      )}
      {site && (
        <div style={{ position: 'absolute', bottom: 28, ...(dir ? { left: dir.left + dir.width / 2, transform: 'translateX(-50%)' } : { right: 36 }), display: 'flex', alignItems: 'center', gap: 12, background: 'rgba(255,255,255,0.95)', borderRadius: 18, padding: '12px 22px', boxShadow: '0 8px 22px rgba(11,27,143,0.12)' }}>
          <svg role="img" aria-label="Site" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke={AZUL} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" /></svg>
          <span style={{ fontSize: 30, fontWeight: 900 }}>{site}</span>
        </div>
      )}
    </>
  );
}
const coresDe = (m: TvModelo) => {
  const v = new Map<string, TvCor>(); m.variacoes.forEach((x) => x.cores.forEach((c) => { if (!v.has(c.nome)) v.set(c.nome, c); }));
  const l = [...v.values()]; const i = m.corDestaque ? l.findIndex((c) => c.nome === m.corDestaque) : -1;
  return i > 0 ? [l[i], ...l.slice(0, i), ...l.slice(i + 1)] : l; // a cor escolhida no admin vem primeiro
};
/** Os 4 números grandes da tela do aparelho (tela, Hz, câmera, bateria; falta algum, entra o próximo da ficha). Pura. */
export function quatroDestaques(m: TvModelo) {
  const f = m.ficha || []; const pref = ['display', 'celular_fps_display', 'cam_principal_mpx', 'battery_mah', 'chipset', 'carregamento', 'rede_operadora', 'cam_selfie_mpx']; // v16: NFC vira selo, não card
  const out = pref.map((k) => f.find((x) => x.chave === k)).filter((x): x is TvFichaItem => !!x && x.valor.length <= 16);
  return out.slice(0, 4);
}
/** Tem NFC pela ficha do cadastro ("Sim"). Pura. */
export const temNfc = (m: TvModelo) => /^sim\b/i.test((m.ficha || []).find((f) => f.chave === 'nfc')?.valor || '');
const ROTULO_CURTO: Record<string, string> = { display: 'Tela', celular_fps_display: 'Atualização da tela', cam_principal_mpx: 'Câmera principal', battery_mah: 'Bateria' };

// video-tv-v1 (30/12/2026): o chip da TV toca um vídeo por vez. Na troca de aparelho a página abria o vídeo novo antes de soltar o
// antigo, o novo caía no decodificador reserva do Android (c2.android.avc) e ele quebrava (7 vezes em 1 h). Agora solta e só depois abre.
let videoSoltoEm = 0;
export const FOLGA_VIDEO_MS = 900;
/** Quanto falta para poder abrir o próximo vídeo. Pura. */
export const esperaVideo = (agora: number, soltoEm: number) => Math.max(0, Math.min(FOLGA_VIDEO_MS, soltoEm + FOLGA_VIDEO_MS - agora));
export function VideoTv({ src, ...props }: { src: string } & Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'src'>) {
  const ref = React.useRef<HTMLVideoElement>(null);
  React.useLayoutEffect(() => {
    const v = ref.current; if (!v) return undefined;
    const t = setTimeout(() => { v.src = src; }, esperaVideo(Date.now(), videoSoltoEm)); // autoPlay começa sozinho
    return () => {
      clearTimeout(t);
      if (!v.getAttribute('src')) return;
      v.pause(); v.removeAttribute('src'); v.load(); // é isto que devolve o chip na hora
      videoSoltoEm = Date.now();
    };
  }, [src]);
  return <video ref={ref} {...props} />;
}

export type TvClima = { cidade: string; temp: number; sensacao: number };
/** clima-tv-v1: temperatura e sensação de Petrolina e Juazeiro no canto superior esquerdo (a faixa de 150 px acima do nome fica livre). */
function Clima({ itens }: { itens?: TvClima[] }) {
  if (!itens?.length) return null;
  return (
    <div data-tv-clima style={{ position: 'absolute', left: 38, top: 24, width: 576, display: 'flex', gap: 14 }}>
      {itens.slice(0, 2).map((c) => (
        <div key={c.cidade} style={{ flex: 1, background: 'rgba(255,255,255,0.95)', borderRadius: 20, padding: '10px 18px', boxSizing: 'border-box', height: 108, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, boxShadow: '0 6px 18px rgba(11,27,143,0.10)' }}>
          <div>
            <div style={{ fontSize: 27, fontWeight: 800, lineHeight: 1.15 }}>{c.cidade}</div>
            <div style={{ fontSize: 23, fontWeight: 600, color: CINZA, lineHeight: 1.2, whiteSpace: 'nowrap' }}>Sensação {c.sensacao}°</div>
          </div>
          <div style={{ fontSize: 54, fontWeight: 900, letterSpacing: '-0.04em', color: LARANJA, lineHeight: 1 }}>{c.temp}°</div>
        </div>
      ))}
    </div>
  );
}

/** tv-loja-v8 (dono mandou a arte "Redmi 17 4G"): tela do aparelho em 3 colunas — nome, cores e 4 números | vídeo (ou foto) | memórias e preços. */
function Modelo({ m, destaques = [], cat }: { m: TvModelo; destaques?: string[]; cat: TvCatalogo }) {
  const cores = useMemo(() => coresDe(m), [m]);
  const [videoFalhou, setVideoFalhou] = useState(false);
  const [videoTocando, setVideoTocando] = useState(false);
  useEffect(() => { setVideoFalhou(false); setVideoTocando(false); }, [m.video]);
  const comVideo = !!m.video && !videoFalhou;
  const [ativa, setAtiva] = useState(0);
  useEffect(() => { setAtiva(0); if (cores.length < 2 || comVideo) return undefined; const t = setInterval(() => setAtiva((i) => (i + 1) % cores.length), 4000); return () => clearInterval(t); }, [cores, comVideo]);
  const principal = cores[ativa]?.foto || m.foto;
  const vars = m.variacoes.slice(0, 3);
  const nums = quatroDestaques(m);
  const altVar = vars.length >= 3 ? Math.floor((960 - 250 - 2 * 16) / 3) : 270; // tv-loja-v10/v12; v15: 1–2 memórias = card mais alto
  const nomeTam = m.nome.length > 16 ? 60 : 80;
  return (
    <>
      <img src={FUNDO} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      <div style={{ position: 'absolute', left: 0, top: 0, width: 652, height: 1080, display: 'flex', flexDirection: 'column', alignItems: 'center', boxSizing: 'border-box', padding: '150px 38px 40px', background: 'linear-gradient(180deg, rgba(232,243,253,0.80) 0%, rgba(232,243,253,0.94) 22%, rgba(232,243,253,0.94) 100%)' }}>
        <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '0.22em', textTransform: 'uppercase', color: CINZA }}>{m.marca}</div>
        <div style={{ fontSize: nomeTam, fontWeight: 900, letterSpacing: '-0.04em', lineHeight: 1.02, textAlign: 'center', marginTop: 6 }}>{m.nome}</div>
        <div style={{ width: 78, height: 7, borderRadius: 4, background: '#F57C00', margin: '22px 0 14px' }} />
        {/* tv-loja-v9: destaque escolhido no admin (ex.: NFC) — antes ficava nos cards das páginas por marca */}
        {/* v16 (dono: "troque esse NFC sim pelo ícone do NFC em outro local da tela"): NFC vira selo com ícone no canto do vídeo */}
        <div style={{ minHeight: 14, marginBottom: 12 }}><Chips itens={destaquesDe(m, destaques.filter((k) => k !== 'nfc'))} tam={24} /></div>
        <div style={{ display: 'flex', gap: 22, justifyContent: 'center', height: 196 }}>
          {cores.slice(0, 3).map((c, i) => (
            <div key={c.nome} style={{ width: 170, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              {c.foto ? <img src={c.foto} alt="" style={{ width: 170, height: 150, objectFit: 'contain', mixBlendMode: 'multiply', opacity: !comVideo && i !== ativa && cores.length > 1 ? 0.75 : 1 }} />
                : <span style={{ width: 110, height: 110, marginTop: 20, borderRadius: '50%', background: corHex(c), border: '6px solid #FFFFFF' }} />}
              <span style={{ fontSize: 26, fontWeight: 800 }}>{c.nome}</span>
            </div>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, width: '100%', marginTop: 20 }}>
          {nums.map((f) => (
            <div key={f.chave} style={{ background: 'rgba(255,255,255,0.92)', borderRadius: 18, padding: '16px 10px', textAlign: 'center', boxShadow: '0 6px 18px rgba(11,27,143,0.08)' }}>
              <div style={{ fontSize: 40, fontWeight: 900, letterSpacing: '-0.03em', lineHeight: 1.1 }}>{f.valor}</div>
              <div style={{ fontSize: 23, color: CINZA, marginTop: 4 }}>{ROTULO_CURTO[f.chave] || f.rotulo}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ position: 'absolute', left: 656, top: 0, width: 608, height: 1080, background: comVideo ? '#000' : 'rgba(255,255,255,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {/* tv-loja-v8b (dono: "antes de mostrar o vídeo abre uma imagem fora do padrão, a foto do pai, fora da proporção"): sem poster; o vídeo só aparece quando começa a tocar */}
        {comVideo ? <VideoTv key={m.video} src={m.video as string} autoPlay muted loop playsInline preload="auto" onPlaying={() => setVideoTocando(true)} onError={() => setVideoFalhou(true)} style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: videoTocando ? 1 : 0, transition: 'opacity 300ms' }} />
          : principal ? <img src={principal} alt={m.nome} style={{ width: 540, height: 900, objectFit: 'contain', mixBlendMode: 'multiply' }} /> : null}
      </div>
      {destaques.includes('nfc') && temNfc(m) && (
        <div style={{ position: 'absolute', left: 680, top: 28, display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(255,255,255,0.95)', borderRadius: 999, padding: '10px 22px 10px 14px', boxShadow: '0 8px 22px rgba(11,27,143,0.18)' }} data-tv-nfc>
          <svg role="img" aria-label="NFC" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#F57C00" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8.32a7.43 7.43 0 0 1 0 7.36" /><path d="M9.46 6.21a11.76 11.76 0 0 1 0 11.58" /><path d="M12.91 4.1a15.91 15.91 0 0 1 .01 15.8" /><path d="M16.37 2a20.16 20.16 0 0 1 0 20" /></svg>
          <span style={{ fontSize: 30, fontWeight: 900, color: AZUL, letterSpacing: '0.04em' }}>NFC</span>
        </div>
      )}
      <div style={{ position: 'absolute', left: 1316, top: 250, width: 556, height: 710, display: 'flex', flexDirection: 'column', justifyContent: vars.length < 3 ? 'center' : 'flex-start', gap: 16 }}>
        {vars.map((v) => (
          <div key={v.curta} style={{ height: altVar, background: '#FFFFFF', borderRadius: 26, boxShadow: '0 10px 28px rgba(11,27,143,0.12)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, boxSizing: 'border-box', padding: '8px 16px', textAlign: 'center' }}>
            <div style={{ fontSize: 34, fontWeight: 800, color: '#14214D', lineHeight: 1.15 }}>{v.longa.replace('GB + ', ' GB + ').replace(/(\d)(GB|TB)$/, '$1 $2')}</div>
            <div style={{ fontSize: 24, color: '#14214D', lineHeight: 1.15 }}>{v.cores.map((c) => c.nome).join(' • ')}</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 2, lineHeight: 1.05 }}><span style={{ fontSize: 58, fontWeight: 900, letterSpacing: '-0.04em', lineHeight: 1.05 }}>{real(v.pix)}</span><span style={{ fontSize: 26, fontWeight: 800 }}>no Pix</span></div>
            {v.cartao && <div style={{ fontSize: 32, fontWeight: 900, color: LARANJA, lineHeight: 1.15 }}>{v.cartao.parcelas}x de {real(v.cartao.parcela)}</div>}
            {v.cartao && <div style={{ fontSize: 23, color: CINZA, lineHeight: 1.15 }}>Total no cartão {real(v.cartao.total)}</div>}
          </div>
        ))}
      </div>
      <Clima itens={cat.clima} />
      <Rodape instagram={cat.instagram} site={cat.site} esq={{ left: 0, width: 652 }} dir={{ left: 1316, width: 556 }} />
    </>
  );
}

/** Divide a ficha numa grade que cabe na área (dono: "coloque todas em cards pequenos até caber todos na mesma página"). Pura. */
export function gradeDaFicha(n: number, largura = 1060, altura = 720, gap = 16) {
  const cols = n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : 5;
  const linhas = Math.max(1, Math.ceil(n / cols));
  return { cols, linhas, w: Math.floor((largura - (cols - 1) * gap) / cols), h: Math.floor((altura - (linhas - 1) * gap) / linhas) };
}

/** v12 (dono: "ajuste o que não cabe"): a fonte do valor cabe na largura do card; texto longo quebra em até 3 linhas. Pura. */
export function tamValor(valor: string, largura: number, k = 1, altura = 150) {
  // v14: a maior fonte em que o texto cabe na largura (palavra inteira numa linha) e na altura do card (sobra ~60 px para o rótulo)
  const util = largura - 28; const alto = Math.max(24, altura - 62);
  const maiorPalavra = Math.max(...valor.split(/\s+/).map((p) => p.length), 1);
  for (let fs = Math.round(44 * k); fs > 15; fs -= 1) {
    const linhas = Math.ceil((valor.length * 0.6 * fs) / util);
    if (maiorPalavra * 0.64 * fs <= util && linhas <= 3 && linhas * fs * 1.12 <= alto) return fs;
  }
  return 15;
}

/** tv-loja-v8 (arte "Galaxy A17 — ficha"): foto grande e todas as características do cadastro em cards. */
function Especificacoes({ m, cat, semClima = false }: { m: TvModelo; cat: TvCatalogo; semClima?: boolean }) {
  const ficha = m.ficha || [];
  if (!ficha.length) return <EspecificacoesTexto m={m} />;
  const g = gradeDaFicha(ficha.length, 1060, 680);
  const k = Math.min(1.4, g.h / 150);
  const foto = m.fotoPai || coresDe(m)[0]?.foto || m.foto; // v12: a foto do pai (todas as cores)
  return (
    <>
      <img src={FUNDO} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      <div style={{ position: 'absolute', left: 790, top: 60, width: 700, display: 'flex' }}>
        <div style={{ background: 'rgba(255,255,255,0.9)', borderRadius: 24, padding: '10px 30px', boxShadow: '0 8px 22px rgba(11,27,143,0.10)' }}>
          <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: '0.22em', textTransform: 'uppercase', color: CINZA }}>{m.marca}</div>
          <div style={{ fontSize: m.nome.length > 18 ? 58 : 76, fontWeight: 900, letterSpacing: '-0.04em', lineHeight: 1.05 }}>{m.nome}</div>
        </div>
      </div>
      {foto && <img src={foto} alt={m.nome} style={{ position: 'absolute', left: 120, top: 250, width: 600, height: 620, objectFit: 'contain', mixBlendMode: 'multiply' }} />}
      <div style={{ position: 'absolute', left: 790, top: 250, width: 1060, display: 'grid', gridTemplateColumns: `repeat(${g.cols}, ${g.w}px)`, gridAutoRows: `${g.h}px`, gap: 16 }}>
        {ficha.map((f) => (
          <div key={f.chave} style={{ background: 'rgba(255,255,255,0.94)', borderRadius: 22, boxShadow: '0 8px 22px rgba(11,27,143,0.08)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '6px 12px', boxSizing: 'border-box', overflow: 'hidden', gap: Math.round(4 * k) }}>
            <div style={{ width: Math.round(40 * k), height: Math.round(5 * k), borderRadius: 3, background: '#F57C00' }} />
            <div style={{ fontSize: tamValor(f.valor, g.w, k, g.h), fontWeight: 900, letterSpacing: '-0.02em', lineHeight: 1.1, maxWidth: '100%', overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{f.valor}</div>
            <div style={{ fontSize: Math.round(19 * k), color: CINZA, fontWeight: 600 }}>{f.rotulo}</div>
            {f.detalhe && g.h >= 120 && f.valor.length <= 22 && <div style={{ fontSize: Math.round(14 * k), color: CINZA, lineHeight: 1.15, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{f.detalhe}</div>}
          </div>
        ))}
      </div>
      {!semClima && <Clima itens={cat.clima} />}
      <Rodape instagram={cat.instagram} site={cat.site} esq={{ left: 120, width: 600 }} />
    </>
  );
}

/** Comparativo de até 4 aparelhos (dono: "como se fosse uma tabela do excel sem linhas e com a foto principal em cima da tabela"). */
export function linhasDoComparativo(ms: TvModelo[]) {
  const menor = (m: TvModelo) => (m.variacoes.length ? m.variacoes.reduce((a, b) => (b.pix < a.pix ? b : a)) : null);
  const linhas: Array<{ rotulo: string; valores: string[]; forte?: boolean }> = [
    { rotulo: 'A partir de (Pix)', valores: ms.map((m) => { const v = menor(m); return v ? real(v.pix) : ''; }), forte: true },
    { rotulo: 'No cartão', valores: ms.map((m) => { const v = menor(m); return v?.cartao ? `${v.cartao.parcelas}x ${real(v.cartao.parcela)}` : ''; }) },
    { rotulo: 'Memórias', valores: ms.map((m) => m.variacoes.map((v) => v.curta).join(' · ')) },
  ];
  const chaves: Array<[string, string]> = [];
  for (const m of ms) for (const f of m.ficha || []) if (!chaves.some(([k]) => k === f.chave)) chaves.push([f.chave, f.rotulo]);
  const ordem = ['display', 'celular_fps_display', 'tipo_de_display', 'cam_principal_mpx', 'cam_selfie_mpx', 'battery_mah', 'carregamento', 'chipset', 'antutu', 'nfc', 'rede_operadora', 'resistencia', 'celular_biometria', 'memoria_ram_virtual', 'peso_g'];
  chaves.sort((a, b) => ((ordem.indexOf(a[0]) + 1 || 99) - (ordem.indexOf(b[0]) + 1 || 99)));
  for (const [k, r] of chaves) linhas.push({ rotulo: r, valores: ms.map((m) => m.ficha?.find((f) => f.chave === k)?.valor || '—') });
  return linhas.slice(0, 15);
}
function Comparar({ ms }: { ms: TvModelo[] }) {
  const linhas = linhasDoComparativo(ms);
  const rotuloW = 330; const colW = Math.floor((1760 - rotuloW) / ms.length);
  const rowH = Math.min(52, Math.floor(520 / linhas.length));
  const fonte = Math.round(rowH * 0.5);
  return (
    <>
      <img src={FUNDO} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      <div style={{ position: 'absolute', left: 80, top: 64, fontSize: 52, fontWeight: 900, letterSpacing: '-0.03em', background: 'rgba(255,255,255,0.85)', borderRadius: 18, padding: '6px 24px' }}>Comparativo</div>
      <div style={{ position: 'absolute', left: 80, top: 170, width: 1760, background: 'rgba(255,255,255,0.93)', borderRadius: 28, boxShadow: '0 16px 40px rgba(11,27,143,0.12)', padding: '18px 0 14px', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex' }}>
          <div style={{ width: rotuloW, flex: 'none' }} />
          {ms.map((m) => (
            <div key={m.id} style={{ width: colW, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              {(coresDe(m)[0]?.foto || m.foto) && <img src={coresDe(m)[0]?.foto || m.foto} alt={m.nome} style={{ height: 200, width: colW - 40, objectFit: 'contain', mixBlendMode: 'multiply' }} />}
              <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', color: CINZA }}>{m.marca}</div>
              <div style={{ fontSize: ms.length > 3 ? 32 : 38, fontWeight: 900, letterSpacing: '-0.03em', textAlign: 'center', lineHeight: 1.05 }}>{m.nome}</div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 12 }}>
          {linhas.map((l, i) => (
            <div key={l.rotulo} style={{ display: 'flex', alignItems: 'center', height: rowH, background: i % 2 ? 'transparent' : 'rgba(198,228,250,0.35)' }}>
              <div style={{ width: rotuloW, flex: 'none', paddingLeft: 36, boxSizing: 'border-box', fontSize: fonte, fontWeight: 700, color: CINZA }}>{l.rotulo}</div>
              {l.valores.map((v, j) => <div key={j} style={{ width: colW, textAlign: 'center', fontSize: l.forte ? Math.round(fonte * 1.3) : fonte, fontWeight: l.forte ? 900 : 800, color: l.rotulo === 'No cartão' ? LARANJA : AZUL, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', padding: '0 8px', boxSizing: 'border-box' }}>{v}</div>)}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/** Aplica a programação: marcas escolhidas (vazio = todas) e aparelhos escondidos. Pura. */
/** tv-loja-v7: sem ficha no cadastro, mostra as frases da descrição do modelo. */
function EspecificacoesTexto({ m }: { m: TvModelo }) {
  // tv-loja-v7b: até 5 itens curtos, para caber no quadro
  const curto = (t: string) => (t.length > 118 ? `${t.slice(0, 118).replace(/\s+\S*$/, '')}…` : t);
  const specs = (m.especificacoes || []).slice(0, 5).map((e) => ({ ...e, texto: curto(e.texto) }));
  const cores = [...new Map(m.variacoes.flatMap((v) => v.cores).map((c) => [c.nome, c])).values()];
  return (
    <>
      <img src="/tv-loja-arte/fundo-natal-modelo.webp" alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      <div style={{ position: 'absolute', left: 146, top: 200, width: 1500, height: 760, display: 'flex', gap: 56 }}>
        <div style={{ width: 420, flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
          <div style={{ width: 400, height: 400, borderRadius: '50%', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 16px 40px rgba(11,27,143,0.15)' }}>
            {m.foto && <img src={m.foto} alt={m.nome} style={{ width: 300, height: 300, objectFit: 'contain', mixBlendMode: 'multiply' }} />}
          </div>
          <div style={{ fontSize: 26, fontWeight: 600, color: LARANJA }}>{m.marca}</div>
          <div style={{ fontSize: 54, fontWeight: 900, lineHeight: 1.02, textAlign: 'center' }}>{m.nome}</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>{m.variacoes.map((v) => <span key={v.curta} style={{ fontSize: 24, fontWeight: 800, background: '#FFFFFF', borderRadius: 999, padding: '6px 16px' }}>{v.longa} · {real(v.pix)}</span>)}</div>
          <div style={{ display: 'flex', gap: 10 }}>{cores.map((c) => <span key={c.nome} title={c.nome} style={{ width: 30, height: 30, borderRadius: '50%', background: corHex(c), border: '4px solid #FFFFFF', boxSizing: 'border-box' }} />)}</div>
        </div>
        <div style={{ flex: 1, minWidth: 0, background: 'rgba(255,255,255,0.94)', borderRadius: 28, padding: '32px 40px', boxSizing: 'border-box', boxShadow: '0 16px 40px rgba(11,27,143,0.12)', display: 'flex', flexDirection: 'column', gap: 18, overflow: 'hidden' }}>
          <div style={{ fontSize: 40, fontWeight: 900 }}>Especificações</div>
          {specs.length ? specs.map((e, i) => (
            <div key={i} style={{ display: 'flex', gap: 16, alignItems: 'baseline', fontSize: 27, lineHeight: 1.25 }}>
              <span style={{ color: '#F57C00', fontWeight: 900, flex: 'none' }}>✓</span>
              <span>{e.titulo ? <b>{e.titulo}: </b> : null}{e.texto}</span>
            </div>
          )) : <div style={{ fontSize: 28, color: CINZA }}>Peça ao vendedor os detalhes deste aparelho.</div>}
          <div style={{ marginTop: 'auto', fontSize: 22, fontWeight: 600 }}>Garantia da loja · Homologado Anatel</div>
        </div>
      </div>
    </>
  );
}

/** tv-loja-v7: vídeo do aparelho em tela cheia; acabou, volta para a tela do aparelho. */
function VideoAparelho({ m, onFim }: { m: TvModelo; onFim: () => void }) {
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#000' }}>
      <VideoTv src={m.video as string} autoPlay playsInline onEnded={onFim} onError={onFim} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      <div style={{ position: 'absolute', left: 40, bottom: 36, background: 'rgba(255,255,255,0.92)', borderRadius: 18, padding: '12px 24px', display: 'flex', gap: 18, alignItems: 'baseline', color: AZUL }}>
        <span style={{ fontSize: 34, fontWeight: 900 }}>{m.nome}</span>
        {m.variacoes[0] && <span style={{ fontSize: 30, fontWeight: 900 }}>a partir de {real(Math.min(...m.variacoes.map((v) => v.pix)))} no Pix</span>}
      </div>
    </div>
  );
}

export function filtrarCatalogo(cat: TvCatalogo | null, prog: TvProgramacao): TvCatalogo | null {
  if (!cat) return null;
  const ocultos = new Set(prog.ocultos || []);
  const marcas = (prog.marcas || []).length ? new Set(prog.marcas) : null;
  return { ...cat, marcas: cat.marcas.filter((b) => !marcas || marcas.has(b.marca)).map((b) => ({ ...b, modelos: b.modelos.filter((m) => !ocultos.has(m.id)) })).filter((b) => b.modelos.length) };
}

export function paginasDoCatalogo(cat: TvCatalogo | null, porTela = 6) {
  const out: Array<{ marca: string; modelos: TvModelo[]; n: number; total: number }> = [];
  for (const b of cat?.marcas || []) {
    // tv-loja-v4: divide igual entre as páginas (7 → 4+3, 9 → 5+4), sem página com 1 aparelho sobrando
    const total = Math.max(1, Math.ceil(b.modelos.length / porTela));
    const tam = Math.max(1, Math.ceil(b.modelos.length / total));
    for (let i = 0; i < total; i += 1) out.push({ marca: b.marca, modelos: b.modelos.slice(i * tam, (i + 1) * tam), n: i + 1, total });
  }
  return out;
}

export type TvPasso = { tipo: 'pagina'; pagina: ReturnType<typeof paginasDoCatalogo>[number]; seg: number } | { tipo: 'modelo'; m: TvModelo; seg: number };
/** A sequência da TV: intercalado = página da marca e depois cada aparelho dela; ou só aparelhos; ou só páginas. Pura. */
export function sequencia(cat: TvCatalogo | null, prog: TvProgramacao): TvPasso[] {
  const out: TvPasso[] = [];
  for (const p of paginasDoCatalogo(cat, prog.cardsPorTela)) {
    // tv-loja-v9: sem as páginas por marca (dono: "esse estilo aqui pode retirar"); só a tela de cada aparelho
    for (const m of p.modelos) out.push({ tipo: 'modelo', m, seg: prog.segModelo });
  }
  return out;
}

function Parear({ onToken }: { onToken: (t: string) => void }) {
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const parear = async (c = codigo) => {
    const code = codigoNormal(c);
    if (code.length !== 7) { setErro('O código tem 6 números.'); return; }
    setOcupado(true); setErro('');
    try { const r = await pdvDisplayService.pairDisplay(code); onToken(r.token); } catch { setErro('Código expirado ou inválido. Gere outro em Admin → Displays Android.'); }
    setOcupado(false);
  };
  return (
    <div style={{ position: 'absolute', left: 560, top: 300, width: 800, background: '#FFFFFF', borderRadius: 28, padding: 48, boxSizing: 'border-box', textAlign: 'center', boxShadow: '0 16px 40px rgba(11,27,143,0.15)' }}>
      <div style={{ fontSize: 46, fontWeight: 900 }}>📺 Parear esta TV</div>
      <div style={{ fontSize: 24, marginTop: 12, color: CINZA }}>No sistema: Admin → Displays Android → esta TV → Gerar código</div>
      <input autoFocus inputMode="numeric" value={codigo} onChange={(e) => setCodigo(codigoNormal(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') void parear(); }}
        placeholder="000-000" style={{ marginTop: 32, width: 420, fontSize: 72, fontWeight: 900, textAlign: 'center', letterSpacing: '0.12em', border: `4px solid ${AZUL}`, borderRadius: 20, padding: '12px 0', color: AZUL }} />
      <div><button type="button" disabled={ocupado} onClick={() => { void parear(); }} style={{ marginTop: 28, fontSize: 34, fontWeight: 900, color: '#FFFFFF', background: '#F57C00', border: 0, borderRadius: 18, padding: '16px 56px' }}>{ocupado ? 'Pareando…' : 'Parear'}</button></div>
      {erro && <div style={{ marginTop: 20, fontSize: 24, fontWeight: 800, color: '#C62828' }}>{erro}</div>}
    </div>
  );
}

/** Qual passo da sequência está no ar neste segundo (ciclo contínuo pelo relógio). Pura. */
export function passoNoRelogio(seq: TvPasso[], segundos: number): TvPasso | null {
  if (!seq.length) return null;
  const ciclo = seq.reduce((t, p) => t + Math.max(1, p.seg), 0);
  let r = ((segundos % ciclo) + ciclo) % ciclo;
  for (const p of seq) { const d = Math.max(1, p.seg); if (r < d) return p; r -= d; }
  return seq[0];
}

export default function TvLojaPage() {
  const escala = usePalco();
  // tv-loja-v6 (dono: "no painel de admin, simule a tv para eu ver o que está passando lá"): /tv?previa=1&tela=<id> mostra o mesmo
  // que a TV sem parear (o painel abre num quadro). A rotação é pelo relógio, então a prévia e as TVs mostram a mesma tela ao mesmo tempo.
  // tv-loja-v13: /tv?ficha=<id do modelo>&render=1 → só a ficha desse modelo (o servidor da loja tira a foto e vira o blueprint)
  const fichaRender = new URLSearchParams(window.location.search).get('ficha') || '';
  const previa = new URLSearchParams(window.location.search).get('previa') === '1' || !!fichaRender;
  const telaPrevia = previa ? (new URLSearchParams(window.location.search).get('tela') || '') : '';
  const [token, setToken] = useState(() => (previa ? 'previa' : lerToken()));
  const [telaId, setTelaId] = useState('');
  const trocarToken = (t: string) => { gravarToken(t); setToken(t); };
  // a Telma pareia sozinha abrindo /tv?parear=000-000
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('parear');
    if (!p) return;
    window.history.replaceState(null, '', '/tv');
    void pdvDisplayService.pairDisplay(codigoNormal(p)).then((r) => trocarToken(r.token)).catch(() => { /* fica na tela de parear */ });
  }, []);
  useEffect(() => {
    if (previa) { setTelaId(telaPrevia); return undefined; }
    if (!token) { setTelaId(''); return undefined; }
    let vivo = true;
    const ler = async () => {
      try { const st = await pdvDisplayService.getDisplayState(token); if (vivo) setTelaId(String(st.display?.id || '')); }
      catch (e) { const t = String(e instanceof Error ? e.message : e).toLowerCase(); if (vivo && /(401|403|404|revogad|invalid|inválid)/.test(t)) trocarToken(''); }
    };
    void ler(); const t = setInterval(ler, 60000);
    return () => { vivo = false; clearInterval(t); };
  }, [token]);
  const [cat, setCat] = useState<TvCatalogo | null>(null);
  const [estado, setEstado] = useState<TvEstado | null>(null);
  const telaRef = React.useRef('');
  telaRef.current = telaId;

  useEffect(() => {
    document.title = 'TV da loja · Mercado do Vale';
    const link = document.createElement('link'); link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800;900&display=swap';
    document.head.appendChild(link);
    document.body.style.margin = '0'; document.body.style.background = '#000'; document.body.style.overflow = 'hidden'; if (!previa) document.body.style.cursor = 'none'; // o controle remoto não usa mouse
    let vivo = true;
    const carregar = async () => { try { const c = await vpsClient.get<TvCatalogo>('/public/tv/catalogo', { timeoutMs: 30000 }); if (vivo) setCat(c); } catch { /* mantém o último */ } };
    const lerEstado = async () => { try { const e = await vpsClient.get<TvEstado>(`/public/tv/estado?tela=${encodeURIComponent(telaRef.current)}`, { timeoutMs: 8000 }); if (vivo) setEstado(e); } catch { /* mantém */ } };
    void carregar(); void lerEstado();
    // tv-loja-v3: programação nova chega em até 2 min
    const a = setInterval(carregar, 2 * 60e3); const b = setInterval(lerEstado, 3000);
    // recarrega a página 1x por dia de madrugada: pega versão nova do site sem mexer na TV
    const c = setInterval(() => { const h = new Date().getHours(); if (h === 4) window.location.reload(); }, 60 * 60e3);
    return () => { vivo = false; clearInterval(a); clearInterval(b); clearInterval(c); link.remove(); };
  }, []);

  const prog = useMemo(() => ({ ...PROG_PADRAO, ...(cat?.programacao || {}) }), [cat]);
  const visivel = useMemo(() => filtrarCatalogo(cat, prog), [cat, prog]);
  const seq = useMemo(() => sequencia(visivel, prog), [visivel, prog]);
  // rotação pelo relógio (igual em todas as TVs e na prévia do painel): posição = segundos desde 00:00 dentro do ciclo
  const [agoraS, setAgoraS] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => { const t = setInterval(() => setAgoraS(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(t); }, []);
  const passo = useMemo(() => passoNoRelogio(seq, agoraS), [seq, agoraS]);

  // o operador escolheu um aparelho no admin: mostra ele (mesmo escondido da rotação) até voltar ao catálogo
  const [videoVisto, setVideoVisto] = useState('');
  const escolhido = estado?.modo === 'modelo' && cat ? cat.marcas.flatMap((b) => b.modelos).find((m) => m.id === estado.modelo) : undefined;
  const modelo = escolhido || (passo?.tipo === 'modelo' ? passo.m : undefined);
  const comparados = estado?.modo === 'comparar' && cat ? (estado.modelos || []).map((id) => cat.marcas.flatMap((b) => b.modelos).find((m) => m.id === id)).filter((m): m is TvModelo => !!m) : [];
  const pagina = passo?.tipo === 'pagina' ? passo.pagina : undefined;

  const modeloFicha = fichaRender && cat ? cat.marcas.flatMap((b) => b.modelos).find((m) => m.modeloDbId === fichaRender) : undefined;
  if (fichaRender) {
    return (
      <div style={{ position: 'fixed', inset: 0, background: '#000' }} data-tv-loja data-tv-pronto={modeloFicha ? '1' : cat ? 'sem-modelo' : ''} data-tv-hash={modeloFicha?.blueprintHash || ''}>
        <div style={{ width: 1920, height: 1080, position: 'relative', overflow: 'hidden', fontFamily: 'Inter, system-ui, sans-serif', color: AZUL, background: '#C6E4FA' }}>
          {cat && modeloFicha ? <Especificacoes m={modeloFicha} cat={cat} semClima /> : null}
        </div>
      </div>
    );
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }} data-tv-loja>
      <div style={{ width: 1920, height: 1080, flex: 'none', transform: `scale(${escala})`, position: 'relative', overflow: 'hidden', fontFamily: 'Inter, system-ui, sans-serif', color: AZUL, background: '#C6E4FA' }}>
        {!token ? <><img src="/tv-loja-arte/fundo-natal-modelo.webp" alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /><Parear onToken={trocarToken} /></>
          : cat && escolhido && estado?.exibir === 'video' && escolhido.video && videoVisto !== `${estado.modelo}:${estado.ate}` ? <VideoAparelho key={`v${estado.ate}`} m={escolhido} onFim={() => setVideoVisto(`${estado?.modelo}:${estado?.ate}`)} />
          : cat && escolhido && estado?.exibir === 'specs' ? <Especificacoes key={`s${escolhido.id}`} m={escolhido} cat={cat} />
          : cat && comparados.length >= 2 ? <Comparar key={`c${estado?.ate}`} ms={comparados} />
          : cat && modelo ? <Modelo key={modelo.id} m={modelo} destaques={prog.destaques || []} cat={cat} />
          : visivel && pagina ? <Catalogo cat={visivel} pagina={pagina} porTela={prog.cardsPorTela} destaques={prog.destaques || []} />
          : <img src="/tv-loja-arte/fundo-natal-modelo.webp" alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
      </div>
    </div>
  );
}
