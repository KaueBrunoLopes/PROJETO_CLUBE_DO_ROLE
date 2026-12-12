# 07 — Arquitetura e dados

Estado: **APROVADO em 10/12/2026 (gate da P2)** · Atualizado em 10/12/2026 (DEC-001 a 034 e DEC-T01 a T12) · O modelo de dados é lógico; as migrations nascem na P3.

Este documento descreve como o Clube do Rolê funciona por dentro: as frentes de uso, os componentes, os fluxos críticos (compra, pagamento, acesso e resgate), o modelo lógico de dados e o isolamento de ambientes. A versão visual, com diagramas, está na página "Fluxo do sistema e plano de entrega", publicada para o proprietário.

Convenção de status usada aqui:

- **APROVADO**: decisão estrutural registrada (DEC-BASE-*), não reabrir.
- **INVARIANTE**: regra técnica não negociável das diretrizes do projeto, vale para qualquer resposta comercial.
- **HIPÓTESE**: proposta técnica que depende de uma decisão ainda aberta (a rodada da entrevista que a resolve está indicada). Não implementar como regra até ser aprovada.

Decisões já tomadas que este documento respeita: Asaas como provedor de pagamentos; conta Cloudflare, conta GitHub e domínio próprios e independentes de outros projetos; stack preferencial React + TypeScript + Vite + PWA e Cloudflare Workers + D1 + R2 + Turnstile; ambientes dev, homologação e produção isolados; publicação só com autorização explícita; nome comercial **Clube do Rolê**.

Decisões de negócio das Rodadas 1 a 4 que moldam a arquitetura (10/12/2026): o Clube do Rolê **já existe em versão impressa**, com parceiros e vendas, e o projeto é a sua versão digital, não um piloto; catálogo **multissegmento**; primeira cidade **Três Lagoas-MS**, com **uma assinatura por cidade** e direitos independentes quando houver mais cidades; cupons e área do assinante **só para quem pagou**; o parceiro banca o desconto, **sem repasse nem split**; **sem integração com o Orquestra**; titular MEI já existente; acesso **por edição com datas fixas**, compra **avulsa** sem renovação automática; quatro tipos de oferta no lançamento; cupom de **uso único por edição**; **o digital lança junto com uma nova edição e o impresso deixa de ser vendido**, sem sobreposição; **datas, edições e preços configuráveis no painel central**, nunca fixos no código; conta individual (acompanhante permitido, só o titular resgata); login sem custo por uso; CPF coletado só pelo checkout do Asaas; maiores de 18 anos; compra de presente por código; pagamento por Pix, cartão e cartão parcelado no checkout hospedado do Asaas; venda **só online** e só com edição à venda; nota fiscal emitida pelo Asaas. Validação no balcão pelo atendente logado no próprio celular (DEC-029); app web instalável, sem lojas (DEC-030). Prazo: **edição de lançamento de 05/01/2027 a 30/11/2027, digital em produção em 05/01** (DEC-031, doc 10).

## 1. Frentes do sistema

| Frente | Quem usa | Identidade visual | O que faz | Status |
|---|---|---|---|---|
| Página de vendas | Visitante | Clube do Rolê | Explica o clube, mostra os parceiros e um resumo das ofertas por cidade, FAQ, termos e início da contratação | APROVADO; regras completas e cupons só para assinante (DEC-020) |
| Área do cliente (PWA) | Assinante | Clube do Rolê | Cadastro, login, contratação e status, meu acesso por cidade, catálogo, detalhe da oferta, resgate, histórico, perfil, suporte | APROVADO; cupons e catálogo completo só com acesso pago ativo (DEC-005) |
| Painel do parceiro | Operador de caixa da unidade | Clube do Rolê (variante operacional) | Validar resgate e ver o histórico da unidade | APROVADO com escopo mínimo (DEC-T10); equipe e ofertas são cadastradas pelo admin (DEC-T01) |
| Painel central | Administrador, financeiro e suporte | **Tooru Soluções** (identidade própria, separada) | Cidades, planos, parceiros, importação do catálogo, publicação de ofertas, conciliação, ocorrências e reversões, métricas, auditoria, permissões | APROVADO como frente; papéis na Rodada 5 e 9 |

As jornadas de tela de cada frente são tratadas no trabalho de design (pacote de referência visual e fluxo de jornadas). Este documento cobre o que acontece por trás das telas.

