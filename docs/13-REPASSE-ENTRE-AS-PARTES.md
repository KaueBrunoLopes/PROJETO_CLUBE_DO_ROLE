# 13 — Relatório de repasse entre as partes (DEC-063)

Status: **construído, aguardando conferência dos prints pelo proprietário** (11/12/2026). Nenhum valor comercial (percentual, custo, preço) está no código ou neste documento: tudo é lançado no painel.

## Objetivo
Mostrar, por período e por cidade/campanha (filtro global do painel, DEC-061), quanto entrou, quanto o Asaas cobrou, os custos fixos e quanto cabe a cada parte: a Tooru (operação do sistema) e o titular do De Rolê (MEI que recebe pelo Asaas). O dinheiro continua caindo na conta Asaas do titular; **não há split, carteira nem transferência automática** (documento conceitual, seção 3). O sistema só calcula, registra e documenta.

## Onde fica
- Painel Tooru → **Repasse entre as partes** (`#/admin/repasse`), com MFA: Relatório, Acordo e %, Custos fixos, Extrato Asaas, Fechamentos, Sócio e histórico.
- Área do sócio (`#/repasse`): login normal do clube, só leitura, mais "dar ciência" em cada fechamento.
- Código: `src/shared/repasse.ts` (cálculo puro), `src/worker/routes/repasse.ts` (rotas), `src/web/pages/Repasse.tsx` (telas e documento), `migrations/0011_repasse.sql`, testes em `tests/unit/repasse.test.ts`.

## Cálculo
1. **Vendas** = cobranças do Asaas confirmadas no período (data de confirmação, no fuso da cidade). Cada parcela de cartão é uma cobrança.
2. **Taxa do Asaas** = valor − líquido (`netValue`) informado pelo Asaas em cada cobrança. Quando o líquido ainda não foi lido, a taxa é **estimada** pela tabela do acordo e o relatório avisa. Botão "Atualizar com o Asaas" lê as cobranças (GET, em lotes de 15).
3. **Nota fiscal**: valor por venda da tabela do acordo (0 desliga).
4. **Estorno**: entra na data em que aconteceu (histórico de status), pelo valor cheio; a taxa da venda não volta (estimativa conservadora). **Contestação**: sai na data da abertura e volta se for vencida.
5. **Retenções** (opcionais, até 5, em %) saem do líquido antes da divisão.
6. **Custos fixos** por mês, proporcionais aos dias do período. Quem paga é escolha do acordo: antes da divisão (proporcional), só a Tooru ou só o titular.
7. **Divisão**: % da parte 1 sobre o valor a dividir; a parte 2 fica com o restante (arredondamento sem perder centavo). Se a % mudar no meio do período, cada venda usa a versão em vigor no dia e o relatório mostra a divisão por versão.

## Confiança entre as partes (o que foi construído)
| Mecanismo | Como funciona |
|---|---|
| Acordo versionado | Cada mudança de % é uma nova versão com data de início e motivo; o banco recusa editar ou apagar versões (trigger). Não aceita versão que comece dentro de período fechado. |
| Custos com trilha | Lançamento errado é anulado com motivo, nunca apagado. Mês fechado não aceita lançamento nem anulação. |
| Extrato do Asaas | Leitura pela API (GET /financialTransactions, só leitura) ou envio do arquivo exportado (CSV/XLSX, colunas escolhidas na tela). Guarda as linhas (imutáveis) e o SHA-256 do arquivo. Reenvio não duplica. |
| Conferência automática | Para cada venda, soma as linhas do extrato ligadas à cobrança (id ou nº da fatura) e compara com o líquido esperado. Mostra o que bate, o que diverge, o que ainda não caiu e o movimento por tipo. |
| Fechamento travado | Foto do relatório em JSON canônico + SHA-256, encadeada ao fechamento anterior. Banco recusa alterar ou apagar. Com aviso (taxa estimada, sem extrato, divergência), só fecha com justificativa, que vai no documento. Correção = substituir (o antigo fica, marcado) e fechar de novo. |
| Conferência independente | "Conferir código neste aparelho" recalcula o SHA-256 e a cadeia no navegador de quem está lendo, sem confiar no servidor. Painel mostra a cadeia inteira conferida. |
| Acesso só leitura do sócio | Vê prévia, fechamentos, acordo e histórico; dá ciência (data, hora, e-mail, observação). Cada abertura de fechamento fica registrada. |
| Histórico imutável | `audit_events` (já imutável) com cada mudança de %, custo, extrato, fechamento e acesso. Histórico de status das cobranças em `payment_status_log` (imutável). |
| Documento para assinatura | Impressão/PDF A4 com demonstrativo, acordo aplicado, formas de pagamento, custos, conferência, lançamentos, códigos de integridade e linhas de assinatura das duas partes. |
| Privacidade | Relatório sem dado pessoal de cliente: só o código da cobrança no Asaas. |

## Recomendações fora do sistema (para o proprietário decidir)
- Contrato simples entre as partes (com o contador/advogado) dizendo base de cálculo, %, quem paga custos, prazo do repasse e como contestar. O painel já registra tudo isso por versão.
- Assinar o PDF pelo **gov.br** (assinatura eletrônica avançada, gratuita) em vez de imprimir.
- Repasse da Tooru por Pix com o código do fechamento na descrição, fechando o ciclo de rastreio.
- Estas telas só fazem consultas (GET) ao Asaas. Se o titular quiser, pode dar à outra parte um acesso de consulta à própria conta Asaas, para conferir direto na fonte.
- Prazo combinado para ciência (ex.: X dias depois do fechamento) e o que acontece se houver contestação.

## Limites conhecidos
- O formato exato das linhas do extrato do Asaas (descrições, se a taxa vem em linha própria) só será confirmado com dados reais do sandbox/produção; a conferência soma todas as linhas da cobrança, então funciona nos dois formatos.
- Taxa de antecipação e de nota fiscal no extrato aparecem no movimento por tipo, mas não são ligadas a uma venda específica.
- Estorno com devolução da taxa (se o Asaas devolver) aparece como diferença na conferência.
