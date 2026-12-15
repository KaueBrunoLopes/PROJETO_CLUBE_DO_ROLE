# 09 — Design e protótipos

Data: 10/12/2026 · Estado: **identidade visual V2 "Pôr do Sol" aprovada pelo proprietário em 10/12/2026 (DEC-DESIGN-01)**. Ela substitui a linguagem visual da referência de 09/12/2026 (v1) na área do cliente, na página de venda e no painel do parceiro. O painel central Tooru não muda.

## Escopo

| Superfície | Identidade |
|---|---|
| Área do cliente (PWA do assinante) | **Clube do Rolê** (este documento) |
| Página de venda | **Clube do Rolê** (este documento) |
| Painel do parceiro | **Clube do Rolê** (definido pelo proprietário em 10/12/2026) |
| Painel central de controle e métricas | **Tooru Soluções**: padrão provisório em bordô e bege, com o ícone TOORU (seção abaixo). Nada da marca Clube do Rolê se aplica a ele. |

Nome comercial: **Clube do Rolê** (definido pelo proprietário em 09/12/2026).

## Arquivos

| Caminho | O que é |
|---|---|
| `design/v2-por-do-sol/tokens.json` | **V2 (vigente)**: cores, fontes, raios, contornos, sombras duras, rotações, espaçamento e ícones |
| `design/v2-por-do-sol/tokens.css` | **V2 (vigente)**: os mesmos tokens como variáveis CSS (`--sol`, `--asfalto`, `--sombra-adesivo`…) |
| `design/v2-por-do-sol/prototipo.html` | **V2 (vigente)**: telas Início, Oferta, Cupom (QR), Explorar e Perfil em 390×844, ligadas entre si (abrir no navegador) |
| `design/marca/clube-do-role-adesivo.png` | Logo em adesivo (contorno branco, fundo transparente), usado nas telas V2 |
| `design/tokens/tokens.json` | v1 (substituída, em uso no `src/web` até a migração). Tokens: cores (temas Dia e Noite), tipografia, espaçamento, raios e sombras |
| `design/tokens/tokens.css` | Os mesmos tokens como variáveis CSS (`--laranja-500`, `--space-4`…); tema escuro por `data-theme="dark"` |
| `design/tokens/componentes.css` | Classes de referência (`cr-*`) usadas nos protótipos: botão, busca, campo, selo, card de oferta, lista, navegação, QR |
| `design/prototipos/jornada.html` | v1: fluxos e regras de jornada continuam valendo; o visual segue a V2. Fluxo visual completo da jornada, com telas em escala (abrir no navegador) |
| `design/marca/` | Logo: `clube-do-role.svg` (vetor), PNG transparente 2048 px e ícones 512 e 192 px |
| `design/marca/tooru/` | Ícone TOORU em bordô (SVG) |
| `design/tokens/tooru.css` | Tokens do painel central Tooru |

Os protótipos são HTML estático de referência, não código de produção. Na implementação, os tokens viram a fonte única de estilo do `src/web`, substituindo os tokens neutros da fundação (`docs/05-DESIGN.md` do kit de fundação, quando aquele PR for consolidado).

## Origem da linguagem visual

- **Paleta**: extraída do logo (grafite com pôr do sol, palmeiras e skyline) e da referência de estilo Tom's Chef (só referência, não é marca do clube), depois ajustada para contraste.
- **Layout**: padrões genéricos de apps de cupons (cabeçalho curvo, busca em pílula, ladrilhos de categoria, cards arredondados, navegação flutuante). Nenhum arquivo, tela, imagem ou ícone de terceiros foi copiado.
- **Custo zero**: fontes Google (V2: Outfit, Anton e Sedgwick Ave Display sob OFL e Permanent Marker sob Apache 2.0; v1 usava Rubik e Inter, sob OFL) e ícones no estilo Lucide (`lucide-react`, ISC).

## Linguagem visual V2 "Pôr do Sol" (vigente)

Escolhida pelo proprietário em 10/12/2026 entre três versões da tela inicial: V1 Muro Noturno, **V2 Pôr do Sol** e V3 Sticker Bomb. A fonte editável é o canvas de design do proprietário (privado); este repositório guarda os tokens e o protótipo de referência.

