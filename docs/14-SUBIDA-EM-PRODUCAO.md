# 14 — Subida em produção (passo a passo e checklist)

Estado: **guia pronto, produção NÃO autorizada** · Atualizado em 11/12/2026 · Fase P9 de docs/10-PLANO-E-GATES.md.

Este é o roteiro único para colocar o Clube do Rolê no ar no domínio próprio, com o Asaas real. Ele não substitui a autorização: **nada aqui é executado sem o "pode publicar" explícito do proprietário**, registrado no PR ou na conversa do projeto (AGENTS.md). Operação do dia a dia, backup, restauração e incidentes ficam em [docs/12](12-OPERACAO-E-RECUPERACAO.md); a homologação que vem antes fica em [docs/11](11-TESTES-E-HOMOLOGACAO.md).

Quem faz o quê: **[Kaue]** são passos que só o proprietário pode fazer (contas, documentos, pagamentos, autorização). **[Equipe]** são passos técnicos feitos por quem desenvolve, incluindo a IA, sempre depois do passo do Kaue correspondente.

Valores comerciais (preço, parcelas, percentuais de repasse) **não entram neste repositório**: são configurados no painel depois da publicação.

---

## 0. Visão geral

```
Homologação aprovada (docs/11)          Contas e domínio (seções 1 a 5)        Publicação (seções 6 a 9)
  jornada obrigatória com evidência  ─>   domínio no Cloudflare               ─>   repositório privado
  backup e restauração ensaiados          Workers Paid, D1 de produção              segredos PROD_*
  termos revisados pelo advogado          Asaas aprovado, Pix, webhook              workflow "Publicar PRODUÇÃO"
                                          Google, Turnstile, Resend                 primeira configuração no painel
                                                                                    compra real de verificação ─> abertura 05/01
```

| Ambiente | Endereço | Banco | Asaas | Worker |
|---|---|---|---|---|
| Homologação | `clube-role-homolog.<conta>.workers.dev` | D1 `clube-role-homolog` | sandbox | `clube-role-homolog` |
| Produção | domínio próprio | D1 `clube-role-prod` | real | `clube-role` |

Os dois ambientes ficam na **mesma conta Cloudflare do clube**, com bancos, segredos, chaves e webhooks separados. Nada é compartilhado com projetos anteriores (DEC-BASE-01).

---

## 1. Domínio [Kaue]

1. Comprar o domínio (DEC-BASE-01). Para `.com.br`, a compra é no Registro.br, porque o registrador da Cloudflare não vende `.br`. A titularidade deve ficar no CPF/CNPJ do titular do clube.
2. Na conta Cloudflare do clube: **Add a domain** → escolher o plano **Free** da zona (o plano pago é do Workers, não do domínio).
3. A Cloudflare mostra dois *nameservers*. No Registro.br: **Domínio → DNS → Alterar servidores DNS** e colar os dois. A troca pode levar de minutos a 24 h; fazer **até 15/12**, antes de todo o resto.
4. Confirmar no painel da Cloudflare que a zona ficou **Active**.

[Equipe] depois disso: trocar `PREENCHER_DOMINIO` no `wrangler.toml` (seção 6).

> Opcional: `www`. Se quiser que `www.dominio` também funcione, criar uma regra de redirecionamento na zona (Rules → Redirect Rules) de `www` para o domínio sem `www`. O app responde num único endereço (`APP_ORIGIN`).

## 2. Cloudflare: plano, banco e token [Kaue + Equipe]

