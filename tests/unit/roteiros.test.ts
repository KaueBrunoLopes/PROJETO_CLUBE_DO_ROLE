import { describe, expect, it } from 'vitest';
import { world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { memberRoteiros } from '../../src/worker/routes/roteiros';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';
import { autoSuggest, cityCoupons, parseAi } from '../../src/worker/lib/roteiros';
import { aiUsageToday, runAi } from '../../src/worker/lib/ia';
import { collectSnapshot, infraSettings } from '../../src/worker/lib/infra';

const adm: Auth = { user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null }, session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() }, roles: [{ role: 'ADMIN', location_id: null }] };
const ana: Auth = { user: { id: 'usr_ana', email: 'ana@example.com', name: 'Ana', blocked_at: null }, session: { token_hash: 'y', user_id: 'usr_ana', expires_at: Date.now() + 1e9, mfa_at: null }, roles: [] };
const req = (method: string, path: string, data?: unknown) =>
  new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' }, body: data === undefined ? undefined : JSON.stringify(data) });
async function out(p: Promise<Response>) {
  try { const r = await p; return { status: r.status, body: (await r.json()) as any }; } // eslint-disable-line @typescript-eslint/no-explicit-any
  catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code, detail: e.detail } as any }; throw e; } // eslint-disable-line @typescript-eslint/no-explicit-any
}
const admin = (w: World, method: string, path: string, data?: unknown) => out(adminRoute(w.env, req(method, `/api/admin/${path}`, data), adm, `/api/admin/${path.split('?')[0]}`).then(r => r!));
const member = (w: World) => out(memberRoteiros(w.env, req('GET', '/api/roteiros?city=tres-lagoas'), ana));

/** Mais três parceiros (restaurante, doceria, lazer) com economia de referência, além do Bar do Zé do cenário base. */
async function cidade() {
  const w = await world();
  // Versões de oferta são imutáveis: a economia de referência entra numa versão nova.
  await w.run("INSERT INTO offer_versions(id,offer_id,version,title,type,value,days_mask,usage_limit,ref_value_cents,created_at) VALUES('ofv_1b','off_1',2,'Chopp em dobro','2POR1',NULL,127,1,2500,?)", w.t);
  await w.run("UPDATE offers SET current_version_id='ofv_1b' WHERE id='off_1'");
  for (const [p, cat, name, title, ref] of [['par_2', 'cat_gastronomia', 'Cantina Bella', 'Jantar em dobro', 4000], ['par_3', 'cat_cafes', 'Doce Lar', 'Sobremesa grátis', 1500], ['par_4', 'cat_lazer', 'Parque Aqua', '20% no ingresso', 3000]] as const) {
    await w.run('INSERT INTO partners(id,name,category_id,created_at,updated_at) VALUES(?,?,?,?,?)', p, name, cat, w.t, w.t);
    await w.run("INSERT INTO offers(id,partner_id,city_id,status,created_at,updated_at) VALUES(?,?,'cty_tl','PUBLISHED',?,?)", `off_${p}`, p, w.t, w.t);
    await w.run("INSERT INTO offer_versions(id,offer_id,version,title,type,value,days_mask,usage_limit,ref_value_cents,created_at) VALUES(?,?,1,?,'2POR1',NULL,127,1,?,?)", `ofv_${p}`, `off_${p}`, title, ref, w.t);
    await w.run('UPDATE offers SET current_version_id=? WHERE id=?', `ofv_${p}`, `off_${p}`);
  }
  return w;
}

/** Binding falso do Workers AI: devolve a resposta dada e conta as chamadas. */
function fakeAi(response: unknown, usage = { prompt_tokens: 3000, completion_tokens: 600 }) {
  const calls: unknown[] = [];
  return { calls, binding: { run: async (_m: string, input: Record<string, unknown>) => { calls.push(input); if (response instanceof Error) throw response; return { response, usage }; } } };
}

