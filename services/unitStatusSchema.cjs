'use strict';

// Valores que units.status precisa aceitar além dos antigos (available, sold, reserved, defective):
// - hidden: aparelho oculto / não localizado (unit-visibility);
// - written_off: baixa administrativa de celular (stock-write-off-v2: avaria, perda, brinde, uso na loja).
// Os valores novos entram sempre no FIM do enum: o MySQL só acrescenta, sem reescrever a tabela nem mexer nos dados.
const REQUIRED_UNIT_STATUSES = ['hidden', 'written_off'];

const pending = new WeakMap();
function statusEnumAlter(column, required = REQUIRED_UNIT_STATUSES) {
  if (!column) throw new Error('Coluna units.status nao encontrada.');
  const type = String(column.Type || '').toLowerCase();
  if (/^(?:var)?char\(\d+\)$/.test(type) && Number(type.match(/\d+/)[0]) >= 11) return null;
  if (!/^enum\('[a-z_]+'(?:,'[a-z_]+')*\)$/.test(type)) throw new Error('Tipo units.status inesperado; migracao interrompida.');
  const values = [...type.matchAll(/'([a-z_]+)'/g)].map(match => match[1]);
  const missing = required.filter(value => /^[a-z_]+$/.test(value) && !values.includes(value));
  if (!missing.length) return null;
  if (column.Extra || column.Comment) throw new Error('Atributos units.status inesperados; migracao interrompida.');
  const collation = String(column.Collation || '');
  if (!/^[a-zA-Z0-9_]+$/.test(collation)) throw new Error('Collation units.status invalida.');
  const nullable = column.Null === 'YES';
  const defaultValue = column.Default == null ? (nullable ? ' DEFAULT NULL' : '')
    : values.includes(column.Default) ? ` DEFAULT '${column.Default}'`
      : (() => { throw new Error('Default units.status inesperado.'); })();
  return `ALTER TABLE units MODIFY COLUMN status ${type.slice(0, -1)},${missing.map(value => `'${value}'`).join(',')}) COLLATE ${collation} ${nullable ? 'NULL' : 'NOT NULL'}${defaultValue}`;
}
// Compatibilidade (unit-visibility): só o 'hidden'.
function hiddenStatusAlter(column) {
  if (/^(?:var)?char\(\d+\)$/.test(String(column?.Type || '').toLowerCase()) && Number(String(column.Type).match(/\d+/)[0]) >= 6) return null;
  return statusEnumAlter(column, ['hidden']);
}
async function ensureUnitStatusSchema(pool) {
  if (!pending.has(pool)) {
    const job = (async () => {
      const [columns] = await pool.query("SHOW FULL COLUMNS FROM units LIKE 'status'");
      const sql = statusEnumAlter(columns[0]);
      if (sql) await pool.query(sql);
      return { changed: Boolean(sql) };
    })();
    pending.set(pool, job);
    job.catch(() => pending.delete(pool));
  }
  return pending.get(pool);
}
module.exports = { REQUIRED_UNIT_STATUSES, statusEnumAlter, hiddenStatusAlter, ensureUnitStatusSchema };
