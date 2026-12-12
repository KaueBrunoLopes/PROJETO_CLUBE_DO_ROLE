# 12 — Operação, backup, rollback e incidentes

Estado: **vigente para homologação; vale para a produção a partir da publicação** · Atualizado em 11/12/2026.

Complementa o [guia de subida em produção](14-SUBIDA-EM-PRODUCAO.md). Comandos com `--env production` só rodam com autorização do proprietário; os mesmos comandos com `--env homolog` servem para ensaio.

## 1. Onde olhar todo dia

| O quê | Onde | O que indica problema |
|---|---|---|
| Saúde da operação | Painel Tooru → **Indicadores** | webhooks pendentes, ocorrências de conciliação, resgates negados fora do normal |
| Consumo da Cloudflare | Painel Tooru → **Uso e limites** (DEC-062) | aviso de atenção ou crítico, erros ≥ 5% na última hora, acessos que estouraram CPU |
| Pagamentos travados | Painel Tooru → **Clientes → pagamentos não finalizados** e **Compras** (status REVIEW) | compra paga sem acesso, pagamento depois do fim da edição |
| Logs do Worker | Cloudflare → Workers & Pages → `clube-role` → **Logs** (observabilidade ligada no `wrangler.toml`) | erros `cron …`, `DATA_ENC_KEY_MISSING`, `EMAIL_…` |
| Webhook do Asaas | Asaas → Integrações → Webhooks | fila **interrompida** (o Asaas também avisa por e-mail) |

A rotina agendada roda a cada 5 minutos: processa a caixa de entrada do Asaas, concilia compras (inclusive as que perderam o webhook), enfileira avisos de vencimento, lê o uso da Cloudflare (no máximo 1 vez por hora), roda as automações de mensagens, envia e-mails e notificações e limpa sessões e códigos vencidos. Uma falha num passo não impede os outros; aparece no log com o prefixo `cron`.

## 2. Backup