**Decisão técnica (P2):** três aplicações front-end separadas (vendas + cliente, parceiro, painel central), servidas como assets estáticos do Workers em subdomínios do domínio próprio ainda não escolhido. Motivo: identidades visuais diferentes, superfícies de ataque menores e permissões que não se misturam no bundle. Alternativa: uma única PWA com rotas por papel (menos build, mais risco de vazar telas administrativas).

## 2. Componentes

```
Navegador / PWA ──HTTPS──> Cloudflare (domínio próprio)
                             ├─ Turnstile (anti-robô em cadastro, login, recuperação, início de checkout, código curto)
                             ├─ Assets estáticos (3 front-ends)
                             └─ Worker API (TypeScript)
                                  ├─ D1  (banco transacional, um por ambiente)
                                  ├─ R2  (imagens autorizadas de parceiros, exportações, cópias de backup)
                                  ├─ Cron Triggers (reconciliação, expirações informativas, outbox)
                                  └─ Asaas API (checkout, consulta de cobrança)  <── webhook Asaas
```

### 2.1 Worker API: monólito modular

**Decisão técnica (aprovada no gate da P2):** um único Worker com módulos internos e fronteiras claras, em vez de vários Workers. Para o volume de uma cidade, um deploy só reduz custo, latência entre serviços e superfície de configuração. Os módulos:

| Módulo | Responsabilidade | Nunca faz |
|---|---|---|
| Identidade | contas, contatos verificados, sessões, aceite versionado de termos, papéis e escopos | usar e-mail como chave de direito |
| Catálogo | cidades, categorias (multissegmento), parceiros, unidades, ofertas publicadas | decidir elegibilidade de resgate |
| Comercial | planos versionados, compras, snapshots de preço, cupom promocional e cortesia de assinatura criados só pelo admin, com prazo, limite e registro (DEC-028) | aceitar preço vindo do front-end |
| Pagamentos | adapter Asaas, caixa de entrada de webhooks, consulta oficial, mapa de estados, reconciliador | liberar acesso só com o payload do webhook |
| Direitos | entitlements com início, fim, escopo e estado; concessões administrativas auditadas | depender de cron para expirar |
| Ofertas | versões imutáveis; tipos 2 por 1, percentual, valor fixo e combo (DEC-006b); fluxo DRAFT → PENDING_REVIEW → PUBLISHED → PAUSED/ENDED; oferta nova vale na hora para todos; substituição por oferta equivalente quando o parceiro sai (DEC-013) | resetar limite por nova versão |
| Resgates | desafios (tokens), confirmação, transação atômica, recibos, reversões compensatórias | apagar resgate para devolver cupom |
| Auditoria e outbox | eventos imutáveis, correlação, notificações com retry | registrar segredos ou dados de cartão |

Toda rota aplica autorização no servidor por papel **e** escopo (usuário, empresa, unidade, cidade, clube). **INVARIANTE.**

### 2.1.1 Cidade e edição como escopo (DEC-003, DEC-004, DEC-009)

- O acesso é vendido **por edição**, com datas fixas de início e fim **por cidade**, como no impresso. Não há prazo móvel de 12 meses nem mensalidade.
- Cada direito pertence a **uma cidade e uma edição**. Quem comprar duas cidades tem dois direitos independentes; não existe pacote multicidade obrigatório.
- Oferta e unidade pertencem a uma cidade; o resgate exige direito ativo **na cidade da unidade e na edição vigente**.
- Calendário e janelas de oferta usam o fuso da cidade (Três Lagoas: `America/Campo_Grande`); o banco grava UTC. O fim da edição é conferido a cada ação, sem depender de cron.
- **Edição é entidade administrável** no painel central: cidade, nome, início, fim, preço versionado e estado (rascunho, à venda, vigente, encerrada). Nenhuma data ou preço fica no código (DEC-009b, DEC-010).
- Quem compra com a edição em andamento paga o preço cheio e usa até o fim; não há cálculo proporcional (DEC-009c). Mudança de preço é feita no painel, criando nova versão de preço que vale só para compras futuras.
- Nova cidade ou nova edição é cadastro, não código novo: edição, plano, catálogo e parceiros por cidade.

### 2.2 D1 e atomicidade

D1 não oferece transação interativa (BEGIN … COMMIT com lógica no meio). Ele oferece `batch()`: um conjunto de comandos executado como uma transação implícita, que é desfeita por inteiro se qualquer comando falhar. A arquitetura usa isso assim (**INVARIANTE** de resultado, desenho a validar em P2):

