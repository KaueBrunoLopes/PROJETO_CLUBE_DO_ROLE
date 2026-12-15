# 11 — Testes e homologação (gate P8)

Estado: **em andamento** · Atualizado em 14/12/2026 · Homologação: `clube-role-homolog` em workers.dev, Asaas sandbox, dados fictícios.

Este documento guarda a **evidência** que libera o pedido de produção ([docs/14](14-SUBIDA-EM-PRODUCAO.md), seção 7). Tela renderizada não aprova fluxo (docs/10, seção 4). Cada linha só vira "ok" com data, SHA publicado, número da execução do workflow ou registro no banco, e quem conferiu.

## 1. Testes automáticos (rodam no CI e antes de cada publicação)

| Comando | O que cobre |
|---|---|
| `npm run check` | tipos, lint, testes unitários e de jornada sobre D1 simulado (`tests/helpers/d1.ts`), invariantes SQL com concorrência real em SQLite (`tests/sql`) e build |
| `npm run test:e2e` | Playwright contra `wrangler dev --local` com `fixtures/seed-local.sql`: venda, login, compra simulada, cupom, resgate pelo atendente, admin, "Perto de mim", Turnstile, uso e engajamento |
| `CF_LIVE=1 npx vitest run tests/live` | leitura real das métricas da Cloudflare (só com token, roda no workflow de homologação) |

Os testes locais não substituem o D1 real nem o Asaas sandbox: por isso a seção 2.