**Ideia**: o app é o logo em tela. O cabeçalho repete a cena do logo (sol listrado, skyline e palmeira sobre o asfalto) e o resto da tela é creme, com peças de "adesivo": contorno preto grosso, sombra dura e leve rotação.

**Cor (função fixa)**

| Token | Valor | Uso | Texto sobre ela |
|---|---|---|---|
| `asfalto` | #0D0C12 | cabeçalho, navegação, telas de resgate (Cupom), contornos e sombras duras | `giz` 18,4:1 |
| `giz` | #FFF8EC | fundo da página (creme), texto sobre asfalto | `asfalto` 18,4:1 |
| `papel` | #FFFFFF | cards, campos, listas | `asfalto` 19,5:1; `tinta-suave` 9,4:1 |
| `sol` | #FFC21A | ação principal (**um botão principal por tela**), item ativo da navegação, botão central do cupom | `asfalto` 12,0:1 |
| `laranja` | #FF7A1A | faixas do sol, palmeira, sombra do ingresso nas telas Noite, categoria | `asfalto` 7,5:1 |
| `brasa` | #F0412A | selo de desconto, favorito, sombra do botão central. **Nunca erro** | `asfalto` 5,1:1 |
| `spray` | #7A3CF0 | assinante, avatar, arte de oferta | `giz` 5,3:1 |
| `ceu` | #2E8BFF | informação, "você está aqui" no mapa, categoria | `asfalto` 5,8:1 |
| `tinta-suave` | #4A4453 | texto secundário sobre giz e papel | 8,9:1 / 9,4:1 |
| `giz-suave` | #CFC8BC | texto secundário e ícone inativo sobre asfalto | 11,7:1 |

Nunca texto branco ou creme sobre `sol`, `laranja` ou `brasa`. Estado nunca só por cor: todo selo tem texto. Estados de sucesso e erro continuam com `success` e `danger` da v1 até a migração definir os equivalentes V2.

**Tipografia** (todas gratuitas, Google Fonts / Fontsource)

| Papel | Fonte | Onde |
|---|---|---|
| Grafite | Sedgwick Ave Display (OFL) | arte da oferta ("Burger", "Chopp"); no máximo uma por tela, 40px ou mais |
| Marcador | Permanent Marker (Apache 2.0) | saudação, título de tela e de seção, selinhos manuscritos (18–32px) |
| Número | Anton (OFL) | descontos (-40%, 2x1), código de resgate, valores, passos numerados |
| Texto | Outfit (OFL), 400–800 | todo texto de interface: nome do parceiro 800, botão 800, rótulo 700, corpo 400–600; mínimo 12px |

**Forma e peças**

- Contorno `3px asfalto` em peças de destaque (busca, cards, botão principal, ícones de categoria); `2px` em chips de informação.
- Sombra dura: `4px 4px 0 asfalto` (busca, botão), `5px 5px 0 asfalto` (card de oferta), `6px 6px 0 laranja` (ingresso do cupom no tema Noite). Nada de sombra borrada.
- Raios: pílula (999px) em botões, campos e chips; cards 20px (lista 18px); cabeçalho com cantos inferiores 32px; bottom sheet 28px; navegação 24px.
- Rotação: selos de desconto de −10° a 8°; ícones de categoria de −7° a 7°; logo −6°; card de destaque até −2°. Texto corrido, campos e listas nunca giram.
- Selo de desconto: círculo `brasa` com contorno 3px, desconto em Anton e rótulo curto ("OFF", "NO COMBO").
- Navegação: barra flutuante `asfalto` (16px das bordas, 70px de altura), item ativo `sol`, inativo `giz-suave`; botão central do cupom em `sol`, 62px, acima da barra, com sombra `brasa`.
- Tela de resgate (Cupom) é sempre Noite: fundo `asfalto`, ingresso creme com picote, QR sobre `papel`, código em Anton e contador em `sol`.
- Ícones: traço estilo Lucide (`lucide-react`, ISC), 2px inativo e 2,2–2,4px ativo, 20px em listas, 24px na navegação, 26px em categorias.
- Toque mínimo de 44px; margem de tela de 20px; foco visível em todo elemento interativo.

