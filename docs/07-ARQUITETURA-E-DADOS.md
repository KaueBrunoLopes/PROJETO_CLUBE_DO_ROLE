# 07 — Arquitetura e dados

Estado: **PROPOSTA (P2 em preparação)** · Atualizado em 09/12/2026 · Não é migration aprovada nem autorização para codificar.

Este documento descreve como o Clube do Rolê funciona por dentro: as frentes de uso, os componentes, os fluxos críticos (compra, pagamento, acesso e resgate), o modelo lógico de dados e o isolamento de ambientes. A versão visual, com diagramas, está na página "Fluxo do sistema e plano de entrega", publicada para o proprietário.

Convenção de status usada aqui:

- **APROVADO**: decisão estrutural registrada (DEC-BASE-*), não reabrir.
- **INVARIANTE**: regra técnica não negociável das diretrizes do projeto, vale para qualquer resposta comercial.
- **HIPÓTESE**: proposta técnica que depende de uma decisão ainda aberta (a rodada da entrevista que a resolve está indicada). Não implementar como regra até ser aprovada.

Decisões já tomadas que este documento respeita: Asaas como provedor de pagamentos; conta Cloudflare, conta GitHub e domínio próprios e independentes de outros projetos; stack preferencial React + TypeScript + Vite + PWA e Cloudflare Workers + D1 + R2 + Turnstile; ambientes dev, homologação e produção isolados; publicação só com autorização explícita; nome comercial **Clube do Rolê**.

## 1. Frentes do sistema

| Frente | Quem usa | Identidade visual | O que faz | Status |
|---|---|---|---|---|
| Página de vendas | Visitante | Clube do Rolê | Explica o clube, mostra parceiros e prévia de ofertas, FAQ, termos e início da contratação | APROVADO como frente; conteúdo depende das Rodadas 1, 2 e 8 |
| Área do cliente (PWA) | Assinante | Clube do Rolê | Cadastro, login, contratação e status, meu acesso, catálogo, detalhe da oferta, resgate, histórico, perfil, suporte | APROVADO como frente; regras nas Rodadas 2, 3, 6 e 7 |
| Painel do parceiro | Gestor e operador de caixa da unidade | Clube do Rolê (variante operacional) | Validar resgate, histórico da unidade, equipe, propostas de oferta, relatórios da própria empresa | HIPÓTESE de escopo, Rodada 5 |
| Painel central | Administrador, financeiro e suporte | **Tooru Soluções** (identidade própria, separada) | Planos, regiões, parceiros, publicação de ofertas, conciliação, ocorrências e reversões, métricas, auditoria, permissões | APROVADO como frente; papéis na Rodada 5 e 9 |

As jornadas de tela de cada frente são tratadas no trabalho de design (pacote de referência visual e fluxo de jornadas). Este documento cobre o que acontece por trás das telas.

**HIPÓTESE (Rodada 8/9):** três aplicações front-end separadas (vendas + cliente, parceiro, painel central), servidas como assets estáticos do Workers em subdomínios do domínio próprio ainda não escolhido. Motivo: identidades visuais diferentes, superfícies de ataque menores e permissões que não se misturam no bundle. Alternativa: uma única PWA com rotas por papel (menos build, mais risco de vazar telas administrativas).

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

**HIPÓTESE técnica (decidir em P2):** um único Worker com módulos internos e fronteiras claras, em vez de vários Workers. Para o volume de um piloto, um deploy só reduz custo, latência entre serviços e superfície de configuração. Os módulos:

