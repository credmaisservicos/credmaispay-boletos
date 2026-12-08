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
- Build: `pnpm.cmd build`
- Tudo: `pnpm.cmd check` (lint, tipos e build)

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

> **Mudança de servidor em 08/12/2026.** A produção está em `200.141.19.239` (alias SSH `anotacred-vps`), projeto **Crediario** do Coolify desse servidor: serviços **Banco e API** (`8hecdzp8gvo3zmkrjfkaxtqb`), **Site** (`x9b64rxmrc4pq6e6smuakwiv`) e **WhatsApp** (`trh9n9wqmt6gxhryunppchjx`). Dados, ambientes privados, `cron.sh` e `backup.sh` ficam em `/opt/crediario`. Este bloco prevalece sobre os itens abaixo que citam `credmais-vps`, e os scripts de `deploy/release/` ainda precisam ser adaptados ao servidor novo.
> O servidor é dividido com AnotaCred, NexaProspect e outros: não toque neles. A entrada pública é `/data/coolify/proxy/dynamic/crediario.yaml`, com o `coolify-proxy` ligado à rede `crediario_edge`.
> Na VPS antiga (`credmais-vps`) o Crediário está parado e só há uma ponte de rotas até o DNS mudar. Nunca religue o Supabase antigo: ele usa os segredos públicos de exemplo.


- Repositório: `credmaisservicos/credmaispay-boletos` (conta GitHub `credmaisservicos`). Use `C:\Users\lopes\dev-tools\project-contexts\ghp.cmd -Account credmaisservicos` para o `gh`.
- VPS pelo alias SSH `credmais-vps`. Os recursos de produção ficam no Coolify: projeto `Crediario`, app UUID `vdyr7lx96nydsyuou9mep4tl`, Supabase UUID `g4qjjcw8brfjf5sfinmjmzzq`; `CredMaisApp` usa o Supabase `whdupw3olnskc67lef4roqca`; `CredMaisPay` usa `p021zeuy6cqc1hksatpmau9x`. Os dados persistentes continuam nos bind mounts anteriores; não mova nem apague `/etc/easypanel/projects/{crediario,credmaisapp}/.../volumes` ou `/opt/credmaispay-supabase/volumes`. Compose e arquivos de ambiente privados ficam em `/opt/coolify-migration/`.
- Homologação continua no Easypanel `crediario_staging` (app em `/opt/crediario-staging`, banco `crediario_staging-db-1`). O Easypanel Traefik continua como proxy de entrada compartilhado nas portas 80/443 para manter os demais domínios; não o pare nem troque a configuração global. A gestão dos quatro recursos de produção acima é pelo Coolify.
- Hosts: `adminboletos.sejacredmais.com` (operador), `crediario.sejacredmais.com` (loja), `api.sejacredmais.com` (Supabase).
- As rotas do projeto (`/etc/easypanel/traefik/config/crediario.yaml`) só aceitam conexões vindas do Cloudflare (middleware `cloudflare-only`, `ipAllowList`). O acesso direto ao IP do servidor responde 403, o que protege `cf-connecting-ip` usado nos limites de login e no IP do aceite. Se o Cloudflare mudar as faixas (https://www.cloudflare.com/ips/), atualize o middleware. O firewall do servidor está inativo e o servidor é compartilhado: não o ligue sem avaliar os outros projetos.
- Verificação em duas etapas só por WhatsApp (decisão do usuário em 2026-12-08; se o WhatsApp cair, ninguém entra: reconecte com `/opt/crediario/whatsapp-qr.sh` no servidor, que devolve o QR code sem passar pelo painel): fator de telefone do Supabase Auth com Send SMS hook (`/api/webhooks/auth-sms`). A configuração ativa do Auth está em `/opt/coolify-migration/crediario/crediario_supabase/auth.env`; o valor correspondente também está em `AUTH_SMS_HOOK_SECRET` no `/opt/crediario-boletos/app.env`. Atualize a configuração de origem e o arquivo privado correspondente, depois faça deploy do serviço `auth` no Coolify; o Easypanel não controla mais esse contêiner.
- Publicação (decisão do usuário em 2026-11-25: **não usar mais GitHub Actions**): rode `pnpm build` localmente com os dois `NEXT_PUBLIC_*` públicos lidos do contêiner do app e envie `.next/standalone` (links materializados), `.next/static` e `public` com sha256. No VPS, gere uma imagem só por cópia `FROM crediario-boletos:release-<atual>` (mantém o `node_modules` com o sharp Linux e recria o link `/app/.next/node_modules/pino-<hash>` para o pnpm). Valide em contêiner isolado (`verify-candidate.sh`) e ative com tag de rollback e saúde (`activate.sh`), que dispara o deploy pelo recurso de app do Coolify. Cron, backup e migrations localizam contêineres pelos UUIDs/labels do Coolify. Os scripts versionados ficam em `deploy/release/`. O empacotamento por cópia exige o mesmo lockfile. Não compile no VPS.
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
