import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Download, Images, Keyboard, Loader2, Monitor, Plus, QrCode, ScanLine, Trash2, Type } from 'lucide-react';
import { vpsClient } from '@/services/vpsClient';
import { abrirCameraTraseira, imageDataFrom, lerTodosCodigosDaFoto, loadBarcodeDecoder, recorteDoMeio } from '@/services/barcodeScanner';
import { CameraControles } from '@/components/ui/CameraControles'; // camera-perto-v1
import { juntarLeituras, lerEtiqueta } from '@/services/deviceIdentifiers.mjs';
import { lerTexto, quadroDeArquivo, quadroParaTexto } from '@/services/textScanner';
import { EtiquetaTextoPainel, type LeituraEtiqueta, type PapelEtiqueta } from '@/components/ui/EtiquetaTextoPainel';

// leitor-pc-v1 (11/12/2026). Dono: "quero que ele [o celular] se transforme em um leitor como se fosse um acoplado no usb do pc".
// A câmera fica lendo sem parar; cada código lido vai para o PC escolhido, onde o programa "Leitor MdV" digita e dá Enter.
// "Ler texto" (etiqueta-texto-v1) lê a etiqueta escrita e você escolhe o que mandar.
type Pc = { id: number; nome: string; online: boolean; vistoHaSeg: number | null };
type Enviado = { valor: string; em: number; estado: 'enviando' | 'entregue' | 'fila' | 'erro'; erro?: string };
const RE_VALOR = /^[\x20-\x7E]{1,80}$/;
// leitor-pc-qr-v1: QR do PC = link do admin com o código ("…/admin/leitor-pc?parear=123456")
const RE_QR_PAREAR = /\/admin\/leitor-pc\?parear=(\d{6})\b/;
const codigoDaUrl = () => { try { return (new URLSearchParams(window.location.search).get('parear') || '').replace(/\D/g, '').slice(0, 6); } catch { return ''; } };
const PAPEIS: PapelEtiqueta[] = ['imei1', 'imei2', 'serial', 'ean'];
const guardado = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* navegador sem armazenamento */ } };
const erroTexto = (e: unknown) => { const t = e instanceof Error ? e.message : String(e); const d = t.split(' — ').slice(1).join(' — '); try { return JSON.parse(d).error || d || t; } catch { return d || t; } };

function bip() {
  try {
    const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    const ctx = new Ctx(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = 1800; g.gain.value = 0.15; o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.09);
    o.onended = () => { void ctx.close(); };
  } catch { /* sem som */ }
  try { navigator.vibrate?.(60); } catch { /* sem vibração */ }
}