| Módulo | Responsabilidade | Nunca faz |
|---|---|---|
| Identidade | contas, contatos verificados, sessões, aceite versionado de termos, papéis e escopos | usar e-mail como chave de direito |
| Catálogo | regiões, parceiros, unidades, ofertas publicadas (leitura pública e autenticada) | decidir elegibilidade de resgate |
| Comercial | planos versionados, compras, snapshots de preço, cupom promocional de assinatura (se aprovado) | aceitar preço vindo do front-end |
| Pagamentos | adapter Asaas, caixa de entrada de webhooks, consulta oficial, mapa de estados, reconciliador | liberar acesso só com o payload do webhook |
| Direitos | entitlements com início, fim, escopo e estado; concessões administrativas auditadas | depender de cron para expirar |
| Ofertas | versões imutáveis, regras estruturadas, fluxo DRAFT → PENDING_REVIEW → PUBLISHED → PAUSED/ENDED | resetar limite por nova versão |
| Resgates | desafios (tokens), confirmação, transação atômica, recibos, reversões compensatórias | apagar resgate para devolver cupom |
| Auditoria e outbox | eventos imutáveis, correlação, notificações com retry | registrar segredos ou dados de cartão |

Toda rota aplica autorização no servidor por papel **e** escopo (usuário, empresa, unidade, região, clube). **INVARIANTE.**

### 2.2 D1 e atomicidade

D1 não oferece transação interativa (BEGIN … COMMIT com lógica no meio). Ele oferece `batch()`: um conjunto de comandos executado como uma transação implícita, que é desfeita por inteiro se qualquer comando falhar. A arquitetura usa isso assim (**INVARIANTE** de resultado, desenho a validar em P2):

- Unicidade garantida por **constraint** (`UNIQUE`) e não por "consultar antes de inserir".
- Contadores com **UPDATE condicional** (`... SET usado = usado + 1 WHERE usado < limite`) e verificação do número de linhas afetadas dentro do mesmo batch.
- O resgate final é **um único batch**: consome o desafio, insere o resgate com snapshot, atualiza contadores e grava o evento de auditoria. Se qualquer guarda falhar, nada é gravado e a API responde 409.
- Os testes de concorrência (T11, T14) rodam contra D1 real em homologação, não só contra SQLite local.

**Risco registrado:** D1 serializa escritas por banco. Para o piloto isso é adequado; se medições em P8 mostrarem contenção, a alternativa documentada é coordenar o resgate por um Durable Object por direito. Não é decisão, é plano B com gatilho medível. Limites atuais do D1 (tamanho, consultas por invocação, Time Travel) devem ser reconferidos na documentação oficial no início de P3.

### 2.3 Asaas

**APROVADO:** Asaas, conta comercial própria do clube (titularidade em DEC-001), credenciais separadas por ambiente, sandbox antes de qualquer cobrança real.

- **HIPÓTESE (Rodada 4):** checkout hospedado do Asaas, para não tocar em dados de cartão. Meios (Pix, cartão, boleto), compra avulsa ou recorrência e política de estorno seguem abertos.
- Webhook em `POST /api/webhooks/asaas`, autenticado pelo token configurado no Asaas (cabeçalho `asaas-access-token`), corpo limitado, gravado na caixa de entrada com `event_id` único antes de responder 200.
- Processamento separado da recepção: lê a caixa de entrada, **consulta a cobrança na API oficial**, confere valor em centavos, moeda, referência externa, cliente vinculado, conta recebedora e ambiente, e só então aplica a transição de estado. **INVARIANTE.**
- `PAYMENT_CONFIRMED` e `PAYMENT_RECEIVED` da mesma cobrança não podem gerar duas vigências. `PAYMENT_AUTHORIZED` não é confirmação. Evento antigo não reativa compra estornada.
- Reconciliador agendado compara Asaas, compra local e direito local; encontra pagamento sem webhook e divergências, e abre ocorrência em vez de corrigir em silêncio.
- O resgate **não** consulta o Asaas: usa o direito local já confirmado. **INVARIANTE.**

### 2.4 Outros serviços

- **Turnstile:** cadastro, login, recuperação de acesso, início de checkout e entrada de código curto no painel do parceiro.
- **R2:** apenas imagens autorizadas pelo parceiro, exportações de relatório e cópias de backup. Nenhum dado de pagamento.
- **E-mail/SMS transacional:** HIPÓTESE (Rodada 3). O canal de verificação e o fornecedor ainda não estão decididos.
- **Observabilidade:** logs estruturados e redigidos (sem token, cartão, CPF completo ou payload bruto), métricas de webhook, reconciliação e resgates negados por motivo.

