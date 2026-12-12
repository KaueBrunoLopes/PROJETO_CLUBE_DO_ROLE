# Instruções permanentes
Leia docs/00-ESTADO-ATUAL.md, docs/01-DECISOES.md e docs/GUIA-DE-IMPLEMENTACAO.md antes de agir. Publicação em produção segue só docs/14-SUBIDA-EM-PRODUCAO.md; operação e recuperação, docs/12. O registro de decisões é a fonte de verdade; estados PROPOSTA/PENDENTE não equivalem a aprovação.
- Reutilize padrões, não dependências ou dados de outros projetos. Cloudflare, GitHub (repositório próprio; titularidade definitiva a verificar), domínio e Asaas independentes.
- Não codificar preços, recorrência, regras de cupom, perfil final, reversões ou identidade antes da entrevista correspondente.
- Entrevistar em blocos de 4–8 decisões numeradas, com opções, consequência e recomendação. Não repetir respostas. Registrar DEC-ID, evidência e data.
- P0/P1 descoberta e regras; P2 arquitetura; P3 autenticação; P4 pagamento/acesso; P5 parceiros/ofertas; P6 resgates; P7 painéis; P8 homologação; P9 publicação. Não inventar etapas; subitens pertencem a etapas existentes.
- Continue tarefas seguras dentro do escopo; pare apenas por decisão material, intervenção manual ou gate. Não prometer execução em segundo plano.
- Nenhum deploy remoto, migration remota, cobrança real, alteração destrutiva ou merge de liberação sem autorização. CI no SHA exato, backup/restore quando houver dados e rollback.
- Segurança: backend autoritativo, deny by default, sessão revogável, escopo por parceiro/unidade e cliente, constraints SQL, idempotência, proteção de segredos, redigir logs, não gravar PII desnecessária.
- Use testes negativos e de concorrência. Não declarar sucesso sem logs reais. Não ocultar bloqueios. Não enfraquecer testes para passar CI.
- Ao concluir uma etapa, registrar SHA, ambiente, testes, pendências, próxima ação e decisões no estado atual.
- Design (DEC-DESIGN-01): toda tela nova ou alterada da área do cliente, da página de venda e do painel do parceiro segue a identidade V2 "Pôr do Sol" (docs/09-DESIGN-E-PROTOTIPOS.md, design/v2-por-do-sol/). Use os tokens V2, não valores soltos; um botão principal `sol` por tela; texto sobre `sol`/`laranja`/`brasa` sempre `asfalto`; contraste AA e toque de 44px. Não criar telas novas na linguagem v1. O painel central Tooru mantém o padrão bordô e bege.
- Materiais conceituais externos do proprietário devem ser lidos quando fornecidos em ambiente privado. Este arquivo não os substitui.

- DEC-BASE-08: manter o GitHub público durante desenvolvimento/homologação; tornar privado antes do lançamento. Não bloquear entrevistas ou tarefas seguras por visibilidade pública. Registrar somente decisões não confidenciais; manter materiais integrais restritos e utilizar extratos sanitizados. CI com runners padrão e permissões mínimas, sem segredos em workflows de PR não confiáveis. Revisar histórico, logs e artefatos antes da transição.
