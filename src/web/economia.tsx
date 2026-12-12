import { useState } from 'react';
import { get, post } from './api';
import { brl, useLoad } from './ui';
import { CrError, CrLoading, Head } from './cliente';
import { Icon } from './icons';
import { levelFor, surveyTagsFor, SURVEY_FACES, type Badge, type Level } from '../shared/economia';
import type { TicketCor } from '../shared/categorias';

type Economia = {
  totalCents: number; count: number; bestCents: number; levels: Level[];
  edition: { name: string; savedCents: number; clubCents: number; paidBack: boolean } | null;
  community: { cents: number; city: string; members: number } | null;
  byCategory: Array<{ category: string; color: TicketCor; cents: number; count: number }>;
  badges: Badge[];
};

/** Tela gamificada de economia: substitui "Compras" na navegação (compras seguem em Conta > Compras e pagamentos). */
export function EconomiaTela() {
  const l = useLoad(() => get<Economia>('/api/economia'));
  const d = l.data;
  const lv = d ? levelFor(d.levels, d.totalCents) : null;
  return (
    <>
      <Head title="Minha economia" lifted>
        {d && <div className="ec-hero" aria-live="polite">
          <span className="k">{d.count ? 'Você já economizou (estimativa)' : 'Sua economia começa aqui'}</span>
          <span className="v cr-anton">{brl(d.totalCents)}</span>
          <span className="m cr-marker">{d.count ? `em ${d.count} ${d.count === 1 ? 'rolê' : 'rolês'}` : 'use o primeiro cupom e veja subir'}</span>
        </div>}
      </Head>
      <div className="cr-scroll lift">
        {l.loading && !d && <CrLoading />}
        <CrError error={l.error} onRetry={l.reload} />
        {d && lv && <>
          <section className="cr-card sombra cr-pad ec-nivel" aria-label="Seu nível">
            <div className="topo">
              <span className="selo" aria-hidden="true"><Icon name="trophy" size={26} /></span>
              <div className="grow">
                <span className="cr-caption cr-muted">Nível {lv.index + 1} de {d.levels.length}</span>
                <b className="nome cr-marker">{lv.current.name}</b>
              </div>
            </div>
            <div className="ec-barra" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(lv.progress * 100)} aria-label={lv.next ? `Progresso até ${lv.next.name}` : 'Nível máximo'}>
              <span style={{ width: `${Math.max(4, lv.progress * 100)}%` }} />
            </div>
            <p className="cr-caption" style={{ margin: 0 }}>{lv.next ? <>Faltam <b>{brl(lv.missingCents)}</b> de economia para virar <b>{lv.next.name}</b>.</> : <>Você chegou ao topo. Lenda pura!</>}</p>
            <ol className="ec-degraus" aria-label="Níveis">
              {d.levels.map((x, i) => (
                <li key={x.name} className={i < lv.index ? 'feito' : i === lv.index ? 'atual' : ''} aria-current={i === lv.index ? 'step' : undefined}>
                  <span className="bola" aria-hidden="true">{i <= lv.index ? <Icon name="check" size={14} /> : <Icon name="lock" size={12} />}</span>
                  <span className="n">{x.name}</span>
                  <span className="r">{brl(x.minCents)}</span>
                </li>
              ))}
            </ol>
          </section>

          {d.edition && d.edition.clubCents > 0 && <SePagou e={d.edition} />}

          <section className="ec-conquistas" aria-label="Conquistas">
            <h2 className="cr-h2">Conquistas</h2>
            <ul>
              {d.badges.map(b => (
                <li key={b.id} className={b.done ? 'ok' : ''}>
                  <span className="ic" aria-hidden="true"><Icon name={b.done ? 'star' : 'lock'} size={20} /></span>
                  <b>{b.label}</b>
                  <span className="cr-caption">{b.done ? 'Conquistada!' : b.hint}</span>
                  {!b.done && b.goal > 1 && <span className="mini" aria-label={`${b.have} de ${b.goal}`}><span style={{ width: `${(b.have / b.goal) * 100}%` }} /></span>}
                </li>
              ))}
            </ul>
          </section>

          {d.byCategory.length > 0 && (
            <section className="cr-card cr-pad ec-cats" aria-label="Economia por categoria">
              <h2 className="cr-h2" style={{ fontSize: 20 }}>Onde você mais economizou</h2>
              {d.byCategory.map(c => {
                const max = d.byCategory[0]!.cents || 1;
                return (
                  <div key={c.category} className="linha">
                    <div className="rot"><span>{c.category}</span><b>{c.cents ? brl(c.cents) : `${c.count} ${c.count === 1 ? 'uso' : 'usos'}`}</b></div>
                    <span className="trilho"><span className={`cor-${c.color}`} style={{ width: `${Math.max(6, (c.cents / max) * 100)}%` }} /></span>
                  </div>
                );
              })}
              {d.bestCents > 0 && <p className="cr-caption cr-muted" style={{ margin: 0 }}>Maior economia num rolê só: <b>{brl(d.bestCents)}</b></p>}
            </section>
          )}

          {d.community && (
            <div className="cr-destaque ec-galera">
              <div><div className="k">Economia estimada da galera de {d.community.city}</div><div className="v">{brl(d.community.cents)}</div></div>
              <span className="m">juntos no clube</span>
            </div>
          )}

          <a className="cr-btn cr-btn-primary cr-btn-block" href="#/conta/cupons"><Icon name="qr" size={20} />{d.count ? 'Encontrar meu próximo rolê' : 'Usar meu primeiro cupom'}</a>
          <p className="cr-caption cr-muted" style={{ margin: 0, textAlign: 'center' }}>Economia estimada pelo valor de referência de cada oferta no dia do uso. Cupons estornados não contam.</p>
          <a className="cr-link" style={{ alignSelf: 'center' }} href="#/conta/compras">Compras e pagamentos</a>
        </>}
      </div>
    </>
  );
}

