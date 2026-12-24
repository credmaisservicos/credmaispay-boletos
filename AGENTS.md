# CredMaisPay Boletos

## Produto e stack

- Produto e escopo: `PRODUCT.md`.
- Stack: Next.js 16.4, React 19, TypeScript, Tailwind 4, pnpm 12. Supabase auto-hospedado (Postgres com RLS, Auth, Storage, Realtime). Migrations em `supabase/migrations/`.
- Este Next.js tem mudanças incompatíveis com versões antigas: leia o guia relevante em `node_modules/next/dist/docs/` antes de mexer em APIs do framework.

## Comandos

No PowerShell use `pnpm.cmd` (o shim `pnpm` pode rodar o lint na raiz e dar falsos erros).

- Instalar: `pnpm.cmd install`
- Desenvolver: `pnpm.cmd dev` (sem Supabase configurado abre painéis em pré-visualização com dados fictícios; não há `.env.local` versionado, só `.env.example`)
- Lint: `pnpm.cmd lint` (`eslint src`)
- Tipos: `pnpm.cmd typecheck`
- Testes: `pnpm.cmd test` (`tests/*.test.mjs`)
- Testes SQL: `scripts/run-sql-tests.sh` (CI, banco Supabase local isolado; cada `tests/db/*.sql` roda em transação revertida, `-- requires:` lista fixtures reutilizadas). Nunca contra produção.
- Definição vigente do banco: `supabase/baseline/schema.sql` (gerada; veja o README da pasta). Bancos descartáveis partem dela; produção segue aplicando `supabase/migrations/`. Índice das funções por domínio, com quem chama: `docs/arquitetura/funcoes-sql.md` (`node scripts/sql-function-index.mjs`). Funções SQL: um arquivo por função em `supabase/sql-functions/`; altere o arquivo e gere a migration com `node scripts/sql-function-files.mjs migration <nome> <schema.função>`.
- Build: `pnpm.cmd build`
- Tudo: `pnpm.cmd check` (lint, tipos e build)

**Versão 1.0 com escopo fechado desde 20/12/2026:** só entram defeitos de uso real, pedidos de loja ou operador com o problema descrito, e obrigações legais ou de segurança. Ideias vão para a revisão mensal. Veja [`docs/VERSAO-1.0.md`](docs/VERSAO-1.0.md).

Antes de iniciar uma nova feature, consulte [`docs/SAUDE-PLATAFORMA.md`](docs/SAUDE-PLATAFORMA.md) e atualize o baseline quando uma validação, pendência ou decisão de produto mudar.

## Sandbox de desenvolvimento

- Ambiente remoto autorizado: `credmais-sandbox-dev` (usuário `sandbox`, VPS exclusiva `179.197.233.78`). Código, dependências, Docker, banco, builds e testes executam lá; no Windows mantenha Orca, navegador e túnel SSH. Guia: [`deploy/sandbox/README.md`](deploy/sandbox/README.md).
- Checkout inicial: `/opt/credmais-sandbox/app`; prévia ativa: `/opt/credmais-sandbox/current`. Selecione o worktree da prévia pelo script documentado antes de validar mudanças. Uma aplicação/build pesado por vez na KVM 2.
- Banco persistente e credenciais são exclusivos de teste; SQL automatizado usa banco descartável. Não copiar dados/chaves de produção. Asaas real, bureau, mensagens externas e IA paga permanecem sem configuração até tarefa específica.
- Esta VPS pode compilar o Next.js e executar containers. A proibição de build e o fluxo de publicação abaixo continuam valendo para a VPS de produção. Instalar/configurar o sandbox não publica nem ativa mudanças em produção.

## Regras do projeto

- Isolamento multi-loja no Postgres via RLS. Toda tabela nova precisa de política de acesso. Várias unidades por dono: a unidade ativa vem do cabeçalho `x-active-store` por requisição (nunca de estado da conta); nova consulta ao banco deve usar `private.current_store_id()` e nunca o `store_id` do vínculo (`docs/multiple-units.md`).
- Use `requireRole()` nas páginas e valide o papel de novo em cada Server Action e rota. Nunca confie no menu nem em UUID vindo do navegador.
- A chave secreta do Supabase (`SUPABASE_SECRET_KEY`) só vai no servidor, e só depois de confirmar o acesso com a sessão do usuário ou o token. Nenhum segredo em `NEXT_PUBLIC_*`.
- Dinheiro em centavos inteiros; percentuais em basis points. A decisão guarda a taxa aplicada e o total exato.
- Documentos de crédito ficam em bucket privado e só são exibidos pela rota autorizada, com URL assinada curta e auditoria.
- Decisão de crédito é humana. Exceção: aprovação automática de casos fáceis, desligada por padrão e ligada só por administrador. O parecer da IA é só sugestão e nunca recusa nem bloqueia. Não adicione recusa automática, pontuação ou bloqueio sem decisão de produto.
- Consulta de bureau só no produto definido, com confirmação de finalidade (LGPD); resultados nunca vão para a IA.
- Os painéis da loja e do operador são separados e nunca se cruzam.
- Frontend: siga `docs/arquitetura/frontend.md` (tokens, componentes, CSS de página sem `html:root`/`!important`, desenho para 1440–1920 px) e valide mudanças visuais com `node scripts/visual-snapshots.mjs`.
- Mudanças de banco entram em migration. Em produção: backup (`pg_dumpall`) antes e aplicação com `psql -v ON_ERROR_STOP=1 --single-transaction`.

## Produção e infraestrutura

