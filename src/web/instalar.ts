import { useEffect, useState } from 'react';

/**
 * Convite para adicionar o Clube do Rolê à tela inicial (PWA, DEC-030). O Android/Chrome oferece o botão
 * "Instalar" pelo evento beforeinstallprompt; no iPhone só existe o caminho manual (Compartilhar › Adicionar à Tela de Início).
 */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: InstallEvent | null = null;
const subs = new Set<() => void>();
const ping = () => subs.forEach(f => f());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as InstallEvent; ping(); });
  window.addEventListener('appinstalled', () => { deferred = null; localStorage.setItem('cdr-instalado', '1'); ping(); });
}

export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isMobile = () => isIos() || /Android/i.test(navigator.userAgent);

export type Instalar = { needed: boolean; canPrompt: boolean; ios: boolean; prompt: () => Promise<void> };
export function useInstalar(): Instalar {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(n => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  const installed = isStandalone() || localStorage.getItem('cdr-instalado') === '1';
  return {
    // Só no celular: no computador o convite atrapalha mais do que ajuda.
    needed: !installed && isMobile(),
    canPrompt: !!deferred,
    ios: isIos(),
    prompt: async () => {
      if (!deferred) return;
      await deferred.prompt();
      const r = await deferred.userChoice;
      if (r.outcome === 'accepted') localStorage.setItem('cdr-instalado', '1');
      deferred = null;
      ping();
    },
  };
}
