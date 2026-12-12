import type { ReactNode } from 'react';
import { LoadingMark } from './loading';
import { useEntrance } from './motion';
import { message } from './api';
import { Icon, Scene, categoryIcon } from './icons';

/** Peças da área do assinante, venda e parceiro na identidade V2 "Pôr do Sol" (docs/09, design/v2-por-do-sol). */
export const LOGO = '/marca/clube-do-role-adesivo-160.png';

export function CrApp({ children, nav, noite, cta, className, motionKey = '', motion = true }: { children: ReactNode; nav?: ReactNode; noite?: boolean; cta?: boolean; className?: string; motionKey?: string | number | boolean; motion?: boolean }) {
  const entrance = useEntrance<HTMLDivElement>(motionKey, motion, true);
  return <div ref={entrance} className={`cr-app${nav ? ' with-nav' : ''}${noite ? ' noite' : ''}${cta ? ' with-cta' : ''}${className ? ` ${className}` : ''}`}>{noite && <div className="cr-deco-sol" aria-hidden="true" />}{children}{nav}</div>;
}

/** Botão redondo creme de voltar/fechar (44px). */
export function RoundBack({ to, label = 'Voltar', icon = 'arrowleft' }: { to: string | (() => void); label?: string; icon?: string }) {
  return typeof to === 'string'
    ? <a className="cr-roundbtn" href={to} aria-label={label}><Icon name={icon} /></a>
    : <button type="button" className="cr-roundbtn" onClick={to} aria-label={label}><Icon name={icon} /></button>;
}

/** Cabeçalho V2: escuro com a cena do logo (cidade), sol (oferta) ou só o sol (perfil). */
export function Head({ title, back, close, right, scene = 'perfil', tone, lifted, children }: { title?: ReactNode; back?: string | (() => void); close?: string | (() => void); right?: ReactNode; scene?: 'cidade' | 'sol' | 'perfil' | 'nenhuma'; tone?: 'sol'; lifted?: boolean; children?: ReactNode }) {
  const nav = back ?? close;
  const btn = nav === undefined ? null : <RoundBack to={nav} label={back ? 'Voltar' : 'Fechar'} icon={back ? 'arrowleft' : 'x'} />;
  return (
    <header className={`cr-head${tone === 'sol' ? ' sol' : ''}${scene === 'cidade' ? ' scene' : ''}${lifted ? ' lifted' : ''}`}>
      {scene !== 'nenhuma' && <Scene kind={tone === 'sol' ? 'sol' : scene === 'cidade' ? 'cidade' : 'perfil'} />}
      {(title || btn || right) && <div className="cr-topbar">{btn}{title ? <h1 className="t">{title}</h1> : <span style={{ flex: 1 }} />}{right}</div>}
      {children}
    </header>
  );
}

/** Marca no cabeçalho: adesivo girado −6°. */
export function Brand({ right }: { right?: ReactNode }) {
  return <div className="cr-brand"><a href="#/" aria-label="Clube do Rolê, início"><img src={LOGO} alt="" width={54} height={52} /></a><span className="nome" aria-hidden="true">Clube do Rolê</span>{right}</div>;
}

export type NavTab = 'inicio' | 'economia' | 'cupons' | 'uso' | 'perfil';
/** Navegação flutuante escura; o botão central sol leva aos cupons. */
export function BottomNav({ on }: { on: NavTab }) {
  const items: Array<[NavTab, string, string, string]> = [['inicio', '#/conta', 'home', 'Início'], ['economia', '#/conta/economia', 'trophy', 'Economia'], ['cupons', '#/conta/cupons', 'qr', 'Usar cupom'], ['uso', '#/conta/uso', 'clock', 'Histórico'], ['perfil', '#/conta/perfil', 'user', 'Conta']];
  return (
    <nav className="cr-nav" aria-label="Navegação">
      {items.map(([k, href, ic, label]) => <a key={k} href={href} className={k === 'cupons' ? 'central' : undefined} aria-current={on === k ? 'page' : undefined} aria-label={label} title={label}><Icon name={ic} size={k === 'cupons' ? 24 : 22} /><span className="ux-nav-label">{label}</span></a>)}
    </nav>
  );
}

