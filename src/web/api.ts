import { clearViews } from './view-memory';
/** Cliente da API: JSON, cookie de sessão e mensagens de erro em português. */
export class ApiFail extends Error {
  constructor(public status: number, public code: string, public detail?: unknown) { super(code); }
}

const MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: 'Entre na sua conta para continuar.',
  FORBIDDEN: 'Você não tem permissão para isso.',
  MFA_REQUIRED: 'Confirme o código do autenticador.',
  CODE_INVALID: 'Código inválido ou expirado. Peça um novo.',
  RATE_LIMITED: 'Muitas tentativas. Aguarde um pouco e tente de novo.',
  EMAIL_UNAVAILABLE: 'Não conseguimos enviar o e-mail agora. Tente em instantes.',
  TERMS_REQUIRED: 'Aceite os termos para continuar.',
  EDITION_NOT_ON_SALE: 'As vendas desta edição não estão abertas.',
  ALREADY_HAS_ACCESS: 'Você já tem acesso a esta edição.',
  QUOTE_CHANGED: 'O valor ou parcelamento mudou. Confira o preço atualizado antes de pagar.',
  PENDING_CHECKOUT_MISMATCH: 'Existe uma compra pendente com condições diferentes. Confira Compras e pagamentos antes de continuar.',
  CHECKOUT_UNAVAILABLE: 'O pagamento está indisponível agora. Tente em instantes.',
  AMOUNT_TOO_LOW: 'Este cupom deixa o valor abaixo do mínimo.',
  PROMO_INVALID: 'Cupom inválido ou esgotado.',
  NO_ACTIVE_ACCESS: 'Seu acesso não está ativo para esta cidade.',
  ALREADY_USED: 'Você já usou este benefício nesta edição.',
  OUTSIDE_SCHEDULE: 'Este benefício não vale neste dia ou horário.',
  OFFER_NOT_AVAILABLE: 'Este benefício não está disponível agora.',
  CODE_NOT_FOUND: 'Código não encontrado. Confira e tente de novo.',
  CODE_EXPIRED: 'Código expirado. Peça ao cliente para gerar outro.',
  CODE_ALREADY_USED: 'Este código já foi utilizado.',
  CODE_EXPIRED_OR_USED: 'Código expirado ou já utilizado.',
  OTHER_LOCATION: 'Este benefício não vale nesta unidade.',
  LOCATION_NOT_ALLOWED: 'Este benefício não vale nesta unidade.',
  OPERATOR_NOT_ALLOWED: 'Seu usuário não está liberado nesta unidade.',
  USAGE_LIMIT: 'O cliente já atingiu o limite de usos deste benefício.',
  ENTITLEMENT_INACTIVE: 'O acesso do cliente não está ativo.',
  GIFT_INVALID: 'Código de presente inválido ou já usado.',
  EDITION_ENDED: 'Esta edição já terminou.',
  NOT_REFUNDABLE: 'Esta compra não pode ser cancelada.',
  TURNSTILE_FAILED: 'Não conseguimos confirmar que você não é um robô. Recarregue a página.',
  VALIDATION: 'Confira os campos preenchidos.',
  DATES_INVALID: 'Datas inválidas: confira início e fim.',
  DEADLINE_PAST: 'O prazo escolhido já passou. Escolha uma data a partir de hoje.',
  OFFERS_REQUIRED: 'Escolha pelo menos um cupom para a cortesia.',
  OFFER_NOT_IN_CITY: 'Algum cupom escolhido não é da cidade desta campanha (ou já foi encerrado).',
  NOT_IN_COURTESY: 'Este cupom não está incluído na sua cortesia.',
  BAD_ORIGIN: 'Recarregue a página e tente de novo.',
  NOT_CONFIGURED: 'Serviço em configuração.',
  INTERNAL: 'Algo deu errado. Tente de novo.',
  PUSH_ENDPOINT_NOT_ALLOWED: 'Este navegador não é compatível com as notificações do clube.',
  OFFER_NOT_FOUND: 'Este benefício não está mais disponível.',
  CITY_NOT_FOUND: 'Cidade não encontrada.',
  CATEGORY_EXISTS: 'Já existe uma categoria com esse nome.',
  PHOTO_TOO_BIG: 'A foto ficou grande demais. Tente outra imagem.',
  PHOTO_INVALID: 'Arquivo de imagem inválido. Use JPG, PNG ou WebP.',
  INSTAGRAM_INVALID: 'Instagram inválido. Use o @perfil ou o link do perfil.',
  PHOTO_URL_INVALID: 'Use um link de imagem que comece com https://',
  NO_RECIPIENTS: 'Ninguém recebe esta mensagem com o filtro escolhido.',
  TOO_MANY_RECIPIENTS: 'Mais de 3.000 pessoas de uma vez. Divida por cidade ou filtro.',
  TEMPLATE_IN_USE: 'Este modelo está em uso num lembrete automático. Troque o modelo do lembrete antes de excluir.',
  TEMPLATE_NOT_FOUND: 'Modelo não encontrado.',
  AI_EMPTY: 'Não foi possível combinar os cupons em um roteiro válido. Altere o tema ou crie um roteiro manualmente.',
  AUTO_EMPTY: 'Não há combinações automáticas disponíveis. Crie um roteiro manualmente.',
  AI_QUOTA: 'O orçamento diário de IA não permite outra solicitação. Use a sugestão automática.',
  AI_QUOTA_CLOUDFLARE: 'A cota de IA da Cloudflare foi atingida. Use a sugestão automática.',
  AI_UNAVAILABLE: 'IA indisponível neste ambiente. Use a sugestão automática.',
  AI_DISABLED: 'A IA está desativada nas configurações.',
  AI_FAILED: 'A IA está temporariamente indisponível. Use a sugestão automática ou tente novamente mais tarde.',
  AI_FORMAT: 'A IA não conseguiu organizar a resposta. Use a sugestão automática.',
  NOT_ENOUGH_OFFERS: 'Cadastre pelo menos dois cupons publicados de parceiros diferentes na cidade.',
  ROTEIRO_INCOMPLETE: 'O roteiro precisa de pelo menos dois cupons publicados.',
  DUPLICATE_OFFER: 'O mesmo cupom aparece mais de uma vez.',
  ARCHIVE_FIRST: 'Arquive o roteiro antes de apagá-lo.',
  PARAM_INVALID: 'Confira os números dos lembretes automáticos.',
  SEGMENT_INVALID: 'Filtro inválido.',
};
export const message = (e: unknown) => {
  if (e instanceof ApiFail) return MESSAGES[e.code] ?? `Não foi possível concluir (${e.code}).`;
  return 'Sem conexão. Confira a internet e tente de novo.';
};

