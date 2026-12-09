# Clube do Rolê — fundação de desenvolvimento

**Estado:** kit inicial para revisão; não é um produto pronto, nem possui infraestrutura remota provisionada. Nenhuma política comercial foi implementada como definitiva.

## Início
1. Leia [estado atual](docs/00-ESTADO-ATUAL.md), [guia de implementação](docs/GUIA-DE-IMPLEMENTACAO.md) e [instruções para agentes](AGENTS.md).
2. Use Node.js 22 LTS ou versão LTS compatível e npm. Execute `npm install` (primeira instalação: revisar versões e gerar package-lock.json), `npm run check` e `npm run test:e2e` após `npx playwright install chromium`.
3. Interface local: `npm run dev`. API local: `npm run db:local`, depois `npm run api:dev`. Copie .dev.vars.example para .dev.vars somente localmente, substituindo valores vazios por segredos de teste; nunca use credenciais de produção.
4. O endpoint Asaas apenas recebe e persiste metadados autenticados no inbox, sem conceder acesso. O cliente de consulta é somente leitura, fixo no Sandbox por enquanto.
5. As fixtures são integralmente fictícias. O exemplo SQL de resgate é um laboratório, não uma migration de negócio.

## Seis pacotes
| Pacote | Localização |
|---|---|
| Fundação técnica | src/worker, src/web, wrangler.toml, migrations/ |
| Segurança e qualidade | src/core, tests/, SECURITY.md, docs/02-SEGURANCA.md |
| Documentação e agentes | docs/, AGENTS.md, CLAUDE.md |
| Asaas | src/worker/asaas.ts, docs/04-ASAAS.md |
| Fundação visual | src/web/, docs/05-DESIGN.md |
| Simulação | fixtures/, tests/, scripts/ |

Não há deploy automático. A conta Cloudflare, domínio, banco e segredos devem ser exclusivos deste projeto. Configure homologação e produção apenas após as decisões e gates. Não reutilize dados, código privado ou credenciais de outros projetos.

**Visibilidade aprovada (09/12/2026):** manter público durante desenvolvimento e homologação para aproveitar GitHub Actions em runners padrão; tornar privado antes da publicação comercial. A privacidade posterior não revoga cópias anteriores. Não inserir dados reais, segredos, estratégias ou documentos comerciais confidenciais; utilizar versões sanitizadas e manter materiais integrais fora do Git público. Não há autorização para produção.
