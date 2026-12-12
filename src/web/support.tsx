import { useState } from 'react';
import { get } from './api';
import { instagramHandle, instagramUrl } from '../shared/instagram';
import { CrError } from './cliente';
import { useAction } from './ui';

/** Carrega o contato oficial apenas quando solicitado; nunca inventa um canal. */
export function SupportLink() {
  const [opened, setOpened] = useState(false);
  const [handle, setHandle] = useState<string | null>(null);
  const a = useAction();
  const load = async () => {
    if (a.busy) return;
    const cfg = await a.run(() => get<{ clubInstagram?: string | null }>('/api/public/config'));
    if (cfg) { setHandle(instagramHandle(cfg.clubInstagram)); setOpened(true); }
  };
  return <div className="ux-support">
    {!opened && <button type="button" className="cr-link" disabled={a.busy} onClick={load}>{a.busy ? 'Buscando contato…' : 'Preciso de ajuda'}</button>}
    {opened && (handle ? <a className="cr-link" href={instagramUrl(handle)} target="_blank" rel="noreferrer">Falar com o clube no Instagram</a> : <p className="cr-caption">O canal de contato ainda não está configurado.</p>)}
    <CrError error={a.error} onRetry={load} />
    {opened && <a className="cr-link" href="#/cancelamento">Informações sobre cancelamento e reembolso</a>}
  </div>;
}
