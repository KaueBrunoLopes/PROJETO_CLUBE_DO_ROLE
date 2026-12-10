# 10 — Plano de entrega e gates

Estado: **PROPOSTA PARA APROVAÇÃO** · Atualizado em 10/12/2026 · Fases são roteiro, não autorização de execução.

Este plano mostra o que será desenvolvido para lançar o Clube do Rolê digital, em que ordem, com que datas, do que cada fase depende e qual evidência fecha cada gate. A numeração P0 a P9 é estável e não ganha subfases. A versão visual está na página "Fluxo do sistema e plano de entrega".

## 0. Prazo e estratégia

- **Prazo:** a edição de lançamento vale de **05/01/2027 a 30/11/2027** (DEC-031). O digital precisa estar em produção em 05/01. São 26 dias corridos a partir de 10/12, com Natal e Ano-Novo no meio.
- **Estratégia recomendada: lançar o núcleo no dia 05 e completar em janeiro.** No dia 05 entra tudo o que permite vender, dar acesso e resgatar com segurança. O que é gestão, conveniência ou relatório entra na segunda onda, até 31/01, sem mudar nenhuma decisão de negócio.
- **Não é cortado em nenhuma hipótese:** confirmação de pagamento pela API oficial do Asaas, eventos duplicados, fora de ordem e perdidos, cupom de uso único sob concorrência real, backup e restauração ensaiados, autorização explícita para produção.
- **Condição de trabalho:** o calendário só fecha trabalhando durante o recesso, exceto 25/12 e 01/01.
- **Estado:** P0 concluída; P1 com as Rodadas 1 a 4, a última rodada (DEC-029 a 034) e as decisões técnicas DEC-T01 a T12 registradas.

## 1. Cronograma até 05/01

| Fase | Período | Entregáveis do dia 05 | Depende de | Gate de saída (evidência) | Testes |
|---|---|---|---|---|---|
| P0 | concluída | benchmark, decisões estruturais, kit de fundação em revisão | — | feito | — |
| P1 | concluída em 10/12 | decisões DEC-001 a 034 e DEC-T01 a T12 | — | nenhuma regra do núcleo em aberto | — |
| P2 | até 11/12 | este plano, docs 07 e 10, matriz de testes | P1 | **aprovação do proprietário** para começar a implementação | matriz regra → DEC → teste |
| P3 | 12/12 a 17/12 | conta Cloudflare do clube, domínio, CI no SHA, homologação; login Google e código por e-mail; termos com 18+; papéis (admin com MFA, operador de unidade, assinante); cadastro de cidade e edição com preço no painel | P2; domínio e conta Cloudflare | CI verde; deploy em homologação; identidade e autorização testadas | T01, T17 (base), T18 |
| P4 | 16/12 a 23/12 | compra avulsa só com edição à venda, checkout Asaas (Pix, cartão, parcelado), webhook, caixa de entrada, consulta oficial, reconciliador, direito por edição; estorno e contestação tratados pelos eventos do Asaas | P3; Asaas sandbox | compra sandbox → confirmação verificada → acesso ativo, com eventos duplicados, fora de ordem e perdidos | T02 a T07 |
| P5 | 16/12 a 23/12 (paralelo) | parceiros, unidades, operadores, ofertas com 2 por 1, percentual, valor fixo e combo; regras de dia, horário, mínimo de pessoas e limite; **importação por planilha e cadastro manual no painel** (DEC-032) | P3; planilha dos parceiros | catálogo importado e revisado; cálculos com exemplos | T08, T09, T15 |
| P6 | 21/12 a 29/12 | QR dinâmico e código curto, validação pelo atendente logado no próprio celular (DEC-029), batch atômico, idempotência, recibos, histórico, reversão pelo admin | P4 e P5 | **concorrência real no D1 de homologação**: só um resgate persiste; retry devolve o mesmo recibo | T10 a T14, T16, T19 |
| P7 | junto de P3 a P6 | painel do parceiro: validar e histórico da unidade; painel central: edição e preço, parceiros e ofertas, assinantes e direitos, cortesia manual, reversão | P3 a P6 | permissões por escopo testadas | T17 |
| P8 | 28/12 a 03/01 | E2E completo, celulares reais (Android e iPhone), backup e restauração ensaiados, catálogo final carregado, treinamento dos parceiros (02 e 03/01), termos revisados pelo advogado | P3 a P7; Asaas de produção aprovado | jornada obrigatória com evidência (seção 5) | T22, T23, T24 e regressão |
| P9 | 04/01 e 05/01 | produção em 04/01 com smoke test e compra real de verificação; venda e resgates abertos em 05/01 | P8 | CI no SHA, rollback ensaiado, smoke tests e **autorização explícita do proprietário** | smoke de produção |

