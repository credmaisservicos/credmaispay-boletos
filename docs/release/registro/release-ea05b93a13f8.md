# Release `ea05b93a13f8`

## Identificação

- Commit: `ea05b93a13f8779c21878533b6a30c66a411bd1a` (PR #90: acabamento do Chronicle no painel da loja)
- Imagem: `crediario-boletos:release-ea05b93a13f8` (`sha256:f437ed170215e79fe03d5f57f5221c144aca634c346e738a379ca00f70de73f8`)
- Imagem base: `crediario-boletos:release-b1aa2a5ea573` (`sha256:a631ecf0e3bbcd96588a841642ee897fc39a84adad7ed7643b179622a60432e2`)
- SHA-256 do pacote: `d568795bf417da1c4304875da64271a3a6aa44a49c0ae79cdd34ef9a48b55ba6`
- `BUILD_ID`: `Ue9IVtBxnsMc022ZUSqXd`
- Migrations: nenhuma.

## Validação

- ESLint, typecheck e build de produção aprovados. Testes Node: 1859 de 1862; as 3 falhas já ocorriam antes.
- Capturas de 13 telas da loja em 1920 e 390 px conferidas no servidor de desenvolvimento.
- Candidato isolado: logins e CSS dos hosts, site, portal e prévias aprovados.

## Produção

- Rotinas pausadas às 03:32:18 UTC e retomadas às 03:32:39 UTC de 2026-12-17.
- Ativado às 03:32:39 UTC. App `healthy`, `/api/ready` `{"ready":true}`, `BUILD_ID` igual ao manifesto; preflight de hosts, portal, site, OpenAPI e rejeição anônima da API aprovado.
- Rollback: `crediario-boletos:rollback-pre-ea05b93a13f8` (imagem anterior `sha256:a631ecf0e3bb…`).
