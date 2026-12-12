# Estado atual

Data: 11/12/2026 · Etapa: **construção do MVP em homologação (P3 a P7), preparando P8 e P9** · Produção: **não implantada, sem autorização**.

## Onde está cada coisa

| Item | Situação |
|---|---|
| Branch de trabalho | `claude/project-thread-ce5dcv` (recebe os PRs de funcionalidade; vai para a `main` antes da produção) |
| Homologação | `https://clube-role-homolog.kbl-empresas.workers.dev`, Asaas sandbox, Resend, Turnstile. Última publicação confirmada: 12/12/2026 11:58 UTC, SHA `be3a1172d168852dec3e9c48077f8925cec97f20`, execução 48971413439 (#35), sem migrations pendentes; CI 48970990289 aprovado (222 testes) |
| Produção | não existe. Roteiro completo em [docs/14](14-SUBIDA-EM-PRODUCAO.md); workflow "Publicar PRODUÇÃO" pronto, nunca executado |
| Repositório | público até antes do lançamento (DEC-BASE-08); passos para privatizar em docs/14, seção 6 |
| Decisões | estruturais e de design em [docs/01](01-DECISOES.md); comerciais (DEC-001 em diante) fora do Git, por o repositório ser público |
| Especificação do MVP | aprovada pelo proprietário em 10/12/2026 (gate P2) |
| Calendário | construção até 24/12, homologação 26–31/12, produção 02–04/01 **só com autorização explícita**, abertura 05/01/2027 (docs/10) |

## O que o sistema já faz

Cloudflare Worker + D1, PWA React. Resumo; o histórico detalhado de cada entrega está no [CHANGELOG](../CHANGELOG.md).

- **Cliente:** página de vendas (vitrine em ticket, faixa de logos, card de preço, Avise-me, SEO, rodapé com termos e parceria), login Google ou código por e-mail com aceite 18+, compra pelo checkout do Asaas (Pix, cartão, parcelado), presente por código, cupom em ticket com QR e código curto, "Usar cupom", histórico, "Perto de mim" e mapa, favoritos, "Vale hoje", notificações push gratuitas.
- **Parceiro (atendente):** confirma o cupom pela câmera ou pelo código; aba Números com contagens da própria empresa.
- **Painel Tooru (admin com MFA):** cidades e edições (preço, parcelas e datas no painel), parceiros, unidades, ofertas versionadas, importação de planilha, categorias e cores, operadores, cortesias (DEC-065 em integração: cupons escolhidos, prazo próprio e WhatsApp), cupons promocionais, compras, reembolso, resgates e estorno, indicadores, clientes e engajamento, mensagens e lembretes, interessados em parceria, página de vendas, uso e limites da Cloudflare, repasse entre as partes, auditoria; filtro global por cidade e campanha.
- **Pagamento:** webhook → caixa de entrada → consulta oficial do Asaas → direito por edição; conciliação a cada 5 min; contestação suspende; reembolso revoga.
- **Resgate:** uso único garantido no banco (UNIQUE, gatilhos e batch atômico), idempotente, com estorno auditado.

## Testes

`npm run check` (tipos, lint, unitários e jornada sobre D1 simulado, invariantes SQL concorrentes, build) e `npm run test:e2e` (Playwright contra `wrangler dev --local`). Compra real no sandbox funcionou em 10/12/2026. A evidência da jornada obrigatória em D1 real está sendo reunida em [docs/11](11-TESTES-E-HOMOLOGACAO.md).

## Pendências para a produção

Lista completa e ordenada em docs/14, seção 7. As que dependem do proprietário:
1. Comprar o domínio e apontar para a Cloudflare.
2. Workers Paid e MFA na conta Cloudflare.
3. Conta Asaas de produção aprovada, com chave Pix, site cadastrado, nota fiscal e webhook.
4. Google OAuth publicado, Turnstile e Resend no domínio.
5. Texto final dos termos e da privacidade (advogado).
6. Planilha final de parceiros e ofertas.
7. Mover os segredos para o nível do repositório e privatizar o GitHub.
8. Autorização explícita da publicação, com o SHA.

## Consolidação em branch isolada

Integração dos PRs #21, #23, #22 e #24 em `integration/homolog-consolidada-2026-12-11`. Funcionalidades DEC-064 a DEC-068 reunidas no candidato; migrations 0013, 0014 e 0016 (0015 reservada, sem entrega confirmada). Primeiro CI integrado aprovado no SHA dd7d27b9ad497cf28a11e300f4452699758497cb (execução 48912088208, PR #25). CI consolidado 48912710162 aprovado no SHA publicado 97ec38a. Publicação autorizada e confirmada na execução 48914100258 (#29), com marcador de recuperação, Asaas sandbox e Analytics validados; binding AI presente, Google OAuth e envio real de e-mail pendentes de teste. P8 ainda aberta. A retirada do bloco “Se paga em N usos” passou no CI 48915442832 (SHA 4f67254). Otimizações e animações passaram no CI 48917278292 (214 testes), SHA 9f5eaed, publicado na execução 48917632386. Indicador de carregamento e responsividade aprovados no CI #91 (215 testes) e publicados na execução #31. Limpeza de parâmetros de rastreamento em novo candidato; ainda não publicada.

## Próxima ação

Revisar e validar o candidato do PR #25, fechar as evidências de docs/11 na homologação mediante autorização e, com as contas prontas, preencher os `PREENCHER_*` do `wrangler.toml` em PR próprio. Nenhum merge de liberação ou deploy sem gate.

## Registro de publicações em produção

| Data | SHA | Execução | Marcador Time Travel | Resultado | Autorizado por |
|---|---|---|---|---|---|
| — | — | — | — | nenhuma publicação | — |

## Ajuste de IA — 12/12/2026
Relato de AI_EMPTY em homologação: resposta sem roteiro aceito. Resposta real do provedor não foi capturada; correção defensiva e testes simulados em candidato, aguardando CI, publicação autorizada e reteste real. A limpeza de URL passou no CI 48964000742; ainda não publicada junto a este ajuste.

## Retrato da página de vendas — 12/12/2026
Imagem fornecida pelo proprietário para exposição comercial na venda, otimizada em WebP transparente e incorporada aos assets públicos. Layout mobile-first, preço e compra preservados. Candidato inclui URL limpa (CI #92) e correção de IA (CI #93); nova publicação depende do CI deste SHA. Último deploy confirmado permanece #31.

## Ajuste do retrato — 12/12/2026
Homologação #32 (48967439925) publicada com sucesso no SHA 464a6a66117ded4f72f8df8255466e361ebdb0b1, CI #94 aprovado, incluindo limpeza da URL, robustez da IA e retrato. Ajuste posterior solicitado: alinhar sol e retrato no mobile, mantendo desktop; candidato em validação, sem publicação. Reteste real da IA e revisão visual em aparelhos permanecem pendentes.

Ajuste posterior: retirada da nota de economia do card principal e transferência à FAQ, sem alterar cálculo ou valores. Novo candidato aguardando validação e publicação em homologação.

Ajuste de entrada comercial: loading unificado até dados e ativos visuais iniciais, com limites de espera e retry; sessão privada independente. Candidato em validação, sem publicação. Conferência real de redes lentas e dispositivos pendente.

Ajustes solicitados no assinante: abrir oferta e código no topo; corrigir foco duplicado na busca. Implementados no candidato junto ao carregamento unificado da venda; pendente CI e homologação.
