import { useEffect, useRef, useState } from 'react';
import { SupportLink } from '../support';
import { get, post } from '../api';
import { dateTime, useAction, useLoad, useView } from '../ui';
import { Brand, CrApp, CrError, CrLoading, Head, Tag } from '../cliente';
import { ParceiroNumeros } from './ParceiroNumeros';
import { Icon } from '../icons';

type Lookup = {
  challengeId: string; customerFirstName: string; usesLeft: number; withinSchedule: boolean; expiresAt: number;
  offer: { title: string; partner: string; benefit: string; minPeople: number | null; eligibleItems: string | null; excludedItems: string | null; rules: string | null };
  locations: Array<{ id: string; name: string }>;
};
type Receipt = { receiptCode: string; at: number; offerTitle: string; customerFirstName: string; useNumber: number; usageLimit: number };
type BD = { detect: (s: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };

/** Leitura do QR pela câmera: BarcodeDetector nativo quando existe, jsQR nos demais. */
function Scanner({ onCode }: { onCode: (v: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const callback = useRef(onCode);
  callback.current = onCode;
  useEffect(() => {
    let stream: MediaStream | null = null, raf = 0, stop = false, lastFrame = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const W = window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BD };
    let detector: BD | null = null;
    let fallback: typeof import('jsqr').default | null = null;
    try { if (W.BarcodeDetector) detector = new W.BarcodeDetector({ formats: ['qr_code'] }); } catch { /* jsQR */ }
    const loop = async () => {
      if (stop) return;
      const v = video.current;
      if (v && v.readyState >= 2 && performance.now() - lastFrame >= 85) {
        lastFrame = performance.now();
        try {
          let value: string | undefined;
          if (detector) { try { value = (await detector.detect(v))[0]?.rawValue; } catch { detector = null; } }
          if (!detector && ctx) {
            fallback ??= (await import('jsqr')).default;
            if (stop) return;
            canvas.width = v.videoWidth; canvas.height = v.videoHeight;
            ctx.drawImage(v, 0, 0);
            value = fallback(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' })?.data;
          }
          if (value && !stop) { callback.current(value); return; }
        } catch { /* quadro ruim */ }
      }
      if (!stop) raf = requestAnimationFrame(() => void loop());
    };
    if (!navigator.mediaDevices?.getUserMedia) { setErr('Câmera indisponível. Digite o código do cliente.'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(async s => { if (stop) { s.getTracks().forEach(t => t.stop()); return; } stream = s; if (video.current) { video.current.srcObject = s; await video.current.play(); } if (!stop) { setReady(true); void loop(); } })
      .catch(() => { stream?.getTracks().forEach(t => t.stop()); if (!stop) setErr('Não foi possível abrir a câmera. Permita o acesso ou digite o código.'); });
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); };
  }, []);
  return err ? <p className="cr-alert" role="alert">{err}</p> : <div className="ux-scanner"><video ref={video} className="cr-scanner" muted playsInline aria-label="Câmera para ler o QR" /><span className="ux-scan-guide" aria-hidden="true" /><p role="status" className="ux-scan-label">{ready ? 'Aponte para o QR Code do cliente' : 'Abrindo câmera…'}</p></div>;
}

/** Painel do atendente/parceiro (V2, marca Clube do Rolê): validar pelo QR ou pelo código curto e ver o histórico. */
export function Parceiro() {
  const me = useLoad(() => get<{ email: string; locations: Array<{ id: string; name: string; partner: string }> }>('/api/operator/me'));
  const [tab, setTab] = useState<'validar' | 'historico' | 'numeros'>('validar');
  return (
    <CrApp motionKey={tab} className={`cr-partner-wide cr-partner-${tab}`}>
      <Head>
        <Brand right={<a className="cr-pill-link" href="#/conta">Minha conta</a>} />
        <div className="cr-stack" style={{ gap: 4 }}>
          <span className="cr-caption" style={{ fontWeight: 700 }}>Painel do parceiro</span>
          <h1 className="cr-h1">{tab === 'validar' ? 'Validar cupom' : tab === 'historico' ? 'Histórico de resgates' : 'Números do parceiro'}</h1>
          {me.data && <span className="cr-caption cr-muted">{me.data.locations.map(l => `${l.partner} · ${l.name}`).join(' / ')}</span>}
        </div>
      </Head>
      <div className="cr-scroll">
        {me.loading ? <CrLoading /> : me.error ? <CrError error={me.error} onRetry={me.reload} /> : <>
          <div className="cr-chips" role="group" aria-label="Seção">
            <button type="button" className="cr-chip" aria-pressed={tab === 'validar'} onClick={() => setTab('validar')}><Icon name="scan" size={16} />Validar</button>
            <button type="button" className="cr-chip" aria-pressed={tab === 'historico'} onClick={() => setTab('historico')}><Icon name="clock" size={16} />Histórico</button>
            <button type="button" className="cr-chip" aria-pressed={tab === 'numeros'} onClick={() => setTab('numeros')}><Icon name="chart" size={16} />Números</button>
          </div>
          {tab === 'validar' ? <Validar /> : tab === 'numeros' ? <ParceiroNumeros /> : <Historico locations={me.data!.locations} />}
        </>}
      </div>
    </CrApp>
  );
}

function Validar() {
  const [mode, setMode] = useState<'idle' | 'scan'>('idle');
  const [short, setShort] = useState('');
  const [found, setFound] = useState<Lookup | null>(null);
  const [loc, setLoc] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const idem = useRef('');
  const lock = useRef(false);
  const a = useAction();
  const lookup = async (input: { qr?: string; shortCode?: string }) => {
    if (lock.current) return;
    lock.current = true;
    setMode('idle');
    try {
      const r = await a.run(() => post<Lookup>('/api/operator/lookup', input));
      if (r) { setFound(r); setLoc(r.locations[0]?.id ?? ''); idem.current = crypto.randomUUID(); }
    } finally { lock.current = false; }
  };
  const confirm = async () => {
    if (lock.current || !found) return;
    lock.current = true;
    try {
      const r = await a.run(() => post<Receipt>('/api/operator/confirm', { challengeId: found.challengeId, locationId: loc, idempotencyKey: idem.current }));
      if (r) { setReceipt(r); setFound(null); setShort(''); }
    } finally { lock.current = false; }
  };
  const reset = () => { setReceipt(null); setFound(null); setShort(''); a.setError(null); };

  if (receipt) return (
    <section key="receipt" className="cr-card sombra cr-pad cr-stack cr-center motion-state">
      <div className="cr-okmark"><Icon name="check" size={48} /></div>
      <Tag tone="ok">Resgate confirmado</Tag>
      <h2 className="cr-title">{receipt.offerTitle}</h2>
      <p style={{ margin: 0 }}>Cliente: <b>{receipt.customerFirstName}</b></p>
      <p className="cr-code">{receipt.receiptCode}</p>
      <small className="cr-caption cr-muted">{dateTime(receipt.at)} · uso {receipt.useNumber} de {receipt.usageLimit}</small>
      <button className="cr-btn cr-btn-primary cr-btn-block" onClick={() => { reset(); setMode('scan'); }}><Icon name="qr" size={20} />Ler próximo QR</button>
      <button className="cr-btn cr-btn-quiet cr-btn-block" onClick={reset}>Validar outro</button>
    </section>
  );
  if (found) return (
    <section key="confirm" className="cr-card sombra cr-pad cr-stack motion-state">
      <p className="cr-caption cr-muted" style={{ margin: 0 }}>Confira com o cliente antes de confirmar</p>
      <h2 className="cr-title">{found.offer.title}</h2>
      <p style={{ margin: 0 }}>Cliente: <b>{found.customerFirstName}</b> · {found.offer.benefit}</p>
      {(found.offer.minPeople || found.offer.eligibleItems || found.offer.excludedItems || found.offer.rules) && (
        <div className="cr-regras">
          <b>Regras</b>
          <ul>
            {found.offer.minPeople && <li><b>Mínimo de pessoas:</b> {found.offer.minPeople}</li>}
            {found.offer.eligibleItems && <li><b>Vale para:</b> {found.offer.eligibleItems}</li>}
            {found.offer.excludedItems && <li><b>Não vale para:</b> {found.offer.excludedItems}</li>}
            {found.offer.rules && <li style={{ whiteSpace: 'pre-wrap' }}>{found.offer.rules}</li>}
          </ul>
        </div>
      )}
      {!found.withinSchedule && <p className="cr-alert bad" style={{ margin: 0 }}>Fora do dia ou horário deste benefício.</p>}
      {found.locations.length > 1 && (
        <label className="cr-field"><span>Unidade</span><select value={loc} onChange={e => setLoc(e.target.value)}>{found.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      )}
      <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy || !found.withinSchedule} onClick={confirm}>{a.busy ? 'Confirmando…' : 'Confirmar uso'}</button>
      <button className="cr-link" disabled={a.busy} onClick={reset}>Cancelar</button>
      <CrError error={a.error} />
    </section>
  );
  return (
    <section key="lookup" className="cr-stack motion-state">
      {mode === 'scan' ? <Scanner onCode={v => void lookup({ qr: v })} /> : <button className="cr-btn cr-btn-primary cr-btn-block" disabled={a.busy} onClick={() => { a.setError(null); setMode('scan'); }}><Icon name="qr" size={20} />Ler QR do cliente</button>}
      {mode === 'scan' && <button className="cr-link" onClick={() => setMode('idle')}>Fechar câmera</button>}
      <form className="cr-card sombra cr-pad cr-stack" onSubmit={e => { e.preventDefault(); void lookup({ shortCode: short }); }}>
        <label className="cr-field"><span>Ou digite o código de 6 caracteres</span>
          <input className="code-input" value={short} maxLength={6} autoCapitalize="characters" autoComplete="off" onChange={e => setShort(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></label>
        <button className="cr-btn cr-btn-quiet cr-btn-block" disabled={short.length !== 6 || a.busy}>{a.busy ? 'Conferindo…' : 'Conferir código'}</button>
      </form>
      <CrError error={a.error} />
      {a.error && <SupportLink />}
    </section>
  );
}

function Historico({ locations }: { locations: Array<{ id: string; name: string }> }) {
  const [loc, setLoc] = useState(locations[0]?.id ?? '');
  const l = useView<{ redemptions: Array<{ receiptCode: string; at: number; reversed: boolean; title: string; customer: string }> }>(`/api/operator/history?location=${loc}`);
  return (
    <section className="cr-stack">
      {locations.length > 1 && <label className="cr-field"><span>Unidade</span><select value={loc} onChange={e => setLoc(e.target.value)}>{locations.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
      {l.loading ? <CrLoading /> : <CrError error={l.error} onRetry={l.reload} />}
      {l.refreshing && l.data && <span className="sr-only" role="status">Atualizando histórico…</span>}
      {l.data && (l.data.redemptions.length ? (
        <div className="cr-list">
          {l.data.redemptions.map(r => <div key={r.receiptCode} className="cr-row"><div className="grow"><span>{r.title}</span><span className="sub">{dateTime(r.at)} · {r.customer} · {r.receiptCode}</span></div>{r.reversed && <Tag tone="bad">Estornado</Tag>}</div>)}
        </div>
      ) : <p className="cr-muted" style={{ textAlign: 'center' }}>Nenhum resgate nos últimos 60 dias.</p>)}
    </section>
  );
}
