// Cortesias (11/12/2026): mensagem pronta para enviar pelo WhatsApp, sem API e sem custo.
// O painel abre o WhatsApp (wa.me) com o texto preenchido; quem envia é o admin, pelo próprio WhatsApp.

export type CortesiaResumo = {
  /** Nome de quem recebe (primeiro nome basta). */
  name?: string | null;
  email: string;
  city: string;
  scope: 'ALL' | 'OFFERS';
  /** Cupons liberados quando scope = OFFERS. */
  offers?: Array<{ partner: string; title: string }>;
  /** Datas já legíveis (dd/mm/aaaa). */
  from: string;
  until: string;
  /** Endereço do app (ex.: https://clubedorole.com.br). */
  appUrl: string;
};

/** Até onde a lista de cupons entra no texto; o resto vira "e mais N". */
const MAX_LISTA = 12;

export function mensagemCortesia(c: CortesiaResumo): string {
  const nome = c.name?.trim().split(/\s+/)[0];
  const linhas = [`Oi${nome ? `, ${nome}` : ''}! Você ganhou uma cortesia do Clube do Rolê em ${c.city}. 🎉`, ''];
  if (c.scope === 'ALL' || !c.offers?.length) linhas.push('Ela libera todos os cupons do clube.');
  else {
    linhas.push(c.offers.length === 1 ? 'Ela libera este cupom:' : `Ela libera estes ${c.offers.length} cupons:`);
    for (const o of c.offers.slice(0, MAX_LISTA)) linhas.push(`• ${o.partner}: ${o.title}`);
    if (c.offers.length > MAX_LISTA) linhas.push(`• e mais ${c.offers.length - MAX_LISTA}`);
  }
  linhas.push('', c.from === c.until ? `Vale só em ${c.from}.` : `Vale de ${c.from} até ${c.until}.`, '',
    `Para usar, entre em ${c.appUrl} com o e-mail ${c.email} (pelo Google ou com o código que chega no e-mail).`,
    'No estabelecimento, abra o cupom e mostre o código no balcão.');
  return linhas.join('\n');
}

/**
 * Telefone digitado → número para o wa.me (só dígitos, com DDI).
 * Aceita "(67) 99999-1234", "67999991234", "+55 67 9 9999-1234". Sem DDI, assume Brasil (55).
 * Devolve null se não parecer um celular válido; vazio devolve '' (o WhatsApp pede o contato).
 */
export function telefoneWhatsApp(raw: string): string | null {
  const d = raw.replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d;
  return null;
}

/** Link que abre o WhatsApp (app ou web) com a mensagem pronta. Sem telefone, o próprio WhatsApp pede para escolher o contato. */
export function linkWhatsApp(phone: string, text: string): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
