// Gráficos e peças do painel de indicadores (Tooru). SVG/HTML próprios, sem biblioteca: cores só dos tokens Tooru.
import { useId, useState, type ReactNode } from 'react';

export const fmtInt = (v: number) => v.toLocaleString('pt-BR');
export const fmtBRL = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: cents % 100 ? 2 : 0 });
export const fmtPct = (v: number, digits = 0) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: digits })}%`;
export const fmtDay = (k: string) => k.split('-').reverse().slice(0, 2).join('/');
export const fmtMonth = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit', timeZone: 'UTC' });
export function fmtDuration(ms: number | null) {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim() : `${(s / 3600).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
}

/** Variação contra o período anterior. `inverse`: subir é ruim (ex.: reembolsos). */
export function Delta({ cur, prev, inverse }: { cur: number; prev: number; inverse?: boolean }) {
  if (!prev && !cur) return <span className="delta">sem movimento</span>;
  if (!prev) return <span className="delta">sem base no período anterior</span>;
  const d = (cur - prev) / prev;
  if (Math.abs(d) < 0.005) return <span className="delta">= período anterior</span>;
  const good = inverse ? d < 0 : d > 0;
  return <span className={`delta ${good ? 'up' : 'down'}`}>{d > 0 ? '▲' : '▼'} {fmtPct(Math.abs(d))} <span className="muted">vs. anterior</span></span>;
}

export function Kpi({ label, value, hint, children }: { label: string; value: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return <div className="kpi"><span>{label}</span><b>{value}</b>{children}{hint && <small>{hint}</small>}</div>;
}

type Pt = { label: string; cur: number; prev?: number };
/** Linha do período atual (bordô, contínua) contra o anterior (tracejada, neutra). Crosshair com tooltip e foco por teclado. */
export function TrendChart({ title, points, format = fmtInt, prevLabel = 'Período anterior', height = 200 }: { title: string; points: Pt[]; format?: (v: number) => string; prevLabel?: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  const W = 640, H = height, L = 8, R = 8, T = 12, B = 24;
  const hasPrev = points.some(p => (p.prev ?? 0) > 0);
  const max = Math.max(1, ...points.map(p => Math.max(p.cur, p.prev ?? 0)));
  const nice = niceMax(max);
  const x = (i: number) => L + (points.length <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1));
  const y = (v: number) => T + (H - T - B) * (1 - v / nice);
  const path = (k: 'cur' | 'prev') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k] ?? 0).toFixed(1)}`).join('');
  const every = Math.max(1, Math.ceil(points.length / 6));
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - L) / (W - L - R)) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, i)));
  };
  const h = hover != null ? points[hover] : null;
  return (
    <figure className="chart" aria-labelledby={`${id}-t`}>
      <figcaption className="chart-head">
        <span id={`${id}-t`} className="chart-title">{title}</span>
        {hasPrev && <span className="legend"><i className="key cur" />Período atual<i className="key prev" />{prevLabel}</span>}
      </figcaption>
      <div className="chart-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: gráfico de tendência; os valores estão na tabela e no CSV`}
          tabIndex={0} onPointerMove={onMove} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)}
          onKeyDown={e => { if (e.key === 'ArrowRight') setHover(v => Math.min(points.length - 1, (v ?? -1) + 1)); if (e.key === 'ArrowLeft') setHover(v => Math.max(0, (v ?? points.length) - 1)); }}>
          {[0, 0.5, 1].map(f => <line key={f} className="grid" x1={L} x2={W - R} y1={y(nice * f)} y2={y(nice * f)} />)}
          {hasPrev && <path className="line prev" d={path('prev')} />}
          <path className="line cur" d={path('cur')} />
          {h && <line className="cross" x1={x(hover!)} x2={x(hover!)} y1={T} y2={H - B} />}
          {h && <circle className="dot" cx={x(hover!)} cy={y(h.cur)} r={4} />}
          {points.map((p, i) => (i % every === 0 && points.length - 1 - i >= every / 2) || i === points.length - 1 ? <text key={i} className="tick" x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}>{p.label}</text> : null)}
        </svg>
        <span className="ymax">{format(nice)}</span>
        {h && (
          <div className="tip" style={{ left: `${(x(hover!) / W) * 100}%` }} role="status">
            <small>{h.label}</small>
            <b><i className="key cur" />{format(h.cur)}</b>
            {hasPrev && <span><i className="key prev" />{format(h.prev ?? 0)}</span>}
          </div>
        )}
      </div>
    </figure>
  );
}
function niceMax(v: number) {
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= v) ?? v;
}

