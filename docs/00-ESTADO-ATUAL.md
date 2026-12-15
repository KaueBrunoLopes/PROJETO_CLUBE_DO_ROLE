# Estado atual — ponto único de retomada

**Checkpoint verificado no GitHub: 15/12/2026.** P0–P2 concluídas; P3–P7 implementadas no candidato integrado, com gates finais ainda abertos; P8 em andamento antecipado; P9 não iniciada. Produção não autorizada. O calendário aprovado permanece em docs/10. Não recomeçar a entrevista nem reconstruir o MVP.

## 1. Retomar por aqui

1. Ler AGENTS.md, este documento, docs/01, docs/10, docs/11 e docs/14. Consultar integralmente em ambiente restrito `Clube_de_Descontos_Prompt_Mestre_V3.md` e `Clube_de_Descontos_Documentacao_Conceitual_V2.md`, a especificação aprovada do MVP, o registro privado DECISOES.md e revisões posteriores. A documentação pública não substitui as decisões privadas. Não reabrir decisões aprovadas.
2. Consultar o PR #25 e seu head real antes de agir; comparar com o SHA publicado abaixo. Não presumir que a main seja o sistema atualizado.
3. Verificar gates, evidências e pendências; executar tarefas autorizadas e seguras autonomamente. Se faltar acesso, registrar o passo manual indispensável. Não inventar testes nem executar deploy, migration remota, cobrança real, restauração ou merge de liberação sem autorização.

## 2. Referências verificadas