1. [Kaue] Ativar **MFA** na conta Cloudflare (Perfil → Autenticação). Se houver outra pessoa com acesso, cada uma com o próprio usuário e MFA.
2. [Kaue] Assinar o **Workers Paid** (Workers & Pages → Planos) antes de 02/01. No grátis, o limite de 10 ms de CPU por acesso e 50 subrequisições derruba operações como a importação de planilha e a conciliação. O valor fica na planilha de custos fixos, fora do Git.
3. [Equipe] Criar o banco de produção (com o token da seção 2.4 ou pelo painel): `npx wrangler d1 create clube-role-prod` e colar o `database_id` no `wrangler.toml` em `[env.production]`. O ID do banco não é segredo; já o ID da conta e os tokens são.
4. [Kaue] Criar um **token de publicação só de produção** (Perfil → API Tokens → Create Token → modelo "Edit Cloudflare Workers"), restrito à conta do clube e, em Zone Resources, ao domínio do clube. Acrescentar a permissão **Account → D1 → Edit**. Esse token vai para o GitHub como `PROD_CLOUDFLARE_API_TOKEN` (seção 6). Não reaproveitar o token da homologação. Se a primeira publicação falhar ao criar o domínio do Worker, acrescentar **Zone → DNS → Edit** ao token, ou ligar o domínio à mão em Workers & Pages → `clube-role` → Settings → Domains & Routes.
5. [Kaue] Opcional, para o painel **Uso e limites** (DEC-062): outro token **só de leitura** com **Account → Account Analytics → Read** (`PROD_CF_ANALYTICS_TOKEN`). Os limites são da conta inteira; homologação e produção somam.

R2 não é usado pelo MVP: fotos e logos dos parceiros ficam no D1. O R2 só entra se mais tarde o mapa passar a ser servido pelo próprio clube (docs/07, seção 2.5).

## 3. Asaas de produção [Kaue]

O maior risco do cronograma: a análise cadastral da conta pode levar dias e precisa terminar antes de 02/01.

