import { formatBRL } from './money';
export const OFFER_TYPES = ['2POR1', 'PERCENTUAL', 'VALOR_FIXO', 'COMBO'] as const;
export type OfferType = (typeof OFFER_TYPES)[number];
export function describeBenefit(type: OfferType, value: number | null, capCents: number | null): string {
  switch (type) {
    case '2POR1': return '2 por 1: o item de menor valor sai grátis';
    case 'PERCENTUAL': return `${value}% de desconto${capCents ? ` (até ${formatBRL(capCents)})` : ''}`;
    case 'VALOR_FIXO': return `${formatBRL(value ?? 0)} de desconto`;
    case 'COMBO': return `Combo por ${formatBRL(value ?? 0)}`;
  }
}
export const TYPE_LABEL: Record<OfferType, string> = { '2POR1': '2 por 1', PERCENTUAL: 'Percentual', VALOR_FIXO: 'Valor fixo', COMBO: 'Combo' };