| Item | Estado |
|---|---|
| Repositório | [KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE), público por DEC-BASE-08; privatizar antes do lançamento |
| Branch de continuidade | `integration/homolog-consolidada-2026-12-11`; [PR #25](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/pull/25), draft, base `claude/project-thread-ce5dcv` |
| Último SHA de aplicação publicado | `628cc81800d47753439bc4584079d0190ac1cbb5` |
| CI desse SHA | [#114 — 49571188702](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/49571188702), success |
| Deploy homolog | [#40 — 49574384961](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/49574384961), success em 15/12, 15:20 UTC; Worker `df8c9a24-95d4-41bb-8dd8-d7a85b030f75`; health ok/homolog no deploy |
| Main | `b35f1301754a956da1c93389ef3caffd94b305f5`, não contém o candidato integrado. Tem workflow de homologação de entrada/stub; selecionar a branch integrada ao executar. Resolver a divergência do workflow no futuro merge aprovado; não publicar main por engano. |
| Homologação | https://clube-role-homolog.kbl-empresas.workers.dev/ — Asaas sandbox, Worker e D1 exclusivos do ambiente |
| Produção | Não implantada segundo registro do projeto; configuração ainda tem PREENCHER_*, domínio e D1 a provisionar; nenhum deploy autorizado. Histórico de workflow de produção não pôde ser consultado nesta auditoria; não confundir ausência de registro com prova independente. |
| Gate de produção | docs/14; não autorizado |

Rotas: venda `/#/`, conta `/#/conta`, admin Tooru `/#/admin`, parceiro `/#/parceiro`, repasse `/#/repasse`. Publicação de homologação: [Actions](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/workflows/deploy-homolog.yml) → Run workflow → branch integrada. Exigir CI verde no SHA exato e autorização. Nesta conexão, disparo inicial do workflow é manual.

**SHA de documentação ≠ SHA publicado:** este checkpoint registra a última aplicação publicada; commits posteriores exclusivos de documentação não representam deploy de código. Conferir o head atual e seu CI se houver nova publicação.

## 3. Escopo e implementação existente

React/TypeScript/Vite/PWA, Worker modular e D1, Turnstile, Asaas, Resend, Google OAuth, Cloudflare Analytics, Workers AI. Fotos/logos no D1; retrato estático WebP; R2 não integra o MVP atual. Cron a cada cinco minutos. Mobile-first, identidade V2 Pôr do Sol, admin Tooru bordô/bege. Contas, domínio, credenciais e ambientes independentes; titularidade definitiva deve ser comprovada antes da produção.

| Frente | Implementado (não equivale a gate encerrado) |
|---|---|
| Venda | Catálogo público resumido, preço/parcelas/datas configuráveis, economia estimada, faixa de logos, Avise-me, compra própria/presente, SEO/compartilhamento, interesse de parceiros, FAQ e termos. Retrato, URL limpa, abertura visual unificada. |
| Assinante | Login por código/Google, aceite 18+, direito por cidade/edição, busca, filtros, proximidade/mapa, favoritos, validade, histórico, economia gamificada, pesquisa pós-resgate, roteiros publicados, PWA/push. QR e código curto, detalhes e cupom abrem no topo. |
| Parceiro | Operador por unidade, câmera/código, validação e confirmação, recibos/histórico e números por escopo. |
| Admin Tooru | MFA, cidades/edições, parceiros/unidades/operadores, categorias, ofertas versionadas, fotos/logos/Instagram, importação, cupons promocionais, cortesias completas ou limitadas, compras, reembolso e reversão, indicadores, engajamento, mensagens, roteiros, limites e auditoria. Filtro global por cidade/campanha. Relatório de repasse entre as partes, sem split financeiro automático. |
| Pagamento/resgate | Webhook autenticado, inbox idempotente, verificação na API oficial do Asaas, conciliação periódica, revogação por estorno e suspensão por contestação. Resgate protegido por constraints SQL e batch atômico, recibo e estorno auditado. Teste concorrente no D1 remoto ainda obrigatório. |

DEC-064 a DEC-068 reunidas no PR #25 (origens #21, #23, #22, #24): logos/Instagram, cortesias, economia, pesquisa e roteiros. Migrations efetivas: 0001–0014 e 0016; 0015 reservada, sem arquivo. Deploy #40 confirmou nenhuma migration pendente. Não criar migration para documentação ou ajustes exclusivamente visuais.

## 4. Evidências e histórico recente

CI #114: 201 Vitest aprovados (1 live separado da suíte), 7 SQL, 20 Playwright = **228 testes aprovados**; tipos, lint, build e npm audit sem vulnerabilidades detectadas. Deploy #40: npm check aprovado, marcador de restauração registrado, nenhuma migration pendente, Worker publicado, teste live Analytics aprovado separadamente, Asaas sandbox/webhook HTTP 200, health ok. Resend consulta HTTP 401 por chave restrita a envio; não comprova falha de envio nem entrega bem-sucedida. Google OAuth e envio real ainda precisam de evidência. CI verde não substitui jornada real nem restauração.

| Publicação | SHA (abreviado) | Execução | Entrega |
|---|---|---|---|
| #29 | 97ec38a | 48914100258 | consolidação DEC-064–068 e proteções de recuperação |
| #30 | 9f5eaed | 48917632386 | remoção do bloco de retorno por usos, desempenho e animações |
| #31 | 46531b6 | 48962276872 | indicador visual e responsividade desktop |
| #32 | 464a6a6 | 48967439925 | URL limpa, AI_EMPTY, retrato comercial |
| #34 | aac13e9 | 48969597104 | retrato/sol alinhados no mobile (#33 também aprovado) |
| #35 | be3a117 | 48971413439 | nota de cálculo retirada do card e movida para FAQ |
| #36 | a4717c8 | 48975615667 | abertura unificada da venda, oferta/QR no topo, foco da busca |
| #37 | a03e75b | 49002129026 | primeira rodada UX, cotação, recuperação de pagamento, busca, guia, menu e parceiro |
| #38 | ed7b65d | 49003699375 | confiabilidade de checkout, resgate, câmera, suporte e foco |
| #39 | 376004e | 49005458578 | movimento fluido, feedback de toque, folhas, navegação e redução de movimento |
| #40 | 628cc81 | 49574384961 | abertura progressiva, consulta landing e módulos sob demanda |

Histórico detalhado: [CHANGELOG](../CHANGELOG.md), commits e comentários do PR #25, incluindo [checkpoint #39](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/pull/25#issuecomment-7656786830). Não repetir os ajustes já publicados sem novo problema reproduzível.

## Ensaio de carga do lançamento

Ensaio real de capacidade: execução [48991194251](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/48991194251), job 150685908148, 12/12/2026 15:24 UTC, commit do teste 0ff00dfe344ffb833d168c88598a222b77c53e9e, aplicação publicada a4717c8be632a4166bef0b4314f8c913d330d6de. Etapas 10/30/100 visitantes: 10/30/100 concluídos; 90/270/900 requisições, sem falhas inesperadas; P95 da jornada 1006/869/1771 ms; P95 das APIs públicas 174/196/559 ms. Total: 140 jornadas, 1260 requisições (fora 2 health), 1120 HTTP 200 e 140 HTTP 401 esperados de sessão anônima. Pico de 100: P95 catálogo 571 ms, HTML 494 ms, config 306 ms, bundles 298 ms, imagem de parceiro 244 ms, cidades 217 ms, retrato 66 ms. Health final ok. Metas provisórias atendidas. Escopo somente leitura HTTP sintética, de um runner GitHub, com catálogo atual; sem navegador completo, rede móvel, contador POST, login autenticado, checkout, pagamentos, resgates ou carga sustentada. Não fecha os demais gates P8.

## 5. Próxima ação e riscos abertos

**Prioridade: fechar P8 com evidências reais em docs/11.** Não começar P9 antes dos gates. As próximas atividades seguras são revisar/testar a jornada e registrar resultados. Não considerar relatos parciais como aceite final.

- Testar compra sandbox completa e resgate em dois celulares; confirmação simultânea no D1 remoto, tentativa de reuso, consistência dos três históricos e permissões. Validar webhook perdido, estorno, contestação e pagamento fora da vigência.
- Testar iPhone/Android e desktop: câmera, PWA/push, proximidade, carregamento inicial em rede lenta, retrato, busca e rolagem. Testes de layout automatizados passaram; aceitação visual e desempenho em dispositivo real pendentes.
- Roteiros: AI_EMPTY corrigido defensivamente, com segunda tentativa sob cota e alternativa AUTO identificada. A resposta original do provedor não foi capturada; falta reteste real Workers AI e verificação do contador. Não confundir binding ou teste simulado com IA real aprovada.
- Recuperação: ensaiar exportação cifrada e restauração isolada, comparação de dados, manutenção/drenagem, reconciliação e rollback. Marcador de Time Travel não prova restore. Sem restauração destrutiva automática; reconciliador não recria registros locais apagados. Não há evidência de journal independente capaz de reconstruir todas as transações perdidas.
- Promoções com limite: concorrência de checkouts e confirmação tardia exigem política de reserva/liberação antes de mudar regra comercial. Revisar com proprietário; não decidir silenciosamente. A auditoria anterior também exige revisão jurídica dos reembolsos com benefícios consumidos (ver decisões vigentes e termos finais).
- Conciliação: janela de pendentes e capacidade sob volume; confirmação durante edição vigente ou janela de segurança pós-compra testada localmente. Verificar em homologação; não declarar cobertura ilimitada.
- Contador anônimo de visitas pode sofrer inflação; indicador, não prova de vendas. Página de venda escolhe hoje a primeira cidade retornada; a regra de seleção em cenário multicidade sem campanha não foi redefinida. Não mudar sem decisão.
- Risco de exposição: GitHub público (incluindo logs e histórico). Revisar segredos, dados, assets e titularidade antes de privatizar. O registro privado integral das DEC não foi localizado nos arquivos acessíveis nesta revisão; não reconstruí-lo por suposição. Preservar arquivos originais em espaço restrito.

## 6. Dependências do proprietário e calendário

Conferir checklist integral e datas em docs/10 e docs/14; são pendências a comprovar, não afirmar que contas inexistem sem consulta. Domínio próprio, conta Cloudflare/Workers Paid/MFA, titularidade GitHub independente, Asaas MEI real aprovado, Pix e emissão fiscal, credenciais exclusivas, Google OAuth/Turnstile/Resend verificados no domínio, revisão jurídica, catálogo final, privatização e segredos no nível do repositório, CI na main e autorização explícita do SHA. Não inserir valores comerciais, credenciais ou documentos internos no Git público.

## 7. Registro de publicações de produção

| Data | SHA | Execução | Marcador Time Travel | Resultado | Autorizado por |
|---|---|---|---|---|---|
| — | — | — | — | nenhuma publicação registrada | — |

## 8. Regra de manutenção da documentação

Atualizar o checkpoint após entrega/deploy, substituindo estado atual em vez de acumular parágrafos contraditórios. CHANGELOG mantém histórico de funcionalidade; docs/11 guarda evidências e gates; docs/07 arquitetura; docs/09 design; docs/12 operação; docs/14 produção. Registrar autorização e evidências em PR, sem dados sensíveis. Não redeployar só para atualizar documentos.

## Refinamentos UX publicados na P8

- #37: compra, login, recuperação de pagamento, busca e filtros, navegação, guia e menu administrativo.
- #38: proteção de cotação antes do checkout, feedback de falhas de QR e rede, suporte pelo Instagram configurado, foco de folhas e melhorias de câmera. Não redefine reserva de promoções, simultaneidade de compras nem cancelamento automático.
- #39: movimento leve, 130ms para toque, 210ms para conteúdo e 260ms para folhas; sem atraso de ação ou animação do shell/QR, preservando barras fixas, posição de retorno e preferência de movimento reduzido. Não houve mudança de regras ou schema.

**Em 14/12:** head de aplicação e deploy #39 coincidem antes deste commit documental; main permanece desatualizada, repo continua público. O health e as verificações de integrações são evidências de 12/12, não um novo teste remoto de 14/12. A consulta do histórico de workflow de produção não está disponível nesta conexão; não há publicação de produção registrada/autorizada. P8 permanece aberta. Priorizar jornada real com dois aparelhos, concorrência em D1 remoto, entrega de e-mail/Google, recuperação e aceite visual. Prazo de domínio e contas de 15/12 mantido; confirmar execução com proprietário, sem presumir pendência ou conclusão. Não redeployar somente documentação.

## Otimização de desempenho — candidato P8 (15/12)
Venda progressiva: estrutura imediata, um GET /api/public/landing, preço e CTA só após dados atuais, imagens/fontes não bloqueiam. Sem cache persistente de autorização ou preços; deduplicação pública em voo com timeout. Login por e-mail revalida sessão sem reload. Consultas independentes de sessão e catálogo privado paralelizadas, agrupamento de unidades linear, lista privada em lotes de 30, leitor jsQR e importador de planilha sob demanda, câmera limitada a ~12 análises/s, fotos novas com alvo menor. Sem migration; regras/seleção de cidade mantidas. Publicado no #40, CI #114 aprovado. Medição de navegador/rede móvel e CI necessários, sem promessa de tempo.

## Navegação com reutilização em memória — candidato 15/12
Usuário relatou recarga ao retornar. Cache de apresentação opt-in, limitado a 32 chaves e reutilização de 60s, com identidade/URL completa, nova consulta a cada entrada, cancelamento e timeout de 12s, invalidação em mutações e erro de autorização. Catálogo, roteiros, economia, históricos e indicadores agregados selecionados; não persistir dados privados, não cachear pagamento, códigos de presente, QR, sessão ou validação. Primeira consulta continua obrigatória, retorno após reload/expiração pode carregar novamente. Remover dados anteriores em erro. Testes e publicação pendentes; homologação #40 confirmada.