> **Produção na VPS nova (08/12/2026).** O endereço é `200.141.19.239`, acessado pelo alias SSH confirmado `credmais-vps`. O projeto **Crediario** no Coolify inclui Banco e API (`8hecdzp8gvo3zmkrjfkaxtqb`), Site (`x9b64rxmrc4pq6e6smuakwiv`) e WhatsApp (`trh9n9wqmt6gxhryunppchjx`). Dados, ambiente privado, cron e backups ficam em `/opt/crediario`; o Compose do app fica em `/data/coolify/services/x9b64rxmrc4pq6e6smuakwiv`.
> O servidor é compartilhado com AnotaCred, NexaProspect e outros projetos. Não os altere. O proxy e as rotas do Crediário ficam em `/data/coolify/proxy/dynamic/crediario.yaml`, na rede `crediario_edge`. Não há staging separado.
> A VPS anterior está desativada e não deve ser usada para produção. Nunca religue o Supabase antigo: ele usa segredos públicos de exemplo.


- Repositório: `credmaisservicos/credmaispay-boletos` (conta GitHub `credmaisservicos`). Use `C:\Users\lopes\dev-tools\project-contexts\ghp.cmd -Account credmaisservicos` para o `gh`.
- VPS pelo alias SSH `credmais-vps`, Hostinger srv2076854 (200.141.19.239), Coolify 4.7.10. Projeto Crediario: app service UUID `x9b64rxmrc4pq6e6smuakwiv`, Supabase UUID `8hecdzp8gvo3zmkrjfkaxtqb`; Compose do app em `/data/coolify/services/x9b64rxmrc4pq6e6smuakwiv`. Os demais projetos ficam fora do escopo.
- A VPS nova não tem staging separado. Valide a imagem candidata isoladamente e, com autorização explícita para produção, registre o digest em production-approved.txt; migrations e ativação exigem esse arquivo. Não use recursos dos projetos vizinhos para simular staging.
- Hosts: `credcompras.com` (site), `admin.credcompras.com` (operador), `loja.credcompras.com` (loja), `cliente.credcompras.com` (cliente) e `api.credcompras.com` (Supabase e API de parceiros). `adminboletos.sejacredmais.com`, `crediario.sejacredmais.com` e `api.sejacredmais.com` permanecem como aliases.
- As rotas públicas do Crediário passam pelo proxy do Coolify e Cloudflare. Desde 23/12/2026 as portas 8000 (painel Coolify), 6001–6002 (tempo real do Coolify) e 8080 (Traefik) ficam fechadas para a internet pelo serviço `edge-admin-ports` (regras em `DOCKER-USER` e `INPUT`, IPv4 e IPv6; script `/usr/local/sbin/edge-admin-ports.sh`, `remove` desfaz). Abra o Coolify por túnel: `ssh -L 8000:127.0.0.1:8000 credmais-vps` e `http://localhost:8000`. O UFW segue inativo (o Docker passa por cima dele) e o servidor é compartilhado: qualquer mudança no firewall exige avaliar os demais projetos.
- Verificação em duas etapas só por WhatsApp (decisão do usuário em 2026-12-08; se o WhatsApp cair, ninguém entra: reconecte com `/opt/crediario/whatsapp-qr.sh` no servidor, que devolve o QR code sem passar pelo painel): fator de telefone do Supabase Auth com Send SMS hook (`/api/webhooks/auth-sms`). A configuração ativa do Auth está no projeto Crediario do Coolify; o valor correspondente fica em `/opt/crediario/app/app.live.env`. Atualize a configuração de origem e o arquivo privado correspondente, depois faça deploy do serviço `auth` no Coolify.
- Publicação (decisão do usuário em 2026-11-25: não usar GitHub Actions): rode `pnpm build` no checkout limpo e com `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `PUBLIC_SITE_URL` e `PUBLIC_API_URL` configurados. Use os hosts canônicos da produção; empacote `.next/standalone`, `.next/static` e `public` com sha256. Monte a imagem por cópia FROM `crediario-boletos:release-<base>`, valide candidato isolado, preserve a imagem de rollback e confira a saúde. Não compile na VPS.
- Antes de publicar, rode `git fetch` e confirme que o SHA validado está em `main`. Siga [o fluxo de publicação](docs/arquitetura/backend-e-deploy.md) e [os comandos do release](deploy/release/README.md). Aplique migrations e altere produção no escopo da autorização abaixo.
- Autorização contínua do usuário (2026-11-06): ao concluir alterações e as validações necessárias, faça o deploy automaticamente. Não peça confirmação de publicação novamente; mantenha o artefato do mesmo commit, rollback e conferência de saúde.
- Gestão pelo agente (autorização do usuário em 2026-12-03): em tarefas de código, conduza o fluxo completo no GitHub — branch a partir de `main`, implementação, validações e revisão exigidas, commit, push e integração em `main` — usando o helper GitHub indicado acima. Preserve alterações locais não relacionadas. Depois, execute o release documentado e o deploy automático autorizado; não use GitHub Actions.

## Conduta

- Leia o código e as instruções antes de editar. Faça a menor alteração completa, reutilizando padrões existentes.
- Não use WSL neste computador: provoca lentidão e travamentos. Não inicie Docker Desktop com backend WSL. Para containers deste projeto, use a VPS somente dentro do projeto `crediario` e no escopo autorizado.
- Não inicie emuladores Android, QEMU ou outras máquinas virtuais neste computador. Eles provocam lentidão e travamentos. Para QA web, use o navegador e feche as abas de teste ao terminar; testes em dispositivo real dependem de disponibilidade, sem iniciar emulador.
- Preserve alterações locais, validações, tratamento de erro, segurança e acessibilidade.
- Não trate suposição como fato nem integração pendente como resultado simulado. O Asaas é o único provedor financeiro. A emissão, a baixa e os repasses reais só estão homologados depois de validar conta, credenciais e webhook; ausência de configuração nunca pode produzir resultado simulado.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
