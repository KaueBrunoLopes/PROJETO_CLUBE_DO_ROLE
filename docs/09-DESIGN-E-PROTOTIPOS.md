# 09 — Design e protótipos

Data: 09/12/2026 · Estado: **referência visual em revisão**. Não é identidade final aprovada; a identidade fecha na Rodada 8 da entrevista.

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
| `design/tokens/tokens.json` | Tokens: cores (temas Dia e Noite), tipografia, espaçamento, raios e sombras |
| `design/tokens/tokens.css` | Os mesmos tokens como variáveis CSS (`--laranja-500`, `--space-4`…); tema escuro por `data-theme="dark"` |
| `design/tokens/componentes.css` | Classes de referência (`cr-*`) usadas nos protótipos: botão, busca, campo, selo, card de oferta, lista, navegação, QR |
| `design/prototipos/jornada.html` | Fluxo visual completo da jornada, com telas em escala (abrir no navegador) |
| `design/marca/` | Logo: `clube-do-role.svg` (vetor), PNG transparente 2048 px e ícones 512 e 192 px |
| `design/marca/tooru/` | Ícone TOORU em bordô (SVG) |
| `design/tokens/tooru.css` | Tokens do painel central Tooru |

Os protótipos são HTML estático de referência, não código de produção. Na implementação, os tokens viram a fonte única de estilo do `src/web`, substituindo os tokens neutros da fundação (`docs/05-DESIGN.md` do kit de fundação, quando aquele PR for consolidado).

## Origem da linguagem visual

- **Paleta**: extraída do logo (grafite com pôr do sol, palmeiras e skyline) e da referência de estilo Tom's Chef (só referência, não é marca do clube), depois ajustada para contraste.
- **Layout**: padrões genéricos de apps de cupons (cabeçalho curvo, busca em pílula, ladrilhos de categoria, cards arredondados, navegação flutuante). Nenhum arquivo, tela, imagem ou ícone de terceiros foi copiado.
- **Custo zero**: fontes Google (Rubik e Inter sob OFL; Permanent Marker sob Apache 2.0) e ícones no estilo Lucide (`lucide-react`, ISC).

## Fundamentos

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

1. Redesenho vetorial manual do logo, se for preciso imprimir em formato grande. A arte diz "De Rolê TL" e o nome comercial é Clube do Rolê.
2. Identidade definitiva da Tooru Soluções (vale o padrão provisório até lá).
3. Estados de carregamento, vazio e erro de cada tela; splash da PWA.
