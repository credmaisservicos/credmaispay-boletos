# Publicação 2638286dae01 em 14/12/2026

Commit `2638286dae017665366733b55f5b214e7f5fda28` integrado à `main` pelo PR [#67](https://github.com/credmaisservicos/credmaispay-boletos/pull/67) e marcado como `release-2638286dae01`.

| Evidência | Valor |
| --- | --- |
| Base da imagem | `a15d760ae3b7c0688e34c3073ba9a47f763c3325` |
| SHA-256 do pacote do build local | `c0b81e3d894d8b8443dc5c6c83d484a347413cdeaed6b2f5f1145182fdbfc7ed` |
| Imagem candidata e ativa | `sha256:406c41bcf556d0f15b30338179c6d935c9776fae0c8c98c7c7e71417a9916f5f` |
| Migrations | Nenhuma |
| Backup conferido | `/opt/crediario/backups/pre-2638286dae01-20261214T233713Z.sql.gz` |
| SHA-256 do backup | `6a428d2855f1098ebc501699f6c96b4de5e38cea4efdcad951f9dd917992abaf` |
| Imagem preservada para rollback | `sha256:2dd5d96e65392e918a4b3ff766ad30bcdd520e677638c8a3645b0971d4da6f6c` |
| SHA-256 do arquivo de rollback | `15788ac28c0037669def3460a1e66fe959826bf3be5413379f401a70abf9ce9e` |
| Ativação em produção | 20h37min27s, horário de Brasília |

## Provas

- Lint e typecheck passaram. A build no sandbox compilou e gerou 328 rotas; login do operador e `/api/ready` responderam HTTP 200.
- A revisão independente não encontrou problemas concretos no JSX, acessibilidade ou responsividade.
- A validação isolada conferiu login e CSS nos hosts atuais e antigos, site, portal do cliente e prévias dos painéis. O preflight validou hosts públicos, OpenAPI e acesso anônimo do Supabase (401).
- Após a ativação, o contêiner ficou saudável. Site, logins atuais e aliases, portal e OpenAPI responderam HTTP 200; a API do Supabase sem autenticação respondeu HTTP 401; `/api/ready` respondeu `{"ready":true}`.
- A suíte Node foi executada e terminou com falhas preexistentes nas prévias de composição da decisão, também observadas em `main` limpo em validação anterior. Nenhum dos arquivos de composição foi alterado nesta publicação.
- O backup de produção e o arquivo completo da imagem anterior foram conferidos antes da troca. Não houve aplicação de migration.

## Alteração

O cabeçalho da solicitação agora agrupa a identificação, o status e as ações da fila à esquerda, com a proposta e as parcelas em um resumo compacto à direita. Abas e ações principais compartilham uma barra que quebra em linhas menores em telas estreitas. O fluxo de decisão e as permissões permanecem os mesmos.