- Unicidade garantida por **constraint** (`UNIQUE`) e não por "consultar antes de inserir".
- Contadores com **UPDATE condicional** (`... SET usado = usado + 1 WHERE usado < limite`) e verificação do número de linhas afetadas dentro do mesmo batch.
- O resgate final é **um único batch**: consome o desafio, insere o resgate com snapshot, atualiza contadores e grava o evento de auditoria. Se qualquer guarda falhar, nada é gravado e a API responde 409.
- Os testes de concorrência (T11, T14) rodam contra D1 real em homologação, não só contra SQLite local.

**Risco registrado:** D1 serializa escritas por banco. Para o volume de uma cidade isso é adequado; se medições em P8 mostrarem contenção, a alternativa documentada é coordenar o resgate por um Durable Object por direito. Não é decisão, é plano B com gatilho medível. Limites atuais do D1 (tamanho, consultas por invocação, Time Travel) devem ser reconferidos na documentação oficial no início de P3.

### 2.3 Asaas

**APROVADO:** Asaas, conta comercial própria do clube (titularidade em DEC-001), credenciais separadas por ambiente, sandbox antes de qualquer cobrança real.

- **APROVADO (DEC-011):** compra **avulsa** por edição, sem renovação automática. Usa cobrança avulsa do Asaas; a API de assinaturas do Asaas não entra. Aviso de vencimento sai pelo outbox antes do fim da edição.
- **APROVADO (DEC-021, DEC-022):** checkout hospedado do Asaas com Pix, cartão e cartão parcelado; número máximo de parcelas configurável no painel; sem boleto. O clube não toca em dados de cartão; o retorno ao app mostra "em confirmação" até o webhook ser conferido.
- **Venda só com edição à venda (DEC-024):** o checkout só é criado se a edição estiver no período de venda; a cobrança Pix vence antes do fim da edição. Pagamento confirmado depois que a edição acabou não ativa direito: vira ocorrência para o admin estornar.
- **Cancelamento e reembolso (DEC-023):** integral em até 7 dias da compra; depois, caso a caso pelo admin. O cliente solicita, o admin decide e o estorno é pedido ao Asaas pela API; o direito passa a REVOKED quando o estorno é confirmado. Cupom usado dentro dos 7 dias: tratamento sujeito a revisão jurídica.
- **Contestação de cartão (DEC-025):** evento de chargeback aberto suspende o direito (SUSPENDED, sem novos resgates); se o clube ganhar, volta a ACTIVE; se perder, REVOKED.
- **Nota fiscal (DEC-026):** emissão automática configurada no Asaas, sem código próprio de emissão.
- Webhook em `POST /api/webhooks/asaas`, autenticado pelo token configurado no Asaas (cabeçalho `asaas-access-token`), corpo limitado, gravado na caixa de entrada com `event_id` único antes de responder 200.
- Processamento separado da recepção: lê a caixa de entrada, **consulta a cobrança na API oficial**, confere valor em centavos, moeda, referência externa, cliente vinculado, conta recebedora e ambiente, e só então aplica a transição de estado. **INVARIANTE.**
- `PAYMENT_CONFIRMED` e `PAYMENT_RECEIVED` da mesma cobrança não podem gerar duas vigências. `PAYMENT_AUTHORIZED` não é confirmação. Evento antigo não reativa compra estornada.
- Reconciliador agendado compara Asaas, compra local e direito local; encontra pagamento sem webhook e divergências, e abre ocorrência em vez de corrigir em silêncio.
- O resgate **não** consulta o Asaas: usa o direito local já confirmado. **INVARIANTE.**

### 2.4 Outros serviços

- **Turnstile:** cadastro, login, recuperação de acesso, início de checkout e entrada de código curto no painel do parceiro.
- **R2 (opcional, não implantado no MVP):** fotos/logos atualmente no D1; eventual mapa próprio pode usar R2. Exportações de recuperação ficam cifradas fora do repositório e, idealmente, fora da Cloudflare. Não confundir componente proposto com binding ativo.
- **Login sem custo por uso (DEC-016):** entrar com Google (OAuth) ou com código enviado por e-mail; sem senha e sem SMS ou WhatsApp. O mesmo canal de e-mail envia recibos e o aviso de vencimento. **A decidir em P2:** o provedor de envio. Candidato: o serviço de e-mail da própria Cloudflare, que, segundo levantamento de 10/12/2026, exige o plano pago do Workers para enviar a qualquer destinatário e inclui uma franquia mensal; reconferir na documentação oficial antes de escolher.
- **CPF (DEC-017):** o cadastro não pede CPF; quem coleta é o checkout do Asaas. O sistema guarda apenas o vínculo com o cliente do Asaas. Detecção de contas duplicadas pelo CPF do pagador só depois do pagamento, a validar no sandbox.
- **Observabilidade:** logs estruturados e redigidos (sem token, cartão, CPF completo ou payload bruto), métricas de webhook, reconciliação e resgates negados por motivo.

