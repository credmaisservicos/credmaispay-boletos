# Sandbox remoto CredMaisPay

VPS exclusiva de desenvolvimento: `srv2261658`, IP `179.197.233.78`, Ubuntu 24.04 x86_64, 2 vCPU, 8 GB RAM e 2 GB swap. Produção continua em `credmais-vps` (`200.141.19.239`).

## Acessar e trabalhar

No Windows, `ssh credmais-sandbox-dev` entra como `sandbox` (sudo disponível). `credmais-sandbox` é o acesso administrativo root. As chaves ficam fora do repositório.

O checkout principal fica em `/opt/credmais-sandbox/app`. Código, dependências, banco, testes e build executam na VPS. É possível continuar com o Codex já autenticado no Orca local e executar comandos remotos por SSH, sem outro login. Para executar o próprio agente no servidor, é necessário autenticar a conta naquele host; não copiar todo o diretório de configuração local nem habilitar cobrança por API.

Para abrir a aplicação e os serviços no navegador local, mantenha este comando em um terminal:

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:3100:127.0.0.1:3100 -L 127.0.0.1:54321:127.0.0.1:54321 -L 127.0.0.1:54324:127.0.0.1:54324 credmais-sandbox-dev
```

- Aplicação: `http://127.0.0.1:3100`
- API Supabase: `http://127.0.0.1:54321`
- Caixa de e-mails de teste: `http://127.0.0.1:54324`

O túnel da aplicação e o da API precisam estar ativos juntos. Não publique essas portas na Internet.

## Domínio HTTPS do sandbox

A prévia de QA usa `qa.credcompras.com` (site), `qa-admin.credcompras.com` (operador), `qa-loja.credcompras.com` (loja), `qa-cliente.credcompras.com` (cliente) e `qa-api.credcompras.com` (Supabase e API de parceiros). Todos apontam somente para a VPS sandbox `179.197.233.78`; os hosts de produção nunca são usados em QA.

Na zona DNS do Cloudflare, crie registros A para `qa`, `qa-admin`, `qa-loja`, `qa-cliente` e `qa-api`, todos para `179.197.233.78`, com proxy desativado para validação e emissão TLS do Caddy. Ao migrar os nameservers no registrador, preserve os registros MX e TXT e configure os hosts de produção em separado, com proxy Cloudflare ativo. Não direcione `credcompras.com`, `admin.credcompras.com`, `loja.credcompras.com`, `cliente.credcompras.com` ou `api.credcompras.com` ao sandbox.

Depois que os cinco nomes QA resolverem para a VPS, rode como root no sandbox:

```bash
bash /opt/credmais-sandbox/current/deploy/sandbox/enable-domain.sh
```

