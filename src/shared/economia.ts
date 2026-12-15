/** Tela de economia (gamificada) e pesquisa pós-resgate: regras puras, usadas pelo Worker, pelo painel e pelos testes. */

export type Level = { name: string; minCents: number };
export const DEFAULT_LEVELS = 'Estreante:0;Rolezeiro:50;De Rolê:150;Rei do Rolê:300;Lenda do Rolê:600';

/** "Nome:valor em reais;Nome:valor" → níveis em ordem crescente. Inválido vira o padrão; o primeiro sempre começa em 0. */
export function parseLevels(raw: string | null | undefined): Level[] {
  return parseLevelsStrict(raw) ?? parseLevelsStrict(DEFAULT_LEVELS)!;
}
/** Igual, mas devolve null quando o texto é inválido (o painel recusa em vez de trocar pelo padrão). */
export function parseLevelsStrict(raw: string | null | undefined): Level[] | null {
  const read = (s: string) => s.split(';').map(p => p.trim()).filter(Boolean).map(p => {
    const i = p.lastIndexOf(':');
    const name = p.slice(0, i).trim().slice(0, 30);
    const reais = Number(p.slice(i + 1).trim().replace(',', '.'));
    return i > 0 && name && Number.isFinite(reais) && reais >= 0 && reais <= 100000 ? { name, minCents: Math.round(reais * 100) } : null;
  });
  const out = read(raw ?? '');
  if (out.length < 2 || out.some(l => !l) || out.length > 10) return null;
  const levels = (out as Level[]).sort((a, b) => a.minCents - b.minCents).filter((l, i, a) => i === 0 || l.minCents > a[i - 1]!.minCents);
  levels[0] = { ...levels[0]!, minCents: 0 };
  return levels;
}
export const formatLevels = (levels: Level[]) => levels.map(l => `${l.name}:${(l.minCents / 100).toFixed(2).replace(/\.00$/, '').replace('.', ',')}`).join(';');

/** Nível atual, próximo e quanto falta (0 a 1 no progresso). */
export function levelFor(levels: Level[], cents: number) {
  let i = 0;
  while (i + 1 < levels.length && cents >= levels[i + 1]!.minCents) i++;
  const cur = levels[i]!, next = levels[i + 1] ?? null;
  const progress = next ? Math.min(1, Math.max(0, (cents - cur.minCents) / (next.minCents - cur.minCents))) : 1;
  return { index: i, current: cur, next, missingCents: next ? next.minCents - cents : 0, progress };
}

export type Badge = { id: string; label: string; hint: string; done: boolean; have: number; goal: number };
/** Conquistas: contam só resgates válidos (estornados não entram). */
export function badgesFor(s: { count: number; partners: number; categories: number; months: number; paidBack: boolean }): Badge[] {
  const b = (id: string, label: string, hint: string, have: number, goal: number): Badge => ({ id, label, hint, have: Math.min(have, goal), goal, done: have >= goal });
  return [
    b('primeiro', 'Primeiro rolê', 'Use o primeiro cupom', s.count, 1),
    b('cinco', '5 rolês', 'Use 5 cupons', s.count, 5),
    b('explorador', 'Explorador', 'Use cupons de 3 categorias diferentes', s.categories, 3),
    b('circuito', 'Circuito completo', 'Conheça 5 parceiros diferentes', s.partners, 5),
    b('se-pagou', 'O clube se pagou', 'Economize o valor do clube nesta edição', s.paidBack ? 1 : 0, 1),
    b('frequente', 'Rolê o ano todo', 'Use cupons em 3 meses diferentes', s.months, 3),
    b('dez', '10 rolês', 'Use 10 cupons', s.count, 10),
  ];
}

/** Pesquisa pós-resgate: uma nota (1 a 5) e marcas opcionais, diferentes para quem gostou e para quem não gostou. */
export const SURVEY_FACES = ['Muito ruim', 'Ruim', 'Ok', 'Bom', 'Excelente'] as const;
export const SURVEY_TAGS_GOOD = ['Atendimento', 'Qualidade', 'Ambiente', 'Rapidez', 'Cupom aceito sem enrolação'] as const;
export const SURVEY_TAGS_BAD = ['Atendimento', 'Demora', 'Cupom não aceito como combinado', 'Qualidade', 'Regras confusas'] as const;
export const surveyTagsFor = (rating: number): readonly string[] => (rating >= 4 ? SURVEY_TAGS_GOOD : SURVEY_TAGS_BAD);
/** Prazo para responder depois do resgate. */
export const SURVEY_WINDOW_MS = 7 * 24 * 3600 * 1000;
