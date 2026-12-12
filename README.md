# Clube do Rolê

Clube de benefícios digital: o assinante compra o acesso a uma edição da cidade, recebe cupons dos parceiros no celular e o atendente confirma o uso na hora. PWA (React + Vite) servida por um Cloudflare Worker com banco D1; pagamentos pelo Asaas.

**Estado (12/12/2026):** MVP integrado em homologação, P8 em andamento; produção não autorizada. Comece por [docs/00-ESTADO-ATUAL.md](docs/00-ESTADO-ATUAL.md). A branch de continuidade é `integration/homolog-consolidada-2026-12-11` ([PR #25](https://github.com/KaueBrunoLopes/PROJETO_CLUBE_DO_ROLE/pull/25)); não retomar pela main desatualizada. CI #110 e deploy #38 confirmados no SHA de aplicação registrado no checkpoint.

## Documentação

| Documento | Para quê |
|---|---|
| [00 — Estado atual](docs/00-ESTADO-ATUAL.md) | checkpoint: onde está cada ambiente, pendências, próxima ação, registro de publicações |
| [01 — Decisões](docs/01-DECISOES.md) | decisões estruturais e de design (as comerciais ficam fora do Git) |
| [02 — Segurança](docs/02-SEGURANCA.md) | ameaças e controles implementados |
| [03 — Modelos](docs/03-TEMPLATES.md) | modelos de requisito, decisão, PR, checkpoint e incidente |
| [04 — Asaas](docs/04-ASAAS.md) | integração de pagamento, eventos e conciliação |
| [07 — Arquitetura e dados](docs/07-ARQUITETURA-E-DADOS.md) | componentes, fluxos críticos, modelo de dados e ambientes |
| [09 — Design e protótipos](docs/09-DESIGN-E-PROTOTIPOS.md) | identidade V2 "Pôr do Sol" e padrão Tooru do painel |
| [10 — Plano e gates](docs/10-PLANO-E-GATES.md) | fases P0 a P9, datas e critérios de cada gate |
| [11 — Testes e homologação](docs/11-TESTES-E-HOMOLOGACAO.md) | evidências exigidas antes da produção |
| [12 — Operação e recuperação](docs/12-OPERACAO-E-RECUPERACAO.md) | rotina, backup, restauração, rollback e incidentes |
| [13 — Repasse entre as partes](docs/13-REPASSE-ENTRE-AS-PARTES.md) | relatório de repasse do painel |
| [14 — Subida em produção](docs/14-SUBIDA-EM-PRODUCAO.md) | **passo a passo e checklist para publicar no domínio próprio** |
| [Guia de implementação](docs/GUIA-DE-IMPLEMENTACAO.md) | regras de etapa e de ambiente |
| [AGENTS.md](AGENTS.md) | instruções permanentes para quem desenvolve, inclusive IA |

## Rodar localmente

Requer Node.js 22 e npm.

```bash
npm ci
cp .dev.vars.example .dev.vars   # só local; valores vazios funcionam no modo local
npm run check                    # tipos, lint, testes unitários e SQL, build
npm run db:local && npm run db:seed
npm run api:dev                  # app + API em http://127.0.0.1:8787 com dados fictícios
npm run test:e2e                 # Playwright (sobe o próprio servidor na porta 8788)
```

No modo local, e-mails ficam gravados na tabela `outbox` do banco local (nada é enviado), o anti-robô é dispensado e o Asaas usa sempre o sandbox. Nunca usar credenciais de produção em `.dev.vars`.

## Ambientes

| | Local | Homologação | Produção |
|---|---|---|---|
| Configuração | `wrangler.toml` (topo) | `[env.homolog]` | `[env.production]` |
| Banco | D1 local | `clube-role-homolog` | `clube-role-prod` |
| Asaas | sandbox | sandbox | real |
| Publicação | — | Actions → "Publicar homologação" (manual) | Actions → "Publicar PRODUÇÃO" (manual, só `main`, frase de confirmação, com autorização) |

Contas Cloudflare, GitHub, domínio e Asaas são exclusivos deste projeto (DEC-BASE-01 a 03).

## Regras do repositório

- **Repositório público até antes do lançamento** (DEC-BASE-08): nada de segredos, dados reais, preços, percentuais, estratégia comercial ou documentos internos no Git. Valores comerciais são configurados no painel.
- Nenhuma publicação sem autorização do proprietário. Migrations sempre aditivas.
- Branches curtas, PR com CI verde ([CONTRIBUTING.md](CONTRIBUTING.md)). Vulnerabilidades: [SECURITY.md](SECURITY.md).
