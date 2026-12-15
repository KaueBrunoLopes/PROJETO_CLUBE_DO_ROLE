# Histórico
## Navegação sem recarga repetida — 15/12/2026 (candidato)
Reaproveita leituras selecionadas por identidade e URL durante a sessão, revalida ao retornar, não guarda dados em armazenamento persistente e remove dados em falhas. Operações críticas continuam online. Sem migration. CI pendente.

## Desempenho progressivo — 15/12/2026 (candidato)
P8: venda visível sem aguardar fontes/fotos, consulta consolidada de dados comerciais atuais, login sem reload, leitura paralela de sessão/catálogo e carga sob demanda de leitor QR/planilha, listas em lotes e alvo menor de compressão de novas imagens. Sem migrations ou regras alteradas. CI pendente.

## Movimento fluido — 12/12/2026
P8: transições breves de conteúdo e folhas, estados de toque, rolagem contextual suave e respeito a movimento reduzido. Não atrasar ações ou animar o shell/QR, preservar barras fixas e retorno à lista. Sem migration. CI do candidato pendente.

## Confiabilidade da jornada — 12/12/2026
P8: cotação conferida no servidor antes de criar/reusar checkout, sem cancelamento automático; erros de geração e renovação na tela ativa, estado de conexão e código manual independente do QR; guia de primeiro acesso precede convites; suporte via Instagram configurado, navegação por teclado em folhas e leitura de câmera com guia e próxima validação. Sem migration. Testes do candidato pendentes.

## Refinamentos de UX — 12/12/2026
P8: compra única explícita, etapas de compra, preço vinculado ao cupom conferido, tratamento de erros de configuração/Turnstile e consulta resiliente do pagamento; login com orientação de reenvio; guia inicial dispensável, filtros e rolagem preservados ao voltar de oferta, busca sem acento, rótulos de navegação, economia estimada explícita; operação do parceiro com trava local de requisição e câmera protegida; menu Tooru agrupado e recolhível no celular. Sem mudança de regras, APIs financeiras, permissões ou migrations. Validação física e CI do candidato pendentes.

## Navegação de ofertas e foco de busca — 12/12/2026
Abertura dos detalhes e da tela de código inicia no topo, após troca do DOM, sem rolagem animada. Busca mantém um único contorno externo de foco, sem a caixa retangular azul no input. Teste de rolagem e foco na jornada do assinante. Sem migration.

## Carregamento unificado da venda — 12/12/2026
Tela de carregamento central até cidades/edição, catálogo e recursos visuais iniciais (retratos, logos, fotos e fontes) estarem prontos. Página montada oculta/inert durante a preparação, revelada sem espera mínima. Limite de 15s para dados, retry em erro e 6s para ativos visuais para evitar travamento. Sessão, mapa e expansão da vitrine não bloqueiam a entrada. Testes de catálogo/retrato retidos e retry. Sem migration.

## Card de venda mais limpo — 12/12/2026
Retirada da nota de metodologia e do asterisco do card principal; explicação da economia estimada transferida para Dúvidas frequentes. Preço, parcelas, cálculo e CTA preservados. Sem migration.

## Alinhamento do retrato mobile — 12/12/2026
O sol listrado do cabeçalho passa a acompanhar o retrato em telas abaixo de 600px, com a base e o centro alinhados à foto. Proporção original preservada, sem corte por CSS e sem sobreposição do texto. Desktop preservado. Teste geométrico nas larguras 320, 360, 393 e 480px. Sem migration.

## Retrato no topo comercial — 12/12/2026
Foto fornecida pelo proprietário integrada à página de vendas, convertida em WebP transparente (720 × 960, 69.188 bytes, sem alteração de feições). Cabeçalho responsivo com chamada comercial à esquerda e retrato à direita, faixa de parceiros preservada, preço abaixo do retrato com sticky no desktop, animação curta e teste de carregamento e não sobreposição. Sem migration.

## Robustez da IA de roteiros — 12/12/2026
AI_EMPTY: validação defensiva de formatos, uma segunda tentativa em JSON simples sob a mesma cota, alternativa automática identificada como AUTO, mensagens legíveis e recarga do consumo. Mantém rascunhos e aprovação manual; sem migration. Falhas de consumo incerto mantêm a reserva.

## URLs limpas — 12/12/2026
Remoção automática de parâmetros de rastreamento conhecidos na entrada e nas rotas hash, sem reload; preserva parâmetros funcionais, estado do histórico e rotas. Não altera callbacks de API nem integrações financeiras.

