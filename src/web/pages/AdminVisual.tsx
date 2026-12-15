import { useState } from 'react';
import { ApiFail, post, put } from '../api';
import { ErrorBox, Field, useAction } from '../ui';
import { AmostraCanhoto, Foto } from '../ticket';
import { TICKET_CORES, TICKET_COR_NOME, isTicketCor, suggestTicketCor, type TicketCor } from '../../shared/categorias';

/** Painel: foto do parceiro (DEC-056) e cores do canhoto por categoria (DEC-055/057). */

type Kind = 'photo' | 'logo';
/**
 * Reduz no navegador para a imagem ficar leve no celular e caber no limite do servidor.
 * Foto: até 1200px, WebP ou JPEG. Logo: até 600px, WebP ou PNG (mantém o fundo transparente).
 */
async function reduzir(file: File, kind: Kind = 'photo'): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, (kind === 'logo' ? 600 : 1200) / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = (type: string, q: number) => new Promise<Blob | null>(r => c.toBlob(r, type, q));
  for (const q of [0.82, 0.7, 0.55]) {
    let b = await blob('image/webp', q);
    if (!b || b.type !== 'image/webp') b = await blob(kind === 'logo' ? 'image/png' : 'image/jpeg', q);
    if (b && b.size <= (kind === 'logo' ? 80 : 180) * 1024) return b;
    if (q === 0.55 && b && b.size <= 700 * 1024) return b;
  }
  throw new Error('FOTO_GRANDE');
}