### 2.5 Proximidade, "como chegar" e mapa (DEC-035 a DEC-039, 10/12/2026)

- **Dados:** `locations` ganhou `lat`, `lng`, `geo_source` (LINK, MANUAL, SUGESTAO), `geo_checked_at` e `maps_url` (migration aditiva `0003_geo.sql`). Coordenada é dado público do estabelecimento. Unidade sem ponto continua funcionando, só fica sem distância.
- **Origem do ponto:** a planilha traz a coluna `link_google_maps` (link do lugar ou "latitude, longitude"). Link curto (`maps.app.goo.gl`) é resolvido no servidor, seguindo só redirecionamentos para hosts do Google. Onde não houver link, o admin pede uma sugestão pelo endereço ao Nominatim (OpenStreetMap), no máximo 1 por segundo, com User-Agent próprio e atribuição. Nada importado ou sugerido nasce conferido: o admin confirma cada ponto. Sem API paga de geocodificação.
- **Localização do cliente:** pedida só quando a pessoa toca em "Perto de mim", nunca ao abrir o app. Distância, raio e ordenação são calculados no aparelho (`src/shared/geo.ts`); a posição não vai para o servidor nem é gravada. `Permissions-Policy: geolocation=(self)`. A política de privacidade precisa citar esse uso local.
- **Ordem:** a ordem do admin continua como padrão; por distância só com "Perto de mim". Raios do filtro ficam em `settings.geo_radius_km` (padrão 2 e 5 km, mais "cidade toda"), editáveis no painel. Combina com "válido agora", que usa os dias e horários estruturados das ofertas.
- **Sem localização:** permissão negada, sem GPS ou fora da cidade cai para o filtro por bairro. Nenhuma tela depende da localização.
- **Como chegar:** links universais do Google Maps, Waze e Apple Maps com o ponto (ou o endereço, se faltar o ponto). Sem API e sem custo.
- **Vitrine pública:** o catálogo público devolve as unidades com endereço, bairro e ponto, para o visitante ver o que há perto (DEC-036). Regras completas e cupons continuam só para assinantes.
- **Mapa visual:** implementado com MapLibre GL ("Ver mapa" na vitrine e na área do assinante, carregado só quando aberto). O estilo vem de `MAP_STYLE_URL` (padrão OpenFreeMap, gratuito e sem chave, sem garantia de serviço). Para a produção, recomendado servir PMTiles da região pelo R2 do próprio clube (sem custo por uso nem rastreamento de terceiros), o que exige o domínio próprio (DEC-034) para cache de borda. Atribuição OpenStreetMap aparece no mapa.
- **API admin:** `POST /api/admin/geo/resolve` (link → ponto, sem gravar), `POST /api/admin/locations/:id/geo-suggest` (sugestão pelo endereço, sem gravar), `POST /api/admin/locations/:id/geo-confirm`, `POST /api/admin/geo/fill-pending` (lote após a importação: links curtos e sugestões, até 8 por chamada), `POST /api/admin/settings/geo` (raios). `PUT /api/admin/locations/:id` aceita o bloco opcional `geo`; sem ele, o ponto gravado é mantido.
- **Fora de escopo:** notificação por proximidade, rota desenhada dentro do app, histórico de onde o cliente esteve, mapa de calor com localização de clientes.

### 2.6 Engajamento: "Vale hoje", selo "Nova", favoritos, "Sugira um lugar" e notificações (DEC-043 a DEC-047, 10/12/2026)

