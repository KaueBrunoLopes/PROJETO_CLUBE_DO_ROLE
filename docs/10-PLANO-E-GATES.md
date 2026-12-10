# 10 — Plano de entrega e gates

Estado: **PROPOSTA PARA APROVAÇÃO** · Atualizado em 10/12/2026 · Fases são roteiro, não autorização de execução.

Este plano mostra o que será desenvolvido para lançar o Clube do Rolê digital, em que ordem, com que datas, do que cada fase depende e qual evidência fecha cada gate. A numeração P0 a P9 é estável e não ganha subfases. A versão visual está na página "Fluxo do sistema e plano de entrega".

## 0. Onde estamos e qual é o prazo

- **Prazo:** lançamento em **janeiro de 2027** (proprietário, 10/12/2026). Este plano usa **31/01/2027** como data-limite até a data exata da edição de lançamento ser informada. Se ela for antes, o plano encolhe cortando a margem da P8 e a lista da seção 4, nunca os testes de integridade.
- **Estado:** P0 concluída. P1 com as Rodadas 1 a 4 respondidas e as decisões técnicas DEC-T01 a DEC-T12 registradas. O clube já existe impresso; o digital estreia junto com uma nova edição e o impresso deixa de ser vendido, sem sobreposição.
- **Postura:** sem retrabalho e sem validação desnecessária. O que é decisão técnica de baixo risco é decidido pela equipe, registrado e segue. Só sobe para o proprietário o que muda regra de negócio, custo ou o que não pode ser desfeito.

## 1. Cronograma

| Fase | Período | Entregáveis do lançamento | Depende de | Gate de saída (evidência) | Testes |
|---|---|---|---|---|---|
| P0 | concluída | benchmark, decisões estruturais, kit de fundação em revisão | — | feito | — |
| P1 | até 12/12 | última rodada curta (validação no balcão, site ou lojas, data de lançamento, planilha de parceiros, termos, domínio); registro DEC e RN | respostas do proprietário | nenhuma regra do núcleo em aberto | — |
| P2 | até 14/12 | este plano, docs 07 e 10, matriz de testes, decisões técnicas registradas | P1 | **aprovação do proprietário** para começar a implementação | matriz regra → DEC → teste |
| P3 | 15/12 a 23/12 | conta Cloudflare do clube, domínio, CI no SHA, homologação; login Google e código por e-mail; termos com 18+; papéis (admin com MFA, operador de unidade, assinante); cadastro de cidade e edição com preço no painel | P2; domínio e conta Cloudflare criados pelo proprietário | CI verde; deploy em homologação; testes de identidade e autorização | T01, T17 (base), T18 |
| P4 | 22/12 a 06/01 | compra avulsa só com edição à venda, checkout Asaas (Pix, cartão, parcelado), webhook, caixa de entrada, consulta oficial, reconciliador, direito por edição, cancelamento e reembolso pelo admin, suspensão por contestação, aviso de vencimento, cupom de assinatura, código de presente | P3; conta Asaas sandbox | compra sandbox → confirmação verificada → acesso ativo, com eventos duplicados, fora de ordem e perdidos | T02 a T07 |
| P5 | 22/12 a 08/01 (paralelo à P4) | parceiros, unidades, operadores, ofertas versionadas com 2 por 1, percentual, valor fixo e combo; regras de dia, horário, mínimo de pessoas e limite; importação do catálogo do impresso; substituição de oferta | P3; **planilha atual de parceiros e ofertas** | catálogo importado e revisado; cálculos com exemplos numéricos | T08, T09, T15, T20 |
| P6 | 05/01 a 14/01 | QR dinâmico ou código curto, validação no painel do parceiro, batch atômico, idempotência, recibos, histórico, reversão pelo admin | P4 e P5 | **concorrência real no D1 de homologação**: só um resgate persiste; retry devolve o mesmo recibo | T10 a T14, T16, T19 |
| P7 | 08/01 a 20/01 | painel do parceiro (validar e histórico da unidade); painel central Tooru: edições, preços, parceiros, ofertas, assinantes, vendas e conciliação, cupons e cortesias, reversões, três métricas de sucesso | P4 a P6 (o cadastro de edição já nasce na P3) | relatórios batem com o banco; permissões por escopo testadas | T17, T21, T25 |
| P8 | 18/01 a 27/01 | E2E completo, celulares reais, backup e restauração ensaiados, treinamento dos parceiros, edição de lançamento e catálogo final cadastrados, nota fiscal do Asaas configurada | P3 a P7; **conta Asaas de produção aprovada** | jornada obrigatória com evidência (seção 5) | T22, T23, T24 e regressão |
| P9 | 28/01 a 31/01 | produção, Asaas real, monitoramento, plano de suporte | P8 | CI no SHA, rollback ensaiado, smoke tests e **autorização explícita do proprietário** | smoke de produção |

