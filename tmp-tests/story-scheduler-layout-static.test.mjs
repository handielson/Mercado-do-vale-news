// story-layout-v1 (v1.2.1279): a lista de agendamentos (erros longos do WAHA) não pode espremer o formulário dos Stories.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../pages/admin/settings/marketing/SocialStorySchedulerPanel.tsx', import.meta.url), 'utf8');

assert.match(src, /xl:grid-cols-\[minmax\(0,1\.15fr\)_minmax\(0,\.85fr\)\]/, 'colunas com minmax(0,…) para o conteúdo não alargar a grade');
assert.doesNotMatch(src, /xl:grid-cols-\[1\.15fr_\.85fr\]/, 'voltou a grade sem minmax');
assert.match(src, /<div className="min-w-0">\s*<h3[^>]*>Agendamentos<\/h3>/, 'coluna dos agendamentos com min-w-0');
assert.match(src, /line-clamp-2 break-words[^"]*"\s+title=\{scheduleRow\.last_error\}/, 'erro do agendamento em linha própria, até 2 linhas');
assert.match(src, /problems\.slice\(0, 3\)/, 'mostra só 3 status sem confirmação por lote');
assert.match(src, /Ver todos \(\$\{problems\.length - 3\} a mais\)/, 'botão para ver o resto');
console.log('story-scheduler-layout-static: ok');
