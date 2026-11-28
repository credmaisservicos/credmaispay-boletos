# Publicação 6eb139a184e5 em 28/11/2026

O commit `6eb139a184e5d8c8a826429e38b8e2701dd73e1e` está em `main` e na tag `release-6eb139a184e5`. A mesma imagem está ativa em homologação e produção.

| Evidência | Valor |
| --- | --- |
| Versão anterior | `6387add79f794b8d5b3eb92f1890c42dcc6581f4` |
| Base Linux conferida | `8d4af7012aa983a981d868d78f0db569acbec381` |
| SHA-256 do pacote do build local | `6b1506e80351e3249951dd0471b8e76bdc145cd8e00fe791372ab01c5268858c` |
| Imagem ativa | `sha256:27aa18b73006ca42608a14e95d0f92e5582c8e19d398de72029543b099c86081` |
| Ativação em homologação | 10h54min21s de Brasília |
| Ativação em produção | 11h02min05s de Brasília |
| Migration `202611280498_restrict_operator_cpf_registers.sql` | `1d162703ccdad57f77fc7246885d90e227420f3345a4b51beae75a19342ef77d` |
| Imagem de reversão verificada | `sha256:890fc51f38f2807f835ba6cefa71f117495465b70ac254cfe932594ddd8c2aab` |
| SHA-256 do arquivo de reversão | `d82f3090e4547a61a3c8fb2df90a806b95225dfc3ae008685c1042195caa2d74` |

## Validação

- No banco de homologação, o teste comprovou a leitura original pelo Financeiro e a recusa após a migration. Em nova transação sobre a versão ativa, a Análise continuou acessando os quatro cadastros e a loja consultou a oferta da própria unidade pela rotina autorizada. As transações de teste foram revertidas.
- No Chromium e com MFA nativo, o Financeiro recebeu a recusa para as duas páginas, viu o CPF mascarado na consulta em sequência e manteve Conciliação. A Análise e a Administração abriram os cadastros e viram a ficha sintética. Os vínculos e sessões de teste foram desativados. [Matriz de papéis](../../qa/matriz-papeis.md#cadastros-de-crédito-em-28112026)
- Lint, tipos, build e 1.779 de 1.779 testes Node passaram. A suíte em Postgres descartável aplicou 485 migrations e passou em 252 de 252 arquivos SQL. O Git confirmou que os testes e as migrations eram idênticos entre a revisão usada nessa suíte e o commit publicado.
- O mesmo artefato conferido foi usado nos dois ambientes. Os backups prévios foram validados e os agendadores foram retomados. A imagem anterior iniciou em contêiner isolado com o banco de homologação já migrado e passou em prontidão, login e proteção de página. O arquivo de reversão foi verificado e a imagem recebeu a tag de rollback.
- As quatro políticas novas estão ativas nos dois bancos. Os 211 recibos por banco coincidem com os blobs do commit. A prontidão interna retornou HTTP 200. Os painéis públicos responderam manutenção HTTP 503 e a API anônima respondeu HTTP 401.

## Espaço de publicação

Vinte expansões de builds antigos foram arquivadas com conferência do conteúdo. Os recibos registraram 1.120.374.784 bytes recuperados. Os backups e arquivos de reversão foram preservados. A partição tinha 692 MiB livres após a publicação.