O recesso de fim de ano cai dentro da P4 e da P5. O plano conta com trabalho reduzido entre 24/12 e 01/01 e por isso sobrepõe as fases.

## 2. Caminho crítico e o que roda em paralelo

```
Caminho crítico:  P2 aprovado ─> P3 fundação ─> P4 pagamentos ─> P6 resgate ─> P8 homologação ─> P9
Em paralelo:                      └─> P5 ofertas e carga do catálogo ─┘   P7 painéis (08/01 a 20/01)
Fora do código:   domínio + conta Cloudflare (até 15/12) · Asaas sandbox (até 20/12)
                  Asaas produção aprovada (até 20/01) · planilha de parceiros (até 22/12)
```

- **O que mais pode atrasar é externo.** A aprovação da conta de produção do Asaas depende da análise dos documentos do titular e pode levar dias. Ela precisa começar já, em paralelo com tudo.
- P5 não espera a P4: ofertas e importação usam só a fundação.
- P7 é montado aos pedaços: cadastro de edição e preço na P3, tela de validação do parceiro na P6, conciliação e métricas no fim.
- P6 é o único ponto que não pode ser comprimido: os testes de concorrência são a garantia de que um cupom nunca é usado duas vezes.

## 3. O que precisa estar decidido para começar a implementar (até 14/12)

| Item | Quem resolve | Por que trava |
|---|---|---|
| Aprovar este plano e os docs 07 e 10 | proprietário | gate da P2: sem ele não há código de produto |
| Data de início da edição de lançamento | proprietário | define o prazo real e quanto da margem da P8 existe |
| Nome do domínio e autorização para registrá-lo | proprietário | homologação, login com Google e e-mail dependem do domínio |
| Conta Cloudflare do clube criada, com MFA, e acesso para o deploy | proprietário (passo manual) | não há onde publicar a homologação |
| Conta Asaas sandbox e início do cadastro da conta de produção (MEI) | proprietário (passo manual) | P4 e P9 |
| Planilha dos parceiros e ofertas atuais | proprietário | carga do catálogo na P5 |
| Forma de validação no balcão e site instalável ou lojas | proprietário, com recomendação pronta | jornada do resgate (P6) e forma de distribuição |

Decisões técnicas que a equipe toma e registra sem nova pergunta: provedor de e-mail transacional, monólito modular no Worker, painéis separados por papel, política de backup, padrões de segurança.

## 4. O que fica para depois do lançamento

Cortado para caber em janeiro, sem mudar nenhuma decisão de negócio:

| Fica para a segunda onda | No lançamento, como fica |
|---|---|
| Parceiro cadastrando a própria equipe e propondo ofertas | o admin cadastra operadores e ofertas (DEC-T01) |
| Papéis de gestor do parceiro, financeiro e suporte | admin, operador de unidade e assinante (DEC-T08) |
| Relatórios exportáveis e gráficos detalhados | três métricas de sucesso e listas na tela |
| Interface para várias cidades | o modelo de dados já separa por cidade; só Três Lagoas é cadastrada |
| Mapa, favoritos e avaliações | categorias, busca e filtro (DEC-T09) |
| Modo offline e notificações além do e-mail | resgate sempre online; e-mail para código, recibo e vencimento |

Se o caminho crítico atrasar, o primeiro item a ir para logo depois do lançamento é a compra de presente, sem alterar a regra aprovada (DEC-019).

Fora do produto por decisão: repasse, split ou taxa do parceiro; integração com Orquestra ou PDV; renovação automática; boleto; brinde como tipo de oferta; venda por vendedores ou pontos de venda; carteira, pontos e reservas.

## 5. Critério obrigatório antes da produção (não é cortado)

Provar em homologação: cadastro → compra sandbox → confirmação verificada → acesso ativo → oferta elegível → resgate autorizado → cupom indisponível → reutilização bloqueada → recibos e histórico consistentes. Incluir a segunda tentativa simultânea (só um resgate no banco), a recuperação de um pagamento cujo webhook se perdeu, o reembolso dentro de 7 dias e a contestação de cartão. Tela renderizada não aprova fluxo.

## 6. Como cada tarefa anda

1. **Decisão:** um DEC aprovado vira regra RN-### com exemplo.
2. **Branch e PR:** commits pequenos; o PR cita a regra e o teste que a prova.
3. **CI no SHA exato:** lint, tipos, unitários e invariantes SQL. Vermelho não mescla.
4. **Homologação:** ambiente isolado com Asaas sandbox e dados fictícios.
5. **Evidência e checkpoint:** comando, resultado e SHA registrados; `docs/00-ESTADO-ATUAL.md` atualizado para qualquer pessoa ou IA retomar.
