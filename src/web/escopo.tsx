// Filtro global do painel Tooru: cidade e campanha (edição). Vale para todas as telas do admin
// e fica guardado no navegador, então continua o mesmo ao trocar de tela ou recarregar a página.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { get } from './api';
import { useLoad } from './ui';

export type ScopeCity = { id: string; name: string; uf: string; active: number };
export type ScopeEdition = { id: string; city_id: string; city: string; name: string; status: string; validFrom: string; validUntil: string; saleStart: string; saleEnd: string };
type Scope = {
  /** Cidade efetiva: a escolhida ou a da campanha escolhida. Vazio = todas. */
  city: string;
  edition: string;
  setCity: (id: string) => void;
  setEdition: (id: string) => void;
  cities: ScopeCity[];
  editions: ScopeEdition[];
  /** Campanhas da cidade filtrada (todas, se sem cidade). */
  cityEditions: ScopeEdition[];
  /** Texto curto do filtro atual, para títulos e avisos. */
  label: string;
  /** Parâmetros para as rotas /api/admin (city e edition). Começa com "&" quando houver filtro. */
  qs: string;
  /** Junta o filtro a uma rota: url('/api/admin/purchases?status=X'). */
  url: (path: string) => string;
  reload: () => void;
};

const KEY = 'tooru.escopo';
const Ctx = createContext<Scope | null>(null);
const read = (): { city: string; edition: string } => {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { city?: unknown; edition?: unknown }; return { city: typeof v.city === 'string' ? v.city : '', edition: typeof v.edition === 'string' ? v.edition : '' }; }
  catch { return { city: '', edition: '' }; }
};

export function EscopoProvider({ children }: { children: ReactNode }) {
  const cities = useLoad(() => get<{ cities: ScopeCity[] }>('/api/admin/cities'));
  const eds = useLoad(() => get<{ editions: ScopeEdition[] }>('/api/admin/editions'));
  const [sel, setSel] = useState(read);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(sel)); } catch { /* navegador sem armazenamento: o filtro vale só nesta visita */ } }, [sel]);

  const value = useMemo<Scope>(() => {
    const cityList = cities.data?.cities ?? [], edList = eds.data?.editions ?? [];
    // Cidade ou campanha que não existe mais (apagada, outro ambiente) é ignorada.
    const ed = edList.find(e => e.id === sel.edition);
    const loaded = !!(cities.data && eds.data);
    const edition = ed ? ed.id : loaded ? '' : sel.edition;
    const city = ed ? ed.city_id : cityList.some(c => c.id === sel.city) || !loaded ? sel.city : '';
    const cityName = cityList.find(c => c.id === city)?.name;
    const label = ed ? `${ed.city} · ${ed.name}` : cityName ?? 'Todas as cidades';
    const p = new URLSearchParams({ ...(city ? { city } : {}), ...(edition ? { edition } : {}) }).toString();
    return {
      city, edition, cities: cityList, editions: edList,
      cityEditions: edList.filter(e => !city || e.city_id === city),
      setCity: id => setSel({ city: id, edition: '' }),
      setEdition: id => setSel(s => ({ city: edList.find(e => e.id === id)?.city_id ?? s.city, edition: id })),
      label, qs: p ? `&${p}` : '',
      url: path => (p ? `${path}${path.includes('?') ? '&' : '?'}${p}` : path),
      reload: () => { cities.reload(); eds.reload(); },
    };
  }, [cities.data, eds.data, sel]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useEscopo(): Scope {
  const s = useContext(Ctx);
  if (!s) throw new Error('useEscopo fora do EscopoProvider');
  return s;
}

const STATUS: Record<string, string> = { DRAFT: 'rascunho', PUBLISHED: '', ARCHIVED: 'arquivada' };

/** Barra fixa no topo do painel. `aplica=false` avisa que a tela atual vale para todas as cidades. */
export function EscopoBar({ aplica = true }: { aplica?: boolean }) {
  const s = useEscopo();
  const filtered = !!(s.city || s.edition);
  return (
    <div className={`escopo ${filtered ? 'on' : ''}`} role="group" aria-label="Filtro do painel por cidade e campanha">
      <label className="field">Cidade
        <select value={s.city} onChange={e => s.setCity(e.target.value)}>
          <option value="">Todas as cidades</option>
          {s.cities.map(c => <option key={c.id} value={c.id}>{c.name}-{c.uf}{c.active ? '' : ' (inativa)'}</option>)}
        </select>
      </label>
      <label className="field">Campanha
        <select value={s.edition} onChange={e => s.setEdition(e.target.value)}>
          <option value="">Todas as campanhas</option>
          {s.cityEditions.map(e => <option key={e.id} value={e.id}>{s.city ? '' : `${e.city} · `}{e.name}{STATUS[e.status] ? ` (${STATUS[e.status]})` : ''}</option>)}
        </select>
      </label>
      {filtered && <button type="button" className="link" onClick={() => s.setCity('')}>Limpar filtro</button>}
      <small className="muted grow">{aplica ? (filtered ? `Mostrando só ${s.label}. O filtro vale para todas as telas do painel.` : 'Escolha uma cidade ou campanha para ver só os dados dela em todas as telas.') : 'Esta tela vale para todas as cidades e não usa o filtro.'}</small>
    </div>
  );
}