## Carregamento visual e adaptação desktop — 11/12/2026
Indicador centralizado compartilhado, sem texto visual, com rótulo acessível e respeito à redução de movimento. Área do assinante adaptada a telas grandes, grades de ofertas, painel parceiro ampliado, login e modais dimensionados, painel central com largura útil. Mobile continua prioritário. Sem migration.

## Desempenho e fluidez — 11/12/2026
Venda pública independente da espera de sessão, carregamento sob demanda de rotas e gerador QR, leituras públicas simultâneas e deduplicação em voo, proteção contra respostas antigas, animações leves com redução de movimento e pausa da faixa fora da tela. Sem mudanças nas regras de acesso, preços ou resgates; sem migration.

## Página de vendas — 11/12/2026
Removido o bloco promocional “Se paga em N usos” por solicitação do proprietário; preservados preço, parcelas, economia total estimada e respectivas ressalvas. Sem migration.

## Economia gamificada e pesquisa pós-resgate — 11/12/2026
DEC-066/067: aba "Economia" no lugar de "Compras" (níveis editáveis, conquistas, "o clube já se pagou", economia por categoria e da cidade); compras seguem em Conta > Compras e pagamentos. Pesquisa de um toque na tela "Cupom utilizado" (nota 1–5, marcas e comentário opcionais) e seção "Satisfação e economia" no painel Tooru. Migration 0016 (0013–0015 reservadas para frentes paralelas).

## Cortesias com cupons escolhidos, prazo e WhatsApp — 11/12/2026
DEC-065: cortesia do painel Tooru pode liberar acesso completo (como antes) ou só cupons escolhidos, com prazo de uso próprio dentro da campanha, e ser enviada pelo WhatsApp do admin (wa.me com mensagem pronta e editável, sem API). Quem recebe vê só os cupons liberados e o prazo; comprar ou ativar presente transforma a cortesia limitada em acesso completo. Migration 0013.

## Logo e Instagram do parceiro — 11/12/2026
DEC-064: logo do parceiro no canto inferior direito das etiquetas, na tela da oferta e no card do cupom aberto; botão "Ver no Instagram" na oferta; painel aceita @perfil, perfil ou link do Instagram e grava só o nome do perfil (src/shared/instagram.ts). Sem migration.

## Documentação para produção — 11/12/2026
Guia único de subida em produção (docs/14), operação, backup, rollback e incidentes (docs/12), roteiro de evidências da homologação (docs/11), workflow manual "Publicar PRODUÇÃO" (só `main`, frase de confirmação, segredos `PROD_*` no nível do repositório, marcador de Time Travel antes das migrations, chave de cifra enviada só na primeira vez, conferências só leitura e teste de fumaça) e seção `[env.production]` completa no `wrangler.toml` (domínio, `APP_ORIGIN`, observabilidade). README, estado atual, decisões, segurança, Asaas e guia de implementação atualizados. Removidos `infra/wrangler.*.example.toml` (substituídos pelas seções `[env.*]` do `wrangler.toml`; citavam R2, que o MVP não usa). Achado: no GitHub Free, segredos de *environment* param de funcionar em repositório privado; os segredos precisam ir para o nível do repositório antes da DEC-BASE-08.

