import { z } from 'zod';
import type { Env } from './env';
import { describeBenefit, type OfferType } from '../../shared/offers';
import { describeDays, formatMinutes } from '../../shared/schedule';
import { OCASIOES, isOcasiao, type Ocasiao } from '../../shared/roteiros';
import { runAi } from './ia';
import { ApiError } from './http';

/** Cupom da cidade como contexto para montar roteiros (só o que o cliente já vê no app; nada de dado pessoal). */
export type CupomCtx = {
  id: string; partner_id: string; partner: string; category: string; title: string; type: OfferType; value: number | null; cap_cents: number | null;
  ref_value_cents: number | null; days_mask: number; start_min: number | null; end_min: number | null; min_people: number | null; district: string | null;
};
export async function cityCoupons(env: Env, cityId: string): Promise<CupomCtx[]> {
  const r = await env.DB.prepare(
    `SELECT o.id,p.id partner_id,p.name partner,c.name category,v.title,v.type,v.value,v.cap_cents,v.ref_value_cents,v.days_mask,v.start_min,v.end_min,v.min_people,
      (SELECT l.district FROM offer_locations ol JOIN locations l ON l.id=ol.location_id WHERE ol.offer_id=o.id AND l.active=1 ORDER BY l.name LIMIT 1) district
     FROM offers o JOIN offer_versions v ON v.id=o.current_version_id JOIN partners p ON p.id=o.partner_id JOIN categories c ON c.id=p.category_id
     WHERE o.city_id=? AND o.status='PUBLISHED' AND p.active=1 ORDER BY c.sort,p.name,v.title LIMIT 120`).bind(cityId).all<CupomCtx>();
  return r.results;
}

export type Draft = { title: string; subtitle: string | null; occasion: Ocasiao; items: Array<{ offerId: string; note: string | null }> };

const quando = (c: CupomCtx) => `${describeDays(c.days_mask)}${c.start_min !== null && c.end_min !== null ? ` ${formatMinutes(c.start_min)}-${formatMinutes(c.end_min)}` : ''}`;
const reais = (cents: number) => `R$ ${Math.round(cents / 100)}`;

/** Linha compacta por cupom: o número curto economiza tokens (a cota) e evita a IA inventar IDs. */
export function couponLines(cs: CupomCtx[]): string {
  return cs.map((c, i) => [
    `${i + 1}`, c.partner, c.category, c.title, describeBenefit(c.type, c.value, c.cap_cents),
    c.ref_value_cents ? `economia ~${reais(c.ref_value_cents)}` : '', quando(c), c.min_people ? `mín. ${c.min_people} pessoas` : '', c.district ?? '',
  ].filter(Boolean).join(' | ')).join('\n');
}

export const AI_MAX_OUTPUT = 900;
const SYSTEM = [
  'Você monta "roteiros prontos de economia" para um clube de descontos de bares, restaurantes e lazer em uma cidade do interior do Brasil.',
  'Um roteiro junta de 2 a 4 cupons da lista para uma ocasião real (ex.: "Noite de casal": jantar + sobremesa; "Domingo em família": almoço + passeio; "Happy hour com a galera").',
  'Regras: use SOMENTE números de cupons da lista; parceiros diferentes no mesmo roteiro; combine horários e dias compatíveis; ordem natural do rolê.',
  'Título curto e chamativo (até 60 caracteres), em português do Brasil, sem emoji. NÃO escreva valores em reais nem porcentagens: o sistema calcula a economia.',
  'Subtítulo: uma frase (até 120 caracteres) dizendo o que fazer. Nota de cada cupom: até 4 palavras (ex.: "Jantar", "Sobremesa").',
  `Ocasião: uma de ${OCASIOES.join(', ')}.`,
  'Responda só com JSON no formato {"roteiros":[{"titulo":"Noite a dois","subtitulo":"Jantar e sobremesa","ocasiao":"casal","cupons":[{"n":1,"nota":"Jantar"},{"n":2,"nota":"Sobremesa"}]}]}. Os números do exemplo são ilustrativos; use os cupons reais da lista.',
].join('\n');