**Telas de referência** (`design/v2-por-do-sol/prototipo.html`): Início, Oferta (arte, regras e "Como funciona"), Cupom (QR e código), Explorar (mapa ilustrado com selos e lista) e Perfil (carteirinha, economia e conta). Faltam Favoritos, venda, cadastro e painel do parceiro, que seguem as mesmas regras.

## Fundamentos da v1 (substituídos pela V2)

Mantidos só como histórico e porque o `src/web` ainda usa estes tokens até a migração para a V2.


**Cor (função fixa)**

| Token | Uso |
|---|---|
| `laranja-500` | marca e ação principal (um botão principal por tela). Texto sobre ela: `on-laranja` (preto) |
| `amarelo-400` | destaque e tempo (contador do QR) |
| `brasa-500` | só "em alta"; nunca erro |
| `roxo-600` / `roxo-100` / `roxo-ink` | assinatura e assinante |
| `palco` / `on-palco` | telas de resgate, acesso, plano e parceiro |
| `success` / `danger` (e `-soft`) | estados de resgate e acesso |
| `surface-page` / `surface-card` / `surface-sunken` / `line` | superfícies (creme no Dia, preto no Noite) |

Todos os pares de texto passam 4,5:1 nos dois temas (valor anotado em cada token). Estado nunca só por cor: todo selo tem texto.

**Tipografia**: Rubik 800/700 em títulos (`display`, `title`, `headline`, `number`); Inter no texto (`body`, `caption`, `label`); Permanent Marker como acento (`marker`, uma palavra por tela).

**Forma**: cards `radius-lg` (20px), campos e botões em pílula, cabeçalho com cantos inferiores `radius-xl` (32px). Sombra suave no comum; contorno de 2px com `shadow-sticker` (sombra dura, estilo adesivo) só no que precisa saltar.

**Ícones**: traço 2px, cantos arredondados, grade 24px, cor herdada. 20px em listas e navegação, 24px em ladrilhos.

**Voz**: direta e informal, verbo na frente ("Gerar código de resgate"). Regras de oferta por extenso. Erros dizem o que houve e o que fazer. Nenhuma promessa de economia que o parceiro não declarou.

## Jornadas prototipadas (`design/prototipos/jornada.html`)

1. **Descoberta e compra**: venda → plano → criar conta → verificar contato → aceite de termos (versão e data) → checkout hospedado Asaas → retorno pendente → acesso ativo após webhook conferido na API.
2. **Resgate**: catálogo → detalhe e regras → confirmar presença (gerar código não consome) → QR opaco de curta validade e código digitável → parceiro confirma (transação única consome) → recibo → histórico.
3. **Operador do parceiro**: login próprio por unidade → painel → ler QR ou digitar → dados mínimos → confirmar → recibo para os dois lados.
4. **Painel central Tooru**: visão geral, ofertas com versão e revisão, assinante com reversões e cortesias auditadas, pagamentos e conciliação.
5. **Fluxos alternativos**: pagamento pendente; cupom já usado (cliente e parceiro); QR expirado; falha de rede (sem sucesso falso, repetição com a mesma chave de idempotência); acesso expirado.

Cada tela traz etiqueta de **Diretriz** (decisão aprovada ou regra de documento) ou **Hipótese** (depende da entrevista).

## Hipóteses visíveis nos protótipos

| Ponto | Pergunta aberta | Telas afetadas |
|---|---|---|
| DEC-001 | Titularidade comercial | Venda, e-mails, domínio |
| DEC-002 | Segmento inicial | Categorias, regras de horário e idade |
| DEC-003 | Região piloto | Catálogo por cidade, escopo do acesso |
| DEC-004 | O que o cliente compra e por quanto tempo | Planos, validade, renovação, acesso expirado |
| DEC-005 | Pago, freemium, convite; cortesias | Venda, bloqueio do catálogo, cortesias |
| DEC-006 | Tipos de oferta no lançamento | Detalhe da oferta, recibo |
| DEC-007 | Acordo com o parceiro | Painel do parceiro, relatórios |
| DEC-008 | Métrica de sucesso do piloto | Visão geral do painel Tooru |
| Rodada 3 | Forma de login e dados obrigatórios | Cadastro, verificação, operador |
| Rodada 7 | QR dinâmico com dupla confirmação e validade | Resgate, QR expirado, painel do parceiro |

