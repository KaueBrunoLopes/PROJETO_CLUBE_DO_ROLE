# 10 — Plano de entrega e gates

Estado: **PROPOSTA** · Atualizado em 09/12/2026 · Fases são proposta de roteiro, não autorização de execução.

Este plano mostra tudo o que será desenvolvido para entregar o Clube do Rolê, em que ordem, o que cada fase entrega, do que depende e qual evidência fecha cada gate. A numeração P0 a P9 é estável: não criar subfases arbitrárias; mudança de escopo é registrada com impacto e justificativa. A versão visual está na página "Fluxo do sistema e plano de entrega".

Onde estamos: **P0 concluída em grande parte, P1 em andamento** (Rodada 1 apresentada; nome comercial "Clube do Rolê" aprovado; demais decisões da rodada pendentes).

## 1. Visão geral

| Fase | Nome | Entregáveis principais | Depende de | Gate de saída (evidência) | Testes ligados |
|---|---|---|---|---|---|
| P0 | Benchmark e inventário | benchmark público, inventário de decisões estruturais, repositório e kit de fundação em revisão | diretrizes do projeto | documento conceitual e decisões estruturais registradas | — |
| P1 | Entrevistas e regras | Rodadas 1 a 10, registro DEC, regras RN-### | P0; respostas do proprietário | decisões bloqueadoras do núcleo respondidas; nenhuma contradição entre documentos | — (cada DEC já aponta o teste que a prova) |
| P2 | Especificação e arquitetura | jornadas e permissões, arquitetura e dados, threat model, protótipos, plano de testes, estimativa de custos com premissas | P1 | **aprovação explícita do proprietário** do MVP, fora de escopo, arquitetura e critérios | matriz RN → DEC → teste completa |
| P3 | Fundação, contas e planos | contas Cloudflare/GitHub do clube configuradas, CI no SHA, ambientes, cadastro, login, termos versionados, papéis, planos versionados | P2; domínio e contas autorizados | CI verde no SHA; deploy em homologação; testes de identidade e autorização | T01, T17 (base), T18, T21 (base) |
| P4 | Pagamentos e direitos (Asaas sandbox) | compra, checkout, webhook, caixa de entrada, consulta oficial, mapa de estados, reconciliador, direitos com vigência | P3; credenciais sandbox; Rodadas 2 e 4 | jornada compra sandbox → confirmação verificada → acesso ativo, com eventos duplicados, fora de ordem e perdidos | T02, T03, T04, T05, T06, T07 |
| P5 | Parceiros e ofertas | empresas, unidades, equipe, ofertas versionadas, motor de regras, publicação | P3; Rodadas 5 e 6 | ofertas publicadas com regras executáveis iguais às regras públicas; cálculos com exemplos numéricos | T08, T09, T15, T20 |
| P6 | Resgate, unicidade, recibos e histórico | desafio/QR, validação do operador, batch atômico, idempotência, recibos, histórico, reversão compensatória | P4 e P5; Rodada 7 | **concorrência real em D1 de homologação**: só um resgate persiste; retry devolve o mesmo recibo | T10, T11, T12, T13, T14, T16, T19 |
| P7 | Painéis, relatórios e suporte | painel do parceiro, painel central da Tooru Soluções, conciliação, ocorrências, métricas, exportações | P4, P5, P6; Rodadas 8 e 9 | relatórios batem com a fonte transacional; permissões por escopo testadas | T17, T21, T25 |
| P8 | Testes integrados, piloto e homologação | E2E completo, dispositivos reais, acessibilidade, backup e restauração ensaiados, piloto controlado | P3 a P7; Rodada 10 | critério obrigatório E2E com evidência (comandos, SHA, ambiente, limitações) | T22, T23, T24 e regressão de T01 a T25 |
| P9 | Publicação controlada | produção, Asaas real, monitoramento, plano de suporte | P8 | CI no SHA exato, backups testados, rollback ensaiado, smoke tests, **autorização explícita do proprietário** | smoke de produção |

## 2. Dependências

```
P0 ─> P1 ─> P2 ══(aprovação do proprietário)══> P3 ─┬─> P4 ─┐
                                                   └─> P5 ─┴─> P6 ─> P7 ─> P8 ══(autorização)══> P9
```

- P4 e P5 podem andar em paralelo depois de P3.
- P6 só começa com direitos (P4) e ofertas (P5) prontos, porque o resgate revalida os dois.
- P7 reúne dados de P4 a P6; partes dele (ex.: tela de validação do parceiro) nascem dentro de P6.
- Nada de código de produto antes do gate de P2. O kit do PR #1 é preparação técnica e continua em revisão.

## 3. Decisões que destravam cada fase

| Fase | Rodadas necessárias | Bloqueio real se faltar |
|---|---|---|
| P2 | Rodadas 1 a 9 no que toca o núcleo | escopo do acesso, vigência, tipo de oferta, chave de limite, jornada de resgate |
| P3 | DEC-001 (titularidade), nome de domínio, autorização para criar contas | não há onde publicar homologação |
| P4 | Rodadas 2 e 4 | sem regra de vigência e de estorno o direito não pode ser ativado |
| P5 | Rodadas 5 e 6 | sem tipos de oferta e limites o motor de regras não fecha |
| P6 | Rodada 7 | sem jornada de resgate e política de reversão |
| P7 | Rodadas 8 e 9 | sem papéis, indicadores e retenção |
| P8 | Rodada 10 | sem parceiros e métricas do piloto |
| P9 | autorização explícita | nunca publicar sem ela |

## 4. Como cada tarefa anda (workflow)

1. **Decisão:** a regra nasce de um DEC aprovado e vira RN-### com exemplos.
2. **Especificação:** a RN entra no documento da área (03 a 08) e na matriz de testes (11).
3. **Branch e PR:** commits pequenos e rastreáveis, PR com a RN e o teste que a prova.
4. **CI no SHA exato:** lint, tipos, unitários, SQL de invariantes; nada é mesclado com CI vermelho.
5. **Homologação:** deploy no ambiente isolado com Asaas sandbox.
6. **Evidência:** comandos, resultados, SHA e limitações registrados em 11; nunca declarar teste sem evidência.
7. **Checkpoint:** `docs/00-ESTADO-ATUAL.md` atualizado para que qualquer pessoa ou IA retome dali.

## 5. Critério obrigatório antes da produção

Provar em ambiente isolado: cadastro → compra sandbox → confirmação verificada → acesso ativo → oferta elegível → resgate autorizado → cupom indisponível → reutilização bloqueada → recibos e histórico consistentes. Incluir a segunda tentativa simultânea (só um resgate no banco), a recuperação de evento de pagamento perdido e o estorno/disputa conforme a política aprovada. Tela renderizada não aprova fluxo.

## 6. Fora do MVP até decisão em contrário (HIPÓTESE)

Split e repasses ao parceiro, carteira ou saldo, reservas e agenda, app nativo, integração com Orquestra ou PDV, programa de pontos. Cada item só entra com DEC aprovada e impacto registrado.
