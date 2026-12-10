import { lazy, Suspense } from 'react';
import { get, post } from './api';
import { ErrorBox, go, Loading, Shell, useLoad, useRoute } from './ui';
import { Venda } from './pages/Venda';
import { Login } from './pages/Login';
import { Comprar, CompraStatus, type Me } from './pages/Comprar';
import { Conta } from './pages/Conta';
import { Termos } from './pages/Termos';
import { ApiFail } from './api';

// Painéis do parceiro e do admin carregam sob demanda (câmera, planilha), deixando o app do assinante leve.
const Parceiro = lazy(() => import('./pages/Parceiro').then(m => ({ default: m.Parceiro })));
const Admin = lazy(() => import('./pages/Admin').then(m => ({ default: m.Admin })));

export function App() {
  const route = useRoute();
  const me = useLoad(() => get<Me>('/api/me').catch(e => { if (e instanceof ApiFail && e.status === 401) return null; throw e; }));
  const [r0, r1, r2] = route;
  const user = me.data ?? null;
  const logout = async () => { await post('/api/auth/logout').catch(() => undefined); go('/'); window.location.reload(); };
  const nav = (
    <nav className="topnav">
      {user?.admin && <a href="#/admin">Painel</a>}
      {user && user.operatorLocations > 0 && <a href="#/parceiro">Validar cupom</a>}
      {user ? <><a href="#/conta">Minha conta</a><button className="link" onClick={logout}>Sair</button></> : <a className="btn primary small" href="#/conta">Entrar</a>}
    </nav>
  );
  const needLogin = ['conta', 'comprar', 'compra', 'parceiro', 'admin'].includes(r0 ?? '');
  let body;
  if (me.loading && !me.data) body = <Loading />;
  else if (me.error) body = <ErrorBox error={me.error} onRetry={me.reload} />;
  else if (needLogin && !user) body = <Login next={window.location.hash || '#/conta'} />;
  else if (r0 === 'comprar' && r1) body = <Comprar me={user!} editionId={r1} gift={r2 === 'presente'} reloadMe={me.reload} />;
  else if (r0 === 'compra' && r1) body = <CompraStatus id={r1} />;
  else if (r0 === 'conta') body = <Conta me={user!} tab={r1} reloadMe={me.reload} />;
  else if (r0 === 'parceiro') body = user!.operatorLocations > 0 ? <Parceiro /> : <ErrorBox error="Seu e-mail não está liberado como atendente. Peça ao Clube do Rolê para cadastrar." />;
  else if (r0 === 'admin') body = user!.admin ? <Admin me={user!} section={r1} reloadMe={me.reload} /> : <ErrorBox error="Acesso restrito." />;
  else if (r0 === 'termos') body = <Termos />;
  else body = <Venda />;
  return <Shell nav={nav}><Suspense fallback={<Loading />}>{body}</Suspense><footer className="foot"><a href="#/termos">Termos e privacidade</a> · Clube do Rolê</footer></Shell>;
}
