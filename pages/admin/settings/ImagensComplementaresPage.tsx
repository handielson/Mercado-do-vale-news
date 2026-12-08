// imagens-complementares-v1 (08/12/2026, pedido do dono): "crie os campos para eu upar as fotos que precisa e se um dia quiser mudar
// é só mudar ela nesse local. Tipo C, V8 e outros". Imagens que complementam as fotos dos anúncios do Mercado Livre.
// Cada vaga: enviar/trocar a foto (a antiga fica no histórico, nada se apaga), ativar/desativar, ordem, quando usar.
// A equipe de anúncios (painel do CCE) coloca a imagem DEPOIS das fotos do produto quando o conector ou as palavras aparecem.
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Plus } from 'lucide-react';
import { errorText, imagensApi, medirImagem, type PainelImagens, type VagaImagem } from '@/components/imagensComplementares/imagensComplementaresApi';

const input = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm outline-none focus:border-blue-400';
const TIPOS_OK = ['image/jpeg', 'image/png', 'image/webp'];
const data = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

function Conectores({ todos, valor, onChange }: { todos: string[]; valor: string[]; onChange: (v: string[]) => void }) {
  return <div className="flex flex-wrap gap-1">{todos.map((c) => {
    const on = valor.includes(c);
    return <button key={c} type="button" onClick={() => onChange(on ? valor.filter((x) => x !== c) : [...valor, c])}
      className={`rounded-full border px-2 py-0.5 text-xs ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 text-slate-600'}`}>{c}</button>;
  })}</div>;
}

function Vaga({ v, p, onMudou }: { v: VagaImagem; p: PainelImagens; onMudou: (msg: string) => void }) {
  const [nome, setNome] = useState(v.nome);
  const [conectores, setConectores] = useState<string[]>(v.conectores);
  const [palavras, setPalavras] = useState(v.palavras.join(', '));
  const [ordem, setOrdem] = useState(String(v.ordem));
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [verHist, setVerHist] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);
  const run = async (fn: () => Promise<string>) => {
    setOcupado(true); setErro('');
    try { onMudou(await fn()); } catch (e) { setErro(errorText(e)); } finally { setOcupado(false); }
  };
  const mudou = nome !== v.nome || palavras !== v.palavras.join(', ') || ordem !== String(v.ordem) || conectores.join('|') !== v.conectores.join('|');
  const enviar = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      if (!TIPOS_OK.includes(file.type)) throw new Error('Envie JPG, PNG ou WEBP.');
      const m = await medirImagem(file);
      if (m.largura < p.minPx || m.altura < p.minPx) throw new Error(`Imagem pequena (${m.largura}×${m.altura} px): o Mercado Livre pede pelo menos ${p.minPx} px em cada lado. O ideal é ${p.recomendadoPx} px ou mais.`);
      if (v.url && !window.confirm(`Trocar a foto de ${v.nome}? A nova vale para os próximos anúncios. A atual fica guardada no histórico.`)) return 'Troca cancelada.';
      const r = await imagensApi.enviarFoto(v.id, file);
      return `${v.nome}: foto ${v.url ? 'trocada' : 'enviada'} (versão ${r.versao}, ${r.largura}×${r.altura} px).${r.aviso ? ` ${r.aviso}` : ''}`;
    });
    if (arquivo.current) arquivo.current.value = '';
  };
  return <div className={`grid gap-3 rounded-xl border p-3 sm:grid-cols-[160px_1fr] ${v.ativo ? 'bg-white' : 'bg-slate-50 opacity-70'}`}>
    <div className="space-y-2">
      <div className="flex h-40 w-40 items-center justify-center overflow-hidden rounded-lg border bg-slate-50">
        {v.url ? <img src={v.url} alt={`Imagem complementar ${v.nome}`} className="h-full w-full object-contain" /> : <span className="px-2 text-center text-xs text-slate-400">Sem foto ainda</span>}
      </div>
      <input ref={arquivo} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => enviar(e.target.files?.[0])} />
      <button type="button" disabled={ocupado} onClick={() => arquivo.current?.click()} className="inline-flex w-40 items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
        {ocupado ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImagePlus className="h-3 w-3" />}{v.url ? 'Trocar foto' : 'Enviar foto'}</button>
      {v.url && <div className="text-xs text-slate-500">Versão {v.versao}{v.largura ? ` · ${v.largura}×${v.altura}` : ''}{v.atualizadoEm ? <><br />{data(v.atualizadoEm)}</> : null}</div>}
    </div>
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_80px]">
        <label className="text-xs text-slate-600">Nome<input value={nome} onChange={(e) => setNome(e.target.value)} className={input} /></label>
        <label className="text-xs text-slate-600">Ordem<input value={ordem} onChange={(e) => setOrdem(e.target.value)} inputMode="numeric" className={input} /></label>
      </div>
      <div className="text-xs text-slate-600">Quando usar — conector no título ou nos atributos:</div>
      <Conectores todos={p.conectores} valor={conectores} onChange={setConectores} />
      <label className="block text-xs text-slate-600">e/ou palavras do título (separe por vírgula)<input value={palavras} onChange={(e) => setPalavras(e.target.value)} placeholder="ex.: veicular, turbo" className={input} /></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={ocupado || !mudou} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-30"
          onClick={() => run(async () => { await imagensApi.salvar(v.id, { nome, conectores, palavras, ordem }); return `${nome} salvo.`; })}>Salvar</button>
        <button type="button" disabled={ocupado} className="rounded-lg border px-3 py-1.5 text-xs"
          onClick={() => run(async () => { await imagensApi.salvar(v.id, { ativo: !v.ativo }); return v.ativo ? `${v.nome} desativada: sai dos próximos anúncios.` : `${v.nome} ativada.`; })}>{v.ativo ? 'Desativar' : 'Ativar'}</button>
        {v.historico.length > 1 && <button type="button" className="rounded-lg border px-3 py-1.5 text-xs" onClick={() => setVerHist(!verHist)}>Histórico ({v.historico.length})</button>}
        {!v.ativo && <span className="self-center text-xs font-semibold text-slate-500">desativada</span>}
      </div>
      {verHist && <div className="flex flex-wrap gap-2">{v.historico.map((h) => <div key={h.versao} className="w-24 space-y-1 text-center text-[11px] text-slate-500">
        <img src={h.url} alt={`Versão ${h.versao}`} className="h-20 w-24 rounded border object-contain" loading="lazy" />
        <div>v{h.versao} · {data(h.em)}</div>
        {h.url === v.url ? <div className="font-semibold text-emerald-700">em uso</div>
          : <button type="button" disabled={ocupado} className="rounded border px-1" onClick={() => run(async () => { await imagensApi.voltarVersao(v.id, h.versao); return `${v.nome}: voltou para a versão ${h.versao}.`; })}>Usar esta</button>}
      </div>)}</div>}
      {erro && <div className="text-xs text-red-600">{erro}</div>}
    </div>
  </div>;
}