describe('Roteiros: conferência da resposta da IA', () => {
  it('aceita só cupons da lista, parceiros diferentes, 2 a 4 paradas, e tira valores do título', async () => {
    const w = await cidade();
    const cs = await cityCoupons(w.env, 'cty_tl');
    const n = (id: string) => cs.findIndex(c => c.id === id) + 1;
    const text = JSON.stringify({ roteiros: [
      { titulo: 'Noite de casal economizando R$ 65', subtitulo: 'Jantar e sobremesa', ocasiao: 'casal', cupons: [{ n: n('off_par_2'), nota: 'Jantar' }, { n: n('off_par_3'), nota: 'Sobremesa' }, { n: 99 }] },
      { titulo: 'Só um', ocasiao: 'amigos', cupons: [{ n: n('off_1') }, { n: n('off_1') }] },
      { titulo: 'Inventado', ocasiao: 'xyz', cupons: [{ n: n('off_1') }, { n: n('off_par_4') }] },
    ] });
    const d = parseAi(`Claro! Aqui está:\n${text}`, cs);
    expect(d).toHaveLength(2);
    expect(d[0]).toEqual({ title: 'Noite de casal', subtitle: 'Jantar e sobremesa', occasion: 'casal', items: [{ offerId: 'off_par_2', note: 'Jantar' }, { offerId: 'off_par_3', note: 'Sobremesa' }] });
    expect(d[1]!.occasion).toBe('outro');
    expect(parseAi('não sei', cs)).toEqual([]);
  });
  it('sugestão automática combina categorias e não repete cupom entre roteiros quando dá', async () => {
    const w = await cidade();
    const d = autoSuggest(await cityCoupons(w.env, 'cty_tl'), 3);
    expect(d.length).toBeGreaterThanOrEqual(2);
    expect(d[0]!.title).toBe('Noite a dois');
    expect(d[0]!.items.map(i => i.offerId)).toEqual(['off_par_2', 'off_par_3', 'off_1']);
    for (const r of d) expect(new Set(r.items.map(i => i.offerId)).size).toBe(r.items.length);
  });
  it('"massagem" não vira comida nem "barbearia" vira bar', async () => {
    const w = await cidade();
    const cs = (await cityCoupons(w.env, 'cty_tl')).filter(c => c.id === 'off_1' || c.id === 'off_par_2');
    const spa = { ...cs[0]!, id: 'x1', partner_id: 'px1', partner: 'Barbearia Top', category: 'Beleza e estética', title: 'Massagem relaxante' };
    const d = autoSuggest([...cs, spa], 5);
    expect(d.filter(r => r.occasion !== 'sozinho').flatMap(r => r.items.map(i => i.offerId))).not.toContain('x1');
  });
});

describe('Roteiros: painel e Início do assinante', () => {
  it('sugestão entra como rascunho; só aparece ao cliente depois de publicada; economia é a soma calculada', async () => {
    const w = await cidade();
    const s = await admin(w, 'POST', 'roteiros/sugerir', { city: 'cty_tl', count: 2, modo: 'auto' });
    expect(s.status).toBe(200);
    expect(s.body.source).toBe('AUTO');
    expect((await member(w)).body.roteiros).toEqual([]);
    const l = await admin(w, 'GET', 'roteiros?city=cty_tl');
    const r = l.body.roteiros.find((x: { title: string }) => x.title === 'Noite a dois');
    expect(r.status).toBe('DRAFT');
    expect(r.savingsCents).toBe(4000 + 1500 + 2500);
    expect(l.body.ai.reason).toBe('sem_binding');
    expect((await admin(w, 'POST', `roteiros/${r.id}/status`, { status: 'PUBLISHED' })).status).toBe(200);
    const m = await member(w);
    expect(m.body.roteiros).toHaveLength(1);
    expect(m.body.roteiros[0]).toMatchObject({ title: 'Noite a dois', savingsCents: 8000 });
    // Cupom pausado sai do roteiro e da economia; com menos de 2 paradas, o roteiro some para o cliente.
    await w.run("UPDATE offers SET status='PAUSED' WHERE id='off_par_3'");
    expect((await member(w)).body.roteiros[0].savingsCents).toBe(6500);
    await w.run("UPDATE offers SET status='PAUSED' WHERE id='off_1'");
    expect((await member(w)).body.roteiros).toEqual([]);
    expect((await admin(w, 'DELETE', `roteiros/${r.id}`)).status).toBe(409);
  });
  it('roteiro manual: valida cupons da cidade, edita, publica, arquiva e apaga', async () => {
    const w = await cidade();
    const base = { city: 'tres-lagoas', title: 'Domingo em família', occasion: 'familia', items: [{ offerId: 'off_par_4', note: 'Passeio' }, { offerId: 'off_par_2', note: 'Almoço' }] };
    expect((await admin(w, 'POST', 'roteiros', { ...base, items: [base.items[0]] })).status).toBe(422);
    expect((await admin(w, 'POST', 'roteiros', { ...base, items: [base.items[0], { offerId: 'nao-existe' }] })).body.error).toBe('OFFER_NOT_AVAILABLE');
    const c = await admin(w, 'POST', 'roteiros', base);
    expect(c.status).toBe(200);
    expect((await admin(w, 'PUT', `roteiros/${c.body.id}`, { ...base, title: 'Domingão em família', items: [...base.items, { offerId: 'off_par_3', note: 'Sorvete' }] })).status).toBe(200);
    await admin(w, 'POST', `roteiros/${c.body.id}/status`, { status: 'PUBLISHED' });
    const m = await member(w);
    expect(m.body.roteiros[0]).toMatchObject({ title: 'Domingão em família', savingsCents: 8500, items: [{ offerId: 'off_par_4', note: 'Passeio' }, { offerId: 'off_par_2', note: 'Almoço' }, { offerId: 'off_par_3', note: 'Sorvete' }] });
    await admin(w, 'POST', `roteiros/${c.body.id}/status`, { status: 'ARCHIVED' });
    expect((await member(w)).body.roteiros).toEqual([]);
    expect((await admin(w, 'DELETE', `roteiros/${c.body.id}`)).status).toBe(200);
    expect(await w.count('SELECT COUNT(*) n FROM roteiro_offers')).toBe(0);
  });
  it('quem não tem acesso ativo não vê roteiros', async () => {
    const w = await cidade();
    const bob: Auth = { ...ana, user: { ...ana.user, id: 'usr_bob' } };
    expect((await out(memberRoteiros(w.env, req('GET', '/api/roteiros?city=tres-lagoas'), bob))).status).toBe(403);
  });
});

