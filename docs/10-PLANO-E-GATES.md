# 10 — Plano de entrega e gates

Estado: **APROVADO pelo proprietário em 10/12/2026 (gate da P2)** · Autoriza a implementação em homologação; produção continua exigindo autorização explícita.

Este plano mostra o que será desenvolvido para lançar o Clube do Rolê digital, em que ordem, com que datas, do que cada fase depende e qual evidência fecha cada gate. A numeração P0 a P9 é estável e não ganha subfases. As datas seguem a especificação do MVP submetida ao gate de aprovação; se uma mudar, as duas mudam juntas. A versão visual está na página "Fluxo do sistema e plano de entrega".

## 0. Prazo e premissas

- **Prazo:** a edição de lançamento vale de **05/01/2027 a 30/11/2027** (DEC-031). O digital entra em produção entre 02/01 e 04/01 e abre em 05/01. São 26 dias corridos a partir de 10/12.
- **Escopo:** o MVP completo da especificação, incluindo presente, cupons de assinatura e métricas.
- **Não é cortado em nenhuma hipótese:** confirmação de pagamento pela API oficial do Asaas; eventos duplicados, fora de ordem e perdidos; cupom de uso único sob concorrência real; backup e restauração ensaiados; autorização explícita para produção.
- **Calendário:** construção até 24/12, pausa em 25/12, homologação de 26 a 31/12, pausa em 01/01, produção de 02 a 04/01.
- **Estado:** P0, P1 e P2 concluídas (DEC-001 a 034, DEC-T01 a T12; especificação aprovada em 10/12/2026). P3–P7 implementadas na homologação integrada; seus gates finais ainda dependem de evidências da P8. P8 antecipada em andamento (docs/00 e docs/11); P9 não iniciada. Datas e requisitos do plano original preservados.

## 1. Cronograma até 05/01

| Fase | Período | Entregáveis | Depende de | Gate de saída (evidência) | Testes |
|---|---|---|---|---|---|
| P0 | concluída | benchmark, decisões estruturais, kit de fundação em revisão | — | feito | — |
| P1 | concluída em 10/12 | decisões DEC-001 a 034 e DEC-T01 a T12 | — | nenhuma regra do núcleo em aberto | — |
| P2 | 10/12 a 11/12 | especificação do MVP, docs 07 e 10, matriz de testes | P1 | **aprovação do proprietário** para começar a implementação | matriz regra → DEC → teste |
| P3 | 11/12 a 15/12 | repositório e CI no SHA, homologação na conta Cloudflare do clube, login Google e código por e-mail, termos com 18+, papéis (admin com MFA, operador de unidade, assinante), cidade e edição com preço e parcelas no painel | P2; domínio e Cloudflare até 15/12 (o código começa local antes disso) | CI verde; deploy em homologação; identidade e autorização testadas | T01, T17 (base), T18 |
| P4 | 14/12 a 20/12 | compra avulsa só com edição à venda, checkout Asaas (Pix, cartão, parcelado), webhook, caixa de entrada, consulta oficial, reconciliador, direito por edição, cancelamento e estorno, contestação, cupom de assinatura, cortesia, presente | P3; Asaas sandbox até 15/12 | compra sandbox → confirmação verificada → acesso ativo, com eventos duplicados, fora de ordem e perdidos | T02 a T07 |
| P5 | 14/12 a 20/12 (paralelo) | parceiros, unidades, operadores, ofertas com 2 por 1, percentual, valor fixo e combo, regras configuráveis, importação por planilha e cadastro manual, substituição de oferta | P3; planilha até 20/12 | catálogo importado e revisado; cálculos com exemplos | T08, T09, T15, T20 |
| P6 | 18/12 a 24/12 | QR e código curto, validação pelo atendente logado no próprio celular, batch atômico, idempotência, recibos, histórico, reversão pelo admin | P4 e P5 | **concorrência real no D1 de homologação**: só um resgate persiste; retry devolve o mesmo recibo | T10 a T14, T16, T19 |
| P7 | junto de P3 a P6 | painel do parceiro (validar e histórico); painel central (edições, parceiros, ofertas, assinantes, vendas e conciliação, cupons e cortesias, cancelamentos, reversões, métricas) | P3 a P6 | relatórios batem com o banco; permissões por escopo | T17, T21, T25 |
| P8 | 26/12 a 31/12 | E2E completo, Android e iPhone reais, backup e restauração ensaiados, catálogo final, treino dos parceiros, termos revisados | P3 a P7 | jornada obrigatória com evidência (seção 4) | T22, T23, T24 e regressão |
| P9 | 02/01 a 04/01 | produção, Asaas real, compra real de verificação, smoke tests, monitoramento; abertura em 05/01 | P8; Asaas de produção aprovado | CI no SHA, rollback ensaiado e **autorização explícita do proprietário** | smoke de produção |

