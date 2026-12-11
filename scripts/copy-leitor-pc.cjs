'use strict';
// leitor-pc-qr-v1 (11/12/2026): publica o programa do PC no próprio site (/leitor-pc): o instalador (.bat de um arquivo só, baixado pela
// página Leitor do PC) e a atualização automática do programa (versao.json com a versão e o sha256 do LeitorMdV.ps1). Roda no prebuild.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const raiz = path.join(__dirname, '..');
const origem = path.join(raiz, 'tools', 'leitor-pc');
const dest = path.join(raiz, 'public', 'leitor-pc');
fs.mkdirSync(dest, { recursive: true });
for (const f of ['LeitorMdV.ps1', 'Instalar-LeitorMdV.ps1', 'Instalar Leitor MdV.bat']) fs.copyFileSync(path.join(origem, f), path.join(dest, f));
const prog = fs.readFileSync(path.join(origem, 'LeitorMdV.ps1'));
const versao = (/\$VERSAO = '([\d.]+)'/.exec(prog.toString('utf8')) || [])[1];
if (!versao) throw new Error('copy-leitor-pc: não achei $VERSAO no LeitorMdV.ps1');
fs.writeFileSync(path.join(dest, 'versao.json'), `${JSON.stringify({ versao, sha256: crypto.createHash('sha256').update(prog).digest('hex') })}\n`);
console.log(`copy-leitor-pc: Leitor MdV ${versao} em public/leitor-pc`);
