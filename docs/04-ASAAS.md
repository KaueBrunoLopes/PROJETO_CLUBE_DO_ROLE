# 04 — Asaas (pagamentos)

Estado: **implementado e testado no sandbox (homologação)** · Atualizado em 11/12/2026 · Produção: configuração em [docs/14](14-SUBIDA-EM-PRODUCAO.md), seção 3.

Fontes oficiais: [webhooks](https://docs.asaas.com/docs/receba-eventos-do-asaas-no-seu-endpoint-de-webhook), [eventos de cobrança](https://docs.asaas.com/docs/payment-events), [eventos de checkout](https://docs.asaas.com/docs/eventos-para-checkout), [redirecionamento após o pagamento](https://docs.asaas.com/docs/redirecionamento-apos-o-pagamento). Regras de negócio e arquitetura: docs/07, seção 2.3.

## Como funciona

1. **Compra:** o app cria um **checkout hospedado** (`POST /checkouts`) com Pix, cartão e cartão parcelado, sem boleto (DEC-021, DEC-022), só se a edição estiver à venda. O clube nunca vê dados de cartão nem pede CPF: quem coleta é o Asaas (DEC-017). Não enviar dados de cliente parciais: o Asaas exige CPF e endereço completos quando eles vão no pedido.
2. **Retorno:** o Asaas devolve o cliente para `APP_ORIGIN`. A página mostra "em confirmação" até o pagamento ser conferido. O domínio de retorno precisa ser o mesmo cadastrado nos dados comerciais da conta.
3. **Webhook:** `POST /api/webhooks/asaas`, autenticado pelo cabeçalho `asaas-access-token` (segredo `ASAAS_WEBHOOK_TOKEN`, 32 caracteres ou mais), corpo limitado, gravado na caixa de entrada com `event_id` único antes de responder 200.
4. **Processamento separado:** a rotina de 5 em 5 minutos lê a caixa de entrada e **consulta a cobrança na API oficial** (`GET /payments/:id`) antes de qualquer mudança. Confere valor em centavos, referência externa, sessão de checkout e ambiente. Nunca ativa acesso só pelo conteúdo do webhook.
5. **Conciliação:** a mesma rotina consulta as compras pendentes (`GET /payments?checkoutSession=`) e as confirmadas durante a vigência da edição ou nos 60 dias posteriores à confirmação, recupera pagamento sem webhook e acha estorno ou disputa sem evento. Divergência vira ocorrência para o admin, não correção silenciosa.
6. **Reembolso:** o admin reembolsa pelo painel (`POST /payments/:id/refund`); o acesso é revogado quando o Asaas confirma.
7. **Contestação:** abre → acesso suspenso; clube ganha → volta; clube perde → revogado (DEC-025). Presente com contestação fica retido.
8. **Extrato:** o relatório de repasse lê `GET /financialTransactions` só para leitura (docs/13).
9. **Nota fiscal:** emissão automática configurada no próprio Asaas (DEC-026); não há código de emissão.

`PAYMENT_CONFIRMED` e `PAYMENT_RECEIVED` da mesma cobrança não geram duas vigências; `PAYMENT_AUTHORIZED` não é confirmação; evento antigo não reativa compra estornada. O resgate nunca consulta o Asaas: usa o direito local já confirmado.

## Ambientes

| | Endereço da API | Chave | Webhook |
|---|---|---|---|
| Local | sandbox | opcional (`.dev.vars`) | não cadastrado |
| Homologação | `https://api-sandbox.asaas.com/v3` | `HOMOLOG_ASAAS_API_KEY` | `https://<homolog>/api/webhooks/asaas`, eventos `PAYMENT_*` e `CHECKOUT_*` |
| Produção | `https://api.asaas.com/v3` | `PROD_ASAAS_API_KEY` | `https://<domínio>/api/webhooks/asaas`, mesmos eventos |

O endereço é escolhido por `APP_ENV`: só `production` usa a API real. A variável `ASAAS_BASE_URL` existe só para testes e **não** deve ser definida em produção. Os workflows de publicação conferem a chave e o webhook somente com leitura.

## Lições do sandbox (10/12/2026)

- A conta precisa de **chave Pix cadastrada**; sem ela o checkout com Pix devolve 400. Vale para a produção.
- O pagamento não traz o campo da sessão de checkout; o vínculo é conferido pela listagem por sessão e pela referência externa.
- A compra real no sandbox funcionou de ponta a ponta (webhook → consulta → direito criado).

## Testes

Automáticos (`npm run check`): token ausente ou inválido, evento repetido, fora de ordem, cobrança desconhecida, valor divergente, pagamento duplicado, contestação, estorno, conciliação depois de falha. Em homologação com o sandbox: roteiro de docs/11, seção 2.