O script valida DNS e o marcador do sandbox, instala Caddy se necessário, publica os hosts QA por HTTPS e abre no UFW apenas 80/443. O app Next recebe site, loja, operador e cliente pela porta 3200; no host `qa-api`, `/api/v1/*` vai para Next e os caminhos Supabase continuam no gateway da porta 54321. O script ajusta URLs privadas e públicas, reinicia Auth/API e cria a prévia pública. O `r`next dev` na porta 3100 continua só em loopback. Postgres e Mailpit não são publicados. Caddy emite e renova os certificados TLS.

Depois de novas mudanças no código, atualize a prévia pública:

```bash
cd /opt/credmais-sandbox/current
bash deploy/sandbox/refresh-public-preview.sh
```

O script para os dois servidores durante o build, sobe primeiro a prévia pública e só então restaura o servidor de desenvolvimento. Se o build falhar, inicia novamente o serviço de desenvolvimento; a prévia pública permanece parada até um build válido.

## Contas de teste

`deploy/sandbox/seed.mjs` cria um operador administrador e um responsável de loja com senhas aleatórias, guardadas em `/opt/credmais-sandbox/private/accounts.json` (modo 600). Consulte as senhas no próprio terminal; não as coloque em commits ou conversas. Os e-mails são `qa-sandbox-admin@example.com` e `qa-sandbox-loja@example.com`.

Os números fictícios `+15555550100` e `+15555550101` usam códigos aleatórios do MFA nativo. O hook exclusivo `sandbox_ops.capture_sms` guarda os códigos numa tabela privada, sem enviá-los a um provedor, e limpa entradas com mais de dez minutos a cada novo envio. Consulte o código no terminal do servidor com `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -c 'select phone,code,created_at from sandbox_ops.sms_outbox order by created_at desc limit 2'`. A validade do código continua sendo conferida pelo Auth. Não exponha os códigos em logs ou conversas. Outros telefones são recusados pelo hook.

## Comandos na VPS

```bash
cd /opt/credmais-sandbox/app
pnpm lint
pnpm typecheck
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-concurrency=2 tests/*.test.mjs
bash /opt/credmais-sandbox/check.sh
sudo systemctl status credmais-sandbox-app
sudo journalctl -u credmais-sandbox-app -n 30 --no-pager
```

O check completo serializa as validações e executa os testes SQL num PostgreSQL 16 nativo descartável, com o shim de Auth/Storage já existente no projeto. Essa prova é diferente de testar o Supabase completo. O banco persistente usa os serviços reais de Auth/Storage/Realtime e PostgreSQL 17; as migrations também são aplicadas nele. O check para o servidor de desenvolvimento antes do build e o reinicia ao terminar, inclusive se o build falhar.

### Checagens e pacotes sem carga no PC

- `bash deploy/sandbox/remote-check.sh "<comando>"` (Git Bash no Windows; `bash` puro é WSL, proibido): envia o diff da branch e os arquivos não versionados para o worktree `/opt/credmais-sandbox/worktrees/agent-check` e roda o comando lá, um por vez (`flock`). Ex.: `"pnpm typecheck && pnpm test"`. Suíte SQL completa: `PG_BIN=/usr/lib/postgresql/16/bin PG_MODULES=/opt/credmais-sandbox/tools/node_modules node scripts/run-sql-tests-local.mjs`, em segundo plano com `setsid nohup` (a SSH cai em ~9 min).
- `bash deploy/sandbox/build-release.sh <sha da main> <sha ativo> <digest ativo> [full]` (na VPS): monta o pacote de produção em `/opt/credmais-sandbox/artifacts/candidate-<sha8>`, parando o app do sandbox durante o build. Depois envie com `scp -3` para `/opt/crediario/releases/<sha12>` (nome com exatamente 12 caracteres) e siga [`deploy/release/README.md`](../release/README.md).

Para aplicar migrations novas ao banco persistente de sandbox:

```bash
python3 /opt/credmais-sandbox/migrate.py
```

O aplicador verifica hostname e marcador `/opt/credmais-sandbox/SANDBOX`, usa apenas `127.0.0.1:54322`, aplica cada arquivo em transação e registra nome/hash. Recusa um arquivo já aplicado cujo conteúdo mudou. Não executa SQL em produção.

## Orca e branches

`orca.yaml` define a receita **CredMais Sandbox (VPS)**. O launcher PowerShell valida SSH e devolve a conexão, incluindo as três portas encaminhadas. A receita usa a VPS existente; excluir/dormir um workspace não exclui a máquina nem os dados. Por isso `destroy: none` é intencional. O arquivo precisa estar no checkout principal do projeto no Windows para aparecer no seletor do Orca.

O hook `deploy/sandbox/setup-worktree.mjs` só chama o instalador Linux no hostname do sandbox; no Windows termina sem iniciar WSL ou serviços. Ele instala as dependências do lockfile e associa o ambiente privado em cada worktree remoto. Na KVM 2, mantenha apenas uma aplicação em desenvolvimento ativa por vez. Os worktrees compartilham o banco persistente de sandbox; use os testes SQL descartáveis para testes independentes.

Para selecionar qual branch aparece na porta 3100, execute no worktree remoto `bash deploy/sandbox/select-worktree.sh "$PWD"`. A seleção valida o repositório e a configuração, troca o link `/opt/credmais-sandbox/current` e reinicia a prévia. O checkout inicial é `/opt/credmais-sandbox/app`. Confira o caminho/branch informado antes de validar a tela.

## Isolamento e manutenção

- Segredos e configuração: `/opt/credmais-sandbox/private`, fora do Git. `.env.local` aponta para `private/app.env`.
- Asaas começa desligado, com ambiente `sandbox`. WhatsApp real, e-mail externo, bureau e IA paga não estão configurados. A ausência deles deve continuar aparecendo como indisponível.
- Docker publica os serviços apenas em loopback pela rede `credmais_sandbox`. SSH é o único acesso externo necessário.
- Node 24.22.0, pnpm 12.14.0 e Codex CLI 0.172.0 seguem o ambiente já usado no projeto. Supabase CLI 3.1.0 segue o workflow SQL arquivado; atualização de ferramentas é uma tarefa explícita.
- `bootstrap-host.sh`, `install-tools.sh` e `prepare-repository.sh` documentam a instalação inicial. Não execute a preparação em um servidor diferente ou tente substituir um repositório sujo.
- Um build/teste pesado por vez. OCR/visão deve ser preparado e medido separadamente quando for testado.
- Não copiar banco, documentos, contatos ou chaves de produção para este ambiente.
- Backup inicial do banco: `/opt/credmais-sandbox/backups/baseline-20261210.sql.gz`, modo privado, integridade gzip/SHA-256 conferida. Gere backups com o `pg_dump` do contêiner PostgreSQL 17; o cliente nativo 16 é reservado ao executor SQL descartável. Restauração desse backup não foi ensaiada nesta instalação.

## Ordem da instalação inicial

Em uma reinstalação autorizada desta VPS: execute `bootstrap-host.sh` e `install-tools.sh` como root, cadastre no GitHub a chave pública de deploy gerada e execute `prepare-repository.sh` como `sandbox`. A preparação cria o link inicial `current` e instala a configuração com o hook SMS temporariamente desligado na primeira inicialização. Execute `start-platform.sh`, crie o marcador `SANDBOX`, execute `migrate.py`, `install-auth-hook.sh` e `configure-env.py`, reinicie a plataforma com a mesma rede/exclusões documentadas em `start-platform.sh`, instale a unidade systemd e rode `seed.mjs` com `r`node --env-file=/opt/credmais-sandbox/private/app.env`. O hook SMS precisa existir antes de tentar gerar códigos MFA. Nunca execute esses scripts na VPS de produção.

O diretório privado e os dados persistentes não devem ser substituídos ao atualizar o código. A chave GitHub instalada permite clone/fetch; o push continua pelo contexto autenticado do coordenador local até configurar uma credencial remota com esse escopo.

## Validação da instalação em 10/12/2026

- Lint, tipos, testes Node e build executados na VPS com sucesso. Geração do build: 327/327.
- 529 migrations aplicadas no banco novo. Reexecução do aplicador confirmou os hashes sem reaplicar arquivos.
- 285/285 arquivos SQL no PostgreSQL 16 descartável com shim.
- Supabase real: 284 arquivos aprovados na rodada inicial; o teste de relatório mensal passou no reteste após ajustar o prefixo da loja demonstrativa para `loja-teste-qa-sandbox`. Essa correção mantém dados QA fora dos relatórios operacionais.
- Operador e loja autenticados pelo navegador com MFA nativo, sem imprimir senhas/códigos. Página de login e caixa de e-mail responderam HTTP 200 pelo túnel.
- Doctor da receita com provisionamento aprovado. Avisos de destruição desativada são esperados para esta VPS persistente.
- O launcher de setup no Windows foi executado e não iniciou WSL nem serviços locais.

Logs sem configuração privada ficam em `/opt/credmais-sandbox/logs`: `check.log`, `sql-tests.log`, `sql-real.log`, `build.log`, `migrations.log` e `migrations-recheck.log`. Saídas de `supabase status/start`, que podem conter chaves, ficam apenas em `private/`.
