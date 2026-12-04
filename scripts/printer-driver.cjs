'use strict';
// printer-driver-v1: mesma interface do pdf-to-printer (print/getPrinters/getDefaultPrinter).
// Windows (Lenovo da loja): delega ao pdf-to-printer, sem mudar nada.
// Linux (servidor CCE, depois da mudança): manda para o CUPS com lp/lpstat.
const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');

// Etiqueta de envio: o rolo da loja é 100 x 150 mm (o 4x6 de 101,6 x 152,4 cortava a borda de baixo na Zebra ZD220).
const PAPER = { '4x6': 'Custom.100x150mm', A4: 'A4', a4: 'A4' };

// printer-driver-v2: no Linux os nomes das impressoras do sistema (os mesmos do Windows, ex. "P50 Printer")
// viram filas do CUPS pelo MDV_CUPS_PRINTERS: "P50 Printer=P50:marklife;ZDesigner ZD220-203dpi ZPL=Zebra;Comprovante=Comprovante".
// ":marklife" = converte o PDF para o formato da Marklife P50 e manda raw.
function parsePrinterMap(value = process.env.MDV_CUPS_PRINTERS || '') {
    const map = {};
    for (const part of String(value).split(';').map((p) => p.trim()).filter(Boolean)) {
        const eq = part.lastIndexOf('=');
        if (eq <= 0) continue;
        const [queue, kind = ''] = part.slice(eq + 1).trim().split(':');
        if (queue) map[part.slice(0, eq).trim()] = { queue: queue.trim(), kind: kind.trim() };
    }
    return map;
}

function lpArgs(file, options = {}) {
    const args = [];
    if (options.printer) args.push('-d', String(options.printer));
    const media = options.media || (options.paperSize ? (PAPER[options.paperSize] || String(options.paperSize)) : '');
    if (media) args.push('-o', `media=${media}`);
    if (options.scale === 'fit' || options.scale === 'shrink') args.push('-o', 'fit-to-page');
    else if (options.scale === 'noscale') args.push('-o', 'print-scaling=none');
    // orientation do pdf-to-printer não vale aqui: o PDF já vem no tamanho/posição certos (o -o landscape do CUPS giraria de novo).
    if (options.pages) args.push('-P', String(options.pages));
    if (options.copies) args.push('-n', String(Math.max(1, Number(options.copies) || 1)));
    args.push('--', String(file));
    return args;
}

/** true se o error_log do CUPS tem erro de escrita para o trabalho (o CUPS marca "concluído" mesmo assim). */
function lerErrosCupsPadrao(numero) {
    try {
        const txt = fs.readFileSync('/var/log/cups/error_log', 'utf8');
        return new RegExp(`\\[Job ${numero}\\] (Unable to write print data|.*Input/output error)`).test(txt);
    } catch { return false; }
}

