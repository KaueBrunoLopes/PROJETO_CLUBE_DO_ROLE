import { useState, type ReactNode } from 'react';
import { Icon } from './icons';
import { LOGO, arte, initials, seal } from './cliente';
import type { TicketCor } from '../shared/categorias';
import './ticket.css';

/**
 * Cupom em formato de ticket (DEC-055): corpo creme e canhoto destacável na cor da categoria.
 * Intacto = pode usar; rasgado = já utilizado (o canhoto aparece destacado, levemente torto).
 */

/** Foto do parceiro (DEC-056). Se o link falhar, some e quem chamou mostra a arte de sempre. */
export function Foto({ src, className, alt = '', fallback }: { src: string | null | undefined; className?: string; alt?: string; fallback?: ReactNode }) {
  const [bad, setBad] = useState<string | null>(null);
  if (!src || bad === src) return <>{fallback ?? null}</>;
  return <img className={className} src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBad(src)} />;
}

function Selo({ type, value, big }: { type: string | null; value: number | null; big?: boolean }) {
  const [v, r] = type ? seal(type, value) : ['✓', ''];
  return <span className={`tk-selo${big ? ' big' : ''}`} aria-hidden="true"><span className="v">{v}</span>{r && <span className="r">{r}</span>}</span>;
}

export function Carimbo({ children, tone = 'usado' }: { children: ReactNode; tone?: 'usado' | 'estorno' }) {
  return <span className={`tk-carimbo ${tone}`}>{children}</span>;
}

/** Ticket horizontal das listas ("Usar cupom" e Histórico). */
/** Logo do parceiro (DEC-064): selo redondo no canto do ticket. Sem logo (ou link quebrado), não ocupa espaço. */
function LogoParceiro({ src, partner, className }: { src?: string | null; partner: string; className: string }) {
  return <Foto src={src} className={className} alt={`Logo de ${partner}`} />;
}

export function TicketMini({ cor, partner, photo, logo, title, meta, tags, type, value, rasgado, carimbo, onClick, disabled, label }: {
  cor: TicketCor; partner: string; photo?: string | null; logo?: string | null; title: string; meta?: ReactNode; tags?: ReactNode; type: string | null; value: number | null;
  rasgado?: boolean; carimbo?: ReactNode; onClick?: () => void; disabled?: boolean; label?: string;
}) {
  const inner = (
    <span className={`tk-forma${rasgado ? ' rasgado' : ''}`}>
      <span className={`tk-corpo${logo ? ' com-logo' : ''}`}>
        <Foto src={photo} className="tk-foto" fallback={<span className={`tk-foto bg-${arte(partner)}`} aria-hidden="true">{initials(partner)}</span>} />
        <span className="tk-txt">
          <b>{partner}</b>
          <span className="t">{title}</span>
          {meta && <span className="meta">{meta}</span>}
          {tags && <span className="tags">{tags}</span>}
          {carimbo}
        </span>
        <LogoParceiro src={logo} partner={partner} className="tk-plogo" />
      </span>
      <span className={`tk-canhoto cor-${cor}`}><Selo type={type} value={value} /></span>
    </span>
  );
  return onClick
    ? <button type="button" className={`tk mini${rasgado ? ' rasgado' : ''}`} onClick={onClick} disabled={disabled} aria-label={label}>{inner}{!disabled && <span className="tk-seta" aria-hidden="true"><Icon name="right" size={18} /></span>}</button>
    : <div className={`tk mini${rasgado ? ' rasgado' : ''}`} role="listitem" aria-label={label}>{inner}</div>;
}

/** Ticket vertical da tela do código e do comprovante: canhoto no topo. */
export function TicketGrande({ cor, category, partner, logo, title, type, value, rasgado, children }: {
  cor: TicketCor; category: string; partner: string; logo?: string | null; title: string; type: string | null; value: number | null; rasgado?: boolean; children: ReactNode;
}) {
  return (
    <div className={`tk grande${rasgado ? ' rasgado' : ''}`}>
      <div className={`tk-forma${rasgado ? ' rasgado' : ''}`}>
        <div className={`tk-canhoto cor-${cor}`}>
          <img src={LOGO} alt="" width={46} height={44} className="tk-logo" />
          <span className="tk-cat">{category}</span>
          <Selo type={type} value={value} big />
        </div>
        <div className="tk-corpo">
          <div className={`tk-cab${logo ? ' com-logo' : ''}`}><div className="tk-cab-txt"><b>{partner}</b><span>{title}</span></div><LogoParceiro src={logo} partner={partner} className="tk-plogo grande" /></div>
          {children}
        </div>
      </div>
    </div>
  );
}

/** Amostra do canhoto para escolher a cor no painel. */
export function AmostraCanhoto({ cor }: { cor: TicketCor }) {
  return <span className={`tk-amostra cor-${cor}`} aria-hidden="true"><Selo type="2POR1" value={null} /></span>;
}