## Clientes, uso e limites, repasse e rodapé da venda — 11/12/2026
PRs #14 a #18 na branch de homologação (migrations 0009 a 0012), publicados na homologação em 11/12/2026 (execução 48857151183, SHA e3740dc).
- Clientes e engajamento (DEC-060): quem nunca usou, quem parou de usar, pagamentos não finalizados, mensagens, modelos, lembretes automáticos e histórico.
- Filtro global por cidade e campanha no painel Tooru (DEC-061).
- Uso e limites da Cloudflare com avisos por e-mail e notificação (DEC-062, docs/07).
- Rodapé da página de vendas (parceria, termos, pagamento, Tooru) e card de preço que se paga (PR #16).

## Relatório de repasse entre as partes — 11/12/2026
DEC-063: painel Tooru com relatório de repasse por período/cidade/campanha, acordo versionado (% configuráveis), custos fixos, extrato do Asaas (API só leitura ou arquivo) com conferência automática, fechamento travado com hash encadeado, PDF com assinaturas e acesso só leitura do sócio. Migration 0011. Ver docs/13-REPASSE-ENTRE-AS-PARTES.md.

## Construção do MVP — 10 e 11/12/2026
Registro que ficava em docs/00 até 11/12/2026.
- Especificação do MVP aprovada; entrevistas de negócio encerradas. O registro completo das decisões comerciais fica fora do Git (repositório público, DEC-BASE-08).
- Lançamento previsto: abertura da edição em 05/01/2027. Construção 11–24/12, homologação 26–31/12, produção 02–04/01 **somente com autorização explícita**.
- Backend (Cloudflare Worker + D1) implementado na branch `claude/project-thread-ce5dcv`:
  - login por Google ou código por e-mail, aceite de termos 18+, MFA (TOTP) obrigatório para admin;
  - edições por cidade com datas, preço e parcelas configuráveis no painel; venda só com edição à venda;
  - compra via Checkout hospedado do Asaas (Pix/cartão/parcelado), webhook → caixa de entrada → consulta oficial, conciliação periódica, chargeback, estorno em 7 dias, presente por código;
  - resgate por QR ou código curto confirmado pelo atendente; uso único garantido no banco (gatilhos + UNIQUE + batch atômico), idempotência e estorno auditado;
  - painel admin: cidades, edições, parceiros, unidades, ofertas versionadas, importação da planilha com prévia, operadores, cortesias, compras, cupons promocionais, resgates, métricas e auditoria.
- Testes: unitários e de jornada com D1 simulado sobre SQLite (`tests/helpers/d1.ts`), concorrência real com SQLite em `tests/sql`. Não substituem teste em D1 real nem no sandbox do Asaas (pendente em homologação).
- Telas (PWA React): página de venda, área do assinante (cupom QR/código curto, uso, compras, presente), painel do atendente (câmera ou código) e painel admin. E2E Playwright contra `wrangler dev --local` com dados fictícios (`fixtures/seed-local.sql`).
- Design: identidade V2 "Pôr do Sol" aprovada em 10/12/2026 (DEC-DESIGN-01), com tokens e protótipo em `design/v2-por-do-sol/`. **Migração do `src/web` feita em 10/12/2026**: página de venda, entrada, compra, área do assinante e painel do parceiro usam só os tokens V2 (`src/web/cliente.css`), com fontes Outfit, Anton, Permanent Marker e Sedgwick Ave Display via Fontsource (Rubik e Inter removidas) e o logo `public/marca/clube-do-role-adesivo*.png`. O painel central (admin) segue a identidade Tooru, bordô e bege com Manrope (`design/tokens/tooru.css` + apelidos em `src/web/temas.css`). Sucesso e erro continuam com as cores v1 (`--success`, `--danger` em `temas.css`) até a V2 definir equivalentes.
- Navegação do assinante: Início, Compras, botão central "Usar cupom", Histórico e Conta. Explorar (mapa) e Favoritos do protótipo não existem no produto e ficaram de fora.
- Rascunho de Termos de Uso e Política de Privacidade entregue para revisão jurídica (fora do Git).
- Pendente: domínio, conta Cloudflare do clube (Workers Paid), conta Asaas + sandbox, provedor de e-mail, texto final dos termos após o advogado, teste no sandbox do Asaas.
- Homologação no ar em workers.dev desde 10/12/2026 (Asaas sandbox, Resend, Turnstile). A publicação é manual (workflow `deploy-homolog.yml` só com `workflow_dispatch`), e a versão V2 ainda não foi publicada. Produção não implantada.
- Painel de indicadores (10/12/2026, branch `claude/project-thread-5imie1`): seção **Indicadores** do admin com filtros de período, cidade, edição e agrupamento (dia, semana, mês), comparação com o período anterior, tendências, funil (visitas → pagamento iniciado → pago), formas de pagamento, assinantes e ativação, resgates (economia estimada, mapa de calor, tempo até a confirmação), parceiros e ofertas sem uso, edições, saúde da operação e exportação CSV. Tudo agregado, sem dado pessoal, num único `db.batch()` (`src/worker/lib/metrics.ts`). Visitas da página de venda contadas de forma anônima por dia (migration `0004_visitas.sql`, sem IP nem cookie). Painel do parceiro ganhou a aba **Números** com contagens da própria empresa. Sem comparação com o impresso. Publicação na homologação depende de autorização (precisa aplicar a migration 0004).
- Cupom em ticket e foto do parceiro (11/12/2026, branch `claude/project-thread-u24anv` → base `claude/project-thread-ce5dcv`): cupom com canhoto destacável na cor da categoria (10 opções feitas só com tokens V2, escolhidas no painel em **Parceiros e ofertas → Categorias e cor do cupom**, com sugestão automática pelo nome); "Usar cupom" mostra os benefícios como tickets e o Histórico mostra os mesmos tickets já destacados, com carimbo "Utilizado"/"Estornado". Foto do parceiro nos cards, no cabeçalho da oferta e nos tickets: envio pelo painel (reduzida no navegador, até 700 KB, assinatura do arquivo conferida, guardada no D1 e servida com cache longo em `/api/img/partners/:id?v=`) ou link https; sem foto, segue a arte em grafite. Admin agora cria e edita categorias. Migration aditiva `0007_ticket_foto.sql`. Não publicado na homologação.
- Engajamento (10–11/12/2026, branch `claude/project-thread-2zpzom` → base `claude/project-thread-ce5dcv`): "Vale hoje", selo "Nova" (dias no painel), favoritos, "Sugira um lugar", notificações push gratuitas (Web Push próprio, chaves VAPID no banco cifradas) e convite para adicionar à tela inicial. Migration aditiva `0005_engajamento.sql`. Detalhes em docs/07, seção 2.6. Não publicado na homologação.
- Página de vendas (11/12/2026, branch `claude/project-thread-sew13l` → base `claude/project-thread-ce5dcv`, DEC-049..054): selo com a contagem ao vivo de parceiros e benefícios no topo; cartão de preço com "equivale a R$ X por mês" (preço ÷ meses da edição) e economia estimada (soma de "Economia média" × usos permitidos, liga/desliga no painel); barra fixa de compra quando o preço sai da tela; "Por que assinar"; bloco de presente; parceiros com descrição, Instagram e selo "Nova"; compartilhar com um amigo (nativo do celular, sem ele WhatsApp e copiar link); 10 dúvidas; Instagram do clube (painel). Venda fechada mostra a lista "Avise-me" (e-mail com consentimento e Turnstile; aviso único pelo painel e os e-mails são apagados depois). `/` recebe título com a cidade, descrição, Open Graph/Twitter com imagem própria (`public/og/clube-do-role.png`) e dados estruturados; fora de produção `noindex` (meta, `X-Robots-Tag` e `robots.txt`); `sitemap.xml` só em produção. Em telas a partir de 960px, duas colunas com o preço fixo ao lado. Painel: seção "Página de vendas". Migration aditiva `0006_venda.sql`. Não publicado na homologação. Política de privacidade precisa citar a lista "Avise-me".
- Faixa de logos (11/12/2026, DEC-058, branch `claude/project-thread-sew13l`): faixa fina e deslizante no topo da página de vendas com os parceiros marcados no painel ("Destacar na faixa", salva na hora). Logo próprio do parceiro (envio reduzido no navegador, PNG/WebP com transparência, ou link https), separado da foto do card; sem logo usa a foto e, sem foto, as iniciais. Pausa ao tocar, bordas que somem, `prefers-reduced-motion` vira fileira parada. Migration aditiva `0008_faixa_parceiros.sql`. Não publicado na homologação.
- Vitrine em ticket (11/12/2026, pedido do Kaue): a lista de parceiros da página de vendas usa o mesmo ticket do app (foto à esquerda, canhoto na cor da categoria, selo do benefício), um ticket por benefício, só com o resumo (DEC-020). A vitrine pública passou a trazer a cor da categoria e o valor do benefício. Botão de compra agora diz "Quero ser do Clube".
- 11/12/2026: rodapé da página de vendas (convite "Quero ser parceiro", Termos de uso, Política de privacidade, formas de pagamento e "Uma solução Tooru"). Formulário #/seja-parceiro grava em `partner_leads` (migration 0012, com consentimento, anti-robô e limite por IP); lista no painel em "Interessados em parceria" (contatado, arquivar, apagar, CSV). Termos e privacidade separados em #/termos e #/privacidade.
- 11/12/2026: card de preço vende a conta simples: "Assine por R$ X", "ou Nx de R$ Y" (preço ÷ parcelas da edição) com frase de apoio editável no painel (`sale_price_hook`) e "Se paga em N usos" (preço ÷ economia média de um uso, só se N ≤ 5). Sai o "equivale a R$ X por mês nos N meses".

## 0.0.1 — 09/12/2026
Fundação inicial de seis pacotes. Sem produto operacional, credenciais, serviços remotos ou decisões comerciais novas.