function parseLpstat(stdout) {
    return String(stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
        .map((name) => ({ deviceId: name, name }));
}

function createPrinterDriver({ platform = process.platform, exec = promisify(execFile), windowsDriver = () => require('pdf-to-printer'), env = process.env, encodeMarklife = null, encodeTspl = null, loadConfig = null,
    sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), lerErrosCups = lerErrosCupsPadrao } = {}) {
    if (platform === 'win32') {
        return {
            print: (...args) => windowsDriver().print(...args),
            getPrinters: (...args) => windowsDriver().getPrinters(...args),
            getDefaultPrinter: (...args) => windowsDriver().getDefaultPrinter(...args),
        };
    }
    const map = () => parsePrinterMap(env.MDV_CUPS_PRINTERS || '');
    // printer-driver-v5: lista "o que sai em cada impressora" + impressoras TSPL com perfil de papel (impressao-config.cjs).
    // Lido a cada trabalho, para o que for mudado na página de impressoras valer na hora. Arquivo com erro = ignora e avisa.
    const config = () => {
        try { return (loadConfig || ((e) => require('./impressao-config.cjs').carregar(e)))(env); }
        catch (e) { console.warn('[IMPRESSORA] config de impressoras ignorada:', e.message); return null; }
    };
    const route = (options = {}) => {
        if (options.semRota) return options; // arquivo mandado pela página: vai exatamente para a impressora escolhida
        const cfg = config();
        const r = require('./impressao-config.cjs').resolver(cfg, options.printer);
        if (!r) return options;
        if (r.impressora !== options.printer) console.log(`[IMPRESSORA] ${options.printer} → ${r.impressora} (lista: ${r.rota})`);
        return { ...options, printer: r.impressora, papel: options.papel || r.papel || undefined, nomeSistema: options.nomeSistema || options.printer };
    };
    // printer-driver-v3: impressora "adiada" (MDV_CUPS_DEFER, ex. "Comprovante") ainda não existe neste servidor.
    // O trabalho é guardado em MDV_PRINT_PENDING_DIR e sai sozinho quando a impressora ganhar fila no MDV_CUPS_PRINTERS.
    const deferred = () => String(env.MDV_CUPS_DEFER || '').split(/[;,]/).map((n) => n.trim()).filter(Boolean);
    const pendingDir = () => env.MDV_PRINT_PENDING_DIR || path.join(__dirname, 'impressao_pendente');
    const isDeferred = (name) => deferred().includes(String(name || '')) && !map()[name] && !remotes()[name];
    // printer-driver-v4: impressora "remota" (MDV_REMOTE_PRINTERS) fica em outro computador da loja (ex. Comprovante no Lenovo).
    // "Comprovante=Lenovo@192.168.1.30:C:/ProgramData/MercadoDoVale/comprovante-entrada": o PDF e as opções vão por scp
    // (chave MDV_REMOTE_PRINT_KEY) e o comprovante-entrada.cjs de lá imprime. Sem conexão, guarda e reenvia depois.
    const remotes = () => {
        const out = {};
        for (const part of String(env.MDV_REMOTE_PRINTERS || '').split(';').map((p) => p.trim()).filter(Boolean)) {
            const eq = part.indexOf('=');
            const m = eq > 0 ? /^([^@:\s]+@[^:\s]+):(.+)$/.exec(part.slice(eq + 1).trim()) : null;
            if (m) out[part.slice(0, eq).trim()] = { host: m[1], dir: m[2].replace(/\/+$/, '') };
        }
        return out;
    };
    const sendRemote = async (file, options, target) => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const ssh = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'StrictHostKeyChecking=accept-new'];
        if (env.MDV_REMOTE_PRINT_KEY) ssh.unshift('-i', env.MDV_REMOTE_PRINT_KEY);
        const meta = `${file}.${id}.json`;
        fs.writeFileSync(meta, JSON.stringify({ options, file: path.basename(String(file)), at: new Date().toISOString() }));
        try {
            // o .json vai por último: lá ele é o sinal de que o PDF chegou inteiro.
            await exec('scp', [...ssh, '-q', String(file), `${target.host}:${target.dir}/${id}.pdf`], { timeout: 60000 });
            await exec('scp', [...ssh, '-q', meta, `${target.host}:${target.dir}/${id}.json`], { timeout: 60000 });
        } finally { fs.rmSync(meta, { force: true }); }
    };
    const stash = (file, options, why) => {
        const dir = pendingDir();
        fs.mkdirSync(dir, { recursive: true });
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        fs.copyFileSync(file, path.join(dir, `${id}.pdf`));
        fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ options, file: path.basename(String(file)), at: new Date().toISOString() }));
        console.warn(`[IMPRESSORA] ${options.printer}: ${why}; ${path.basename(String(file))} guardado para imprimir depois.`);
    };
    let flushing = false;
    const flush = async () => {
        const dir = pendingDir();
        if (flushing || !fs.existsSync(dir)) return 0;
        flushing = true;
        let sent = 0;
        try {
            for (const json of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
                const meta = JSON.parse(fs.readFileSync(path.join(dir, json), 'utf8'));
                meta.options = route(meta.options || {});
                if (isDeferred(meta.options?.printer)) continue;
                const pdf = path.join(dir, json.replace(/\.json$/, '.pdf'));
                if (fs.existsSync(pdf)) await printNow(pdf, meta.options || {});
                fs.rmSync(pdf, { force: true });
                fs.rmSync(path.join(dir, json), { force: true });
                sent += 1;
            }
        } finally { flushing = false; }
        return sent;
    };
    const printNow = async (file, options = {}) => {
        const remoto = remotes()[options.printer];
        if (remoto) return sendRemote(file, options, remoto);
        const cfg = config();
        const propria = cfg?.impressoras?.[options.printer];
        if (propria && propria.driver === 'tspl') {
            const papel = require('./impressao-config.cjs').papelDe(cfg, options.printer, options.papel);
            const bytes = await (encodeTspl || require('./tspl-label.cjs').encodePdf)(file, { ...papel, copias: Number(options.copies) || papel.copias });
            const trabalhos = require('./tspl-label.cjs').dividirTrabalhos(bytes, Number(env.MDV_TSPL_MAX_TRABALHO) || undefined);
            const titulo = `${path.basename(String(file))} [${papel.id}]`;
            if (trabalhos.length === 1) {
                const raw = `${file}.tspl.bin`;
                fs.writeFileSync(raw, bytes);
                try { await exec('lp', ['-d', propria.fila, '-o', 'raw', '-t', titulo, '--', raw], { timeout: 60000 }); }
                finally { fs.rmSync(raw, { force: true }); }
                return;
            }
            await imprimirTsplEmTrabalhos(propria.fila, file, titulo, trabalhos);
            return;
        }
        const alvo = map()[options.printer];
        const opts = alvo ? { ...options, printer: alvo.queue } : options;
        if (alvo?.kind === 'marklife') {
            const bytes = await (encodeMarklife || require('./marklife-p50.cjs').encodePdf)(file);
            const raw = `${file}.p50.bin`;
            fs.writeFileSync(raw, bytes);
            try { await exec('lp', ['-d', alvo.queue, '-o', 'raw', '--', raw], { timeout: 60000 }); }
            finally { fs.rmSync(raw, { force: true }); }
            return;
        }
        await exec('lp', lpArgs(file, opts), { timeout: 60000 });
    };
    // tspl-trabalhos-v1 (04/12/2026): via longa da ZJ em vários trabalhos do CUPS (<= ~24 KB cada; ver dividirTrabalhos).
    // Manda um, espera o CUPS terminar de entregar, confere que não deu erro de escrita (o CUPS marca "concluído" mesmo
    // com "Unable to write print data"), espera a ZJ imprimir aquela altura (+1,5 s) e só então manda o próximo.
    // Se um pedaço falhar, para e lança erro: o zj-comprovantes não marca a via e tenta de novo depois.
    const imprimirTsplEmTrabalhos = async (fila, file, titulo, trabalhos) => {
        for (let i = 0; i < trabalhos.length; i += 1) {
            const t = trabalhos[i];
            const raw = `${file}.${i + 1}.tspl.bin`;
            fs.writeFileSync(raw, t.bytes);
            let id = '';
            try {
                const { stdout } = await exec('lp', ['-d', fila, '-o', 'raw', '-t', `${titulo} (${i + 1}/${trabalhos.length})`, '--', raw], { timeout: 60000 });
                id = (String(stdout || '').match(new RegExp(`\\b(${fila.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d+)\\b`)) || [])[1] || '';
            } finally { fs.rmSync(raw, { force: true }); }
            if (!id) throw new Error(`ZJ: o CUPS não devolveu o número do trabalho ${i + 1}/${trabalhos.length}`);
            const numero = id.split('-').pop();
            const limite = Date.now() + 120000;
            for (;;) {
                const { stdout } = await exec('lpstat', ['-o', fila], { timeout: 15000 }).catch(() => ({ stdout: '' }));
                if (!new RegExp(`^${id}\\s`, 'm').test(String(stdout || ''))) break;
                if (Date.now() > limite) throw new Error(`ZJ: trabalho ${id} (${i + 1}/${trabalhos.length}) parado na fila`);
                await sleep(500);
            }
            if (lerErrosCups(numero)) throw new Error(`ZJ: ${id} (${i + 1}/${trabalhos.length}) não foi escrito na impressora (Input/output error)`);
            if (i < trabalhos.length - 1) await sleep(Math.ceil((t.alturaMm / ((t.velocidade || 4) * 25.4)) * 1000) + 1500);
        }
    };
    return {
        pendingDir,
        flush,
        async print(file, pedido = {}) {
            const options = route(pedido);
            if (isDeferred(options.printer)) return stash(file, options, 'ainda não está neste servidor');
            await flush().catch((e) => console.warn('[IMPRESSORA] pendentes:', e.message));
            if (remotes()[options.printer]) {
                try { await printNow(file, options); } catch (e) { stash(file, options, `sem conexão com ${remotes()[options.printer].host} (${String(e.message).split('\n')[0].slice(0, 120)})`); }
                return;
            }
            await printNow(file, options);
        },
        // nomes iguais aos do Windows para as filas mapeadas; as outras filas do CUPS com o próprio nome
        async getPrinters() {
            await flush().catch((e) => console.warn('[IMPRESSORA] pendentes:', e.message));
            const { stdout } = await exec('lpstat', ['-e'], { timeout: 15000 });
            const filas = parseLpstat(stdout).map((p) => p.name);
            const m = map();
            const proprias = Object.entries(config()?.impressoras || {}).filter(([, v]) => filas.includes(v.fila));
            const nomes = [...Object.entries(m).filter(([, v]) => filas.includes(v.queue)).map(([nome]) => nome), ...proprias.map(([nome]) => nome)];
            const soltas = filas.filter((f) => !Object.values(m).some((v) => v.queue === f) && !proprias.some(([, v]) => v.fila === f));
            const adiadas = deferred().filter((n) => isDeferred(n));
            const remotas = Object.keys(remotes()).filter((n) => !nomes.includes(n) && !adiadas.includes(n));
            return [...nomes, ...soltas, ...adiadas, ...remotas].map((name) => ({ deviceId: name, name }));
        },
        async getDefaultPrinter() {
            const { stdout } = await exec('lpstat', ['-d'], { timeout: 15000 }).catch(() => ({ stdout: '' }));
            const name = String(stdout).match(/:\s*(\S+)/)?.[1];
            return name ? { deviceId: name, name } : null;
        },
    };
}

const driver = createPrinterDriver();
module.exports = { ...driver, createPrinterDriver, lpArgs, parseLpstat, parsePrinterMap };
