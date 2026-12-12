# Estado atual — ponto único de retomada

**Checkpoint verificado: 12/12/2026.** P0–P2 concluídas; P3–P7 implementadas no candidato integrado, com gates finais ainda abertos; P8 em andamento antecipado; P9 não iniciada. Produção não autorizada. O calendário aprovado permanece em docs/10. Não recomeçar a entrevista nem reconstruir o MVP.

## 1. Retomar por aqui

1. Ler AGENTS.md, este documento, docs/01, docs/10, docs/11 e docs/14. Consultar integralmente em ambiente restrito `Clube_de_Descontos_Prompt_Mestre_V3.md` e `Clube_de_Descontos_Documentacao_Conceitual_V2.md`, a especificação aprovada do MVP, o registro privado DECISOES.md e revisões posteriores. A documentação pública não substitui as decisões privadas. Não reabrir decisões aprovadas.
2. Consultar o PR #25 e seu head real antes de agir; comparar com o SHA publicado abaixo. Não presumir que a main seja o sistema atualizado.
3. Verificar gates, evidências e pendências; executar tarefas autorizadas e seguras autonomamente. Se faltar acesso, registrar o passo manual indispensável. Não inventar testes nem executar deploy, migration remota, cobrança real, restauração ou merge de liberação sem autorização.

## 2. Referências verificadas

| Item | Estado |
|---|---|
| Repositório | [KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE), público por DEC-BASE-08; privatizar antes do lançamento |
| Branch de continuidade | `integration/homolog-consolidada-2026-12-11`; [PR #25](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/pull/25), draft, base `claude/project-thread-ce5dcv` |
| Último SHA de aplicação publicado | `ed7b65d33fa00c8d2fef91d55df88dd58ad413fb` |
| CI desse SHA | [#110 — 49003300178](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/49003300178), success |
| Deploy homolog | [#38 — 49003699375](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/49003699375), success em 12/12, 17:27 UTC; Worker `1d9e3e85-01b4-44b2-a1d1-121ec87c571b`; health ok/homolog |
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

DEC-064 a DEC-068 reunidas no PR #25 (origens #21, #23, #22, #24): logos/Instagram, cortesias, economia, pesquisa e roteiros. Migrations efetivas: 0001–0014 e 0016; 0015 reservada, sem arquivo. Deploy #38 confirmou nenhuma migration pendente. Não criar migration para documentação ou ajustes exclusivamente visuais.

## 4. Evidências e histórico recente

CI #110: 200 Vitest aprovados (1 live separado da suíte), 7 SQL, 20 Playwright = **227 testes aprovados**; tipos, lint, build e npm audit sem vulnerabilidades detectadas. Deploy #38: npm check aprovado, marcador de restauração registrado, nenhuma migration pendente, Worker publicado, teste live Analytics aprovado separadamente, Asaas sandbox/webhook HTTP 200, health ok. Resend consulta HTTP 401 por chave restrita a envio; não comprova falha de envio nem entrega bem-sucedida. Google OAuth e envio real ainda precisam de evidência. CI verde não substitui jornada real nem restauração.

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

Histórico detalhado: [CHANGELOG](../CHANGELOG.md), commits e comentários do PR #25, incluindo [checkpoint #36](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/pull/25#issuecomment-7651832579). Não repetir os ajustes já publicados sem novo problema reproduzível.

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

## Refinamento UX em P8
Primeira rodada UX publicada no #37; segunda rodada de confiabilidade publicada no #38. Ver CHANGELOG e docs/11. Não alterar regras de reserva, cancelamento ou simultaneidade de compras sem decisão do proprietário.

## Segunda revisão UX — checkpoint #37
Publicação #37 do SHA a03e75b42100f0cc44bccfeede25787fa76b4c49: [CI #108](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/49001697505) 199 unitários, 7 SQL, 20 E2E = 226 aprovados; [deploy #37](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/actions/runs/49002129026) health ok, Worker 4396f9b0-b238-4595-9e11-c4388689420f, sem migrations. Segunda rodada de confiabilidade publicada no #38; candidato posterior de movimento fluido em validação. P8 continua aberta, especialmente testes em aparelhos reais e Asaas sandbox. Política de reserva de promoções e concorrência de compras não foi redefinida.

## Movimento fluido — candidato P8
Sistema de movimento leve: feedback de toque em 130ms, entrada de conteúdo em 210ms, folhas em 260ms, curva desacelerada, sem atraso de interação. Não animar o shell, não reter QR antigo, preservar navegação fixa, retorno aos filtros e posição de rolagem, respeitar prefers-reduced-motion. Ações seguras e autenticação inalteradas. Última publicação confirmada #38. Revisão em aparelhos reais ainda necessária.