export default function ImagensComplementaresPage() {
  const [p, setP] = useState<PainelImagens | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [novo, setNovo] = useState<{ nome: string; conectores: string[]; palavras: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const carregar = async () => { try { setP(await imagensApi.painel()); } catch (e) { setErro(errorText(e)); } };
  useEffect(() => { void carregar(); }, []);
  const ok = (msg: string) => { setAviso(msg); setErro(''); void carregar(); };
  const criar = async () => {
    if (!novo) return;
    setSalvando(true); setErro('');
    try { await imagensApi.criar(novo); setNovo(null); ok(`${novo.nome} criada. Agora envie a foto.`); } catch (e) { setErro(errorText(e)); } finally { setSalvando(false); }
  };
  if (!p) return <div className="p-6 text-sm text-slate-500">{erro || <><Loader2 className="inline h-4 w-4 animate-spin" /> Carregando...</>}</div>;
  return <div className="mx-auto max-w-5xl space-y-5 p-4">
    <div><div className="flex items-center gap-2"><ImagePlus className="h-5 w-5 text-slate-600" /><h1 className="text-xl font-semibold">Imagens complementares dos anúncios</h1></div>
      <p className="mt-1 text-sm text-slate-600">Imagens que entram depois das fotos do produto nos anúncios do Mercado Livre.</p>
      <p className="text-sm text-slate-600">Para mudar uma imagem, é só trocar a foto aqui: os próximos anúncios já usam a nova.</p></div>
    {erro && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
    {aviso && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{aviso}</div>}
    <div className="flex justify-end">
      <button type="button" onClick={() => setNovo({ nome: '', conectores: [], palavras: '' })} className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white"><Plus className="h-4 w-4" />Nova imagem</button>
    </div>
    {novo && <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50 p-3">
      <input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} placeholder="Nome (ex.: Carregador veicular)" className={input} autoFocus />
      <div className="text-xs text-slate-600">Quando usar — conector:</div>
      <Conectores todos={p.conectores} valor={novo.conectores} onChange={(c) => setNovo({ ...novo, conectores: c })} />
      <input value={novo.palavras} onChange={(e) => setNovo({ ...novo, palavras: e.target.value })} placeholder="e/ou palavras do título, separadas por vírgula" className={input} />
      <div className="flex gap-2"><button type="button" onClick={criar} disabled={salvando || !novo.nome.trim()} className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Criar</button>
        <button type="button" onClick={() => setNovo(null)} className="rounded-lg border px-3 py-1.5 text-sm">Cancelar</button></div>
    </div>}
    <div className="space-y-3">{p.vagas.map((v) => <Vaga key={`${v.id}-${v.versao}-${v.url}-${v.ativo}-${v.nome}-${v.ordem}-${v.palavras.join()}-${v.conectores.join()}`} v={v} p={p} onMudou={ok} />)}</div>
    <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
      <li>Formato: JPG, PNG ou WEBP; mínimo {p.minPx} px em cada lado (o ML pede); o ideal é {p.recomendadoPx} px ou mais.</li>
      <li>A foto do produto vem sempre primeiro; as complementares só ocupam as vagas que sobram (máximo 10 fotos no ML).</li>
      <li>Trocar a foto não apaga a antiga: fica no histórico e dá para voltar.</li>
      <li>Desativada não entra nos próximos anúncios.</li>
      <li>Anúncios já publicados não mudam sozinhos.</li>
    </ul>
  </div>;
}