export const AI_SCHEMA = {
  type: 'object',
  properties: {
    roteiros: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          titulo: { type: 'string' }, subtitulo: { type: 'string' }, ocasiao: { type: 'string', enum: [...OCASIOES] },
          cupons: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, nota: { type: 'string' } }, required: ['n'] } },
        },
        required: ['titulo', 'ocasiao', 'cupons'],
      },
    },
  },
  required: ['roteiros'],
};

export function aiMessages(cs: CupomCtx[], count: number, tema: string | null, existing: string[]) {
  const user = [
    `Cupons disponíveis (número | parceiro | categoria | oferta | benefício | economia | quando | regras | bairro):`,
    couponLines(cs),
    '',
    `Monte até ${count} roteiros diferentes entre si. Se não houver tantas combinações válidas, devolva menos; nunca invente cupons.`,
    tema ? `Tema pedido pelo administrador: ${tema}` : 'Varie as ocasiões (casal, família, amigos, só pra você, fim de semana).',
    existing.length ? `Evite repetir estes títulos já usados: ${existing.slice(0, 15).join('; ')}` : '',
  ].filter(Boolean).join('\n');
  return [{ role: 'system' as const, content: SYSTEM }, { role: 'user' as const, content: user }];
}

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Tira valores escritos pela IA no título (a economia mostrada é sempre a calculada). */
const semValor = (s: string) => s.replace(/\s*(economizando|economize|com)?\s*R\$\s?\d+([.,]\d+)?/gi, '').replace(/\s*\d+\s?%\s*(menos|off|de desconto)?/gi, '').replace(/\s{2,}/g, ' ').trim();

/** Confere a resposta da IA: só cupons da lista, parceiros diferentes, 2 a 4 por roteiro; descarta o que não fecha. */
export function parseAi(text: string, cs: CupomCtx[]): Draft[] {
  let raw: unknown;
  // Aceita JSON estruturado ou cercado por Markdown; um array direto também é válido.
  try { raw = JSON.parse(text); } catch {
    const m = text.match(/\{[\s\S]*\}/);
    try { raw = m ? JSON.parse(m[0]) : null; } catch { return []; }
  }
  const list = Array.isArray(raw) ? raw : (raw as { roteiros?: unknown })?.roteiros;
  if (!Array.isArray(list)) return [];
  const out: Draft[] = [];
  for (const r of list.slice(0, 8)) {
    if (!r || typeof r !== 'object') continue;
    const x = r as { titulo?: unknown; subtitulo?: unknown; ocasiao?: unknown; cupons?: unknown };
    const title = semValor(clean(x.titulo, 80));
    if (title.length < 3 || !Array.isArray(x.cupons)) continue;
    const seenPartner = new Set<string>();
    const items: Draft['items'] = [];
    for (const c of x.cupons as Array<{ n?: unknown; nota?: unknown }>) {
      if (!c || typeof c !== 'object') continue;
      const n = Number(c.n);
      const cp = Number.isInteger(n) ? cs[n - 1] : undefined;
      if (!cp || seenPartner.has(cp.partner_id)) continue;
      seenPartner.add(cp.partner_id);
      items.push({ offerId: cp.id, note: clean(c.nota, 40) || null });
      if (items.length === 4) break;
    }
    if (items.length < 2) continue;
    out.push({ title, subtitle: clean(x.subtitulo, 140) || null, occasion: isOcasiao(x.ocasiao) ? x.ocasiao : 'outro', items });
  }
  return out;
}

