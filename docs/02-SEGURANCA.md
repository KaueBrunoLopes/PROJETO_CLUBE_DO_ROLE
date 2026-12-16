# 02 — Modelo de ameaças e controles

Atualizado em 11/12/2026, depois da auditoria interna de segurança (relatório fora do Git). Atores: visitante, assinante, atendente (operador de unidade), administrador com MFA, sócio do repasse (só leitura) e o serviço Asaas.

| Ameaça | Controle | Situação |
|---|---|---|
| Replay ou duplo resgate | chave única assinante + oferta + edição, gatilhos e `UNIQUE` no D1, `batch()` atômico e chave de operação idempotente | implementado; testes de concorrência em SQLite; falta a prova no D1 real (docs/11) |
| QR compartilhado ou copiado | desafio opaco de alta entropia, validade curta, consumo único, confirmação pelo atendente logado da unidade | implementado |
| Acesso cruzado (IDOR) | escopo derivado da sessão no servidor: atendente só a própria unidade, assinante só os próprios dados, sócio só o repasse | implementado; conferir com contas reais (docs/11) |
| Conta comprometida | login Google ou código por e-mail, sessões revogáveis, MFA (TOTP) obrigatório no painel admin | implementado |
| Fraude financeira | webhook autenticado → caixa de entrada → consulta oficial → conferência de valor, referência e sessão; conciliação periódica; presente retido em contestação | implementado e testado no sandbox |
| Eventos fora de ordem | estado vem da consulta ao Asaas, não da ordem dos eventos; evento antigo não reativa compra estornada | implementado |
| CSRF | origem exata nas mutações e cookie de sessão restrito | implementado |
| Força bruta e abuso | limites de tentativa por identidade e IP no D1, Turnstile no servidor (login, código curto, formulários públicos) | implementado |
| XSS | escape do React, CSP por página (só scripts próprios e do Turnstile), sem HTML arbitrário | implementado |
| Exposição de dados pessoais | minimização (sem CPF, sem localização no servidor), campos sensíveis cifrados com `DATA_ENC_KEY`, logs sem token, cartão ou payload bruto | implementado; política de privacidade final depende do advogado |
| Indisponibilidade | sem confirmação offline, retry idempotente, Time Travel do D1, rollback de versão | implementado; ensaio de restauração pendente (docs/12) |
| Cadeia de dependências | lockfile, `npm audit` no CI, versões revisadas | CI em todo PR |
| Vazamento de segredo | segredos só no GitHub e no Worker, nunca no Git; repositório privado antes do lançamento | varredura do histórico em 11/12/2026 sem achados; ver docs/14, seção 6 |

Cabeçalhos em todas as respostas: HSTS, `X-Frame-Options: DENY`, `Permissions-Policy` (câmera e localização só no próprio site), `Cache-Control: no-store` na API. Fora da produção, `noindex` em tudo.

Antes da produção: provar no D1 de homologação a corrida de resgate e as permissões com contas reais (docs/11) e ensaiar a restauração (docs/12). Resposta a incidentes e troca de credenciais: docs/12, seção 5.