O conteúdo das telas (parceiros, nomes, valores, horários, números) é fictício.

## Logo

O logo vem de um bitmap de 150 px enviado pelo proprietário. O fundo cinza quadriculado, que estava embutido na imagem, foi removido. Depois a imagem foi ampliada e vetorizada automaticamente (`design/marca/clube-do-role.svg`). O resultado é fiel em tamanhos de tela; de muito perto as cores aparecem em faixas. Use sobre `palco` ou `surface-page`, com tamanho mínimo de 64 px, sem recolorir nem esticar.

Nas telas V2 o logo aparece como adesivo (`design/marca/clube-do-role-adesivo.png`): contorno branco grosso, fundo transparente e leve rotação (−6° a −8°). A arte continua dizendo "DEROLÊ TL"; o nome Clube do Rolê aparece em texto ao lado (Permanent Marker).

## Painel central Tooru (padrão provisório)

| Token | Valor | Uso |
|---|---|---|
| `--tooru-bordo` | #8B0F14 | marca, item ativo, botão principal. Texto sobre ele: `--tooru-bege-50` (9,6:1) |
| `--tooru-bordo-100` | #F2DCD6 | destaque suave. Texto: `--tooru-bordo` |
| `--tooru-bege-100` | #F5EFE4 | fundo da página |
| `--tooru-bege-50` | #FFFAF2 | cards |
| `--tooru-bege-200` | #EBE0CF | barra lateral, bordas |
| `--tooru-ink` | #2B1A17 | texto principal (14,5:1) |
| `--tooru-muted` | #6E5A52 | texto secundário (5,6:1) |

Tipografia: Manrope (OFL), pesos 500, 700 e 800. O ícone fica ao lado do nome "TOORU" em Manrope 800.

## Pendências de design

1. ~~Migrar `src/web` dos tokens v1 (`design/tokens/`) para os tokens V2 (`design/v2-por-do-sol/`), trocando as fontes Rubik/Inter por Outfit, Anton, Permanent Marker e Sedgwick Ave Display.~~ **Feito em 10/12/2026** (ver `docs/00-ESTADO-ATUAL.md`).
2. Redesenho vetorial manual do logo, se for preciso imprimir em formato grande. A arte diz "De Rolê TL" e o nome comercial é Clube do Rolê.
3. Identidade definitiva da Tooru Soluções (vale o padrão provisório até lá).
4. Indicador central compartilhado, estados de espera e entrada unificada na venda implementados; revisar estados de vazio/erro restantes e splash da PWA em dispositivos reais.

## Refinamentos publicados em 12/12/2026
- Mobile-first, desktop funcional e responsivo, preservada a linguagem V2. Retrato comercial WebP transparente à direita; sol acompanha base e centro no mobile. Não sobrepor texto nem recortar mãos/cabeça.
- Card principal sem bloco de retorno por número de usos nem nota extensa; metodologia da economia na FAQ. Preço, parcelas, estimativa e CTA preservados.
- Indicador central existente, sem tempo mínimo artificial; dados e ativos iniciais antes da revelação, com saída por timeout/retry. Animações curtas com redução de movimento.
- Detalhes e QR começam no topo, busca com contorno externo único. Manter feedback acessível.
- Evidência automatizada e versão publicada em docs/00 e docs/11; validação física pendente.

## Movimento e feedback — publicado na homologação #39
Entrada de conteúdo 210ms, toque 130ms, folhas 260ms; curva desacelerada, sem tempo mínimo de carregamento adicional. Não transformar o shell que contém controles fixos, nem animar o QR/câmera durante leitura; preservar posição e foco ao voltar de ofertas. Movimento reduzido desativa as entradas e rolagem suave. Sem dependência de biblioteca de animação; se WAAPI indisponível, renderizar imediatamente. Aprovação automatizada no CI #111; percepção em aparelhos reais ainda pendente.
