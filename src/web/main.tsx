import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { cleanTrackingUrl } from './url';
import { CrApp, CrLoading } from './cliente';
import '../../design/v2-por-do-sol/tokens.css';
import '../../design/tokens/tooru.css';
import './temas.css';
import './styles.css';
import './cliente.css';
import './instalar'; // escuta o convite de instalação do navegador desde o início

// Limpa a barra de endereço antes de montar o app, sem redirecionamento ou reload.
cleanTrackingUrl();
window.addEventListener('hashchange', cleanTrackingUrl);

createRoot(document.getElementById('root')!).render(<React.StrictMode><Suspense fallback={<CrApp><CrLoading /></CrApp>}><App /></Suspense></React.StrictMode>);
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const register = () => { void navigator.serviceWorker.register('/sw.js').catch(() => undefined); };
  // A instalação do PWA não disputa recursos com a primeira renderização.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
