# Release `b1aa2a5ea573`

## Identificação

- Commit: `b1aa2a5ea573bc0f8b73055f82e14d60cda3f959` (PR #88: redesenho do painel admin e marca CredCompras)
- Imagem: `crediario-boletos:release-b1aa2a5ea573` (`sha256:a631ecf0e3bbcd96588a841642ee897fc39a84adad7ed7643b179622a60432e2`)
- Imagem base: `crediario-boletos:release-cf269edf12db` (`sha256:f0a08d656c0d493d8dfd24a590ce2dadf0d16d8ca998a109e3756c9c1637721d`)
- SHA-256 do pacote: `e06a3f9689c780240f5f13e4b26d6dbaed88689c05eff26c2966b0c0146c45e6`
- `BUILD_ID`: `nvvi8Y6-dt_2zn6Tu63ur`
- Migration: `202612160546_credcompras_name.sql` (SHA-256 `ee5c405b54c534cb18709140b10edaeeca76493448640858e02d719d9fd45355`).

## Conteúdo

- Painel admin com a identidade CredCompras: cores da marca, Lexend e Public Sans, texto mínimo de 12 px, sem caixa-alta, um botão principal por cabeçalho e largura única nas telas.
- Análise: seletor de documentos, dados do cliente, nota interna e histórico do CPF reorganizados. Ficha da solicitação com uma linha por documento e problema marcado em janela.
- Nome CredMaisPay trocado por CredCompras em telas, e-mails, PDFs, documentação da API e nas quatro funções do banco que geravam o nome. Logos antigos trocados por ícone e nome. O cabeçalho `X-CredMaisPay-Signature` dos webhooks foi mantido.

## Validação

- ESLint, typecheck e build de produção aprovados. Testes Node: 1859 de 1862; as 3 falhas (`operator-finance-alerts`, `module-completeness`) já ocorriam no `main` anterior.
- Testes SQL não rodaram (sem banco isolado local). A migration foi ensaiada no banco de produção dentro de transação revertida: as quatro funções foram recriadas e nenhuma manteve o nome antigo.
- Candidato isolado: logins e CSS dos hosts novos e antigos, site, portal do cliente e prévias aprovados.

## Produção

- Rotinas pausadas às 02:58:50 UTC e retomadas às 02:59:12 UTC de 2026-12-17.
- Backup antes da migration: `/opt/crediario/backups/pre-b1aa2a5ea573-20261217T025850Z.sql.gz`, SHA-256 `4268b475abc703cad5a375eec2fd2a0e0942934f000eb63fb583ac8ff719056c`.
- Migration registrada em `ops.applied_migrations` (257 registros; última `202612160546`).
- Ativado às 02:59:12 UTC. App `healthy`, `/api/ready` `{"ready":true}`, `BUILD_ID` igual ao manifesto. Hosts novos e aliases, portal, site, OpenAPI e rejeição anônima da API conferidos.
- Rollback: `crediario-boletos:rollback-pre-b1aa2a5ea573` (imagem anterior `sha256:f0a08d656c0d…`).

## Pendências

- Conferência em celular (390 px) e das telas que dependem de um registro específico (consulta, perfil do CPF, chamado).
- Aviso do React de campo com `value` sem `onChange`, anterior a este release.