1. Conta Asaas de produção no CNPJ/MEI do clube, com documentos enviados e **conta aprovada**.
2. **Cadastrar uma chave Pix** na conta. Sem ela, o checkout com Pix devolve erro (aprendido no sandbox em 10/12/2026).
3. **Minha Conta → Informações → site:** colocar o domínio do clube. O Asaas só aceita a página de retorno do checkout (`successUrl`) no mesmo domínio cadastrado nos dados comerciais ([documentação](https://docs.asaas.com/docs/redirecionamento-apos-o-pagamento)). Sem isso, a compra falha ao criar o checkout.
4. **Nota fiscal:** configurar a emissão automática com o contador (DEC-026). O sistema não emite nota.
5. **Chave de API de produção** (Integrações → Chaves de API). Ela aparece uma única vez: copiar direto para o GitHub como `PROD_ASAAS_API_KEY`. Não ativar restrição por IP: o Worker não tem IP fixo.
6. **Webhook** (Integrações → Webhooks → Adicionar):
   - URL: `https://<domínio>/api/webhooks/asaas`
   - Versão da API: v3 · Tipo de envio: **sequencial** · Ativo: sim · Fila interrompida: não
   - Token de autenticação: gerar uma sequência aleatória de **pelo menos 32 caracteres** (por exemplo `openssl rand -hex 24`) e salvar o mesmo valor no GitHub como `PROD_ASAAS_WEBHOOK_TOKEN`.
   - E-mail de aviso de falha: o do Kaue.
   - Eventos: **todos os de cobrança (`PAYMENT_*`)** e **todos os de checkout (`CHECKOUT_*`)**, igual ao sandbox.
7. O endereço do Asaas real (`https://api.asaas.com/v3`) é escolhido sozinho quando `APP_ENV = "production"`. **Não** criar a variável `ASAAS_BASE_URL` em produção.

## 4. Login com Google, anti-robô e e-mail [Kaue + Equipe]

**Google (login):** no Google Cloud Console do clube, no mesmo projeto da homologação ou num novo projeto só de produção (recomendado):
1. Tela de consentimento OAuth: nome "Clube do Rolê", e-mail de suporte, domínio autorizado = domínio do clube, links de termos (`https://<domínio>/#/termos`) e privacidade (`https://<domínio>/#/privacidade`). Escopos usados: só `openid`, `email` e `profile`, que não exigem verificação do Google.
2. **Publicar o app** (sair do modo "Teste"). Em modo teste, só e-mails cadastrados como testadores conseguem entrar.
3. Credencial "ID do cliente OAuth" do tipo Aplicativo da Web:
   - Origens JavaScript autorizadas: `https://<domínio>`
   - URI de redirecionamento autorizado: `https://<domínio>/api/auth/google/callback`
4. ID e segredo vão para `PROD_GOOGLE_CLIENT_ID` e `PROD_GOOGLE_CLIENT_SECRET`.

**Turnstile (anti-robô):** Cloudflare → Turnstile → Add widget, modo **Managed**, hostname = domínio do clube. Usar um widget **separado** do da homologação. Site key → `PROD_TURNSTILE_SITE_KEY`; secret → `PROD_TURNSTILE_SECRET`.

**E-mail (Resend):** código de login, recibos, avisos e mensagens aos clientes.
1. No Resend, **Add domain** com o domínio do clube (ou um subdomínio como `mail.<domínio>`).
2. Copiar os registros DNS (SPF, DKIM e o MX de retorno) para a zona na Cloudflare, sem o proxy laranja. Acrescentar um DMARC simples: registro TXT `_dmarc` com `v=DMARC1; p=none; rua=mailto:<e-mail do clube>`.
3. Esperar o domínio ficar **Verified** no Resend.
4. Criar uma chave de API só de envio (`PROD_EMAIL_API_KEY`) e definir o remetente `PROD_EMAIL_FROM` no formato `Clube do Rolê <nao-responda@<domínio>>`, sem pontuação no fim.
5. O plano gratuito do Resend tem limite diário e mensal; o painel controla o envio diário e mensal em **Uso e limites** (limites de e-mail). Conferir o limite atual do plano no site do Resend antes do lançamento.

## 5. Termos, privacidade e conteúdo [Kaue + Equipe]

1. [Kaue] Receber do advogado o texto final dos Termos de Uso e da Política de Privacidade (o rascunho ficou fora do Git, com marcadores como `[CNPJ]`). A política precisa citar: lista "Avise-me", interesse em parceria, localização usada só no aparelho ("Perto de mim"), notificações, mensagens por e-mail e o Asaas como operador do pagamento.
2. [Equipe] Trocar o resumo provisório de `src/web/pages/Termos.tsx` pelo texto final e **remover o aviso "Versão em revisão jurídica"**. Isso é código: passa por PR, CI e homologação.
3. [Kaue] Depois da publicação, no painel → Termos: publicar a versão final (ex.: `2027-01`). Todos aceitam de novo no primeiro acesso. A migration cria a versão `rascunho-2026-12`; ela não pode ficar em produção.
4. [Kaue] Planilha final de parceiros e ofertas (`modelo-importacao-parceiros-ofertas.xlsx`), com fotos, logos, Instagram e link do Google Maps de cada unidade.

## 6. Repositório privado e segredos no GitHub [Kaue + Equipe]

DEC-BASE-08: o repositório deixa de ser público **antes** do lançamento comercial.

**Antes de privatizar:**
1. [Equipe] Conferir que nenhum segredo, dado real ou documento interno entrou no histórico. Varredura feita em 11/12/2026 nas branches `main` e `claude/project-thread-ce5dcv`: só apareceram valores de teste (`local-only-development-key-not-for-real-data`, `whsec-test-…`). Repetir na véspera com `git log --all -p | grep -nE '\$aact_|re_[A-Za-z0-9]{20,}|GOCSPX-|0x4AAA'` (padrões de chave do Asaas, Resend, Google e Turnstile) e com uma ferramenta como gitleaks, se disponível.
2. [Equipe] Revisar logs e artefatos públicos das execuções do GitHub Actions. Os workflows não imprimem segredos, mas qualquer execução com dado inesperado deve ser apagada (Actions → execução → ⋯ → Delete workflow run).
3. [Kaue] **Mover os segredos da homologação para o nível do repositório.** No GitHub Free, segredos guardados dentro de um *environment* deixam de funcionar quando o repositório vira privado ([documentação](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)). Em Settings → Secrets and variables → Actions, aba **Repository secrets**, recriar com o mesmo nome cada segredo que hoje está em Environments → homolog (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `HOMOLOG_*`). Os workflows leem o mesmo nome nos dois níveis, então nada no código muda.

**Privatizar:** [Kaue] Settings → General → Danger Zone → **Change visibility → Make private**.

Consequências, todas aceitas na DEC-BASE-08:
- Cópias feitas enquanto o repositório era público continuam existindo. Por isso nenhum segredo real foi commitado; se um dia for, a resposta é **trocar a credencial**, não só apagar do histórico.
- O GitHub Actions passa a gastar a franquia mensal de minutos do plano gratuito para repositórios privados. CI com E2E leva poucos minutos por execução; acompanhar em Settings → Billing.
- "Required reviewers" de environment não existe em repositório privado no plano gratuito. A trava da produção é o próprio workflow: só roda a partir da `main`, só manualmente, com a frase `PUBLICAR PRODUCAO`, o SHA completo aprovado e CI de push na `main` bem-sucedido para esse SHA.

**Segredos de produção** (Repository secrets, todos com prefixo `PROD_`):

| Segredo | De onde vem | Obrigatório |
|---|---|---|
| `PROD_CLOUDFLARE_API_TOKEN` | seção 2.4 | sim |
| `PROD_CLOUDFLARE_ACCOUNT_ID` | Cloudflare → Workers & Pages → Account ID | sim |
| `PROD_DATA_ENC_KEY` | `openssl rand -base64 32`, gerada uma única vez | sim |
| `PROD_ASAAS_API_KEY` | seção 3.5 | sim |
| `PROD_ASAAS_WEBHOOK_TOKEN` | seção 3.6 (≥ 32 caracteres) | sim |
| `PROD_GOOGLE_CLIENT_ID` / `PROD_GOOGLE_CLIENT_SECRET` | seção 4 | sim (sem eles, só login por código) |
| `PROD_TURNSTILE_SITE_KEY` / `PROD_TURNSTILE_SECRET` | seção 4 | sim |
| `PROD_EMAIL_API_KEY` / `PROD_EMAIL_FROM` | seção 4 | sim |
| `PROD_ADMIN_BOOTSTRAP_EMAILS` | e-mail(s) que viram admin no primeiro login, separados por vírgula | sim |
| `PROD_CF_ANALYTICS_TOKEN` | seção 2.5 | não |

**Cuidado com a `PROD_DATA_ENC_KEY`:** ela cifra dados sensíveis no banco (chaves de notificação e similares). O workflow só a envia na primeira publicação e nunca a troca depois. **Guardar uma cópia no gerenciador de senhas do Kaue.** Se ela se perder ou for trocada, os dados cifrados ficam ilegíveis.

**Ajustes no código** [Equipe], num PR próprio e com CI verde:
- `wrangler.toml`, seção `[env.production]`: `PREENCHER_DOMINIO` (duas vezes: `routes` e `APP_ORIGIN`) e `PREENCHER_APOS_CRIAR` (ID do banco). O workflow de produção se recusa a rodar enquanto sobrar algum `PREENCHER`.
- Texto final dos termos (seção 5.2).

## 7. Gate de produção (tudo marcado antes de pedir a autorização)

**Homologação (docs/11):**
- [ ] Jornada obrigatória com evidência: cadastro → compra sandbox → confirmação verificada → acesso ativo → oferta elegível → resgate → cupom indisponível → reutilização bloqueada → recibos e histórico.
- [ ] Duas confirmações simultâneas do mesmo cupom no D1 de homologação: só um resgate no banco.
- [ ] Pagamento com webhook perdido recuperado pelo reconciliador; um estorno; uma contestação de cartão.
- [ ] Teste em Android e iPhone reais (instalar na tela inicial, câmera do atendente, "Perto de mim").
- [ ] Restauração de backup ensaiada (docs/12, seção 3) e marcador de Time Travel anotado.

**Contas e conteúdo:**
- [ ] Domínio ativo na Cloudflare (seção 1).
- [ ] Workers Paid ativo, MFA na Cloudflare, no GitHub, no Asaas, no Google e no Resend.
- [ ] Banco `clube-role-prod` criado e IDs no `wrangler.toml`.
- [ ] Asaas aprovado, chave Pix, site cadastrado, nota fiscal, webhook com token e eventos (seção 3).
- [ ] Google publicado, Turnstile e Resend verificados no domínio (seção 4).
- [ ] Termos finais no código e versão nova pronta para publicar no painel (seção 5).
- [ ] Planilha final de parceiros revisada.

**Repositório:**
- [ ] Varredura de segredos repetida e repositório **privado** (seção 6).
- [ ] Todos os segredos `PROD_*` cadastrados; cópia da `PROD_DATA_ENC_KEY` no gerenciador de senhas.
- [ ] Branch de trabalho mesclada na `main`; **CI verde no SHA exato** que vai ser publicado.
- [ ] **Autorização explícita do Kaue**, com o SHA, registrada no PR ou na conversa do projeto.

## 8. Publicação [Equipe, com autorização]

1. GitHub → Actions → **Publicar PRODUÇÃO** → Run workflow → branch `main` → digitar `PUBLICAR PRODUCAO` e informar o SHA completo aprovado.
2. O workflow confere a autorização pelo SHA e o CI de push na main, instala, roda `npm run check`, confere a configuração e segredos obrigatórios e o Asaas real só com leitura antes de modificar infraestrutura. Registra o marcador Time Travel, aplica migrations, publica o Worker, preserva a chave de cifra existente e faz smoke de ambiente, banco (configuração e cidades) e rotas protegidas. A confirmação de domínio Verified e envio real do Resend fica no gate manual, pois a chave de envio não precisa ter permissão para listar domínios.
3. Copiar para o registro da publicação (docs/00): SHA, número da execução, marcador de Time Travel e o resultado de cada passo.
4. Se algum passo falhar: o workflow para ali. Ler o passo vermelho, corrigir e rodar de novo. As migrations são aditivas e já aplicadas não se repetem. Para voltar atrás, docs/12, seção 4.

## 9. Primeira configuração no painel [Kaue]

Na ordem, em `https://<domínio>/#/admin`:

1. Entrar com o e-mail de `PROD_ADMIN_BOOTSTRAP_EMAILS` e **configurar o MFA** (aplicativo autenticador). Não há códigos de recuperação: recomenda-se ter **dois admins** (dois e-mails em `PROD_ADMIN_BOOTSTRAP_EMAILS`, cada um com o próprio MFA), para um socorrer o outro se perder o celular.
2. **Termos:** publicar a versão final (seção 5.3).
3. **Cidades e edições:** criar a cidade e a edição de lançamento (05/01/2027 a 30/11/2027, DEC-031) com preço, parcelas e período de venda.
4. **Categorias** e cores do cupom.
5. **Parceiros e ofertas:** importar a planilha final, revisar a prévia, conferir os pontos no mapa (Lacus, Açaí Lounge e El Gasques precisaram de ajuste na homologação) e publicar. Os parceiros de exemplo da homologação (`EX-*`) **não** vão para a produção.
6. **Operadores:** convidar o atendente de cada unidade.
7. **Página de vendas:** Instagram do clube, frase do cartão de preço, faixa de logos, dúvidas.
8. **Uso e limites:** marcar o plano Workers Paid e o dia de início do ciclo; ajustar os limites diário e mensal de e-mails ao plano do Resend.
9. **Repasse:** cadastrar o acordo vigente e os custos fixos (docs/13). Valores ficam só no painel.

## 10. Compra real de verificação e abertura

1. [Kaue] Com a edição à venda, fazer **uma compra real pequena** com Pix pelo próprio celular.
2. Conferir: pagamento confirmado no Asaas → webhook recebido → acesso ativo no app → e-mail de recibo chegou → nota fiscal emitida.
3. Resgatar um cupom com um atendente de verdade e conferir o histórico.
4. Pedir o cancelamento dentro dos 7 dias e reembolsar pelo painel (Compras → Reembolsar); conferir que o acesso foi revogado quando o Asaas confirmou o estorno.
5. Divulgar o endereço e abrir em **05/01/2027**.

## 11. Depois da abertura

- Primeira semana: olhar todo dia o painel **Indicadores** (saúde da operação), **Uso e limites** e os pagamentos não finalizados.
- Rotina de backup e respostas a incidentes: docs/12.
- Homologação continua existindo para testar mudanças antes da produção, sempre com o sandbox.
