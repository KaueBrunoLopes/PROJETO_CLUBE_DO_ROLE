import { lazy, Suspense, useEffect } from 'react';
import { get, post } from './api';
import { ErrorBox, go, Loading, Shell, useLoad, useRoute, ViewScope } from './ui';
import { Venda } from './pages/Venda';
import type { Me } from './pages/Comprar';
import { ApiFail } from './api';
import { CrApp, CrError, CrLoading, Head } from './cliente';

// A venda é a rota de entrada: recursos das áreas internas só são baixados quando necessários.
const Login = lazy(() => import('./pages/Login').then(m => ({ default: m.Login })));
const Comprar = lazy(() => import('./pages/Comprar').then(m => ({ default: m.Comprar })));
const CompraStatus = lazy(() => import('./pages/Comprar').then(m => ({ default: m.CompraStatus })));
const Conta = lazy(() => import('./pages/Conta').then(m => ({ default: m.Conta })));
const Termos = lazy(() => import('./pages/Termos').then(m => ({ default: m.Termos })));
const SejaParceiro = lazy(() => import('./pages/SejaParceiro').then(m => ({ default: m.SejaParceiro })));
// Painéis do parceiro e do admin carregam sob demanda (câmera, planilha).
const Parceiro = lazy(() => import('./pages/Parceiro').then(m => ({ default: m.Parceiro })));
const Admin = lazy(() => import('./pages/Admin').then(m => ({ default: m.Admin })));
const SocioRepasse = lazy(() => import('./pages/Repasse').then(m => ({ default: m.SocioRepasse })));

export function App() {
  const route = useRoute();
  const me = useLoad(() => get<Me>('/api/me').catch(e => { if (e instanceof ApiFail && e.status === 401) return null; throw e; }));
  const [r0] = route;
  useEffect(() => {
    // Download do módulo não concede autorização; dados privados só após a sessão.
    const load = r0 === 'conta' ? () => import('./pages/Conta') : r0 === 'comprar' || r0 === 'compra' ? () => import('./pages/Comprar') : r0 === 'parceiro' ? () => import('./pages/Parceiro') : null;
    if (load) void load().catch(() => undefined);
  }, [r0]);
  const user = me.data ?? null;
  // Identidade explícita: nunca compartilhar snapshots entre contas.
  return <ViewScope.Provider value={user?.user.id ?? ''}><AppRoutes route={route} me={me} /></ViewScope.Provider>;
}

function AppRoutes({ route, me }: { route: string[]; me: ReturnType<typeof useLoad<Me | null>> }) {
  const [r0, r1, r2] = route;
  const user = me.data ?? null;
  const logout = async () => { await post('/api/auth/logout').catch(() => undefined); go('/'); window.location.reload(); };
  const nav = (
    <nav className="topnav">
      {user?.admin && <a href="#/admin">Painel</a>}
      {user && user.operatorLocations > 0 && <a href="#/parceiro">Validar cupom</a>}
      {user?.financeViewer && <a href="#/repasse">Repasse</a>}
      {user ? <><a href="#/conta">Minha conta</a><button className="link" onClick={logout}>Sair</button></> : <a className="btn primary small" href="#/conta">Entrar</a>}
    </nav>
  );
  const needLogin = ['conta', 'comprar', 'compra', 'parceiro', 'admin', 'repasse'].includes(r0 ?? '');
  // Cliente (venda, entrada, compra, conta, termos): visual da jornada, sem a barra do painel.
  // A sessão é indispensável apenas nas rotas privadas. A venda e os documentos públicos
  // podem renderizar enquanto a sessão está sendo consultada, mesmo se ela falhar.
  if (needLogin && me.loading && !me.data) return <CrApp><CrLoading /></CrApp>;
  if (needLogin && me.error) return <CrApp><div className="cr-scroll"><CrError error={me.error} onRetry={me.reload} /></div></CrApp>;
  if (needLogin && !user) return <Login next={window.location.hash || '#/conta'} onDone={me.reload} />;
  if (r0 === 'comprar' && r1) return <Comprar me={user!} editionId={r1} gift={r2 === 'presente'} reloadMe={me.reload} />;
  if (r0 === 'compra' && r1) return <CompraStatus key={r1} id={r1} />;
  if (r0 === 'conta') return <Conta me={user!} tab={r1} reloadMe={me.reload} logout={logout} />;
  if (r0 === 'termos') return <Termos />;
  if (r0 === 'privacidade') return <Termos secao="privacidade" />;
  if (r0 === 'cancelamento') return <Termos secao="cancelamento" />;
  if (r0 === 'seja-parceiro') return <SejaParceiro />;
  if (r0 !== 'parceiro' && r0 !== 'admin' && r0 !== 'repasse') return <Venda loggedIn={!!user} />;
  // Painel do parceiro: marca Clube do Rolê (V2). Só o painel central (admin) usa a identidade Tooru.
  if (r0 === 'parceiro') {
    if (user!.operatorLocations > 0) return <Suspense fallback={<CrApp><CrLoading /></CrApp>}><Parceiro /></Suspense>;
    return <CrApp><Head title="Painel do parceiro" back="#/conta" lifted /><div className="cr-scroll lift"><CrError error="Seu e-mail não está liberado como atendente. Peça ao Clube do Rolê para cadastrar." /></div></CrApp>;
  }
  if (r0 === 'repasse') return <Shell nav={nav}><Suspense fallback={<Loading />}>{user!.financeViewer ? <SocioRepasse /> : <ErrorBox error="Acesso restrito. Peça à Tooru para liberar o seu e-mail." />}</Suspense></Shell>;
  const body = user!.admin ? <Admin me={user!} section={r1} reloadMe={me.reload} /> : <ErrorBox error="Acesso restrito." />;
  return <Shell nav={nav}><Suspense fallback={<Loading />}>{body}</Suspense><footer className="foot"><a href="#/termos">Termos de uso</a> · <a href="#/privacidade">Privacidade</a> · Clube do Rolê</footer></Shell>;
}
