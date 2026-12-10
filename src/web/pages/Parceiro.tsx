import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { get, post } from '../api';
import { Badge, dateTime, ErrorBox, Loading, Tabs, useAction, useLoad } from '../ui';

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
  useEffect(() => {
    let stream: MediaStream | null = null, raf = 0, stop = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const W = window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BD };
    const detector = W.BarcodeDetector ? new W.BarcodeDetector({ formats: ['qr_code'] }) : null;
    const loop = async () => {
      if (stop) return;
      const v = video.current;
      if (v && v.readyState >= 2) {
        try {
          let value: string | undefined;
          if (detector) value = (await detector.detect(v))[0]?.rawValue;
          else if (ctx) {
            canvas.width = v.videoWidth; canvas.height = v.videoHeight;
            ctx.drawImage(v, 0, 0);
            value = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' })?.data;
          }
          if (value) { onCode(value); return; }
        } catch { /* quadro ruim */ }
      }
      raf = requestAnimationFrame(() => void loop());
    };
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(s => { stream = s; if (video.current) { video.current.srcObject = s; void video.current.play(); } void loop(); })
      .catch(() => setErr('Não foi possível abrir a câmera. Permita o acesso ou digite o código.'));
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); };
  }, [onCode]);
  return err ? <p className="alert">{err}</p> : <video ref={video} className="scanner" muted playsInline aria-label="Câmera para ler o QR" />;
}

export function Parceiro() {
  const me = useLoad(() => get<{ email: string; locations: Array<{ id: string; name: string; partner: string }> }>('/api/operator/me'));
  const [tab, setTab] = useState<'validar' | 'historico'>('validar');
  if (me.loading) return <Loading />;
  if (me.error) return <ErrorBox error={me.error} onRetry={me.reload} />;
  return (
    <>
      <h1 className="h2">Validar cupom</h1>
      <p className="muted">{me.data!.locations.map(l => `${l.partner} · ${l.name}`).join(' / ')}</p>
      <Tabs value={tab} onChange={setTab} items={[['validar', 'Validar'], ['historico', 'Histórico']]} />
      {tab === 'validar' ? <Validar /> : <Historico locations={me.data!.locations} />}
    </>
  );
}

function Validar() {
  const [mode, setMode] = useState<'idle' | 'scan'>('idle');
  const [short, setShort] = useState('');
  const [found, setFound] = useState<Lookup | null>(null);
  const [loc, setLoc] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const idem = useRef('');
  const a = useAction();
  const lookup = async (input: { qr?: string; shortCode?: string }) => {
    setMode('idle');
    const r = await a.run(() => post<Lookup>('/api/operator/lookup', input));
    if (r) { setFound(r); setLoc(r.locations[0]?.id ?? ''); idem.current = crypto.randomUUID(); }
  };
  const confirm = async () => {
    const r = await a.run(() => post<Receipt>('/api/operator/confirm', { challengeId: found!.challengeId, locationId: loc, idempotencyKey: idem.current }));
    if (r) { setReceipt(r); setFound(null); setShort(''); }
  };
  const reset = () => { setReceipt(null); setFound(null); setShort(''); a.setError(null); };

  if (receipt) return (
    <section className="card stack center receipt">
      <Badge tone="ok">Resgate confirmado</Badge>
      <h2 className="h2">{receipt.offerTitle}</h2>
      <p>Cliente: <b>{receipt.customerFirstName}</b></p>
      <p className="code">{receipt.receiptCode}</p>
      <small className="muted">{dateTime(receipt.at)} · uso {receipt.useNumber} de {receipt.usageLimit}</small>
      <button className="btn primary block" onClick={reset}>Validar outro</button>
    </section>
  );
  if (found) return (
    <section className="card stack">
      <p className="muted">Confira com o cliente antes de confirmar</p>
      <h2 className="h2">{found.offer.title}</h2>
      <p>Cliente: <b>{found.customerFirstName}</b> · {found.offer.benefit}</p>
      <dl className="rules">
        {found.offer.minPeople && <><dt>Mínimo de pessoas</dt><dd>{found.offer.minPeople}</dd></>}
        {found.offer.eligibleItems && <><dt>Vale para</dt><dd>{found.offer.eligibleItems}</dd></>}
        {found.offer.excludedItems && <><dt>Não vale para</dt><dd>{found.offer.excludedItems}</dd></>}
        {found.offer.rules && <><dt>Regras</dt><dd className="pre">{found.offer.rules}</dd></>}
      </dl>
      {!found.withinSchedule && <p className="alert bad">Fora do dia ou horário deste benefício.</p>}
      {found.locations.length > 1 && (
        <label className="field"><span>Unidade</span><select value={loc} onChange={e => setLoc(e.target.value)}>{found.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      )}
      <button className="btn primary block big" disabled={a.busy || !found.withinSchedule} onClick={confirm}>{a.busy ? 'Confirmando…' : 'Confirmar uso'}</button>
      <button className="link" onClick={reset}>Cancelar</button>
      <ErrorBox error={a.error} />
    </section>
  );
  return (
    <section className="stack">
      {mode === 'scan' ? <Scanner onCode={v => void lookup({ qr: v })} /> : <button className="btn primary block big" onClick={() => { a.setError(null); setMode('scan'); }}>Ler QR do cliente</button>}
      {mode === 'scan' && <button className="link" onClick={() => setMode('idle')}>Fechar câmera</button>}
      <form className="card stack" onSubmit={e => { e.preventDefault(); void lookup({ shortCode: short }); }}>
        <label className="field"><span>Ou digite o código de 6 caracteres</span>
          <input className="code-input" value={short} maxLength={6} autoCapitalize="characters" autoComplete="off" onChange={e => setShort(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></label>
        <button className="btn quiet block" disabled={short.length !== 6 || a.busy}>Conferir código</button>
      </form>
      <ErrorBox error={a.error} />
    </section>
  );
}

function Historico({ locations }: { locations: Array<{ id: string; name: string }> }) {
  const [loc, setLoc] = useState(locations[0]?.id ?? '');
  const l = useLoad(() => get<{ redemptions: Array<{ receiptCode: string; at: number; reversed: boolean; title: string; customer: string }> }>(`/api/operator/history?location=${loc}`), [loc]);
  return (
    <section className="stack">
      {locations.length > 1 && <select value={loc} onChange={e => setLoc(e.target.value)} aria-label="Unidade">{locations.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
      {l.loading ? <Loading /> : <ErrorBox error={l.error} />}
      <div className="list">
        {l.data?.redemptions.map(r => <div key={r.receiptCode} className="item"><div className="grow"><b>{r.title}</b><small className="muted">{dateTime(r.at)} · {r.customer} · {r.receiptCode}</small></div>{r.reversed && <Badge tone="bad">Estornado</Badge>}</div>)}
        {l.data && !l.data.redemptions.length && <p className="muted">Nenhum resgate nos últimos 60 dias.</p>}
      </div>
    </section>
  );
}
