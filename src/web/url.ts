/** Remove apenas parâmetros de publicidade/rastreamento conhecidos; não altera rotas, códigos ou parâmetros funcionais. */
const tracking = /^(utm_.+|fbclid|gclid|dclid|msclkid|ttclid|igshid|gbraid|wbraid|mc_cid|mc_eid|_ga|_gl)$/i;

export function cleanTrackingUrl() {
  const url = new URL(window.location.href);
  const clean = (query: string) => query.split('&').filter(part => {
    const key = part.split('=', 1)[0] ?? '';
    try { return !tracking.test(decodeURIComponent(key.replace(/\+/g, ' '))); }
    catch { return true; }
  }).join('&');
  // Preserva a codificação original dos parâmetros que não são de rastreamento.
  const search = clean(url.search.slice(1));
  const hash = url.hash;
  const q = hash.indexOf('?');
  const hashQuery = q >= 0 ? clean(hash.slice(q + 1)) : '';
  const nextHash = q >= 0 ? hash.slice(0, q) + (hashQuery ? '?' + hashQuery : '') : hash;
  const next = url.pathname + (search ? '?' + search : '') + nextHash;
  if (next !== url.pathname + url.search + hash) {
    window.history.replaceState(window.history.state, '', next);
  }
}
