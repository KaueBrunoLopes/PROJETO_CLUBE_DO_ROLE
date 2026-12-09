# Modelo de ameaças e controles
Atores: visitante, assinante, operador de unidade, administrador, serviço Asaas. A função/permissão definitiva depende de entrevista.
| Ameaça | Controle requerido | Situação |
|---|---|---|
| Replay/duplo resgate | constraint por direito de uso + transação atômica + chave de operação | laboratório SQLite |
| QR compartilhado | token opaco de alta entropia, TTL curto, consumo único, vínculo a sessão/unidade e confirmação por operador | projeto |
| Acesso cruzado | scope derivado do backend e chaves/joins compostos | helper; testes completos pendentes |
| Conta comprometida | autenticação verificada, recuperação segura, MFA de privilégios, revogação e rotação de sessões | primitivas de sessão |
| Fraude financeira | inbox autenticado + consulta do recurso + conciliação + vínculo pagamento/contrato | inbox e consulta sandbox |
| Eventos fora de ordem | reconciliar estado vigente, não ativar por ordem de entrega | pendente |
| CSRF | origem exata + token vinculado à sessão nas mutações browser | helper |
| Brute force e abuso | rate limiting distribuído por identidade/IP, Turnstile server-side, alertas; nunca logar segredo | pendente |
| XSS | escape React, CSP por ambiente, nenhuma inserção arbitrária de HTML | base parcial |
| Exposição de PII | minimização, acesso restrito, retenção, exclusão/anonimização e logs redigidos | política a validar |
| Indisponibilidade | deny by default, sem confirmação offline, retry idempotente, restore e reconciliação | pendente |
| Cadeia de dependências | lockfile, auditoria, CI, versões revisadas, proteção de branches | workflow inicial |

Nenhum endpoint de login foi criado: escolha do mecanismo de identidade e políticas de cadastro/recuperação exigem decisões. Helpers não constituem autenticação completa. Os papéis e a autorização de negócio não estão implementados. Definir testes de acesso horizontal/vertical, ataques a códigos, corrida de resgate e chargeback. Validar na homologação antes de liberar.
