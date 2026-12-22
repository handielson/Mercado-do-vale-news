'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { patch, MARK } = require('../scripts/deploy-video-do-pai.cjs');
const src = fs.readFileSync(path.join(__dirname, '..', 'vps_server.js'), 'utf8').replace(/\r\n/g, '\n');
test('BMG-07PRE sem vídeo próprio devolve o do pai; vídeo próprio vem antes', async () => {
  const i = src.indexOf('async function findLinkedProductVideoUrl('), bloco = src.slice(i, src.indexOf('\n}\n', i) + 2);
  let sql = '';
  const pool = { query: async (s) => { sql = s; return [[{ video_url: 'https://videos.mercadodovale.com.br/BMG-07.mp4' }]]; } };
  const f = new Function('pool', 'fetch', `${bloco}; return findLinkedProductVideoUrl;`)(pool, async () => ({ ok: true }));
  assert.equal(await f('BMG-07PRE'), 'https://videos.mercadodovale.com.br/BMG-07.mp4');
  assert.match(sql, /COALESCE\(NULLIF\(TRIM\(v\.video_url\), ''\), pai\.video_url\)/);
  assert.match(sql, /pai\.id = v\.parent_id/);
});
test('patch aplicado uma vez', () => { assert.ok(src.includes(MARK)); assert.equal(patch(src), src); assert.equal(patch('nada'), 'nada'); });
