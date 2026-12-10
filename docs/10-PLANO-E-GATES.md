# 10 — Plano de entrega e gates

Estado: **PROPOSTA** · Atualizado em 10/12/2026 · Fases são proposta de roteiro, não autorização de execução.

Este plano mostra tudo o que será desenvolvido para entregar o Clube do Rolê, em que ordem, o que cada fase entrega, do que depende e qual evidência fecha cada gate. A numeração P0 a P9 é estável: não criar subfases arbitrárias; mudança de escopo é registrada com impacto e justificativa. A versão visual está na página "Fluxo do sistema e plano de entrega".

Onde estamos: **P0 concluída, P1 em andamento.** Rodadas 1 a 3 respondidas em 10/12/2026. O Clube do Rolê já existe em versão impressa, com parceiros e vendas; o projeto é a **versão digital** dessa operação, não um piloto. **O digital lança junto com uma nova edição e o impresso deixa de ser vendido**, sem sobreposição: a data de início dessa edição é **o prazo duro do MVP**. Datas, edições e preços são configuráveis no painel central, nunca fixos no código.

## 1. Visão geral

| Fase | Nome | Entregáveis principais | Depende de | Gate de saída (evidência) | Testes ligados |
|---|---|---|---|---|---|
| P0 | Benchmark e inventário | benchmark público, inventário de decisões estruturais, repositório e kit de fundação em revisão | diretrizes do projeto | documento conceitual e decisões estruturais registradas | — |
| P1 | Entrevistas e regras | Rodadas 1 a 10, registro DEC, regras RN-### | P0; respostas do proprietário | decisões bloqueadoras do núcleo respondidas; nenhuma contradição entre documentos | — (cada DEC já aponta o teste que a prova) |
| P2 | Especificação e arquitetura | jornadas e permissões, arquitetura e dados, threat model, protótipos, plano de testes, estimativa de custos com premissas | P1 | **aprovação explícita do proprietário** do MVP, fora de escopo, arquitetura e critérios | matriz RN → DEC → teste completa |
| P3 | Fundação, contas e planos | contas Cloudflare/GitHub do clube configuradas, CI no SHA, ambientes, login com Google ou código por e-mail, termos versionados com declaração de 18 anos, papéis, cidades, **edições e preços configuráveis no painel** | P2; domínio e contas autorizados (titular: MEI já existente) | CI verde no SHA; deploy em homologação; testes de identidade e autorização | T01, T17 (base), T18, T21 (base) |
| P4 | Pagamentos e direitos (Asaas sandbox) | compra, checkout, webhook, caixa de entrada, consulta oficial, mapa de estados, reconciliador, direitos por cidade e edição, aviso de vencimento (compra avulsa, sem recorrência), compra de presente com código de ativação | P3; credenciais sandbox; Rodadas 2 e 4 | jornada compra sandbox → confirmação verificada → acesso ativo, com eventos duplicados, fora de ordem e perdidos | T02, T03, T04, T05, T06, T07 |
| P5 | Parceiros, ofertas e carga do catálogo atual | empresas, unidades, equipe, ofertas versionadas, motor de regras com 2 por 1, percentual, valor fixo e combo, publicação, substituição de oferta quando o parceiro sai; **importação revisada dos parceiros e ofertas do clube impresso** | P3; Rodadas 5 e 6; lista atual de parceiros e regras do impresso | catálogo atual importado com origem rastreável; regras executáveis iguais às públicas; cálculos com exemplos numéricos | T08, T09, T15, T20 |
| P6 | Resgate, unicidade, recibos e histórico | desafio/QR, validação do operador, batch atômico, idempotência, recibos, histórico, reversão compensatória | P4 e P5; Rodada 7 | **concorrência real em D1 de homologação**: só um resgate persiste; retry devolve o mesmo recibo | T10, T11, T12, T13, T14, T16, T19 |
| P7 | Painéis, relatórios e suporte | painel do parceiro, painel central da Tooru Soluções, conciliação, ocorrências, métricas de sucesso (vendas digitais × impresso, uso real dos cupons, adoção da validação pelos parceiros), exportações | P4, P5, P6; Rodadas 8 e 9 | relatórios batem com a fonte transacional; permissões por escopo testadas | T17, T21, T25 |
| P8 | Homologação, migração e lançamento | E2E completo, dispositivos reais, acessibilidade, backup e restauração ensaiados; treinamento dos parceiros; edição de lançamento cadastrada; lançamento no início da edição | P3 a P7; Rodada 10; data da edição de lançamento | critério obrigatório E2E com evidência (comandos, SHA, ambiente, limitações); parceiros atuais aptos a validar no painel | T22, T23, T24 e regressão de T01 a T25 |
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
| P3 | nome de domínio, autorização para criar contas, provedor de e-mail (titular já definido: MEI existente) | não há onde publicar homologação nem enviar código de login |
| P4 | Rodada 4 | sem meios de pagamento e regra de estorno o direito não pode ser ativado |
| P5 | Rodadas 5 e 6 | tipos e limite já aprovados; faltam parâmetros de cada tipo e a lista atual de parceiros para a carga |
| P6 | Rodada 7 | sem jornada de resgate e política de reversão |
| P7 | Rodadas 8 e 9 | sem papéis, indicadores e retenção |
| P8 | Rodada 10; data da edição de lançamento | sem essa data não há prazo nem plano de lançamento |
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

Carteira ou saldo, reservas e agenda, app nativo, integração com PDV, programa de pontos. Cada item só entra com DEC aprovada e impacto registrado.

Decidido (não é hipótese): sem repasse nem split ao parceiro e sem taxa do parceiro no sistema (DEC-007, DEC-007b); sem integração com o Orquestra (DEC-001c); sem renovação automática (DEC-011); brinde fora dos tipos de oferta do lançamento (DEC-006b).
