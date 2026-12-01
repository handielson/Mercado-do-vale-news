module.exports = function parse(text) {
  const e = JSON.parse(text); const done = new Map();
  const res = (i) => {
    const v = e[i]; if (typeof v !== 'object' || v === null) return v;
    if (done.has(i)) return done.get(i);
    const out = Array.isArray(v) ? [] : {}; done.set(i, out);
    for (const k of Object.keys(v)) out[k] = typeof v[k] === 'string' ? res(+v[k]) : v[k];
    return out;
  };
  return res(0);
};
