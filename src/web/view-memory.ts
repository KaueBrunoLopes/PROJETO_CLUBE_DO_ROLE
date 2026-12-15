// Cache de apresentação estritamente em memória. Nunca autoriza operações.
// Chave inclui identidade e URL completa (cidade, unidade, período, filtros).
const TTL = 60_000;
const MAX = 32;
const views = new Map<string, { data: unknown; at: number }>();
let epoch = 0;
export function viewEpoch() { return epoch; }
export function clearViews() { epoch++; views.clear(); }
export function readView<T>(key: string, at = Date.now()): T | undefined {
  const row = views.get(key);
  if (!row) return undefined;
  if (at - row.at >= TTL || at < row.at) { views.delete(key); return undefined; }
  return row.data as T;
}
export function saveView<T>(key: string, data: T, generation: number, at = Date.now()) {
  if (generation !== epoch) return;
  views.delete(key);
  views.set(key, { data, at });
  while (views.size > MAX) { const first = views.keys().next().value; if (first === undefined) break; views.delete(first); }
}
export function dropView(key: string) { views.delete(key); }
