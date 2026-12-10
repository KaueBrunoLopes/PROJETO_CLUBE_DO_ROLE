# Estado atual
Data: 10/12/2026. Etapa: construção do MVP em homologação (gate de especificação aprovado pelo proprietário em 10/12/2026).

- Especificação do MVP aprovada; entrevistas de negócio encerradas. O registro completo das decisões comerciais fica fora do Git (repositório público, DEC-BASE-08).
- Lançamento previsto: abertura da edição em 05/01/2027. Construção 11–24/12, homologação 26–31/12, produção 02–04/01 **somente com autorização explícita**.
- Backend (Cloudflare Worker + D1) implementado na branch `claude/project-thread-ce5dcv`:
  - login por Google ou código por e-mail, aceite de termos 18+, MFA (TOTP) obrigatório para admin;
  - edições por cidade com datas, preço e parcelas configuráveis no painel; venda só com edição à venda;
  - compra via Checkout hospedado do Asaas (Pix/cartão/parcelado), webhook → caixa de entrada → consulta oficial, conciliação periódica, chargeback, estorno em 7 dias, presente por código;
  - resgate por QR ou código curto confirmado pelo atendente; uso único garantido no banco (gatilhos + UNIQUE + batch atômico), idempotência e estorno auditado;
  - painel admin: cidades, edições, parceiros, unidades, ofertas versionadas, importação da planilha com prévia, operadores, cortesias, compras, cupons promocionais, resgates, métricas e auditoria.
- Testes: unitários e de jornada com D1 simulado sobre SQLite (`tests/helpers/d1.ts`), concorrência real com SQLite em `tests/sql`. Não substituem teste em D1 real nem no sandbox do Asaas (pendente em homologação).
- Telas (PWA React): página de venda, área do assinante (cupom QR/código curto, uso, compras, presente), painel do atendente (câmera ou código) e painel admin. E2E Playwright contra `wrangler dev --local` com dados fictícios (`fixtures/seed-local.sql`).
- Design: identidade V2 "Pôr do Sol" aprovada em 10/12/2026 (DEC-DESIGN-01), com tokens e protótipo em `design/v2-por-do-sol/`. **Migração do `src/web` feita em 10/12/2026**: página de venda, entrada, compra, área do assinante e painel do parceiro usam só os tokens V2 (`src/web/cliente.css`), com fontes Outfit, Anton, Permanent Marker e Sedgwick Ave Display via Fontsource (Rubik e Inter removidas) e o logo `public/marca/clube-do-role-adesivo*.png`. O painel central (admin) segue a identidade Tooru, bordô e bege com Manrope (`design/tokens/tooru.css` + apelidos em `src/web/temas.css`). Sucesso e erro continuam com as cores v1 (`--success`, `--danger` em `temas.css`) até a V2 definir equivalentes.
- Navegação do assinante: Início, Compras, botão central "Usar cupom", Histórico e Conta. Explorar (mapa) e Favoritos do protótipo não existem no produto e ficaram de fora.
- Rascunho de Termos de Uso e Política de Privacidade entregue para revisão jurídica (fora do Git).
- Pendente: domínio, conta Cloudflare do clube (Workers Paid), conta Asaas + sandbox, provedor de e-mail, texto final dos termos após o advogado, teste no sandbox do Asaas.
- Homologação no ar em workers.dev desde 10/12/2026 (Asaas sandbox, Resend, Turnstile). A publicação é manual (workflow `deploy-homolog.yml` só com `workflow_dispatch`), e a versão V2 ainda não foi publicada. Produção não implantada.
