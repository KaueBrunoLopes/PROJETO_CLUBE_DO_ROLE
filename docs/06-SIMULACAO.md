# Simulação e qualidade
Fixtures fictícias em fixtures/demo.json; gerar 50 clientes, 20 parceiros, 100 ofertas e 200 linhas de cenários com node scripts/generate-fixtures.mjs. Dados são cenários de teste, não registros válidos de operação; não importar em produção. 
Testes unitários: segurança, escopo, janela de acesso, parser e consulta sandbox simulada. SQLite: unicidade do inbox, revogação e laboratório de 20 tentativas concorrentes de resgate. Playwright: smoke mobile e pesquisa.
Matriz a expandir: login/recuperação, identidade, validade, plano, unidade, limites, horário/fuso, QR expiração/replay, uso simultâneo, reversão, suspensão, reconciliação, acessibilidade, indisponibilidade, backup/restore. Cada caso deve ligar RULE-ID e DEC-ID. Teste local não substitui D1/Asaas Sandbox. 