/** Barras horizontais de ranking (uma cor só: identidade não depende de cor). */
export function BarList({ rows, format = fmtInt, empty = 'Sem dados no período.' }: { rows: Array<{ label: string; value: number; note?: string }>; format?: (v: number) => string; empty?: string }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="barlist">
      {rows.map((r, i) => (
        <li key={i} title={`${r.label}: ${format(r.value)}`}>
          <span className="bl-label">{r.label}{r.note && <small className="muted"> · {r.note}</small>}</span>
          <span className="bl-track"><span className="bl-bar" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <b className="num">{format(r.value)}</b>
        </li>
      ))}
    </ul>
  );
}

/** Funil em degraus: largura proporcional ao primeiro passo e conversão entre passos. */
export function Funnel({ steps }: { steps: Array<{ label: string; value: number }> }) {
  const first = Math.max(1, steps[0]?.value ?? 1);
  return (
    <ol className="funnel">
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1]!.value : null;
        return (
          <li key={s.label}>
            <span className="fn-label">{s.label}</span>
            <span className="bl-track"><span className="bl-bar" style={{ width: `${Math.max(2, (s.value / first) * 100)}%` }} /></span>
            <b className="num">{fmtInt(s.value)}</b>
            <small className="muted fn-rate">{prev != null ? (prev ? `${fmtPct(s.value / prev, 1)} do passo anterior` : '—') : ''}</small>
          </li>
        );
      })}
    </ol>
  );
}

const DOW = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
/** Mapa de calor dia da semana × hora (sequencial: bege → bordô). */
export function Heatmap({ data }: { data: number[][] }) {
  const max = Math.max(1, ...data.flat());
  const [tip, setTip] = useState<string | null>(null);
  return (
    <div className="heat-wrap">
      <div className="heat" role="table" aria-label="Cupons usados por dia da semana e hora">
        <span />
        {Array.from({ length: 24 }, (_, h) => <span key={h} className="heat-h">{h % 3 === 0 ? `${h}h` : ''}</span>)}
        {data.map((row, d) => [
          <span key={`l${d}`} className="heat-d">{DOW[d]}</span>,
          ...row.map((v, h) => (
            <span key={`${d}-${h}`} className="heat-c" tabIndex={v ? 0 : -1} role="cell" aria-label={`${DOW[d]} ${h}h: ${v}`}
              style={{ background: v ? `color-mix(in srgb, var(--tooru-bordo) ${Math.round(12 + (v / max) * 88)}%, var(--tooru-bege-50))` : undefined }}
              onPointerEnter={() => setTip(`${DOW[d]}, ${h}h–${h + 1}h: ${fmtInt(v)} cupons`)} onFocus={() => setTip(`${DOW[d]}, ${h}h–${h + 1}h: ${fmtInt(v)} cupons`)}
              onPointerLeave={() => setTip(null)} onBlur={() => setTip(null)} />
          )),
        ])}
      </div>
      <p className="muted small heat-tip" role="status">{tip ?? 'Passe o mouse ou o foco numa célula para ver o número. Mais escuro = mais cupons.'}</p>
    </div>
  );
}

/** CSV para Excel em português: separador ";", BOM UTF-8, números sem milhar. */
export function downloadCsv(name: string, header: string[], rows: Array<Array<string | number | null | undefined>>) {
  const esc = (v: string | number | null | undefined) => {
    if (v == null) return '';
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
    return /[";\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [header, ...rows].map(r => r.map(esc).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${name}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Panel({ title, action, children, note }: { title: string; action?: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="card panel stack">
      <div className="row wrap"><h2 className="h3">{title}</h2>{action}</div>
      {children}
      {note && <p className="muted small">{note}</p>}
    </section>
  );
}