export default function LeitorPcPage() {
  const [pcs, setPcs] = useState<Pc[]>([]);
  const [pcId, setPcId] = useState<number | null>(() => Number(guardado('leitorPc.pc')) || null);
  const [carregando, setCarregando] = useState(true);
  const [parear, setParear] = useState(() => codigoDaUrl().length === 6);
  const [codigo, setCodigo] = useState(codigoDaUrl);
  const [nomePc, setNomePc] = useState('');
  const [msg, setMsg] = useState('');
  const [enviados, setEnviados] = useState<Enviado[]>([]);
  const [camera, setCamera] = useState(false);
  const [status, setStatus] = useState<'parado' | 'abrindo' | 'lendo' | 'texto' | 'semcamera'>('parado');
  const [leitura, setLeitura] = useState<LeituraEtiqueta | null>(null);
  const [digitado, setDigitado] = useState('');
  const [deviceId, setDeviceId] = useState<string | undefined>(undefined); // camera-perto-v1
  const [streamAtual, setStreamAtual] = useState<MediaStream | null>(null);
  const fotoRef = useRef<HTMLInputElement>(null); // foto-etiqueta-v1
  const [lendoFoto, setLendoFoto] = useState(false);
  const galeriaRef = useRef<HTMLInputElement>(null); // leitor-pc-campos-v1: foto já tirada
  const [semTela, setSemTela] = useState<Record<PapelEtiqueta, string> | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const hitsRef = useRef<Map<string, number>>(new Map());
  const ultimoRef = useRef<{ valor: string; em: number }>({ valor: '', em: 0 });
  const pcRef = useRef<number | null>(pcId);
  pcRef.current = pcId;
  const leituraAberta = useRef(false);
  leituraAberta.current = !!leitura;

  const carregarPcs = useCallback(async () => {
    try {
      const r = await vpsClient.get<{ pcs: Pc[] }>('/admin/leitor-pc/pcs');
      setPcs(r.pcs);
      if (r.pcs.length && !r.pcs.some(p => p.id === pcRef.current)) { setPcId(r.pcs[0].id); guardar('leitorPc.pc', String(r.pcs[0].id)); }
    } catch (e) { setMsg(erroTexto(e)); } finally { setCarregando(false); }
  }, []);
  useEffect(() => { void carregarPcs(); const t = window.setInterval(() => { void carregarPcs(); }, 20000); return () => window.clearInterval(t); }, [carregarPcs]);

  const enviar = useCallback(async (valor: string) => {
    const v = String(valor).trim();
    const pc = pcRef.current;
    if (!pc) { setMsg('Escolha o PC primeiro (ou pareie um).'); return; }
    if (!RE_VALOR.test(v)) { setMsg('Esse valor tem caractere que o PC não digita.'); return; }
    bip();
    const em = Date.now();
    setEnviados(l => [{ valor: v, em, estado: 'enviando' as const }, ...l].slice(0, 30));
    const marcar = (e: Partial<Enviado>) => setEnviados(l => l.map(x => (x.em === em && x.valor === v ? { ...x, ...e } : x)));
    try {
      const r = await vpsClient.post<{ ok: boolean; entregue: boolean }>('/admin/leitor-pc/enviar', { pc, valor: v }, { timeoutMs: 15000 });
      marcar({ estado: r.entregue ? 'entregue' : 'fila' });
    } catch (e) { marcar({ estado: 'erro', erro: erroTexto(e) }); }
  }, []);

  // câmera lendo sem parar: o mesmo código lido 2 vezes vai para o PC; o mesmo valor só de novo depois de 4 s
  useEffect(() => {
    if (!camera) return undefined;
    let cancelado = false; let timer: number | undefined; let ocupado = false; let quadroN = 0;
    const tick = async () => {
      if (cancelado) return;
      const video = videoRef.current;
      if (!ocupado && video && video.readyState >= 2 && !leituraAberta.current) {
        ocupado = true;
        try {
          const decode = await loadBarcodeDecoder();
          const quadro = (quadroN++ % 2) ? recorteDoMeio(video) : imageDataFrom(video, video.videoWidth, video.videoHeight, 1600); // camera-perto-v1
          const lidos = quadro && !cancelado ? await decode(quadro) : [];
          for (const { text } of lidos) {
            const v = String(text).trim();
            if (!v) continue;
            const qr = RE_QR_PAREAR.exec(v);
            if (qr) { if (ultimoRef.current.valor !== v) { ultimoRef.current = { valor: v, em: Date.now() }; bip(); setCodigo(qr[1]); setParear(true); setMsg('QR de pareamento lido: confira o nome e toque em Parear.'); } continue; }
            const n = (hitsRef.current.get(v) || 0) + 1; hitsRef.current.set(v, n);
            const ult = ultimoRef.current;
            if (n >= 2 && !(ult.valor === v && Date.now() - ult.em < 4000)) { ultimoRef.current = { valor: v, em: Date.now() }; hitsRef.current.clear(); void enviar(v); }
          }
        } catch { /* quadro ruim */ } finally { ocupado = false; }
      }
      timer = window.setTimeout(tick, 200);
    };
    (async () => {
      setStatus('abrindo');
      void loadBarcodeDecoder().catch(() => {});
      try {
        const stream = await abrirCameraTraseira(deviceId); // camera-perto-v1: foco contínuo, zoom 2x, resolução maior
        if (cancelado) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream; setStreamAtual(stream);
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}); }
        setStatus('lendo'); void tick();
      } catch { setStatus('semcamera'); setMsg('Não consegui abrir a câmera. Libere a câmera para o site nas configurações do navegador.'); }
    })();
    return () => { cancelado = true; if (timer) window.clearTimeout(timer); streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; setStatus('parado'); };
  }, [camera, enviar, deviceId]);

  const lerTextoAgora = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    setStatus('texto'); setMsg('');
    try { setLeitura(lerEtiqueta(await lerTexto(quadroParaTexto(video, video.videoWidth, video.videoHeight) as HTMLCanvasElement)) as LeituraEtiqueta); }
    catch { setMsg('Não consegui ler o texto. Tente de novo.'); }
    setStatus('lendo');
  };

  // foto-etiqueta-v1 (dono: "quase 50 cm da imagem e fica borrado e não lê"): a câmera do próprio celular foca de perto e tira a foto
  // em resolução cheia; o site lê todos os códigos de barras e o texto dela e mostra IMEI 1, IMEI 2, serial e EAN para conferir.
  const lerFoto = async (file: File | undefined) => {
    if (!file) return;
    setLendoFoto(true); setMsg(''); setLeitura(null);
    try {
      const [codigos, texto] = await Promise.all([
        lerTodosCodigosDaFoto(file).catch(() => []),
        quadroDeArquivo(file, 3000).then(q => (q ? lerTexto(q) : '')).catch(() => ''),
      ]);
      const r = juntarLeituras(codigos, texto) as LeituraEtiqueta;
      if (!r.candidatos.length) {
        const outros = codigos.map(c => c.text).filter(t => RE_VALOR.test(t));
        if (outros.length) r.candidatos = outros.map(valor => ({ valor, tipo: 'código' }));
      }
      setLeitura(r);
    } catch { setMsg('Não consegui ler a foto. Tente de novo, mais perto e com boa luz.'); }
    setLendoFoto(false);
  };

  // leitor-pc-campos-v1 (dono: "os campos devem ser interligados como imei1 = imei 1"): a etiqueta vai inteira para a tela do MdV
  // aberta no PC (mesmo login) e cada valor cai no seu campo. Sem tela aberta, a leitura fica aqui para mandar de novo ou digitar.
  const mandarParaTela = async (e: Record<PapelEtiqueta, string>) => {
    setMsg(''); setSemTela(null);
    try {
      const r = await vpsClient.post<{ ok: boolean; telas: number }>('/admin/leitor-pc/etiqueta', e, { timeoutMs: 15000 });
      const resumo = PAPEIS.filter(p => e[p]).map(p => e[p]).join(' · ');
      bip();
      if (!r.telas) { setSemTela(e); setMsg('Nenhuma tela do MdV aberta no PC agora. Abra a tela no PC (ex.: Entrada → Bipar) e toque em "Mandar de novo".'); return; }
      setLeitura(null);
      setEnviados(l => [{ valor: resumo, em: Date.now(), estado: 'entregue' as const }, ...l].slice(0, 30));
      setMsg(`✅ Mandei para a tela do MdV (${r.telas === 1 ? '1 tela aberta' : `${r.telas} telas abertas`}).`);
    } catch (err) { setMsg(erroTexto(err)); }
  };
  const digitarNoPc = async (e: Record<PapelEtiqueta, string>) => { setSemTela(null); setLeitura(null); for (const p of PAPEIS) if (e[p]) { await enviar(e[p]); await new Promise(ok => setTimeout(ok, 400)); } };

  const fazerPareamento = async () => {
    setMsg('');
    try {
      const r = await vpsClient.post<{ ok: boolean; pc: { id: number; nome: string } }>('/admin/leitor-pc/parear', { codigo, nome: nomePc });
      setParear(false); setCodigo(''); setNomePc(''); setPcId(r.pc.id); guardar('leitorPc.pc', String(r.pc.id));
      try { if (codigoDaUrl()) window.history.replaceState(null, '', window.location.pathname); } catch { /* sem histórico */ }
      setMsg(`✅ ${r.pc.nome} pareado.`); await carregarPcs();
    } catch (e) { setMsg(erroTexto(e)); }
  };
  const removerPc = async (pc: Pc) => {
    if (!window.confirm(`Desparear ${pc.nome}? Ele para de receber os códigos.`)) return;
    try { await vpsClient.post('/admin/leitor-pc/remover', { pc: pc.id }); await carregarPcs(); } catch (e) { setMsg(erroTexto(e)); }
  };

  const pcAtual = pcs.find(p => p.id === pcId) || null;
  return (
    <div className="mx-auto max-w-xl space-y-4 p-3 md:p-6" data-leitor-pc>
      <div className="flex items-center gap-2">
        <ScanLine className="text-blue-600" size={24} />
        <h1 className="text-xl font-bold">Leitor do PC</h1>
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-300">O celular lê o código e o PC digita, como um leitor USB. No PC precisa estar aberto o programa <b>Leitor MdV</b> (ícone perto do relógio).</p>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {carregando && <Loader2 className="animate-spin" size={18} />}
          {pcs.map(pc => (
            <button key={pc.id} type="button" onClick={() => { setPcId(pc.id); guardar('leitorPc.pc', String(pc.id)); }}
              className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${pc.id === pcId ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-800 dark:bg-slate-800 dark:text-slate-100'}`}>
              <span className={`h-2.5 w-2.5 rounded-full ${pc.online ? 'bg-emerald-400' : 'bg-rose-400'}`} title={pc.online ? 'Ligado' : 'Desligado'} />
              <Monitor size={16} /> {pc.nome}
            </button>
          ))}
          <button type="button" onClick={() => setParear(v => !v)} className="flex min-h-[44px] items-center gap-1 rounded-xl border border-dashed border-slate-400 px-3 text-sm"><Plus size={16} /> Parear PC</button>
        </div>
        {pcAtual && !pcAtual.online && <p className="text-xs text-rose-600">⚠️ {pcAtual.nome} está desligado ou com o Leitor MdV fechado. O código fica guardado por 2 minutos.</p>}
        {parear && (
          <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-sm">{codigo.length === 6 ? <>Parear o PC do código <b>{codigo}</b>? Dê um nome e toque em Parear.</> : <>Aponte a câmera do celular para o <b>QR</b> que aparece no PC (ou digite o código de 6 números).</>}</p>
            <input inputMode="numeric" maxLength={6} value={codigo} onChange={e => setCodigo(e.target.value.replace(/\D/g, ''))} placeholder="Código de 6 números" className="h-12 w-full rounded-lg border px-3 text-lg tracking-widest text-slate-900" />
            <input value={nomePc} onChange={e => setNomePc(e.target.value)} maxLength={60} placeholder="Nome do PC (ex.: Caixa da loja)" className="h-11 w-full rounded-lg border px-3 text-slate-900" />
            <button type="button" disabled={codigo.length !== 6} onClick={() => { void fazerPareamento(); }} className="h-11 w-full rounded-lg bg-blue-600 font-semibold text-white disabled:opacity-50">Parear</button>
          </div>
        )}
      </div>

      {msg && <p className="text-sm text-amber-700 dark:text-amber-300">{msg}</p>}

      <div className="flex gap-2">
      <button type="button" disabled={lendoFoto} onClick={() => fotoRef.current?.click()} className="flex h-16 flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 text-lg font-bold text-white disabled:opacity-50" data-foto-etiqueta>
        {lendoFoto ? <><Loader2 className="animate-spin" size={22} /> Lendo a foto…</> : <><Camera size={24} /> Foto da etiqueta (de perto)</>}
      </button>
      <button type="button" disabled={lendoFoto} onClick={() => galeriaRef.current?.click()} className="flex h-16 w-24 flex-col items-center justify-center rounded-2xl border border-emerald-600 text-xs font-bold text-emerald-700 disabled:opacity-50 dark:text-emerald-300" data-foto-galeria>
        <Images size={22} /> Galeria
      </button>
      </div>
      <input ref={fotoRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { void lerFoto(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={galeriaRef} type="file" accept="image/*" className="hidden" onChange={e => { void lerFoto(e.target.files?.[0]); e.target.value = ''; }} />
      {semTela && (
        <div className="flex gap-2">
          <button type="button" onClick={() => { void mandarParaTela(semTela); }} className="h-11 flex-1 rounded-lg bg-blue-600 text-sm font-semibold text-white">Mandar de novo</button>
          <button type="button" disabled={!pcId} onClick={() => { void digitarNoPc(semTela); }} className="h-11 flex-1 rounded-lg bg-slate-700 text-sm font-semibold text-white disabled:opacity-50">Digitar no PC (Leitor MdV)</button>
        </div>
      )}
      {!camera && leitura && (
        <div className="rounded-2xl bg-black p-3 text-white">
          <EtiquetaTextoPainel leitura={leitura} papeis={PAPEIS} rotuloUsar="Mandar para a tela do MdV"
            onLerDeNovo={() => { setLeitura(null); fotoRef.current?.click(); }}
            onUsar={e => { void mandarParaTela(e); }} />
          <p className="mt-2 text-xs text-white/60">Cada valor cai no seu campo da tela do MdV aberta no PC (IMEI 1 no IMEI 1, IMEI 2 no IMEI 2, serial e EAN).</p>
        </div>
      )}
      {!camera ? (
        <button type="button" disabled={!pcId} onClick={() => setCamera(true)} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 text-base font-bold text-white disabled:opacity-50">
          <ScanLine size={22} /> Ler ao vivo (código de barras)
        </button>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-black text-white">
          <div className="relative aspect-[4/3]">
            <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
            {status === 'lendo' && !leitura && <CameraControles stream={streamAtual} onTrocar={setDeviceId} />}
            {status === 'lendo' && !leitura && <div className="pointer-events-none absolute inset-x-6 top-1/2 h-28 -translate-y-1/2 rounded-2xl border-2 border-white/80"><div className="absolute inset-x-3 top-1/2 h-0.5 animate-pulse bg-red-500" /></div>}
            {(status === 'abrindo' || status === 'texto') && <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/40 px-6 text-center text-sm"><Loader2 className="animate-spin" size={20} /> {status === 'texto' ? 'Lendo o texto… (na primeira vez baixa o leitor, ~7 MB)' : 'Abrindo a câmera…'}</div>}
          </div>
          <div className="space-y-2 p-3">
            {leitura ? (
              <EtiquetaTextoPainel leitura={leitura} papeis={PAPEIS} rotuloUsar="Mandar para a tela do MdV"
                onLerDeNovo={() => { setLeitura(null); void lerTextoAgora(); }}
                onUsar={e => { void mandarParaTela(e); }} />
            ) : (
              <div className="flex gap-2">
                <button type="button" onClick={() => { void lerTextoAgora(); }} className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold"><Type size={18} /> Ler texto</button>
                <button type="button" onClick={() => setCamera(false)} className="min-h-[48px] rounded-xl bg-white/10 px-4 text-sm font-semibold">Parar</button>
              </div>
            )}
            {leitura && <p className="text-xs text-white/60">Cada valor cai no seu campo da tela do MdV aberta no PC (IMEI 1 no IMEI 1, IMEI 2 no IMEI 2, serial e EAN).</p>}
          </div>
        </div>
      )}

      <form onSubmit={e => { e.preventDefault(); if (digitado.trim()) { void enviar(digitado); setDigitado(''); } }} className="flex gap-2">
        <div className="relative flex-1"><Keyboard className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input value={digitado} onChange={e => setDigitado(e.target.value)} maxLength={80} placeholder="Digitar e mandar" className="h-11 w-full rounded-lg border pl-10 pr-3 text-slate-900" /></div>
        <button type="submit" disabled={!pcId || !digitado.trim()} className="h-11 rounded-lg bg-slate-800 px-4 font-semibold text-white disabled:opacity-50">Mandar</button>
      </form>

      {enviados.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-slate-500">Últimos enviados</p>
          {enviados.map(x => (
            <div key={`${x.em}-${x.valor}`} className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-800">
              <span className="font-mono text-sm">{x.valor}</span>
              <span className="text-xs">{x.estado === 'entregue' ? (x.valor.includes(' · ') || x.valor.length > 20 ? '✅ na tela' : '✅ digitado') : x.estado === 'fila' ? '⏳ esperando o PC' : x.estado === 'erro' ? `❌ ${x.erro || ''}` : '…'}</span>
            </div>
          ))}
        </div>
      )}

      <details className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700" open={!carregando && pcs.length === 0}>
        <summary className="cursor-pointer font-semibold"><QrCode className="mr-1 inline" size={16} /> Como colocar um PC novo</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>No PC, baixe e abra o instalador: <a href="/leitor-pc/Instalar%20Leitor%20MdV.bat" download className="inline-flex items-center gap-1 font-semibold text-blue-600 underline"><Download size={14} /> Instalar Leitor MdV.bat</a> (dois cliques; se o Windows avisar, "Mais informações" → "Executar assim mesmo").</li>
          <li>Abre uma janela com um <b>QR</b>. No celular, aponte a câmera para ele (a câmera do próprio celular ou o "Começar a ler" desta página).</li>
          <li>Abre esta página com o código preenchido: dê um nome ao PC e toque em <b>Parear</b>.</li>
          <li>Pronto: o ícone perto do relógio fica verde. O programa abre sozinho quando o Windows liga e se atualiza sozinho.</li>
        </ol>
        <p className="mt-2 text-xs text-slate-500">Celular novo não precisa parear: qualquer celular logado no admin vê os PCs pareados.</p>
      </details>

      {pcs.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-500">PCs pareados</summary>
          {pcs.map(pc => (
            <div key={pc.id} className="mt-1 flex items-center justify-between">
              <span>{pc.nome} {pc.online ? '🟢' : '🔴'}</span>
              <button type="button" onClick={() => { void removerPc(pc); }} className="flex items-center gap-1 text-rose-600"><Trash2 size={14} /> Desparear</button>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