- **Vale hoje (DEC-043):** `isValidToday` (`src/shared/schedule.ts`) diz se o cupom ainda pode ser usado entre agora e o fim do dia local, a partir dos dias e horários da oferta no fuso da cidade. O catálogo do assinante devolve `validToday`; a tela tem o filtro "Vale hoje" e o selo "Mais tarde hoje". Convive com "Válido agora".
- **Nova (DEC-044):** `offers.published_at` guarda a primeira publicação (gatilhos no banco; pausar e voltar não renova). Nova = publicada nos últimos N dias **e** depois do início da edição, para o catálogo de abertura não sair todo como novo. N fica em `settings.new_offer_days` (padrão 15, 0 desliga), editável em "Notificações e sugestões".
- **Favoritos (DEC-046):** tabela `favorites` (conta × oferta), `POST /api/favorites/:offerId {on}`. Coração no detalhe da oferta e filtro "Favoritos" no catálogo. Não há aba nova na navegação.
- **Sugira um lugar (DEC-047):** tabela `place_suggestions`, `POST /api/suggestions` (logado, até 10 por dia, repetição da mesma pessoa não conta). O admin vê os pedidos agrupados por nome normalizado, com contagem e comentários, e arquiva.
- **Notificações (DEC-045):** Web Push padrão (VAPID RFC 8292 + cifra aes128gcm RFC 8291) implementado com WebCrypto, sem dependência e sem custo por envio (`src/worker/lib/webpush.ts`). As chaves VAPID são geradas uma vez e guardadas em `settings.vapid_keys`, com a parte privada cifrada pela `DATA_ENC_KEY`: não pedem segredo novo e não mudam entre publicações. `push_subscriptions` guarda um registro por aparelho (endpoint do serviço de push e chaves públicas do aparelho). Só endpoints de serviços conhecidos (Google, Mozilla, Apple, Microsoft) são aceitos. Os envios entram na `outbox` como `PUSH`, um por aparelho, e saem pelo cron em lotes de 40 (cabe no plano grátis; no Workers Paid pode subir). Aparelho que cancelou (404/410) é apagado.
  - Gatilhos: primeira publicação de oferta (uma oferta: o nome dela; várias de uma vez: um resumo), aviso de vencimento junto com o e-mail, e aviso manual do admin para a cidade. Os automáticos podem ser desligados no painel. Só recebe quem tem acesso ativo na cidade e ligou neste aparelho.
  - No iPhone exige iOS 16.4+ e o app instalado na tela inicial. A permissão só é pedida depois de um toque.
- **Convite ao entrar (pedido do proprietário, 11/12/2026):** no Início, no celular, um aviso discreto convida a adicionar o site à tela inicial (botão "Instalar" no Android/Chrome; instrução Compartilhar › Adicionar à Tela de Início no iPhone). Depois de instalado, ou dispensado, o convite passa a ser o das notificações. Não volta para quem instalou, ligou ou tocou em "Agora não"/"Entendi".

## 3. Fluxos críticos

### 3.1 Contratação e pagamento

1. Cliente entra (Google ou código por e-mail), aceita os termos com a declaração de 18 anos e escolhe a cidade e a edição à venda. A conta existe antes do checkout, então a titularidade nunca depende do e-mail do pagador. **Presente (DEC-019):** a mesma compra pode ser marcada como presente e, em vez de ativar o direito do comprador, gera um código de ativação de uso único que o presenteado resgata na própria conta.
2. API cria a **compra** (CREATED) com usuário, cidade, plano e versão, valor em centavos, moeda e referência única; valida preço e cupom promocional no servidor.
3. API cria a cobrança/checkout no Asaas do ambiente correto e devolve o link. Compra passa a PENDING.
4. Cliente paga no Asaas. A tela de retorno mostra "pagamento em confirmação", nunca "acesso liberado".
5. Asaas envia o webhook → caixa de entrada (dedupe) → consulta oficial → transição idempotente.
6. Compra CONFIRMED → **direito de acesso** ACTIVE (ou SCHEDULED, se a compra for antes do início da edição) com cidade, edição, início e fim da edição. Auditoria e notificação via outbox.
7. Reconciliador recupera eventos perdidos (T05).

### 3.2 Estados separados (INVARIANTE: não misturar)

