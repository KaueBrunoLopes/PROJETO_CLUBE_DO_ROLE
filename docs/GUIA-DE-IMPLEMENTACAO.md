# Guia de implementação e gates
P0 benchmark e descoberta: confirmar referência pública e limitações.
P1 entrevistas: registrar escopo, modelo, identidade, pagamento, parceiros, descontos, resgates, operação e privacidade. Produzir PRD, matriz de regras e permissão, jornadas.
P2 arquitetura: aprovar modelo de dados, contratos API/OpenAPI, máquinas de estado e protótipos. Definir identidade; rever limites D1 e ameaças.
P3 cadastro/autenticação: escolher mecanismo comprovado, sessões, recuperação, verificação, rate limit, Turnstile, testes.
P4 pagamentos/acesso: Asaas Sandbox, webhook inbox, reconciliação, checkout, autorização derivada do contrato.
P5 parceiros/ofertas: unidades, funções, catálogo, oferta versionada, condições e disponibilidade.
P6 resgates: validação backend atômica, QR temporário, histórico e reversão auditada segundo política.
P7 interfaces e operação: assinante, parceiro, admin, suporte, indicadores.
P8 homologação: CI no SHA, teste integrado Sandbox e D1 remoto separado, teste de concorrência real, revisão LGPD, backups, restore e piloto.
P9 produção: confirmar repositório privado (DEC-BASE-08), revisar histórico/artefatos/logs e rotacionar credenciais se necessário, autorização explícita, credenciais separadas, domínio/rotas, migration revisada, monitoramento e rollback.
## Gates de ambiente
Antes de provisionar: confirmar account ID proprietário e recursos exclusivos sem expor IDs/keys publicamente. Criar D1 e R2 separados; configurar secrets e Turnstile por ambiente; não reaproveitar token de outro sistema. Configs example não são provisionamento. Sem deploy automático. Definir conta/dados de teste e homologação. Testar restauração de backup em banco isolado antes de migration de risco. Exportar D1 de modo autorizado e protegido, registrar checksum, nunca commitar dump. Rollback: interromper novas operações se necessário, reverter versão do Worker compatível com schema, reconciliar eventos e só restaurar dados após aprovação e plano para não perder transações.
## Primeira sessão
Ler AGENTS.md; consultar estado atual e decisões; executar validação local/CI e registrar evidência; conduzir rodada de entrevista sem repetir decisões aprovadas. O kit não substitui Prompt Mestre V3 nem documentação conceitual do proprietário; consultar ambos em ambiente restrito; incorporar apenas versões sanitizadas enquanto público. A transição para privado não é bloqueio para desenvolvimento e homologação com dados fictícios.
