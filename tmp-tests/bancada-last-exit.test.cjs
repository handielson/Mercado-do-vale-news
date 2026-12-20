const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
for (const file of ['vps_server.cjs','vps_server.js']) {
  test(file+' preserva distribuição e consulta só a última baixa quando necessário', async () => {
    const src=fs.readFileSync(file,'utf8');
    const body=src.slice(src.indexOf('// bancada-last-exit-v1'),src.indexOf('  return rows.map(mapProductStockLocation);'));
    const read=new Function('req','rows','pool','mapProductStockLocation','return (async()=>{'+body+'return rows.map(mapProductStockLocation);})()');
    let calls=0;
    const pool={query:async (sql,params)=>{
      calls++;
      assert.deepEqual(params,['abc']);
      assert.match(sql,/new_from_quantity < m.previous_from_quantity/);
      assert.match(sql,/GROUP BY m.created_at ORDER BY m.created_at DESC/);
      assert.match(sql,/GROUP_CONCAT.*sl.name/);
      return [[{deposit:'Loja',location:'Entrada ou P1 N2'}]];
    }};
    const req={params:{productId:'abc'},query:{}};
    const rows=[{quantity:1,reserved_quantity:0}];
    assert.deepEqual(await read(req,rows,pool,x=>x),rows);
    req.query.last_exit='1';
    assert.equal((await read(req,rows,pool,x=>x)).last_exit,null);
    assert.equal(calls,0);
    rows[0].quantity=0;
    assert.equal((await read(req,rows,pool,x=>x)).last_exit.location,'Entrada ou P1 N2');
    assert.equal(calls,1);
  });
}