| Entidade | Estados | Observação |
|---|---|---|
| Compra | CREATED, PENDING, CONFIRMED, FAILED, EXPIRED, CANCELLED, REFUNDED (parcial quando aplicável) | pedido interno, com snapshot |
| Pagamento | PENDING, CONFIRMED, FAILED, REFUNDED, PARTIALLY_REFUNDED, DISPUTED, CHARGEBACK | mapa interno dos eventos oficiais do Asaas |
| Direito de acesso | PENDING, SCHEDULED, ACTIVE, EXPIRED, SUSPENDED, REVOKED | tem início, fim e escopo; expiração conferida a cada ação |
| Oferta | DRAFT, PENDING_REVIEW, PUBLISHED, PAUSED, ENDED | versão publicada é imutável |
| Direito individual de uso | LOCKED, AVAILABLE, RESERVED (opcional), REDEEMED, EXPIRED, REVOKED | REDEEMED nunca volta; correção é evento novo |
| Token de resgate | ISSUED, USED, EXPIRED, INVALIDATED | gerar ou expirar token não gasta o cupom |

Renovação é uma nova compra avulsa para a próxima edição (DEC-011). Estorno, contestação e cancelamento seguem as regras da seção 2.3. Em qualquer caso não previsto vale a regra conservadora: **na dúvida, o direito não é ativado e o caso vira ocorrência**.

### 3.3 Resgate

**APROVADO (DEC-029):** QR dinâmico de curta validade apresentado pelo cliente, lido (ou digitado como código curto) pelo operador autenticado da unidade, com confirmação final do parceiro.

1. Cliente abre a oferta, lê as regras e pede o código. API verifica elegibilidade preliminar (acesso ativo, escopo, horário, limite) e emite um **desafio**: token aleatório e opaco, guardado como hash, vinculado a conta, oferta e unidade, com expiração curta.
2. Operador lê o QR. API confere papel e unidade do operador e mostra só o necessário (oferta, regras, primeiro nome). Nada de dados financeiros. A conta é individual: o titular pode levar acompanhante quando a oferta prevê, mas só ele resgata (DEC-015).
3. Operador confere as condições presenciais e confirma, enviando uma **chave de idempotência**.
4. API revalida tudo e executa **um batch atômico**: desafio USED, resgate inserido com snapshot da versão da oferta, contadores atualizados, evento de auditoria. Constraint única na chave de consumo aprovada: **assinante + família da oferta + edição** (DEC-006c, DEC-012). O cupom vale uma vez por edição; a nova edição libera só as ofertas vigentes, sem acúmulo.
5. Recibo para cliente e operador. Repetir a mesma chave devolve o mesmo recibo; mesma chave com payload diferente falha. Dois aparelhos ao mesmo tempo: só um vence (T11, T12).
6. Offline: só consulta. Resgate novo exige resposta do servidor (T19).

Reversão: evento compensatório com motivo, ator, alçada e correlação; eventual novo direito é outro registro. Só o admin reverte, com motivo e registro (DEC-T07).

## 4. Modelo lógico de dados (preliminar)

Valores sempre em centavos (inteiro). Datas em UTC; calendário e janelas da oferta no fuso IANA da unidade. Exclusão lógica onde retenção legal ou auditoria exigir.

| Domínio | Tabelas | Chaves e constraints essenciais |
|---|---|---|
| Identidade | users, identities (Google, e-mail), login_codes, sessions, terms_versions, terms_acceptances, roles, memberships | `users.id` interno imutável; e-mail verificado único; código de login com hash, expiração curta e tentativas limitadas; aceite registra a declaração de 18 anos |
| Comercial | cities, categories, plans, plan_versions, purchases, promo_codes, courtesies | `purchases.external_reference` único; snapshot de preço na compra; plano pertence a uma cidade |
| Pagamentos | asaas_customers, payment_attempts, payment_events (caixa de entrada), reconciliation_runs | `payment_events.event_id` único; `payment_attempts.asaas_payment_id` único |
| Direitos | editions, edition_prices, entitlements, access_events, grants (cortesias), gift_codes | edição com cidade e datas fixas; direito com `city_id`, `edition_id`, origem (compra, presente ou concessão); código de presente com hash e uso único; um direito ativo por usuário, cidade e edição; cortesia com `scope` (ALL = todos os cupons, OFFERS = só os de `entitlement_offers`) e prazo próprio opcional (`courtesy_from`/`courtesy_until`, sempre dentro da edição); compra ou presente sobre cortesia limitada transforma o mesmo direito em acesso completo (DEC-065) |
| Parceiros | partners, locations, partner_memberships, import_batches | escopo por empresa e unidade em toda consulta; carga inicial rastreável por lote |
| Ofertas | offers (família estável), offer_versions, eligibility_rules | versão publicada imutável; família define o limite, não a versão |
| Resgates | usage_counters, redemption_challenges, redemptions, redemption_events, reversals | `UNIQUE` na chave de consumo; `UNIQUE` em `idempotency_key`; hash do token único |
| Operação | support_cases, disputes, audit_events, outbox | audit_events só recebe INSERT |