## 3. Fluxos críticos

### 3.1 Contratação e pagamento

1. Cliente autenticado escolhe o plano. **HIPÓTESE (Rodada 3):** conta criada e verificada antes do checkout, para não depender do e-mail do pagador para decidir titularidade.
2. API cria a **compra** (CREATED) com usuário, plano e versão, escopo, valor em centavos, moeda e referência única; valida preço e cupom promocional no servidor.
3. API cria a cobrança/checkout no Asaas do ambiente correto e devolve o link. Compra passa a PENDING.
4. Cliente paga no Asaas. A tela de retorno mostra "pagamento em confirmação", nunca "acesso liberado".
5. Asaas envia o webhook → caixa de entrada (dedupe) → consulta oficial → transição idempotente.
6. Compra CONFIRMED → **direito de acesso** ACTIVE (ou SCHEDULED, se a vigência começar depois) com início, fim e escopo. Auditoria e notificação via outbox.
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

Transições por estorno, disputa, cancelamento, carência e renovação dependem das Rodadas 2 e 4. Até lá, a regra conservadora é: **na dúvida, o direito não é ativado e o caso vira ocorrência**.

### 3.3 Resgate

**HIPÓTESE (Rodada 7):** QR dinâmico de curta validade apresentado pelo cliente, lido (ou digitado como código curto) pelo operador autenticado da unidade, com confirmação final do parceiro.

1. Cliente abre a oferta, lê as regras e pede o código. API verifica elegibilidade preliminar (acesso ativo, escopo, horário, limite) e emite um **desafio**: token aleatório e opaco, guardado como hash, vinculado a conta, oferta e unidade, com expiração curta.
2. Operador lê o QR. API confere papel e unidade do operador e mostra só o necessário (oferta, regras, primeiro nome). Nada de dados financeiros.
3. Operador confere as condições presenciais e confirma, enviando uma **chave de idempotência**.
4. API revalida tudo e executa **um batch atômico**: desafio USED, resgate inserido com snapshot da versão da oferta, contadores atualizados, evento de auditoria. Constraint única na chave de consumo aprovada (exemplo: conta + família da oferta + ciclo do direito).
5. Recibo para cliente e operador. Repetir a mesma chave devolve o mesmo recibo; mesma chave com payload diferente falha. Dois aparelhos ao mesmo tempo: só um vence (T11, T12).
6. Offline: só consulta. Resgate novo exige resposta do servidor (T19).

Reversão: evento compensatório com motivo, ator, alçada e correlação; eventual novo direito é outro registro. Política de quem reverte e quando: Rodada 7.

## 4. Modelo lógico de dados (preliminar)

Valores sempre em centavos (inteiro). Datas em UTC; calendário e janelas da oferta no fuso IANA da unidade. Exclusão lógica onde retenção legal ou auditoria exigir.

| Domínio | Tabelas | Chaves e constraints essenciais |
|---|---|---|
| Identidade | users, verified_contacts, sessions, terms_versions, terms_acceptances, roles, memberships | `users.id` interno imutável; contato verificado único por tipo; sessão revogável |
| Comercial | regions, plans, plan_versions, purchases, promo_codes (se aprovado) | `purchases.external_reference` único; snapshot de preço na compra |
| Pagamentos | asaas_customers, payment_attempts, payment_events (caixa de entrada), reconciliation_runs | `payment_events.event_id` único; `payment_attempts.asaas_payment_id` único |
| Direitos | entitlements, access_events, grants (cortesias) | direito com `starts_at`, `ends_at`, escopo, origem (compra ou concessão) |
| Parceiros | partners, locations, partner_memberships | escopo por empresa e unidade em toda consulta |
| Ofertas | offers (família estável), offer_versions, eligibility_rules | versão publicada imutável; família define o limite, não a versão |
| Resgates | usage_counters, redemption_challenges, redemptions, redemption_events, reversals | `UNIQUE` na chave de consumo; `UNIQUE` em `idempotency_key`; hash do token único |
| Operação | support_cases, disputes, audit_events, outbox | audit_events só recebe INSERT |
| Opcional | reservations | só se a Rodada 7 aprovar reservas |