// ---------- Sugestão automática (sem IA, custo zero) ----------
type Molde = { occasion: Ocasiao; title: string; subtitle: string; slots: Array<[RegExp, string]> };
const COMER = /gastr|restaur|comida|pizz|hamb|lanch|sushi|japon|churras|\bmassas?\b|prato|jantar|almo[cç]o/i;
const BEBER = /\bbar(es)?\b|pub|chop|cerve|drink|adega/i;
const DOCE = /caf|doce|confeit|sorvet|a[cç]a[ií]|padar|sobremesa/i;
const LAZER = /lazer|divers|show|event|cine|parque|esport|entreten/i;
const CUIDAR = /beleza|est[eé]t|sal[aã]o|barbe|spa|sa[uú]de|bem-estar|academ/i;
const MOLDES: Molde[] = [
  { occasion: 'casal', title: 'Noite a dois', subtitle: 'Jantar e um docinho no fim da noite, gastando menos.', slots: [[COMER, 'Jantar'], [DOCE, 'Sobremesa'], [BEBER, 'Um drink']] },
  { occasion: 'amigos', title: 'Rolê com a galera', subtitle: 'Começa no bar e termina comendo bem, todo mundo economizando.', slots: [[BEBER, 'Esquenta'], [COMER, 'Pra forrar'], [LAZER, 'Diversão']] },
  { occasion: 'familia', title: 'Fim de semana em família', subtitle: 'Passeio, almoço e sobremesa para a família toda.', slots: [[LAZER, 'Passeio'], [COMER, 'Almoço'], [DOCE, 'Sobremesa']] },
  { occasion: 'sozinho', title: 'Dia de se cuidar', subtitle: 'Um tempo pra você, com café no final.', slots: [[CUIDAR, 'Cuidado'], [DOCE, 'Café'], [COMER, 'Almoço']] },
  { occasion: 'fim_de_semana', title: 'Sábado completo', subtitle: 'Do café da tarde ao happy hour, com cupom em cada parada.', slots: [[DOCE, 'Café da tarde'], [BEBER, 'Happy hour'], [COMER, 'Jantar']] },
];
const matchCat = (c: CupomCtx, re: RegExp) => re.test(c.category) || re.test(c.partner) || re.test(c.title);

/** Monta até `count` roteiros só com regras: categorias que combinam e maior economia primeiro. Evita repetir cupom. */
export function autoSuggest(cs: CupomCtx[], count: number, existing: string[] = []): Draft[] {
  const byValue = [...cs].sort((a, b) => (b.ref_value_cents ?? 0) - (a.ref_value_cents ?? 0));
  const used = new Set<string>();
  const taken = new Set(existing.map(t => t.toLowerCase()));
  const out: Draft[] = [];
  for (const m of MOLDES) {
    if (out.length >= count) break;
    if (taken.has(m.title.toLowerCase())) continue;
    const partners = new Set<string>();
    const items: Draft['items'] = [];
    for (const [re, note] of m.slots) {
      const pick = byValue.find(c => matchCat(c, re) && !partners.has(c.partner_id) && !used.has(c.id)) ?? byValue.find(c => matchCat(c, re) && !partners.has(c.partner_id));
      if (!pick) continue;
      partners.add(pick.partner_id); items.push({ offerId: pick.id, note });
    }
    if (items.length < 2) continue;
    items.forEach(i => used.add(i.offerId));
    out.push({ title: m.title, subtitle: m.subtitle, occasion: m.occasion, items });
  }
  return out;
}

export const SuggestInput = z.object({
  city: z.string().min(1).max(40),
  count: z.number().int().min(1).max(5).default(3),
  tema: z.string().trim().max(120).optional().nullable(),
  modo: z.enum(['ia', 'auto']).default('ia'),
});

/** Pede à IA (ou à regra automática) e devolve rascunhos já conferidos. */
export async function suggest(env: Env, cs: CupomCtx[], i: z.infer<typeof SuggestInput>, existing: string[]): Promise<{ drafts: Draft[]; source: 'IA' | 'AUTO'; fallback?: boolean }> {
  if (i.modo === 'auto') return { drafts: autoSuggest(cs, i.count, existing), source: 'AUTO' };
  const messages = aiMessages(cs, i.count, i.tema ?? null, existing);
  // Uma nova tentativa somente se o formato ou conteúdo não servir. Cada chamada passa pela reserva atômica da cota.
  for (const retry of [false, true]) {
    try {
      const text = await runAi(env, messages, { maxTokens: AI_MAX_OUTPUT, ...(retry ? { jsonObject: true } : { jsonSchema: AI_SCHEMA }) });
      const drafts = parseAi(text, cs).slice(0, i.count);
      if (drafts.length) return { drafts, source: 'IA' };
    } catch (e) {
      if (!(e instanceof ApiError) || (e.code !== 'AI_FORMAT' && !(retry && e.code === 'AI_QUOTA'))) throw e;
      if (retry) break;
    }
  }
  // Alternativa já existente, sem custo de IA. Nunca rotular sugestão automática como gerada pelo modelo.
  return { drafts: autoSuggest(cs, i.count, existing), source: 'AUTO', fallback: true };
}