Migrations são aditivas e versionadas; nenhuma é escrita antes do gate de P2.

## 5. Contratos de API (agrupamento)

| Grupo | Rotas (conceituais) | Quem chama |
|---|---|---|
| Autenticação | cadastro, verificação, login, recuperação, sessões | visitante, assinante |
| Catálogo | GET cidades, categorias, parceiros, resumo de ofertas (público); detalhe completo da oferta (assinante) | visitante e assinante |
| Contratação | POST compras, POST checkout, GET status da compra | assinante |
| Webhook | POST /api/webhooks/asaas | Asaas |
| Meu acesso | GET direito atual, histórico, recibos | assinante |
| Resgate | POST desafio, POST validar (operador), POST confirmar (operador), GET recibo | assinante, operador |
| Parceiro | unidades, equipe, propostas de oferta, relatórios da própria empresa | gestor de parceiro |
| Painel central | cidades, planos, parceiros, importação do catálogo, publicação, conciliação, ocorrências, reversões, métricas, auditoria | admin, financeiro, suporte |

Erros padronizados: 401, 403, 404 (para evitar enumeração), 409 (conflito ou consumo), 422 (regra), 429 (limite), 503. Nenhum endpoint genérico de "atualizar status".

## 6. Ambientes e isolamento

| | Dev | Homologação | Produção |
|---|---|---|---|
| Onde roda | máquina local (wrangler) | conta Cloudflare do clube | conta Cloudflare do clube |
| Banco | D1 local | D1 homolog | D1 prod |
| Arquivos | no D1 (fotos e logos) | no D1 | no D1 (R2 só se o mapa passar a ser servido pelo clube) |
| Asaas | sandbox | sandbox | real (somente após autorização) |
| Dados | fictícios | fictícios ou tratados | reais |
| Publicação | livre | após CI verde no SHA | após gate P9 e autorização explícita do proprietário |

Segredos fora do código, um conjunto por ambiente (GitHub `HOMOLOG_*` e `PROD_*`, enviados ao Worker pelos workflows manuais; passo a passo em docs/14); MFA nas contas privilegiadas; menor privilégio em tokens de deploy. Nenhuma credencial, banco, bucket, Worker ou pipeline compartilhado com projetos anteriores (APROVADO).

## 7. Migração do clube impresso

O clube já funciona em papel. A versão digital precisa receber o que existe, sem perder rastreabilidade:

- **Carga inicial do catálogo:** parceiros, unidades e ofertas atuais entram por planilha importada no painel central (lote com origem, autor e data) ou por cadastro manual no mesmo painel (DEC-032), passam por revisão e só então são publicados como versão 1 de cada oferta. As regras do impresso viram referência primária das regras executáveis.
- **Fim do impresso (DEC-014, DEC-014b, APROVADO):** o digital lança junto com uma nova edição e o impresso deixa de ser vendido. Não há sobreposição, então não há migração de clientes do livreto nem código de ativação do impresso. A data de início dessa edição é o prazo do MVP.

## 8. Decisões abertas que mexem na arquitetura

| Tema | Rodada | Efeito técnico |
|---|---|---|
| E-mail transacional | Resend implementado | validação de entrega e domínio em homologação/produção ainda pendente |
| Parâmetros de cada tipo de oferta (teto, arredondamento, itens elegíveis) | P5, configurável por oferta (DEC-T03) | campos do motor de regras, preenchidos na carga do catálogo |
| Volume, RPO/RTO, retenção técnica | verificar em P8 e operação | validar capacidade, recuperação real, retenção e risco residual; ver docs/12 |

## 9. Relação com o kit de fundação (PR #1)

O PR #1 (rascunho) traz uma fundação técnica com caixa de entrada de webhook Asaas, sessões e testes. Ele é coerente com esta arquitetura, mas usa numeração própria de documentos (`docs/07-GLOSSARIO.md`, `docs/01-DECISOES.md`). A consolidação atual está no PR #25, branch integrada indicada em docs/00. Este arquivo é o 07 oficial de arquitetura; o kit histórico e o glossário não são candidatos separados de liberação.