## 2. Caminho crítico e paralelos

```
Caminho crítico:  P2 (11/12) ─> P3 (11–15/12) ─> P4 (14–20/12) ─> P6 (18–24/12) ─> P8 (26–31/12) ─> P9 (02–04/01) ─> 05/01
Em paralelo:                       └─> P5 ofertas e planilha (14–20/12) ─┘       P7 montado junto de cada fase
Fora do código:   domínio, Cloudflare e Asaas (até 15/12) · termos ao advogado (18/12) · planilha (20/12)
```

- **O maior risco é a conta de produção do Asaas:** a análise cadastral do MEI pode levar dias e precisa terminar antes de 02/01.
- P6 começa antes de P4 e P5 fecharem, pela parte que não depende delas (desafio, QR, batch atômico).
- A folga é pequena: atraso na fundação ou nos pagamentos aciona a seção 5.

## 3. Passos que só o proprietário pode fazer

| Item | Até |
|---|---|
| Aprovar a especificação do MVP (gate da P2) | 11/12 |
| Comprar o domínio, criar a conta Cloudflare com MFA e assinar o Workers Paid | 15/12 |
| Abrir a conta Asaas no MEI, ativar o sandbox e configurar a nota fiscal com o contador | 15/12 |
| Enviar o rascunho dos termos ao advogado (entregue pela equipe em 18/12) | 18/12 |
| Enviar a planilha dos parceiros e ofertas | 20/12 |

## 4. Critério obrigatório antes da produção (não é cortado)

Provar em homologação: cadastro → compra sandbox → confirmação verificada → acesso ativo → oferta elegível → resgate autorizado → cupom indisponível → reutilização bloqueada → recibos e histórico consistentes. Incluir a segunda tentativa simultânea (só um resgate no banco), a recuperação de um pagamento cujo webhook se perdeu, um estorno e uma contestação de cartão. Tela renderizada não aprova fluxo.

## 5. Plano de contingência se o prazo apertar

Estes itens do MVP podem passar para logo depois de 05/01 sem mudar nenhuma decisão aprovada. Só são adiados se o caminho crítico atrasar, e com aviso ao proprietário:

| Pode ir para depois de 05/01 | Como fica no dia 05 |
|---|---|
| Compra de presente com código | só compra para si |
| Cupons de desconto na assinatura | cortesia manual pelo admin, com motivo e registro |
| Botão de estorno no painel | admin estorna no Asaas; o evento revoga o acesso sozinho |
| Tela de métricas | dados registrados desde o dia 05; a tela vem depois |
| Tela de conciliação | o reconciliador roda e registra |
| Aviso de vencimento | a edição vence em 30/11 |

Se mesmo assim o resgate (P6) não fechar os testes de concorrência a tempo, a alternativa é abrir venda e acesso em 05/01 e liberar os resgates poucos dias depois. Se a conta de produção do Asaas não for aprovada, não há venda real: a decisão volta ao proprietário.

## 6. Como cada tarefa anda

1. **Decisão:** um DEC aprovado vira regra RN com exemplo.
2. **Branch e PR:** commits pequenos; o PR cita a regra e o teste que a prova.
3. **CI no SHA exato:** lint, tipos, unitários e invariantes SQL. Vermelho não mescla.
4. **Homologação:** ambiente isolado com Asaas sandbox e dados fictícios.
5. **Evidência e checkpoint:** comando, resultado e SHA registrados; `docs/00-ESTADO-ATUAL.md` atualizado para qualquer pessoa ou IA retomar.