async function enviar(partnerId: string, b: Blob, kind: Kind = 'photo'): Promise<string> {
  const r = await fetch(`/api/admin/partners/${partnerId}/${kind}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': b.type }, body: b });
  const out = (await r.json().catch(() => ({}))) as { photoUrl?: string; error?: string };
  if (!r.ok) throw new ApiFail(r.status, out.error ?? 'INTERNAL');
  return out.photoUrl!;
}

const TXT: Record<Kind, { legenda: string; vazia: string; enviar: string; ajuda: string; remover: string; salvar: string }> = {
  photo: { legenda: 'Foto do card (aparece no app do assinante)', vazia: 'Sem foto: o card usa a arte com o nome', enviar: 'Enviar foto', ajuda: 'Fachada, ambiente ou prato. Foto deitada funciona melhor. Reduzimos automaticamente.', remover: 'Remover foto', salvar: 'Salve o parceiro para depois incluir a foto.' },
  logo: { legenda: 'Logo (faixa da página de vendas)', vazia: 'Sem logo: a faixa usa a foto ou as iniciais', enviar: 'Enviar logo', ajuda: 'PNG com fundo transparente fica mais bonito. Logo quadrado ou redondo funciona melhor.', remover: 'Remover logo', salvar: 'Salve o parceiro para depois incluir o logo.' },
};

export function FotoParceiro({ partnerId, photoUrl, onChange, kind = 'photo' }: { partnerId?: string; photoUrl: string | null | undefined; onChange: (url: string | null) => void; kind?: Kind }) {
  const [link, setLink] = useState(photoUrl && !photoUrl.startsWith('/') ? photoUrl : '');
  const a = useAction();
  const t = TXT[kind];
  if (!partnerId) return <p className="muted span">{t.salvar}</p>;
  const arquivo = (f: File | undefined) => f && a.run(async () => {
    try { onChange(await enviar(partnerId, await reduzir(f, kind), kind)); } catch (e) {
      if (e instanceof ApiFail) throw e;
      a.setError('Não conseguimos ler esta imagem. Use JPG, PNG ou WebP.');
    }
  });
  const usarLink = () => a.run(async () => { await put(`/api/admin/partners/${partnerId}/${kind}`, { url: link.trim() }); onChange(link.trim()); });
  const remover = () => a.run(async () => { await put(`/api/admin/partners/${partnerId}/${kind}`, { url: null }); setLink(''); onChange(null); });
  return (
    <fieldset className="span stack">
      <legend>{t.legenda}</legend>
      <div className="row wrap" style={{ alignItems: 'flex-start', justifyContent: 'flex-start' }}>
        <Foto src={photoUrl} className={kind === 'logo' ? 'admin-foto logo' : 'admin-foto'} alt={kind === 'logo' ? 'Logo atual' : 'Foto atual'} fallback={<span className="admin-foto vazia muted">{t.vazia}</span>} />
        <div className="stack grow" style={{ minWidth: 220 }}>
          <Field label={t.enviar} help={t.ajuda}>
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={a.busy} onChange={e => { void arquivo(e.target.files?.[0]); e.target.value = ''; }} />
          </Field>
          <Field label="Ou link da imagem (https)" help="Prefira enviar: link de terceiros pode sair do ar.">
            <input type="url" inputMode="url" placeholder="https://…" value={link} onChange={e => setLink(e.target.value)} />
          </Field>
          <div className="row wrap" style={{ justifyContent: 'flex-start' }}>
            <button type="button" className="btn quiet" disabled={a.busy || !/^https:\/\//.test(link.trim())} onClick={usarLink}>Usar link</button>
            {photoUrl && <button type="button" className="link" disabled={a.busy} onClick={remover}>{t.remover}</button>}
            {a.busy && <span className="muted" role="status">Enviando…</span>}
          </div>
        </div>
      </div>
      <ErrorBox error={a.error} />
    </fieldset>
  );
}

type Cat = { id?: string; name: string; sort: number; color: string | null };
export function CategoriasCupom({ categories, onSaved }: { categories: Cat[]; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Cat | null>(null);
  const a = useAction();
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = edit!;
    const b = { name: c.name, sort: Number(c.sort) || 0, color: isTicketCor(c.color) ? c.color : null };
    if (await a.run(() => (c.id ? put(`/api/admin/categories/${c.id}`, b) : post('/api/admin/categories', b)))) { setEdit(null); onSaved(); }
  };
  const cor = (c: Cat): TicketCor => (isTicketCor(c.color) ? c.color : suggestTicketCor(c.name || '?'));
  return (
    <article className="card stack">
      <div className="row wrap">
        <div className="grow"><b>Categorias e cor do cupom</b><small className="muted">A cor da categoria pinta o canhoto destacável do ticket. Ex.: Pizza vermelha, Sushi azul.</small></div>
        <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Fechar' : `Ver ${categories.length} categorias`}</button>
      </div>
      {open && <>
        {categories.map(c => (
          <div key={c.id} className="item">
            <AmostraCanhoto cor={cor(c)} />
            <div className="grow"><span>{c.name}</span><small className="muted">{TICKET_COR_NOME[cor(c)]}{c.color ? '' : ' (automática)'} · ordem {c.sort}</small></div>
            <button type="button" className="link" onClick={() => setEdit({ ...c })}>Editar</button>
          </div>
        ))}
        {!edit && <button type="button" className="btn quiet" onClick={() => setEdit({ name: '', sort: (categories.at(-1)?.sort ?? 0) + 1, color: null })}>Nova categoria</button>}
        {edit && (
          <form className="form-grid" onSubmit={salvar}>
            <h3 className="h3 span">{edit.id ? 'Editar categoria' : 'Nova categoria'}</h3>
            <Field label="Nome"><input required minLength={2} maxLength={60} value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Ordem no app" help="menor aparece antes"><input type="number" min={0} max={999} value={edit.sort} onChange={e => setEdit({ ...edit, sort: Number(e.target.value) })} /></Field>
            <fieldset className="span">
              <legend>Cor do canhoto</legend>
              <div className="cores-canhoto">
                <label className="cor-opcao"><input type="radio" name="cor" checked={!edit.color} onChange={() => setEdit({ ...edit, color: null })} /><AmostraCanhoto cor={suggestTicketCor(edit.name || '?')} /><span>Automática</span></label>
                {TICKET_CORES.map(k => (
                  <label key={k} className="cor-opcao"><input type="radio" name="cor" checked={edit.color === k} onChange={() => setEdit({ ...edit, color: k })} /><AmostraCanhoto cor={k} /><span>{TICKET_COR_NOME[k]}</span></label>
                ))}
              </div>
            </fieldset>
            <div className="row span"><button className="btn primary" disabled={a.busy}>Salvar categoria</button><button type="button" className="link" onClick={() => setEdit(null)}>Cancelar</button></div>
          </form>
        )}
        <ErrorBox error={a.error} />
      </>}
    </article>
  );
}