function SePagou({ e }: { e: NonNullable<Economia['edition']> }) {
  const p = Math.min(1, e.savedCents / e.clubCents);
  const vezes = e.savedCents / e.clubCents;
  return (
    <section className={`cr-card sombra cr-pad ec-sepagou${e.paidBack ? ' ok' : ''}`} aria-label="O clube já se pagou?">
      <div className="topo">
        <div className="grow">
          <span className="cr-caption cr-muted">{e.name}</span>
          <b className="cr-title" style={{ fontSize: 18 }}>{e.paidBack ? 'O clube já se pagou!' : 'Falta pouco pro clube se pagar'}</b>
        </div>
        {e.paidBack && <span className="carimbo cr-marker">{vezes >= 2 ? `${vezes.toFixed(1).replace('.', ',')}x` : 'Pago!'}</span>}
      </div>
      <div className="ec-barra" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)} aria-label="Economia na edição comparada ao valor do clube">
        <span style={{ width: `${Math.max(4, p * 100)}%` }} />
      </div>
      <p className="cr-caption" style={{ margin: 0 }}>
        {e.paidBack ? <>Economia estimada: <b>{brl(e.savedCents)}</b> nesta edição, mais que os <b>{brl(e.clubCents)}</b> do clube. Com base na economia de referência dos cupons usados.</>
          : <>Economia estimada: <b>{brl(e.savedCents)}</b> de <b>{brl(e.clubCents)}</b>. Faltam <b>{brl(e.clubCents - e.savedCents)}</b>.</>}
      </p>
    </section>
  );
}

const FACES = ['😞', '🙁', '😐', '🙂', '😍'];
/** Pesquisa de satisfação pós-resgate: um toque para a nota; marcas e comentário são opcionais e salvam sozinhos. */
export function PesquisaRapida({ redemptionId, partner }: { redemptionId: string; partner: string }) {
  const [rating, setRating] = useState<number | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState(false);
  const save = (r: number, t: string[], c?: string) => post(`/api/redemptions/${redemptionId}/feedback`, { rating: r, tags: t, comment: c?.trim() || undefined }).then(() => { setErr(false); return true; }, () => { setErr(true); return false; });
  const pick = (r: number) => { setRating(r); setTags([]); void save(r, [], comment); };
  const toggle = (t: string) => { const n = tags.includes(t) ? tags.filter(x => x !== t) : [...tags, t]; setTags(n); void save(rating!, n, comment); };
  if (sent) return <p className="cr-alert ec-pesquisa-ok" role="status"><Icon name="heart" size={18} /> Valeu! Sua opinião ajuda o clube a melhorar.</p>;
  return (
    <section className="ec-pesquisa" aria-label="Pesquisa rápida">
      <b>Como foi o rolê?</b>
      <span className="cr-caption" style={{ marginTop: -8 }}>{partner}</span>
      <div className="faces" role="radiogroup" aria-label="Sua nota">
        {FACES.map((f, i) => (
          <button key={i} type="button" role="radio" aria-checked={rating === i + 1} aria-label={SURVEY_FACES[i]} title={SURVEY_FACES[i]} onClick={() => pick(i + 1)}>
            <span aria-hidden="true">{f}</span>
          </button>
        ))}
      </div>
      {rating !== null && <>
        <span className="cr-caption">{rating >= 4 ? 'O que mandou bem? (opcional)' : 'O que pode melhorar? (opcional)'}</span>
        <div className="cr-chips">
          {surveyTagsFor(rating).map(t => <button key={t} type="button" className="cr-chip" aria-pressed={tags.includes(t)} onClick={() => toggle(t)}>{t}</button>)}
        </div>
        <label className="cr-field"><span className="cr-sr">Comentário (opcional)</span>
          <input value={comment} maxLength={280} placeholder="Quer contar mais? (opcional)" onChange={e => setComment(e.target.value)} onBlur={() => comment.trim() && void save(rating, tags, comment)} />
        </label>
        <button type="button" className="cr-btn cr-btn-quiet cr-btn-block" onClick={() => { void save(rating, tags, comment).then(ok => ok && setSent(true)); }}>Enviar</button>
      </>}
      {err && <span className="cr-caption" role="alert">Não deu para salvar agora. Tente de novo.</span>}
    </section>
  );
}
