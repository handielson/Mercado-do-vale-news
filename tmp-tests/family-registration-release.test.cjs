const test=require('node:test'),assert=require('node:assert/strict');
const {assertFamilyRegistrationRelease,MARKERS}=require('../scripts/assert-family-registration-release.cjs');
test('release must include the reachable inline editor, not just an orphan chunk or source files',()=>{
  const files={'index.html':'<script src="/assets/index-A.js"></script>','assets/index-A.js':'import("./ProductForm-A.js")','assets/ProductForm-A.js':MARKERS.join('\n')};
  assert.equal(assertFamilyRegistrationRelease(p=>files[p]).files,2);
  files['assets/ProductForm-A.js']='Família de variações';
  files['assets/orphan.js']=MARKERS.join('\n');
  assert.throws(()=>assertFamilyRegistrationRelease(p=>files[p]),/missing/);
  delete files['assets/ProductForm-A.js'];
  assert.throws(()=>assertFamilyRegistrationRelease(p=>files[p]),/Missing asset/);
});

// leitor-pc-v1 (11/12/2026): "tesseract.js" entre aspas dentro da biblioteca de leitura de texto não é chunk; chunk "./x.js" faltando continua erro.
test('nome solto entre aspas não vira asset obrigatório; ./chunk faltando continua erro', () => {
  const { assertFamilyRegistrationRelease: a, MARKERS } = require('../scripts/assert-family-registration-release.cjs');
  const files = { 'index.html': '<script src="/assets/a.js">', 'assets/a.js': `import("./b.js"); const n = "tesseract.js"; ${MARKERS.join(' ')}` };
  assert.throws(() => a((f) => files[f]), /Missing asset: assets\/b\.js/);
  files['assets/b.js'] = '';
  assert.equal(a((f) => files[f]).markers, MARKERS.length);
});
