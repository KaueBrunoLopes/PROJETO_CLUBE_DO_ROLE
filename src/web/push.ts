import { useCallback, useEffect, useState } from 'react';
import { ApiFail, get, message, post } from './api';

/**
 * Notificações no celular (DEC-045): Web Push do próprio navegador, sem custo por envio.
 * A permissão só é pedida depois de um toque da pessoa. No iPhone exige iOS 16.4+ e o app instalado na tela inicial.
 */
export type PushState = 'unsupported' | 'install' | 'denied' | 'off' | 'on' | 'busy';

const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const t = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration()) ?? navigator.serviceWorker.register('/sw.js');
}

export function usePush() {
  const [state, setState] = useState<PushState>('busy');
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    if (!supported()) { setState(ios() && !standalone() ? 'install' : 'unsupported'); return; }
    if (Notification.permission === 'denied') { setState('denied'); return; }
    try {
      const sub = await (await registration()).pushManager.getSubscription();
      setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
    } catch { setState('off'); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const enable = useCallback(async () => {
    setError(null);
    setState('busy');
    try {
      if ((await Notification.requestPermission()) !== 'granted') { await refresh(); return; }
      const reg = await registration();
      await navigator.serviceWorker.ready;
      const { publicKey } = await get<{ publicKey: string }>('/api/push/key');
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await post('/api/push/subscribe', { endpoint: j.endpoint, keys: j.keys });
      setState('on');
    } catch (e) {
      setError(e instanceof ApiFail ? message(e) : 'Não deu para ligar as notificações neste aparelho agora.');
      await refresh();
    }
  }, [refresh]);

  const disable = useCallback(async () => {
    setError(null);
    setState('busy');
    try {
      const sub = await (await registration()).pushManager.getSubscription();
      if (sub) { await post('/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => undefined); await sub.unsubscribe(); }
    } finally { await refresh(); }
  }, [refresh]);

  return { state, error, enable, disable };
}
