// leitor-pc-campos-v1 (11/12/2026). Dono: "os campos devem ser interligados como imei1 = imei 1 e assim por diante".
// O celular manda a etiqueta (IMEI 1, IMEI 2, serial, EAN) e a tela do MdV aberta no PC, com o mesmo login, preenche cada campo.
// Primeiro a tela avisa quem quiser tratar (evento "mdv-leitor-etiqueta", ex.: Entrada → Bipar); se ninguém tratar,
// preenche os campos marcados com data-leitor="imei1|imei2|serial|ean" (ou com id/nome parecido).
export type PapelTela = 'imei1' | 'imei2' | 'serial' | 'ean';
export type PacoteEtiqueta = { id: number } & Partial<Record<PapelTela, string>>;
export const PAPEIS_TELA: PapelTela[] = ['imei1', 'imei2', 'serial', 'ean'];
export const EVENTO_ETIQUETA = 'mdv-leitor-etiqueta';

const ROTULO: Record<PapelTela, string> = { imei1: 'IMEI 1', imei2: 'IMEI 2', serial: 'Serial', ean: 'EAN' };
export const rotuloPapel = (p: PapelTela) => ROTULO[p];

const norm = (t: string | null | undefined) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Que papel este campo tem? data-leitor manda; depois id/nome ("manual-imei1", "imei_2", "serial", "gtin"…). */
export function papelDoCampo(el: { getAttribute(n: string): string | null; id?: string; name?: string }): PapelTela | null {
  const marcado = el.getAttribute('data-leitor');
  if (marcado && (PAPEIS_TELA as string[]).includes(marcado)) return marcado as PapelTela;
  const t = norm(el.id) + ' ' + norm(el.name);
  if (/imei2/.test(t)) return 'imei2';
  if (/imei1|imei(?!\d)/.test(t)) return 'imei1';
  if (/serial|numerodeserie|serialnumber/.test(t)) return 'serial';
  const cru = `${el.id || ''} ${el.name || ''}`.toLowerCase();
  if (/(^|[^a-z])(ean|gtin)([^a-z]|$)|codigodebarras|barcode/.test(cru + ' ' + t)) return 'ean';
  return null;
}

function visivel(el: HTMLElement) {
  if ((el as HTMLInputElement).disabled || (el as HTMLInputElement).readOnly) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/** Escreve no input do React (setter nativo + evento input, para o onChange rodar). */
export function escreverNoCampo(el: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (setter) setter.call(el, valor); else el.value = valor;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Preenche a tela: um campo por papel (o primeiro visível). Devolve os papéis preenchidos. */
export function preencherTela(pacote: PacoteEtiqueta, raiz: ParentNode = document): PapelTela[] {
  const usados = new Set<HTMLInputElement>();
  const feitos: PapelTela[] = [];
  const campos = Array.from(raiz.querySelectorAll<HTMLInputElement>('input')).filter(el => !['hidden', 'file', 'checkbox', 'radio', 'button', 'submit'].includes(el.type) && visivel(el));
  for (const p of PAPEIS_TELA) {
    const v = pacote[p];
    if (!v) continue;
    const el = campos.find(c => !usados.has(c) && papelDoCampo(c) === p);
    if (!el) continue;
    usados.add(el);
    escreverNoCampo(el, v);
    feitos.push(p);
  }
  return feitos;
}

// leitor-pc-tipo-v1: IMEI só com 15 dígitos válidos (Luhn), EAN só código de barras válido; o resto fica de fora do campo.
const soDigitos = (v: string) => /^\d+$/.test(v);
function luhn(v: string) { let t = 0; for (let i = 0; i < v.length; i++) { let d = Number(v[v.length - 1 - i]); if (i % 2) { d *= 2; if (d > 9) d -= 9; } t += d; } return t % 10 === 0; }
function gtin(v: string) { if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(v)) return false; const d = v.split('').map(Number); const c = d.pop()!; const s = d.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0); return (10 - (s % 10)) % 10 === c; }
export function valorDoPapel(p: PapelTela, v: string): boolean {
  if (p === 'imei1' || p === 'imei2') return /^\d{15}$/.test(v) && luhn(v);
  if (p === 'ean') return soDigitos(v) && gtin(v);
  return !(/^\d{15}$/.test(v) && luhn(v));
}
export function limparPacote(pacote: PacoteEtiqueta): { pacote: PacoteEtiqueta; recusados: PapelTela[] } {
  const out: PacoteEtiqueta = { id: pacote.id };
  const recusados: PapelTela[] = [];
  for (const p of PAPEIS_TELA) { const v = String(pacote[p] || '').trim(); if (!v) continue; if (valorDoPapel(p, v)) out[p] = v; else recusados.push(p); }
  return { pacote: out, recusados };
}

/** Avisa a tela; se ninguém tratar (preventDefault), preenche pelos campos. */
export function entregarPacote(pacote: PacoteEtiqueta): { tratado: boolean; preenchidos: PapelTela[] } {
  const ev = new CustomEvent(EVENTO_ETIQUETA, { detail: pacote, cancelable: true });
  window.dispatchEvent(ev);
  if (ev.defaultPrevented) return { tratado: true, preenchidos: PAPEIS_TELA.filter(p => pacote[p]) };
  const preenchidos = preencherTela(pacote);
  return { tratado: preenchidos.length > 0, preenchidos };
}
