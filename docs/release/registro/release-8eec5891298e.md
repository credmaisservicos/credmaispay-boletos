# Release `8eec5891298e`

## Identificação

- Commit: `8eec5891298e24b43499649a6816330920ad9938` (PR #92: aceite simplificado e pendências dos painéis)
- Imagem: `crediario-boletos:release-8eec5891298e` (`sha256:148df5d20e13129b902d4b1e5e58761fd74799a657d9adc0b60d169e0a299341`)
- Imagem base: `crediario-boletos:release-ea05b93a13f8` (`sha256:f437ed170215e79fe03d5f57f5221c144aca634c346e738a379ca00f70de73f8`)
- SHA-256 do pacote: `f32d02a8254014a7c07d45e3224ad5f22c52f1af0eb2882190f6c06af3031587`
- `BUILD_ID`: `BbTdW8RWzqlmIESa0YO4X`
- Migrations: nenhuma.

## Validação

- ESLint, typecheck e build de produção aprovados. Testes Node: 1862 de 1862.
- Capturas em 1920 e 390 px das telas do operador com registro na URL (solicitação, chamado, cadastro de loja, perfil do CPF, loja, consulta) e das principais filas, sem rolagem lateral.
- Candidato isolado: logins e CSS dos hosts, site, portal e prévias aprovados.

## Produção

- Rotinas pausadas às 05:13:20 UTC e retomadas às 05:13:42 UTC de 2026-12-17.
- Ativado às 05:13:42 UTC. App `healthy`, `/api/ready` `{"ready":true}`, `BUILD_ID` igual ao manifesto; preflight de hosts, portal, site, OpenAPI e rejeição anônima da API aprovado.
- Rollback: `crediario-boletos:rollback-pre-8eec5891298e` (imagem anterior `sha256:f437ed170215…`).