describe('IA dentro da cota gratuita', () => {
  it('sugere com IA, grava o consumo real e mostra em Uso e limites', async () => {
    const w = await cidade();
    const cs = await cityCoupons(w.env, 'cty_tl');
    const n = (id: string) => cs.findIndex(c => c.id === id) + 1;
    const ai = fakeAi(JSON.stringify({ roteiros: [{ titulo: 'Happy hour com a galera', subtitulo: 'Chopp e janta', ocasiao: 'amigos', cupons: [{ n: n('off_1'), nota: 'Chopp' }, { n: n('off_par_2'), nota: 'Janta' }] }] }));
    w.env.AI = ai.binding;
    const s = await admin(w, 'POST', 'roteiros/sugerir', { city: 'cty_tl', count: 1, modo: 'ia', tema: 'sexta à noite' });
    expect(s.status).toBe(200);
    expect(s.body.source).toBe('IA');
    expect(ai.calls).toHaveLength(1);
    expect(JSON.stringify(ai.calls[0])).toContain('sexta à noite');
    // 3000 tokens de entrada e 600 de saída no llama-3.3-70b: ceil((3000*26668 + 600*204805)/1e6) = 203.
    expect(await aiUsageToday(w.env)).toEqual({ neurons: 203, calls: 1 });
    const r = await w.db.prepare("SELECT source,status,ai_model FROM roteiros").first<Record<string, unknown>>();
    expect(r).toEqual({ source: 'IA', status: 'DRAFT', ai_model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' });
    const snap = await collectSnapshot(w.env, await infraSettings(w.env));
    expect(snap.usage.find(u => u.key === 'aiDay')).toMatchObject({ used: 203, limit: 3000, group: 'ia' });
  });
  it('recusa antes de chamar a Cloudflare quando o orçamento do dia não cobre o pior caso', async () => {
    const w = await cidade();
    const ai = fakeAi('{}');
    w.env.AI = ai.binding;
    await admin(w, 'POST', 'roteiros/ia', { enabled: true, budget: 300 });
    await w.run("INSERT INTO infra_counters(day,key,n) VALUES(?, 'ai_neurons', 200)", new Date().toISOString().slice(0, 10));
    const s = await admin(w, 'POST', 'roteiros/sugerir', { city: 'cty_tl', count: 1, modo: 'ia' });
    expect(s.status).toBe(429);
    expect(s.body.error).toBe('AI_QUOTA');
    expect(ai.calls).toHaveLength(0);
    expect((await aiUsageToday(w.env)).neurons).toBe(200);
    expect((await admin(w, 'GET', 'roteiros?city=cty_tl')).body.ai).toMatchObject({ available: false, reason: 'cota', used: 200, budget: 300 });
    // Orçamento acima do teto por ambiente é recusado (homologação + produção ficam abaixo dos 10.000 grátis).
    expect((await admin(w, 'POST', 'roteiros/ia', { enabled: true, budget: 9000 })).status).toBe(422);
  });
  it('falha da Cloudflare devolve a reserva; IA desligada não chama', async () => {
    const w = await cidade();
    const ai = fakeAi(new Error('4006: you have used up your daily free allocation of 10,000 neurons'));
    w.env.AI = ai.binding;
    await expect(runAi(w.env, [{ role: 'user', content: 'oi' }], { maxTokens: 100 })).rejects.toMatchObject({ code: 'AI_QUOTA_CLOUDFLARE' });
    expect((await aiUsageToday(w.env)).neurons).toBe(0);
    await admin(w, 'POST', 'roteiros/ia', { enabled: false, budget: 3000 });
    await expect(runAi(w.env, [{ role: 'user', content: 'oi' }], { maxTokens: 100 })).rejects.toMatchObject({ code: 'AI_DISABLED' });
    expect(ai.calls).toHaveLength(1);
  });
});

describe('IA: respostas reais variáveis e recuperação', () => {
  it('aceita respostas estruturadas, arrays e itens nulos, sem inventar cupons', async () => {
    const w = await cidade();
    const cs = await cityCoupons(w.env, 'cty_tl');
    expect(parseAi(JSON.stringify({ roteiros: [null, { titulo: 'Dois locais', cupons: [null, { n: 1 }, { n: 2 }] }] }), cs)).toHaveLength(1);
    expect(parseAi(JSON.stringify([{ titulo: 'Dois locais', cupons: [{ n: 1 }, { n: 2 }] }]), cs)).toHaveLength(1);
  });
  it('repete uma vez em modo JSON simples e grava somente rascunho válido de IA', async () => {
    const w = await cidade();
    const calls: Record<string, unknown>[] = [];
    w.env.AI = { run: async (_model, input) => {
      calls.push(input);
      return calls.length === 1 ? { response: '' } : { response: { roteiros: [{ titulo: 'Rolê em dupla', ocasiao: 'casal', cupons: [{ n: 1 }, { n: 2 }] }] }, usage: { prompt_tokens: 300, completion_tokens: 100 } };
    } };
    const result = await admin(w, 'POST', 'roteiros/sugerir', { city: 'cty_tl', count: 1, modo: 'ia' });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ source: 'IA', fallback: false });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.response_format).toEqual({ type: 'json_object' });
    expect((await aiUsageToday(w.env)).calls).toBe(2);
    expect((await member(w)).body.roteiros).toEqual([]);
  });
  it('usa alternativa automática identificada, sem publicar, quando as duas respostas são inválidas', async () => {
    const w = await cidade();
    const ai = fakeAi('{}');
    w.env.AI = ai.binding;
    const result = await admin(w, 'POST', 'roteiros/sugerir', { city: 'cty_tl', count: 1, modo: 'ia' });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ source: 'AUTO', fallback: true });
    expect(ai.calls).toHaveLength(2);
    expect(await w.db.prepare("SELECT source,status,ai_model FROM roteiros").first()).toEqual({ source: 'AUTO', status: 'DRAFT', ai_model: null });
    expect((await member(w)).body.roteiros).toEqual([]);
  });
  it('não chama novamente se a reserva da segunda tentativa ultrapassar o orçamento', async () => {
    const w = await cidade();
    const ai = fakeAi('{}', { prompt_tokens: 3000, completion_tokens: 900 });
    w.env.AI = ai.binding;
    await admin(w, 'POST', 'roteiros/ia', { enabled: true, budget: 300 });
    const result = await admin(w, 'POST', 'roteiros/sugerir', { city: 'cty_tl', count: 1, modo: 'ia' });
    expect(result.body).toMatchObject({ source: 'AUTO', fallback: true });
    expect(ai.calls).toHaveLength(1);
    expect((await aiUsageToday(w.env)).neurons).toBeLessThanOrEqual(300);
  });
  it('conserva a reserva quando não há informação de consumo', async () => {
    const w = await cidade();
    w.env.AI = { run: async () => ({ response: '' }) };
    await runAi(w.env, [{ role: 'user', content: 'oi' }], { maxTokens: 900 });
    expect((await aiUsageToday(w.env)).neurons).toBeGreaterThan(180);
  });
});
