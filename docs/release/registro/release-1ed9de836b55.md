# Publicação 1ed9de836b55

- **Commit/tag:** `1ed9de836b55c54e515573f6de44db1878e55f53` / `release-1ed9de836b55`.
- **App:** `crediario-boletos:release-1ed9de836b55`, imagem `sha256:e294513c1e5f9cb2e3ad36cfdffce993bfda5e9607c197c75b797c494bfedecf`; base `crediario-boletos:release-36ff5a8de44d`, imagem `sha256:2c6cd325fc94e4fa169ec1218a6178b8608b0d8018bb5f44f13211ea8c5edc0e`. `BUILD_ID`: `l498eUWrUk-OFfS_E9l0S8df67e60ab36052c3f414321112c8779809f23eba7440183dbc1774262b1845f`.
- **Pacote:** SHA-256 `0bd2ad29a4196983ceb337876983a48910c02a683e7096cd989afdd76040f467`. Lockfile sem mudanças. Nenhuma migration incluída.
- **Worker UniFace:** mantido em `crediario-vision:36ff5a8de44d`, imagem `sha256:14edc350f7ad230525c32bda59d931d2e9ac559763ab56f1ed77926e82f2bb3a`.
- **Validação:** build Next.js e TypeScript concluídos. O candidato isolado passou na verificação de hash, login/CSS dos dois hosts e prévias de `/operador/saude`, `/operador/painel`, `/loja` e `/rua`. O preflight confirmou acesso anônimo bloqueado na API com HTTP 401.
- **Produção:** Coolify no Hostinger `srv2076854`. Cron pausado às `2026-12-10T00:40:21Z`; app ativado e saudável às `00:40:35Z`; cron retomado às `00:40:36Z`. `/api/ready` e os logins públicos responderam HTTP 200 após a ativação; `api.sejacredmais.com/rest/v1/` retornou HTTP 401 sem credenciais. O ledger do banco permaneceu na versão `202612090543`.
- **Backup/rollback:** snapshot pré-release em `/opt/crediario/backups/pre-1ed9de836b55-20261210T004022Z.sql.gz`, SHA-256 `6b5e718c54a89fe3c5a49abbe5f2bce9c8f1c86fe5c2f6201e5a26b9d2cf64e4`; verificados gzip e checksum. Tag `crediario-boletos:rollback-pre-1ed9de836b55` aponta para a imagem anterior; arquivo de rollback verificado pelo `activate.sh`.
- **Pendências:** backups externos seguem sem configuração. O painel Coolify ainda responde em HTTP na porta 8000; não autenticar por esse endereço até configurar acesso HTTPS e restringir a porta de forma compatível com os outros projetos do host.
