// admin-login-volta-v1 (08/12/2026): quem lê o QR da etiqueta sem estar logado cai em /admin/login (o ProtectedRoute manda
// state.from); depois do login volta para a página pedida (ex.: /admin/devolucao/<código>) em vez de /admin.
// Só caminho interno do admin (começa com /admin), para não virar redirecionamento aberto.

/** @param {unknown} from location.state.from (Location do react-router ou texto) @returns {string} */
export function adminLoginDestino(from) {
  const f = /** @type {any} */ (from);
  const path = typeof f === 'string' ? f
    : f && typeof f === 'object' ? `${f.pathname || ''}${f.search || ''}${f.hash || ''}` : '';
  if (typeof path !== 'string' || path.length > 2000) return '/admin';
  if (!/^\/admin(?:[/?#]|$)/.test(path)) return '/admin';
  if (/[\\\u0000-\u001f]/.test(path) || /^\/admin\/login(?:[/?#]|$)/.test(path)) return '/admin';
  return path;
}