const ARTES = ['sol', 'spray', 'ceu', 'laranja'] as const;
export type Arte = typeof ARTES[number];
function hash(seed: string) { let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
/** Cor da arte em grafite, estável por parceiro. */
export function arte(seed: string): Arte { return ARTES[hash(seed) % ARTES.length]!; }
/** Palavra em grafite do card: tirada do nome do parceiro (dado da API). */
export function grafite(name: string) {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  const pick = w.find(x => x.length > 3 && !/^(bar|casa|caf[eé]|loja|restaurante|lanchonete|pizzaria)$/i.test(x)) ?? w[0] ?? name;
  return pick.length > 10 ? pick.slice(0, 9) : pick;
}
export function initials(name: string) {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(x => x.length > 2 || /^\p{Lu}/u.test(x));
  return ((w[0]?.[0] ?? name[0] ?? '?') + (w[1]?.[0] ?? '')).toUpperCase();
}
export function Thumb({ name }: { name: string }) {
  return <div className={`cr-thumb bg-${arte(name)}`} aria-hidden="true">{initials(name)}</div>;
}

export function Tag({ tone: t = 'neutral', children }: { tone?: 'deal' | 'member' | 'ok' | 'bad' | 'neutral' | 'hot' | 'sol' | 'spray'; children: ReactNode }) {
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
/** Selo do benefício em Anton: valor grande e legenda curta. */
export function seal(type: string, value: number | null): [string, string] {
  if (type === '2POR1') return ['2x1', ''];
  if (type === 'PERCENTUAL') return [`-${value ?? 0}%`, 'off'];
  if (type === 'VALOR_FIXO') return [`-R$${Math.round((value ?? 0) / 100)}`, 'off'];
  if (type === 'COMBO') return ['Combo', ''];
  return [type, ''];
}

export function CrError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  return <div className="cr-alert bad" role="alert">{typeof error === 'string' ? error : message(error)} {onRetry && <button type="button" className="cr-link" onClick={onRetry}>Tentar de novo</button>}</div>;
}
export function CrLoading({ label = 'Carregando…' }: { label?: string }) { return <LoadingMark label={label} />; }

export function Foot({ instagram }: { instagram?: string | null }) {
  return <footer className="cr-foot"><a href="#/termos">Termos de uso</a> · <a href="#/privacidade">Privacidade</a>{instagram && <> · <a href={`https://www.instagram.com/${instagram}/`} target="_blank" rel="noreferrer">@{instagram}</a></>} · Clube do Rolê</footer>;
}

const CORES_CAT = ['sol', 'ceu', 'brasa', 'laranja', 'spray'] as const;
const GIROS = [-6, 5, -4, 7, -3];
/** Categorias como círculos coloridos levemente girados (−7° a 7°). */
export function Categorias({ cats, on, set, cores }: { cats: string[]; on: string | null; set: (c: string | null) => void; cores?: Record<string, string> }) {
  const all: Array<[string | null, string, string]> = [[null, 'Todos', 'percent'], ...cats.map(c => [c, c, categoryIcon(c)] as [string, string, string])];
  return (
    <div className="cr-cats" role="group" aria-label="Categorias">
      {all.map(([k, label, ic], i) => (
        <button key={label} type="button" className="cr-cat" aria-pressed={on === k} onClick={() => set(k)}>
          <span className={`bola ${k && cores?.[k] ? `cor-${cores[k]}` : `bg-${CORES_CAT[i % CORES_CAT.length]}`}`} style={{ transform: `rotate(${GIROS[i % GIROS.length]}deg)` }}><Icon name={ic} size={26} /></span>
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

/** Passos do "Como funciona", com círculos numerados coloridos. */
export function Passos({ items }: { items: string[] }) {
  return <ol className="cr-passos">{items.map((t, i) => <li key={t} className="cr-passo"><span className={`n bg-${CORES_CAT[i % 3]}`} style={{ transform: `rotate(${GIROS[i]}deg)` }} aria-hidden="true">{i + 1}</span><span>{t}</span></li>)}</ol>;
}