export async function api<T = Record<string, unknown>>(method: string, path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  // Uma escrita pode alterar a apresentação; invalidação antes e depois impede repopulação por GET antigo.
  const changes = method !== 'GET' && path !== '/api/public/visit';
  if (changes) clearViews();
  const r = await fetch(path, {
    method, credentials: 'same-origin', signal,
    headers: data === undefined ? {} : { 'content-type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const out = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (changes || ((r.status === 401 || r.status === 403) && !path.startsWith('/api/public/'))) clearViews();
  if (!r.ok) throw new ApiFail(r.status, String(out.error ?? 'INTERNAL'), out.detail);
  return out as T;
}
// Deduplica somente leituras públicas em voo e limita a espera. Não guarda preços ou dados de sessão.
const publicPending = new Map<string, Promise<unknown>>();
export function get<T = Record<string, unknown>>(p: string): Promise<T> {
  if (!(p === '/api/public/config' || p === '/api/public/cities' || p === '/api/public/landing' || p.startsWith('/api/public/catalog?'))) return api<T>('GET', p);
  const pending = publicPending.get(p);
  if (pending) return pending as Promise<T>;
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 12000);
  const request = api<T>('GET', p, undefined, controller.signal).finally(() => { clearTimeout(deadline); publicPending.delete(p); });
  publicPending.set(p, request);
  return request;
}
export const post = <T = Record<string, unknown>>(p: string, d: unknown = {}) => api<T>('POST', p, d);
export const put = <T = Record<string, unknown>>(p: string, d: unknown) => api<T>('PUT', p, d);
export const del = <T = Record<string, unknown>>(p: string) => api<T>('DELETE', p);
