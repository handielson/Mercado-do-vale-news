import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync('pages/admin/settings/ShopeePage.tsx', 'utf8');
const docs = readFileSync('Shopee.md', 'utf8');

assert.match(page, /type BulkRunItemStatus = 'queued' \| 'active' \| 'published' \| 'skipped' \| 'failed'/, 'bulk run must track per-item statuses');
assert.match(page, /const \[bulkRunItems, setBulkRunItems\]/, 'bulk run must keep a visible progress history');
assert.match(page, /const skipBulkActiveProduct = \(\) =>/, 'bulk run must allow skipping the current product');
assert.match(page, /const handleBulkModalError = \(message: string\) =>/, 'bulk run must record modal publish failures');
assert.match(page, /onError=\{handleBulkModalError\}/, 'bulk modal must report failures to the bulk history');
assert.match(page, /Publicados[\s\S]*Pulados[\s\S]*Falhas/, 'bulk page must show published, skipped and failed counters');
assert.match(page, /Historico do lote|Hist.rico do lote/, 'bulk page must render the batch history');
assert.match(page, /bulkProcessedCount/, 'bulk page must calculate processed items for a real progress bar');
assert.match(page, /bulkProgressPercent/, 'bulk page must calculate percent progress');
assert.match(page, /Progresso do envio/, 'bulk page must render a named import progress section');
assert.match(page, /aria-label="Progresso do envio em massa Shopee"/, 'bulk progress bar must be accessible');
assert.match(page, /width: `\$\{bulkProgressPercent\}%`/, 'bulk progress fill must reflect the computed percentage');
assert.match(page, /bulkPendingCount/, 'bulk page must show pending queue count');

// shopee-bulk-skip-v2 (29/11/2026): o "Pular" voltou numa barra por cima da janela de envio (z-index acima do modal z-50)
assert.match(page, /data-bulk-skip-bar[\s\S]{0,1200}onClick=\{skipBulkActiveProduct\}[\s\S]{0,400}Pular este produto/, 'bulk run must show a Pular button above the publish modal');
assert.match(page, /data-bulk-skip-bar[^>]*z-\[80\]/, 'skip bar must stay above the modal (z-50)');
assert.match(page, /bulkSkippedIdsRef\.current\.add\(/, 'skip must remember the skipped product');
assert.match(page, /const handleBulkModalSuccess = [\s\S]{0,300}bulkSkippedIdsRef\.current\.has\(/, 'a publish that finishes after skipping must not mark the next product');
assert.match(page, /const handleBulkModalError = \(message: string\) => \{[\s\S]{0,300}bulkSkippedIdsRef\.current\.has\(/, 'an error that arrives after skipping must not mark the next product');

assert.match(docs, /historico do lote/i, 'Shopee docs must mention batch history');
assert.match(docs, /publicado, pulado ou falhou/i, 'Shopee docs must describe per-item outcomes');

console.log('Shopee bulk progress static checks passed');
