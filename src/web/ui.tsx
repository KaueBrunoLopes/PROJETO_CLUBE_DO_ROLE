import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { api, message } from './api';
import { dropView, readView, saveView, viewEpoch } from './view-memory';
import { LoadingMark } from './loading';

/** Rota por hash (#/conta, #/parceiro...). Funciona em PWA e sem configuração de servidor. */
export function useRoute(): string[] {
  const read = () => (window.location.hash.replace(/^#\/?/, '') || '').split('?')[0]!.split('/').filter(Boolean);
  const [r, setR] = useState(read);
  const previous = useRef(r.join('/'));
  useEffect(() => { const f = () => setR(read()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  // O salto ao topo acontece no DOM da nova rota, não na tela que está saindo.
  useLayoutEffect(() => {
    const current = r.join('/');
    if (previous.current !== current) { previous.current = current; window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }
  }, [r]);
  return r;
}
export const go = (path: string) => { window.location.hash = path; };

/** Carrega dados com estado de carregando/erro e função de recarga. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [state, set] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: true });
  const seq = useRef(0);
  const reload = useCallback(() => {
    const current = ++seq.current;
    set(s => ({ ...s, loading: true, error: undefined }));
    fn().then(
      data => { if (seq.current === current) set({ data, loading: false }); },
      error => { if (seq.current === current) set({ error, loading: false }); },
    );
  }, deps);
  useEffect(() => {
    reload();
    return () => { seq.current++; };
  }, [reload]);
  return { ...state, reload };
}


/** Só as telas explicitamente migradas reutilizam a última leitura por até 60s.
 * Não usa localStorage, IndexedDB, Service Worker nem cache HTTP de dados privados.
 * A leitura é refeita ao entrar; falha remove o conteúdo anterior, sem falso sucesso.
 */
export const ViewScope = createContext('');
export function useView<T>(path: string, revision = 0) {
  const scope = useContext(ViewScope);
  const key = JSON.stringify([scope, path]);
  type State = { key: string; data?: T; error?: unknown; refreshing: boolean; generation: number };
  const initial = (): State => ({ key, data: scope ? readView<T>(key) : undefined, refreshing: true, generation: viewEpoch() });
  const [state, set] = useState<State>(initial);
  const seq = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const reload = useCallback((): void => {
    const current = ++seq.current;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const generation = viewEpoch();
    set(s => ({ key, data: s.key === key && s.generation === generation ? s.data : scope ? readView<T>(key) : undefined, refreshing: true, generation }));
    const timer = setTimeout(() => controller.abort(), 12000);
    const fetchCurrent = async () => {
      let version = generation;
      let data = await api<T>('GET', path, undefined, controller.signal);
      if (version !== viewEpoch()) {
        version = viewEpoch();
        data = await api<T>('GET', path, undefined, controller.signal);
      }
      if (seq.current !== current) return;
      if (version !== viewEpoch()) throw new Error('VIEW_CHANGED');
      if (scope) saveView(key, data, version);
      set({ key, data, refreshing: false, generation: version });
    };
    void fetchCurrent().catch(error => {
      if (seq.current !== current) return;
      if (key) dropView(key);
      set({ key, error, refreshing: false, generation: viewEpoch() });
    }).finally(() => clearTimeout(timer));
  }, [key, path, scope]);
  useEffect(() => { reload(); return () => { seq.current++; abort.current?.abort(); }; }, [reload, revision]);
  const current = state.key === key ? state : initial();
  return { data: current.data, error: current.error, loading: current.refreshing && current.data === undefined, refreshing: current.refreshing, reload };
}

/** Executa uma ação de formulário mostrando erro amigável. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async <T,>(f: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null);
    try { return await f(); } catch (e) { setError(message(e)); return undefined; } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

export const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const date = (ms: number) => new Date(ms).toLocaleDateString('pt-BR', { timeZone: 'America/Campo_Grande' });
export const dateTime = (ms: number) => new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Campo_Grande', dateStyle: 'short', timeStyle: 'short' });

export function Logo({ small }: { small?: boolean }) {
  // Painel central: identidade Tooru Soluções (ícone + nome), separada da marca do clube.
  return <a href="#/admin" className={`logo${small ? ' small' : ''}`} aria-label="Tooru, painel central"><img src="/marca/tooru-icone-bordo.svg" alt="" width={small ? 32 : 44} height={small ? 32 : 44} /><span>TOORU</span></a>;
}
export function Shell({ children, nav, tone }: { children: ReactNode; nav?: ReactNode; tone?: 'palco' }) {
  return (
    <div className={`app tooru${tone ? ` tone-${tone}` : ''}`}>
      <header className="topbar"><Logo small />{nav}</header>
      <main className="page">{children}</main>
    </div>
  );
}
export function Loading({ label = 'Carregando…' }: { label?: string }) { return <LoadingMark label={label} />; }
export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  return <div className="alert bad" role="alert">{typeof error === 'string' ? error : message(error)} {onRetry && <button className="link" onClick={onRetry}>Tentar de novo</button>}</div>;
}
export function Field({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{help && <small className="muted">{help}</small>}</label>;
}
export function Badge({ tone = 'neutral', children }: { tone?: 'ok' | 'bad' | 'deal' | 'member' | 'neutral'; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function Tabs<T extends string>({ value, items, onChange }: { value: T; items: Array<[T, string]>; onChange: (v: T) => void }) {
  return <nav className="tabs" role="tablist">{items.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</nav>;
}
