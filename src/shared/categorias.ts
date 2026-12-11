/**
 * Cor do canhoto do cupom por categoria (DEC-055). Só cores da identidade V2 "Pôr do Sol":
 * seis cores lisas e quatro combinações com listras, todas feitas com os tokens existentes.
 * A cor escolhida no painel vale; sem escolha, vem de uma sugestão pelo nome da categoria.
 */
export const TICKET_CORES = [
  'sol', 'laranja', 'brasa', 'spray', 'ceu', 'asfalto',
  'sol-listras', 'ceu-listras', 'brasa-listras', 'spray-listras',
] as const;
export type TicketCor = typeof TICKET_CORES[number];

export const TICKET_COR_NOME: Record<TicketCor, string> = {
  sol: 'Amarelo sol', laranja: 'Laranja', brasa: 'Vermelho brasa', spray: 'Roxo spray', ceu: 'Azul céu', asfalto: 'Preto asfalto',
  'sol-listras': 'Amarelo com listras laranja', 'ceu-listras': 'Azul com listras roxas', 'brasa-listras': 'Vermelho com listras amarelas', 'spray-listras': 'Roxo com listras azuis',
};

export const isTicketCor = (v: unknown): v is TicketCor => typeof v === 'string' && (TICKET_CORES as readonly string[]).includes(v);

const SUGESTOES: Array<[RegExp, TicketCor]> = [
  [/pizz/, 'brasa'],
  [/sushi|japon|orient|temaki|poke/, 'ceu'],
  [/hamb|burg|lanch|sandu/, 'laranja'],
  [/bar|pub|chop|cerve|drink|bebid|adega/, 'spray'],
  [/caf|doce|confeit|sorvet|a[cç]a[ií]|padar|sobremesa/, 'sol'],
  [/churras|carne|grelh|espet/, 'brasa-listras'],
  [/gastr|restaur|comida|aliment|massa|italian/, 'sol-listras'],
  [/lazer|divers|show|event|cine|parque|esport/, 'ceu-listras'],
  [/beleza|est[eé]t|sal[aã]o|barbe|spa/, 'spray-listras'],
  [/sa[uú]de|bem-estar|academ|fit/, 'ceu'],
  [/varejo|loja|moda|compra/, 'laranja'],
  [/servi/, 'asfalto'],
];

function hash(seed: string) { let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }

/** Sugestão estável pelo nome (sem acento e minúsculo); categorias desconhecidas recebem uma cor fixa pelo nome. */
export function suggestTicketCor(name: string): TicketCor {
  const n = name.toLowerCase();
  for (const [re, cor] of SUGESTOES) if (re.test(n)) return cor;
  return TICKET_CORES[hash(n) % TICKET_CORES.length]!;
}

/** Cor final: a do painel, se válida; senão a sugestão pelo nome. */
export const ticketCor = (color: string | null | undefined, name: string): TicketCor => (isTicketCor(color) ? color : suggestTicketCor(name));

/** Foto do parceiro (DEC-056): link https externo ou a imagem enviada pelo painel (servida pelo próprio sistema). */
export function isPhotoUrl(v: string): boolean {
  if (/^\/api\/img\/partners\/[A-Za-z0-9_-]+\?v=\d+$/.test(v)) return true;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && v.length <= 1000; } catch { return false; }
}