**Camada 1, automática: Time Travel do D1.** A Cloudflare permite voltar o banco para qualquer minuto dos últimos **30 dias** no Workers Paid (7 dias no grátis) ([documentação](https://developers.cloudflare.com/d1/reference/time-travel/)). Não precisa configurar nada.

- Marcador do momento atual: `npx wrangler d1 time-travel info clube-role-prod --env production`.
- O workflow de produção registra esse marcador no log **antes de aplicar as migrations**. Anotar no registro de cada publicação (docs/00).

**Camada 2, cópia fora da Cloudflare: exportação.** `npx wrangler d1 export clube-role-prod --remote --env production --output backup-AAAA-MM-DD.sql`

- O arquivo tem dados pessoais. **Nunca** commitar (o `.gitignore` já bloqueia `*.sql.dump`; usar esse sufixo ou outra pasta fora do repositório), nunca subir como artefato de Actions enquanto o repositório for público e nunca mandar por mensagem.
- Guardar cifrado (por exemplo `gpg -c`) em armazenamento do proprietário, com a soma `sha256sum` anotada.
- Frequência proposta: antes de cada publicação com migration nova e uma vez por semana durante a edição. Automatizar a exportação cifrada é uma melhoria para depois que o repositório estiver privado.

**O que não está no banco e também precisa de cópia:** os segredos (`PROD_*`), em especial a `DATA_ENC_KEY`, ficam no gerenciador de senhas do proprietário. Sem a chave, um backup restaurado tem os campos cifrados ilegíveis.

## 3. Restauração (ensaiar em homologação antes da produção)

**Ensaio obrigatório (gate P8, docs/10):** começar por cópia isolada e dados fictícios; os comandos remotos abaixo são referências e só executar restore sobre a homologação ativa com autorização específica, manutenção, drenagem e plano de reconciliação. Marcador registrado em deploy não é ensaio de restauração.
1. `npx wrangler d1 time-travel info clube-role-homolog --env homolog` e anotar o marcador.
2. Fazer uma alteração visível pelo painel de homologação (por exemplo, renomear uma categoria).
3. `npx wrangler d1 time-travel restore clube-role-homolog --env homolog --bookmark=<marcador>`.
4. Conferir no painel que a alteração sumiu e que login, catálogo e resgate continuam funcionando. A restauração devolve um novo marcador, que desfaz a própria restauração se preciso.
5. Ensaiar também a camada 2: exportar a homologação, criar um banco descartável (`npx wrangler d1 create clube-role-restore-teste`), importar com `npx wrangler d1 execute clube-role-restore-teste --remote --file <arquivo>` e apagar o banco descartável depois.
6. Registrar data, marcadores, comandos e resultado em docs/11.

**Em qualquer ambiente remoto:** a restauração integral exige autorização, janela de manutenção e plano de reconciliação. O reconciliador consulta compras locais conhecidas; não recria compras apagadas. O histórico de resgates deve ser preservado.

1. Preferir rollback do Worker ou correção aditiva de dados. Restaurar primeiro em banco descartável, isolado do Worker e do Asaas.
2. Para congelar a operação, ativar `MAINTENANCE_MODE=1` como segredo do Worker do ambiente (sem registrar o valor em arquivos). Confirmar resposta HTTP 503 nas APIs e ausência de novos trabalhos agendados. A fila do Asaas deve preservar os eventos para reprocessamento. Aguardar operações já em voo, verificar checkouts ainda abertos e conciliar pagamentos externos.
3. Registrar marcador atual, versão do Worker e exportação completa cifrada, com checksum. Manter cópias anterior e atual separadas; não sobrescrever a única cópia boa.
4. Comparar o candidato recuperado contra a cópia íntegra mais recente, com o mesmo esquema e sem tráfego. Importar os dumps confiáveis em arquivos SQLite locais protegidos e executar `python3 scripts/verify_recovery.py referencia.sqlite candidato.sqlite`. O verificador é somente leitura e não imprime dados pessoais. Divergências impedem a reabertura automática.
5. Se houver diferenças em compras, pagamentos, direitos, presentes, consumo, auditoria ou outras tabelas, preparar reconciliação controlada em banco isolado com os registros preservados, extrato e API do Asaas; não inventar titularidade, apagar resgates ou liberar novamente cupons já consumidos. A comparação de snapshots não substitui a conciliação dos eventos externos posteriores.
6. Somente reabrir depois de conferência de integridade, pagamentos e resgates, testes de jornada, reprocessamento de eventos e aprovação registrada. Remover o segredo de manutenção conforme procedimento aprovado e monitorar. Se não houver cópia íntegra ou for impossível provar a preservação dos direitos consumidos, manter a operação suspensa e tratar o incidente; não executar restauração destrutiva por tentativa e erro.
7. O modo de manutenção impede novas operações do Worker, mas não cancela chamadas já em voo nem checkouts hospedados abertos no Asaas. O ensaio remoto e a evidência da drenagem são obrigatórios.

## 4. Rollback de versão

As migrations são **aditivas** (só criam tabelas e colunas), então a versão anterior do Worker funciona com o banco novo.

1. Cloudflare → Workers & Pages → `clube-role` → **Deployments** → escolher a versão anterior → **Rollback**. Ou: `npx wrangler rollback --env production`.
2. Não desfazer migrations no banco. Se uma migration estiver errada, a correção é uma nova migration, por PR.
3. Depois do rollback, abrir PR com a correção e publicar de novo pelo workflow.

## 5. Incidentes comuns

| Situação | O que fazer |
|---|---|
| Asaas parou de mandar eventos (fila interrompida) | Reativar a fila no Asaas. O reconciliador consulta compras locais conhecidas na janela configurada a cada 5 min; conferir **Compras**, eventos e pagamentos externos. Não garante reconstrução de compra apagada nem recuperação ilimitada. |
| Pagamento confirmado sem acesso | **Compras → Conferir no Asaas** na compra. Se o status for REVIEW, ler o motivo (valor divergente, edição encerrada) e decidir: liberar ou reembolsar. |
| Contestação de cartão | Automático (DEC-025): o acesso fica suspenso; volta se o clube ganhar e é revogado se perder. Responder a disputa no Asaas. |
| Login por código não chega | Resend: domínio continua **Verified**? Limite diário atingido (Uso e limites)? Google continua disponível como alternativa. |
| Site fora do ar ou lento | Uso e limites e logs do Worker. Se começou depois de uma publicação, rollback (seção 4). |
| Parceiro reclama de cupom duplicado | Conferir recibos, histórico e trilha de auditoria; se houver divergência, bloquear a operação afetada e investigar. As constraints devem impedir duplicidade em operação normal, mas não substituem a conferência de incidentes e restauração. |
| Resgate feito por engano | Admin estorna o resgate no painel; fica auditado. |
| Credencial vazou | Trocar **na origem** (Asaas, Google, Resend, Cloudflare, Turnstile), atualizar o segredo `PROD_*` no GitHub e publicar de novo. Para o token do webhook, trocar no Asaas e no GitHub ao mesmo tempo. A `DATA_ENC_KEY` **não** é trocada por esse caminho: exige migração planejada dos dados cifrados. |
| Precisa parar a venda já | Painel → edição → encerrar o período de venda. Quem já comprou continua usando. |

Registro de incidente: usar o modelo de docs/03 (quando, impacto, contenção, dados afetados, recuperação, causa, prevenção, comunicação), guardado fora do Git se tiver dado pessoal.

## 6. Suporte e LGPD

- Pedidos de acesso, correção ou exclusão de dados chegam pelo e-mail de contato do clube citado na política de privacidade.
- A lista "Avise-me" é apagada depois do aviso; os interessados em parceria podem ser apagados no painel.
- As exportações CSV de **Indicadores** são agregadas, sem dado pessoal. As de **Clientes** e **Interessados em parceria** têm contatos: baixar só quando necessário, não repassar e apagar o arquivo depois do uso.
