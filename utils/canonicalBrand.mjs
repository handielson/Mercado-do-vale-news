// marca-unica-v1 (30/12/2026, dono: "tire qualquer escrita errada"; "sim" para corrigir sozinho na importação): a marca que vem do Bling
// ou é digitada no cadastro cai sempre na marca certa. Genérico/Importado/Diversos/sem marca → Genérica; Poco/Redmi/Mi → Xiaomi;
// "Iphone" em acessório → Genérica (não é original), em aparelho → Apple. Qualquer outra marca passa como veio.
const chave = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const GENERICA = /^(marca )?(gene?ric[oa]?s?|generic|importad[oa]s?|diversos?|sem marca|no brand|nao se aplica|na)$/;
const XIAOMI = /^(xiaomi )?(poco(phone|fone)?|redmi|mi|xiaomi|xiomi|xaomi)$/;

export function canonicalBrand(brand, productName = '') {
    const original = String(brand ?? '').trim();
    const k = chave(original);
    if (!k) return original;
    if (GENERICA.test(k)) return 'Genérica';
    if (XIAOMI.test(k)) return 'Xiaomi';
    if (/^(apple )?iphone$/.test(k)) return /^(celular |smartphone |apple )*iphone\b/.test(chave(productName)) ? 'Apple' : 'Genérica';
    return original;
}
