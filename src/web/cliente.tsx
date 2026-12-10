import type { ReactNode } from 'react';
import { message } from './api';
import { Icon, Skyline } from './icons';

/** Peças da área do cliente no visual aprovado (jornada + pacote visual). */
export function CrApp({ children, nav }: { children: ReactNode; nav?: ReactNode }) {
  return <div className={`cr-app${nav ? ' with-nav' : ''}`}>{children}{nav}</div>;
}

export function Head({ title, back, close, right, support, tall, children }: { title?: ReactNode; back?: string | (() => void); close?: string | (() => void); right?: ReactNode; support?: boolean; tall?: boolean; children?: ReactNode }) {
  const nav = back ?? close;
  const btn = nav === undefined ? null : typeof nav === 'string'
    ? <a className="cr-iconbtn" href={nav} aria-label={back ? 'Voltar' : 'Fechar'}><Icon name={back ? 'left' : 'x'} /></a>
    : <button className="cr-iconbtn" onClick={nav} aria-label={back ? 'Voltar' : 'Fechar'}><Icon name={back ? 'left' : 'x'} /></button>;
  return (
    <header className={`cr-head${support ? ' support' : ''}${tall ? ' tall' : ''}`}>
      <Skyline />
      {(title || btn || right) && <div className="cr-topbar">{btn}{title && <h1 className="t">{title}</h1>}{!title && <span style={{ flex: 1 }} />}{right}</div>}
      {children}
    </header>
  );
}

export type NavTab = 'inicio' | 'compras' | 'uso' | 'perfil';
export function BottomNav({ on }: { on: NavTab }) {
  const items: Array<[NavTab, string, string, string]> = [['inicio', '#/conta', 'home', 'Início'], ['compras', '#/conta/compras', 'ticket', 'Compras'], ['uso', '#/conta/uso', 'clock', 'Histórico'], ['perfil', '#/conta/perfil', 'user', 'Conta']];
  return (
    <nav className="cr-nav" aria-label="Navegação">
      {items.map(([k, href, ic, label]) => <a key={k} href={href} className={on === k ? 'on' : ''} aria-current={on === k ? 'page' : undefined} aria-label={label}><Icon name={ic} /><span>{label}</span></a>)}
    </nav>
  );
}

const TONES = ['a', 'p', 'n'] as const;
export function initials(name: string) {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(x => x.length > 2 || /^\p{Lu}/u.test(x));
  return ((w[0]?.[0] ?? name[0] ?? '?') + (w[1]?.[0] ?? '')).toUpperCase();
}
function tone(seed: string) { let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return TONES[h % TONES.length]!; }
export function Thumb({ name, size }: { name: string; size?: 'sm' | 'lg' }) {
  return <div className={`cr-thumb ${tone(name)}${size ? ` ${size}` : ''}`} aria-hidden="true">{initials(name)}</div>;
}

export function Tag({ tone: t = 'neutral', children }: { tone?: 'deal' | 'member' | 'ok' | 'bad' | 'neutral' | 'hot' | 'onroxo'; children: ReactNode }) {
  return <span className={`cr-badge ${t}`}>{children}</span>;
}

/** Selo curto do benefício (o texto por extenso vem do servidor). */
export function benefitTag(type: string, value: number | null): string {
  if (type === '2POR1') return '2 por 1';
  if (type === 'PERCENTUAL') return `-${value ?? 0}%`;
  if (type === 'VALOR_FIXO') return `-${((value ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}`;
  if (type === 'COMBO') return 'Combo';
  return type;
}

export function CrError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  return <div className="cr-alert bad" role="alert">{typeof error === 'string' ? error : message(error)} {onRetry && <button className="cr-link" onClick={onRetry}>Tentar de novo</button>}</div>;
}
export function CrLoading({ label = 'Carregando…' }: { label?: string }) { return <p className="cr-muted" role="status" style={{ textAlign: 'center', padding: 24 }}>{label}</p>; }

export function Foot() {
  return <footer className="cr-foot"><a href="#/termos">Termos e privacidade</a> · Clube do Rolê</footer>;
}