**Evidência atual verificada no GitHub em 14/12:** [CI #111](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/49004961196), SHA `376004e4ef0d472a764c8501dc7ebb9f6f47c20b`, 200 unitários, 7 SQL, 20 E2E = 227 aprovados; 1 live separado; npm audit 0. [Deploy #39](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/49005458578), 12/12 às 17:44 UTC: ponto de restauração, sem migrations, Worker publicado, Analytics live aprovado, webhook Asaas sandbox HTTP 200 e health ok/homolog. Resend consulta HTTP 401; entrega de e-mail ainda não comprovada. [Registro do PR](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/pull/25#issuecomment-7656786830). Não houve novo teste remoto em 14/12; nenhum gate físico foi encerrado.

**Evidência histórica (#36):** CI #99 (48973065614), SHA `a4717c8be632a4166bef0b4314f8c913d330d6de`: 199 unitários, 7 SQL e 18 E2E = 224 aprovados; 1 live separado da suíte; tipos, lint, build e npm audit 0 vulnerabilidades detectadas. Deploy #36 (48975615667), mesmo SHA, 12/12 às 12:44 UTC: teste live Analytics aprovado, health ok/homolog, Asaas/webhook HTTP 200, sem migrations pendentes, ponto de restauração registrado. [Registro do PR](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/pull/25#issuecomment-7651832579). Resend HTTP 401 na consulta por chave somente de envio; entrega real pendente. Esta evidência não fecha os itens de jornada real abaixo.

## 2. Jornada obrigatória em homologação

| # | Verificação | Como conferir | Evidência | Situação |
|---|---|---|---|---|
| 1 | Cadastro e login (Google e código por e-mail), aceite dos termos 18+ | celular real | | login e admin ok em 10/12/2026 (Kaue); Google pendente de reteste |
| 2 | Compra sandbox → webhook → consulta oficial → acesso ativo | Pix e cartão no sandbox; workflow "Diagnóstico homologação" | | compra sandbox ok em 10/12/2026 |
| 3 | Oferta elegível → cupom (QR e código curto) → resgate confirmado pelo atendente | dois celulares | | pendente |
| 4 | Cupom indisponível depois do uso; reutilização bloqueada | tentar de novo com o mesmo cupom | | pendente |
| 5 | **Duas confirmações simultâneas** do mesmo cupom: só um resgate no banco | dois atendentes ao mesmo tempo + `SELECT` no D1 de homologação | | pendente |
| 6 | Recibos e histórico consistentes (cliente, parceiro e admin) | comparar as três telas | | pendente |
| 7 | Webhook perdido recuperado pelo reconciliador | pausar a fila do webhook no sandbox, pagar, reativar e conferir que o acesso veio pela conciliação | | pendente |
| 8 | Reembolso em 7 dias revoga o acesso | Compras → Reembolsar | | pendente |
| 9 | Contestação de cartão suspende e reativa/revoga | simular no sandbox, se a conta oferecer; senão, conferir pelos testes de jornada e registrar a limitação | | pendente |
| 10 | Pagamento depois do fim da venda vira ocorrência (sem acesso) | edição com venda encerrada | | pendente |
| 11 | Android e iPhone reais: instalar na tela inicial, câmera do atendente, "Perto de mim", notificações | | | mapa e anti-robô ok em 11/12/2026 (Kaue) |
| 12 | Restauração ensaiada (Time Travel e exportação) | docs/12, seção 3 | | pendente |
| 13 | Rollback de versão ensaiado | docs/12, seção 4 | | pendente |
| 14 | Permissões: operador só vê a própria unidade; assinante não abre `#/admin` nem `#/parceiro`; sócio do repasse só lê | contas de teste | | pendente |

## Testes adicionais do candidato consolidado (P8)

- [ ] DEC-064 a DEC-068: regressão conjunta de logo/Instagram, cortesias, economia, pesquisa e roteiros; retestar AI_EMPTY com Workers AI real e limites. Testes simulados passaram; resposta original não capturada.
- [ ] Dispositivos reais e rede lenta: carregamento unificado, retrato alinhado, URL limpa, card de preço sem nota, FAQ, busca com foco acessível, detalhes/QR no topo. CI #99 cobre retenção de catálogo/retrato, retry, foco e rolagem; não substitui conferência física.
- [ ] Recuperação: ensaiar manutenção, drenagem, comparação de snapshots em cópias isoladas e preservação do consumo.
- [ ] Conciliação: compra antiga durante edição vigente; verificar funcionamento e capacidade sob volume esperado.
- [ ] Gates: validar preflight, segredos obrigatórios, smoke e CI no SHA aprovado sem executar publicação de produção.
- CI do primeiro candidato integrado: SHA dd7d27b9ad497cf28a11e300f4452699758497cb, execução 48912088208, sucesso. Alterações posteriores requerem CI próprio.

## 3. Publicações em homologação

O registro detalhado de cada publicação (data, SHA, execução e migrations) fica em [docs/00](00-ESTADO-ATUAL.md). Toda publicação é manual (Actions → "Publicar homologação") e só com o OK do proprietário.

## 4. Ensaio de capacidade do lançamento (P8)

Teste controlado solicitado pelo proprietário: 10, 30 e 100 visitantes HTTP concorrentes, apenas na homologação fixa, máximo de 140 jornadas sintéticas, sem cookies, POST, pagamentos, resgates ou alteração de dados. Simula HTML, até dois bundles iniciais, retrato, cidades/edições, catálogo, configuração, sessão anônima (401 esperado), e até uma imagem local de parceiro. Não representa navegador completo, acesso autenticado, rede móvel, pico de compras nem escrita do contador de visitas. Mede p50/p95, erros, status, bytes e duração, sem registrar conteúdo/PII. Timeout de 10s por requisição; interrompe escalada se houver falha, p95 de API acima de 2s ou p95 de jornada acima de 6s (metas técnicas provisórias, não SLA). Health antes/depois. Sem retry nem aumento ilimitado.

Executar `node scripts/load-homolog.mjs` de ambiente com internet e autorização; alternativamente, aplicar a etiqueta `teste-carga-homolog-100` ao PR #25 na branch integrada (workflow só por evento explícito de etiqueta, sem segredos, deploy ou execução em PR externo). Remover a etiqueta para novo ensaio autorizado. Registrar execução, SHA publicado, resultados e limites aqui; não aprovar gate antes de evidência. Ambiente local do assistente sem DNS externo; ensaio remoto concluído conforme resultado abaixo.


**Resultado — aprovado no escopo testado.** Ensaio real de capacidade: execução [48991194251](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/48991194251), job 150685908148, 12/12/2026 15:24 UTC, commit do teste 0ff00dfe344ffb833d168c88598a222b77c53e9e, aplicação publicada a4717c8be632a4166bef0b4314f8c913d330d6de. Etapas 10/30/100 visitantes: 10/30/100 concluídos; 90/270/900 requisições, sem falhas inesperadas; P95 da jornada 1006/869/1771 ms; P95 das APIs públicas 174/196/559 ms. Total: 140 jornadas, 1260 requisições (fora 2 health), 1120 HTTP 200 e 140 HTTP 401 esperados de sessão anônima. Pico de 100: P95 catálogo 571 ms, HTML 494 ms, config 306 ms, bundles 298 ms, imagem de parceiro 244 ms, cidades 217 ms, retrato 66 ms. Health final ok. Metas provisórias atendidas. Escopo somente leitura HTTP sintética, de um runner GitHub, com catálogo atual; sem navegador completo, rede móvel, contador POST, login autenticado, checkout, pagamentos, resgates ou carga sustentada. Não fecha os demais gates P8.

## Refinamento UX (#37 publicado)
- Conferir compra única e etapas; cupom alterado invalida cotação, reaplicação/remoção; falha temporária no retorno do pagamento e retry; erro anti-robô sem liberar ação indevida.
- Conferir busca com/sem acentos, limpeza, ida/volta da oferta com filtros/rolagem e atualização do consumo; legendas do menu e guia dispensável; economia estimada.
- Conferir câmera negada, resposta lenta, validações consecutivas sem duplicidade; menu admin agrupado no desktop e recolhível no celular, todas as rotas e escopos preservados.
- Testar em aparelhos reais e com tecnologia assistiva; não considerar testes locais como aceitação P8.

## Segunda rodada UX — confiabilidade (#38 publicado)
- Testar divergência de cotação atual e checkout antigo: não criar nem redirecionar silenciosamente; permitir consultar compra pendente. Não cancelar checkout automaticamente. Teste unitário usa Asaas simulado.
- Testar erro HTTP ao gerar QR dentro da folha e nova tentativa; foco inicial, Escape e Tab. Testar renovação após expiração confirmada, interrupção de rede, código manual quando QR falha, leitura sucessiva com câmera real. Guia precede instalação/notificações; suporte depende do Instagram configurado.
- A aprovação automatizada não substitui a compra/resgate em dois aparelhos, teste de acessibilidade e validação de entrega de e-mail.

**Evidências históricas:** #37 (49002129026), CI #108, 226 testes; #38 (49003699375), CI #110, 227 testes. Ambas publicadas em 12/12/2026. Não representam aceite físico.

## Movimento fluido (#39 publicado)
Verificar entrada da venda após preparo, rotas/tabs, abertura de oferta/retorno com posição preservada, confirmação e painel, folha de roteiro/sugestão, botões, e viewport 320–1440px sem deslocar barras fixas. Animações opcionais e desativadas por preferência de movimento reduzido. Sem atrasos artificiais, sem biblioteca nova, sem snapshot de conteúdo privado. Teste físico e percepção em iOS/Android pendentes. Última publicação #39: CI #111 227 aprovados.

## Desempenho progressivo — candidato 15/12
Regressões: segurar resposta inicial e retrato separadamente, estrutura visível e nenhuma compra antes de dados atuais, preço/CTA sem esperar imagem, uma chamada inicial; equivalência de catálogo público/cidades; retry, login, câmera/código, paginação visual, acesso e resgate preservados. Medir antes/depois em navegador com rede/CPU limitadas, FCP/LCP, duração do estado de espera, bytes e INP; separar medição real de teste local. Cache público persistente/edge, reprocessamento de imagens existentes, divisão adicional de módulos e PWA não devem ser declarados concluídos sem implementação e testes específicos.

**Deploy #40 confirmado:** CI #114 201 unitários + 7 SQL + 20 E2E = 228 aprovados, audit 0; execução 49574384961, job 152648330034, health ok, Asaas webhook 200, Analytics live aprovado, nenhuma migration pendente, Resend consulta 401. Candidato posterior: simular retorno com GET retido, manter catálogo visível sem spinner; negar acesso e remover catálogo anterior. Validar também troca de filtro/identidade, TTL, invalidação e não reaproveitar operações sensíveis.