Migrations são aditivas e versionadas; nenhuma é escrita antes do gate de P2.

## 5. Contratos de API (agrupamento)

| Grupo | Rotas (conceituais) | Quem chama |
|---|---|---|
| Autenticação | cadastro, verificação, login, recuperação, sessões | visitante, assinante |
| Catálogo | GET regiões, parceiros, ofertas, detalhe | público (prévia) e assinante |
| Contratação | POST compras, POST checkout, GET status da compra | assinante |
| Webhook | POST /api/webhooks/asaas | Asaas |
| Meu acesso | GET direito atual, histórico, recibos | assinante |
| Resgate | POST desafio, POST validar (operador), POST confirmar (operador), GET recibo | assinante, operador |
| Parceiro | unidades, equipe, propostas de oferta, relatórios da própria empresa | gestor de parceiro |
| Painel central | planos, parceiros, publicação, conciliação, ocorrências, reversões, métricas, auditoria | admin, financeiro, suporte |

Erros padronizados: 401, 403, 404 (para evitar enumeração), 409 (conflito ou consumo), 422 (regra), 429 (limite), 503. Nenhum endpoint genérico de "atualizar status".

## 6. Ambientes e isolamento

| | Dev | Homologação | Produção |
|---|---|---|---|
| Onde roda | máquina local (wrangler) | conta Cloudflare do clube | conta Cloudflare do clube |
| Banco | D1 local | D1 homolog | D1 prod |
| Arquivos | R2 local | R2 homolog | R2 prod |
| Asaas | sandbox | sandbox | real (somente após autorização) |
| Dados | fictícios | fictícios ou tratados | reais |
| Publicação | livre | após CI verde no SHA | após gate P9 e autorização explícita do proprietário |

Segredos fora do código, um conjunto por ambiente; MFA nas contas privilegiadas; menor privilégio em tokens de deploy. Nenhuma credencial, banco, bucket, Worker ou pipeline compartilhado com projetos anteriores (APROVADO).

## 7. Decisões abertas que mexem na arquitetura

| Tema | Rodada | Efeito técnico |
|---|---|---|
| Escopo do acesso (rede, região, pacote, edição) | 1 e 2 | forma do escopo no direito e no catálogo |
| Avulso ou recorrente, início da vigência, renovação | 2 e 4 | uso ou não de assinaturas do Asaas; estados SCHEDULED e renovação |
| Login e canal de verificação, CPF | 3 | fornecedor de e-mail/SMS; dados mínimos |
| Meios de pagamento, estorno, disputa | 4 | mapa de eventos Asaas e transições |
| Rede, CNPJ ou unidade; papéis do parceiro | 5 | escopos de autorização e tabelas de membership |
| Tipos de oferta e chave de limite | 6 | motor de regras e chave da constraint de consumo |
| Jornada de resgate, reservas, reversão | 7 | desafio, confirmação e tabela de reservas |
| Uma PWA ou três front-ends | 8 | build e subdomínios |
| Volume, RPO/RTO, retenção | 9 | backup, plano B do D1, observabilidade |

## 8. Relação com o kit de fundação (PR #1)

O PR #1 (rascunho) traz uma fundação técnica com caixa de entrada de webhook Asaas, sessões e testes. Ele é coerente com esta arquitetura, mas usa numeração própria de documentos (`docs/07-GLOSSARIO.md`, `docs/01-DECISOES.md`). A consolidação final segue a numeração do Prompt Mestre (este arquivo é o 07 oficial) e será feita sem duplicar fonte de verdade quando o PR #1 for revisado.
