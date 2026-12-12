# Manual Asaas — fundação
Fontes oficiais consultadas 09/12/2026: https://docs.asaas.com/docs/receba-eventos-do-asaas-no-seu-endpoint-de-webhook ; https://docs.asaas.com/docs/payment-events ; https://docs.asaas.com/docs/visao-geral .
## Fluxo
1. Sandbox separado. Criar credencial de API e token de webhook distintos, guardar como secrets; nunca no frontend.
2. A aplicação recebe POST /api/webhooks/asaas. Autentica header asaas-access-token, limita corpo, valida identificadores, persiste apenas metadados no D1 com event_id único, responde 200 após persistência. Esta base não processa pagamentos nem ativa direitos.
3. Na fase P4, implementar worker de conciliação com claims/leases, retry, monitoramento e dead-letter/review. Consultar cobrança por ID via API; confirmar vínculo com pedido local, cliente, valor, moeda, ambiente e política aprovada. Não criar acesso só a partir do payload.
4. Idempotência por evento e por efeito financeiro/contratual; os eventos de confirmação e recebimento da mesma cobrança não podem gerar duas vigências.
5. Asaas PAYMENT_CONFIRMED significa pagamento confirmado antes de saldo disponível, PAYMENT_RECEIVED indica recebimento. PAYMENT_AUTHORIZED não equivale a confirmação. Recebimento manual, chargebacks, estornos e reversões precisam de tratamento específico. Não assumir que um evento tardio reativa automaticamente o acesso.
6. Reconciliação periódica compara estado do provedor, cobrança local e direito de acesso. Não armazenar cartão, token de cartão ou payload bruto em logs.
7. Definir nas entrevistas: compra única ou recorrência, início/fim da vigência, renovação, pagamentos permitidos, atrasos, estornos parciais e totais, cancelamentos, pagamentos manuais e disputas.
## Testes necessários
Token ausente/inválido; evento repetido; evento conflitante; fora de ordem; cobrança desconhecida; valor divergente; timeout; webhook antes do retorno do checkout; pagamento duplicado; chargeback; estorno; cancelamento; conciliação após falha; isolamento sandbox/prod.
## Limite atual
Adapter GET apenas Sandbox. Endpoint local-only. Não cria clientes, cobranças, assinaturas ou checkout. Nenhum webhook real cadastrado; não utilizar credenciais reais. Habilitação de homologação exige revisão de ambiente, URL segura e política aprovada.