## 2. Caminho crítico e o que roda em paralelo

```
Caminho crítico:  P2 (11/12) ─> P3 (12–17/12) ─> P4 (16–23/12) ─> P6 (21–29/12) ─> P8 (28/12–03/01) ─> P9 (04–05/01)
Em paralelo:                         └─> P5 ofertas e planilha (16–23/12) ─┘    P7 montado junto de cada fase
Fora do código:   domínio + Cloudflare (até 12/12) · Asaas sandbox (até 14/12) · planilha (até 18/12)
                  Asaas produção aprovada (até 28/12) · rascunho dos termos ao advogado (até 20/12)
```

- **O risco maior é a conta de produção do Asaas.** Ela passa por análise de documentos do MEI e pode levar dias; o cadastro precisa começar em 10/12 ou 11/12. Sem ela aprovada até 28/12 não há compra real de verificação antes do lançamento.
- P4 e P5 andam juntos porque só dependem da fundação. P6 começa antes de P4 e P5 fecharem, com a parte que não depende delas (desafio, QR, batch atômico).
- Folga quase nula: um atraso de dois dias em P3 ou P4 empurra o lançamento ou força a opção B da seção 6.

## 3. O que precisa acontecer nos próximos dias

| Item | Quem | Até |
|---|---|---|
| Aprovar este plano (gate da P2) | proprietário | 11/12 |
| Comprar o domínio (DEC-034) e criar a conta Cloudflare do clube com MFA | proprietário | 12/12 |
| Criar a conta Asaas sandbox e iniciar o cadastro da conta de produção do MEI | proprietário | 11/12 (início) |
| Enviar a planilha dos parceiros e ofertas no modelo fornecido | proprietário | 18/12 |
| Revisar os termos de uso e a política de privacidade (rascunho entregue pela equipe até 20/12) | advogado do proprietário | 31/12 |

## 4. Segunda onda: de 05/01 a 31/01

Nada disso muda decisão aprovada; muda só a data em que aparece.

| Entra depois do lançamento | No dia 05, como fica |
|---|---|
| Compra de presente com código (DEC-019) | só compra para si |
| Cupons de desconto na assinatura (DEC-028) | sem cupom; cortesia manual pelo admin, com motivo e registro |
| Botão de reembolso no painel (DEC-023) | o admin estorna no painel do Asaas; o evento do Asaas revoga o acesso sozinho |
| Parcelas máximas configuráveis no painel (DEC-021) | limite de parcelas fixado na configuração do checkout |
| Métricas de sucesso no painel (DEC-008b) | dados registrados desde o dia 05; a tela vem depois |
| Tela de conciliação e ocorrências | reconciliador roda e registra; consulta pelo admin técnico |
| Aviso de vencimento por e-mail | a edição vence em 30/11; o aviso chega bem antes disso |

Fora do produto por decisão: repasse, split ou taxa do parceiro; integração com Orquestra ou PDV; renovação automática; boleto; brinde; vendedores e pontos de venda; app nas lojas; carteira, pontos, reservas e modo offline.

## 5. Critério obrigatório antes da produção (não é cortado)

Provar em homologação: cadastro → compra sandbox → confirmação verificada → acesso ativo → oferta elegível → resgate autorizado → cupom indisponível → reutilização bloqueada → recibos e histórico consistentes. Incluir a segunda tentativa simultânea (só um resgate no banco), a recuperação de um pagamento cujo webhook se perdeu, um estorno e uma contestação de cartão simulados. Tela renderizada não aprova fluxo.

## 6. Opções se o dia 05 ficar em risco

| Opção | Como fica | Quando usar |
|---|---|---|
| A (recomendada) | núcleo completo em 05/01, segunda onda até 31/01 | plano padrão |
| B | venda e acesso abertos em 05/01; resgates liberados alguns dias depois, quando o teste de concorrência fechar | se P6 atrasar; o cliente compra no dia 05 e é avisado da data dos resgates |
| C | lançamento do digital adiado para o fim de janeiro | se a conta de produção do Asaas não for aprovada a tempo |

## 7. Como cada tarefa anda

1. **Decisão:** um DEC aprovado vira regra RN-### com exemplo.
2. **Branch e PR:** commits pequenos; o PR cita a regra e o teste que a prova.
3. **CI no SHA exato:** lint, tipos, unitários e invariantes SQL. Vermelho não mescla.
4. **Homologação:** ambiente isolado com Asaas sandbox e dados fictícios.
5. **Evidência e checkpoint:** comando, resultado e SHA registrados; `docs/00-ESTADO-ATUAL.md` atualizado para qualquer pessoa ou IA retomar.
