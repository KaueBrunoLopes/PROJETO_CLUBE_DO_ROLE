/** Roteiros prontos de economia (DEC-064): peças comuns ao painel, ao app do assinante e ao servidor. */
export const OCASIOES = ['casal', 'familia', 'amigos', 'sozinho', 'fim_de_semana', 'outro'] as const;
export type Ocasiao = typeof OCASIOES[number];
export const OCASIAO_NOME: Record<Ocasiao, string> = {
  casal: 'A dois', familia: 'Em família', amigos: 'Com os amigos', sozinho: 'Só pra você', fim_de_semana: 'Fim de semana', outro: 'Rolê',
};
export const OCASIAO_ICONE: Record<Ocasiao, string> = {
  casal: 'heart', familia: 'users', amigos: 'beer', sozinho: 'sparkles', fim_de_semana: 'calendar', outro: 'ticket',
};
export const isOcasiao = (v: unknown): v is Ocasiao => typeof v === 'string' && (OCASIOES as readonly string[]).includes(v);

/** Economia do roteiro = soma da economia de referência de cada cupom (definida no painel). Nunca vem da IA. */
export function economiaRoteiro(items: Array<{ ref_value_cents: number | null | undefined }>): number {
  return items.reduce((a, i) => a + (i.ref_value_cents && i.ref_value_cents > 0 ? i.ref_value_cents : 0), 0);
}
