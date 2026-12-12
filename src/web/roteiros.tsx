import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { get } from './api';
import { brl, useLoad } from './ui';
import { Icon } from './icons';
import { Foto } from './ticket';
import { Tag, arte, initials } from './cliente';
import { OCASIAO_ICONE, OCASIAO_NOME, isOcasiao, type Ocasiao } from '../shared/roteiros';
import './roteiros.css';

/** Roteiros prontos de economia no Início do assinante (DEC-068): combos de cupons por ocasião, montados no painel. */
export type RoteiroOffer = { id: string; partner: string; title: string; partner_photo: string | null; remaining: number; availableNow: boolean; validToday: boolean; ref_value_cents: number | null };
type Roteiro = { id: string; title: string; subtitle: string | null; occasion: string; savingsCents: number; items: Array<{ offerId: string; note: string | null }> };

const COR: Record<Ocasiao, string> = { casal: 'brasa', familia: 'ceu', amigos: 'spray', sozinho: 'laranja', fim_de_semana: 'sol', outro: 'sol' };
const oc = (o: string): Ocasiao => (isOcasiao(o) ? o : 'outro');
const reais = (c: number) => `R$ ${Math.round(c / 100)}`;

export function Roteiros<T extends RoteiroOffer>({ citySlug, offers, onOpen }: { citySlug: string; offers: T[]; onOpen: (o: T) => void }) {
  const l = useLoad(() => get<{ roteiros: Roteiro[] }>(`/api/roteiros?city=${citySlug}`).catch(() => ({ roteiros: [] })), [citySlug]);
  const [aberto, setAberto] = useState<Roteiro | null>(null);
  const byId = new Map(offers.map(o => [o.id, o]));
  // Só roteiros cujos cupons o app conhece (mesma cidade e edição) e com pelo menos 2 paradas.
  const list = (l.data?.roteiros ?? []).filter(r => r.items.filter(i => byId.has(i.offerId)).length >= 2);
  if (!list.length) return null;
  return (
    <section className="cr-rots" aria-label="Roteiros prontos de economia">
      <div className="cr-sec"><h2>Roteiros prontos</h2><span className="cr-caption cr-muted">Combos para economizar</span></div>
      <div className="cr-carousel">
        {list.map((r, n) => {
          const stops = r.items.map(i => byId.get(i.offerId)).filter(Boolean) as T[];
          const o = oc(r.occasion);
          return (
            <button key={r.id} type="button" className={`cr-rot bg-${COR[o]}`} onClick={() => setAberto(r)} style={{ transform: `rotate(${n % 2 ? 0.8 : -0.8}deg)` }}
              aria-label={`${r.title}. ${stops.length} paradas.${r.savingsCents ? ` Economia de até ${reais(r.savingsCents)}.` : ''}`}>
              <span className="topo"><span className="oc"><Icon name={OCASIAO_ICONE[o]} size={16} />{OCASIAO_NOME[o]}</span><span className="n">{stops.length} paradas</span></span>
              {r.savingsCents > 0 && <span className="eco"><span className="v">{reais(r.savingsCents)}</span><span className="k">de economia</span></span>}
              <b className="t">{r.title}</b>
              {r.subtitle && <span className="s">{r.subtitle}</span>}
              <span className="avs" aria-hidden="true">
                {stops.slice(0, 4).map(s => <span key={s.id} className={`av bg-${arte(s.partner)}`}><Foto src={s.partner_photo} className="cr-foto" fallback={initials(s.partner)} /></span>)}
                <span className="nomes">{stops.map(s => s.partner).join(' + ')}</span>
              </span>
            </button>
          );
        })}
      </div>
      {aberto && <Folha r={aberto} stops={aberto.items.filter(i => byId.has(i.offerId)).map(i => ({ o: byId.get(i.offerId)!, note: i.note }))} onClose={() => setAberto(null)} onOpen={o => { setAberto(null); onOpen(o); }} />}
    </section>
  );
}

function Folha<T extends RoteiroOffer>({ r, stops, onClose, onOpen }: { r: Roteiro; stops: Array<{ o: T; note: string | null }>; onClose: () => void; onOpen: (o: T) => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const o = oc(r.occasion);
  const usados = stops.filter(s => s.o.remaining === 0).length;
  return createPortal(
    <div className="cr-rot-veu" onClick={onClose}>
      <div className="cr-rot-folha" role="dialog" aria-modal="true" aria-labelledby="rot-t" onClick={e => e.stopPropagation()}>
        <div className={`cab bg-${COR[o]}`}>
          <span className="oc"><Icon name={OCASIAO_ICONE[o]} size={16} />{OCASIAO_NOME[o]}</span>
          <button type="button" className="cr-roundbtn" onClick={onClose} aria-label="Fechar"><Icon name="x" /></button>
          <h2 id="rot-t">{r.title}</h2>
          {r.subtitle && <p>{r.subtitle}</p>}
          {r.savingsCents > 0 && <span className="eco">Economia de até <b>{brl(r.savingsCents)}</b></span>}
        </div>
        <ol className="paradas">
          {stops.map(({ o: s, note }, i) => (
            <li key={s.id}>
              <button type="button" className="parada" onClick={() => onOpen(s)} disabled={s.remaining === 0}>
                <span className="num" aria-hidden="true">{i + 1}</span>
                <span className={`av bg-${arte(s.partner)}`} aria-hidden="true"><Foto src={s.partner_photo} className="cr-foto" fallback={initials(s.partner)} /></span>
                <span className="body">
                  {note && <span className="nota">{note}</span>}
                  <b>{s.partner}</b>
                  <span className="meta">{s.title}{s.ref_value_cents ? ` · economia ~${reais(s.ref_value_cents)}` : ''}</span>
                  <span className="tags">{s.remaining === 0 ? <Tag>Usado</Tag> : s.availableNow ? <Tag tone="ok">Disponível</Tag> : s.validToday ? <Tag tone="hot">Mais tarde hoje</Tag> : <Tag>Fora do horário</Tag>}</span>
                </span>
                <Icon name="right" size={20} />
              </button>
            </li>
          ))}
        </ol>
        <p className="cr-caption cr-muted rodape">{usados === stops.length ? 'Você já usou todos os cupons deste roteiro.' : 'Toque em cada parada para ver as regras e gerar o código no balcão.'}</p>
      </div>
    </div>,
    document.body,
  );
}