## Uso da Cloudflare e avisos de limite (DEC-062, 11/12/2026)
- Painel Tooru › **Uso e limites** (`#/admin/sistema`). Código: `src/worker/lib/infra.ts`, `src/worker/routes/admin-infra.ts`, `src/web/pages/AdminInfra.tsx`, migration `0010_infra`.
- A rotina de 5 min lê no máximo 1 vez por hora a GraphQL Analytics API (`workersInvocationsAdaptive`, `d1AnalyticsAdaptiveGroups`, `d1StorageAdaptiveGroups`, `r2*AdaptiveGroups`) com token **só de leitura** (Account › Account Analytics › Read) no segredo `CF_ANALYTICS_TOKEN` e o ID da conta em `CF_ACCOUNT_ID`. São 2 chamadas externas por leitura.
- Sem token, a tela mostra o contador próprio de e-mails (`infra_counters`) e o tamanho do banco (`meta.size_after` do D1).
- Os limites são da conta: homologação e produção somam. Grátis: diários, zeram 00:00 UTC (20h em MS). Pago: mensais, no dia da assinatura (configurável); passar do incluído gera cobrança, não queda.
- Avisos: atenção/crítico por percentual (padrão 70/90), projeção acima do limite, acessos que estouraram CPU, erros ≥5% na última hora e 3 falhas seguidas de leitura. Chave única por métrica/nível/período (`infra_alerts.dedupe_key`): um e-mail/notificação por período.
- Conferência real: o workflow de homologação roda `CF_LIVE=1 npx vitest run tests/live` quando o segredo `HOMOLOG_CF_ANALYTICS_TOKEN` existe.

## Roteiros prontos de economia e IA gratuita (DEC-068, 11/12/2026)
- Painel Tooru › **Roteiros de economia** (`#/admin/roteiros`); Início do assinante mostra os publicados num carrossel acima das categorias (não aparece em "Usar cupom"). Código: `src/worker/lib/roteiros.ts`, `src/worker/lib/ia.ts`, `src/worker/routes/roteiros.ts`, `src/web/pages/AdminRoteiros.tsx`, `src/web/roteiros.tsx`, migration `0014_roteiros`.
- Três origens: **manual**, **IA** (Workers AI, modelo `@cf/meta/llama-3.3-70b-instruct-fp8-fast`) e **automática** (regras por categoria, custo zero, também usada no ambiente local). Toda sugestão entra como **rascunho**; só o admin publica. A IA recebe só os cupons publicados da cidade (parceiro, categoria, oferta, benefício, economia de referência, dias/horário, bairro), nunca dados de clientes.
- A economia mostrada é **sempre calculada** (soma de `ref_value_cents` dos cupons ainda publicados); valores escritos pela IA no título são removidos. Cupom pausado sai do roteiro; com menos de 2 paradas, o roteiro some para o cliente.
- Cota: a conta Cloudflare tem 10.000 neurons/dia grátis (Free e Paid, zera 00:00 UTC = 20h em MS); no Paid, o excedente é cobrado. O sistema tem orçamento **próprio** por ambiente (padrão 3.000, máximo 4.500, para homologação + produção ficarem abaixo de 10.000), reserva o pior caso de forma atômica em `infra_counters` (`ai_neurons`) **antes** de chamar e acerta pelo consumo real depois; recusa explícita por cota devolve a reserva; erro de execução incerta ou ausência de uso medido conserva o pior caso. Desde 12/12, AI_EMPTY tem no máximo uma segunda tentativa em JSON simples, novamente sujeita à reserva, e alternativa AUTO identificada se não houver roteiro aceito. Reteste real pendente. Aparece em **Uso e limites** (grupo "IA dos roteiros", com avisos 70/90%).
- Binding: `[env.homolog.ai]` e `[env.production.ai]` no `wrangler.toml` (fora da configuração local). Nenhum segredo novo. Ressalva: o contador é do sistema; outro uso de Workers AI na mesma conta não entra nele.

## Entrada e desempenho (12/12/2026)
Venda aguarda dados de cidades/catálogo (limite de 15s e retry), decodificação dos ativos iniciais e fontes (limite de 6s), sem bloquear pela sessão. Página preparada fora da vista com inert; primeiro render comercial conjunto. Rotas privadas, mapa e QR carregam sob demanda. Rastreamento conhecido removido da URL por replaceState, parâmetros funcionais preservados. Assets Vite com hash têm cache longo; APIs e HTML não receberam cache longo. Testes reais de rede ainda pendentes. Código em src/web/pages/Venda.tsx, App.tsx, url.ts, loading.tsx, cliente.css e api.ts.
