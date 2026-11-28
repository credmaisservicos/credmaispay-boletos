# Publicação b594801c25a1 em 28/11/2026

O commit `b594801c25a1ae15e8ce8f74d00fcf68026df498` está em `main` e na tag `release-b594801c25a1`. Os contêineres de homologação e produção executam a mesma imagem.

| Evidência | Valor |
| --- | --- |
| Imagem ativa | `sha256:d8671a288e83a60f469478baaefdcc317100046e829148731d18f4b9f89ead0d` |
| Imagem de rollback | `sha256:98e83ff47d98ef8efe73d380ff85928d4408b4b0d91ffab116937806125b518e` |
| SHA-256 do artefato de build | `19580d2c766a21c1b77805107ac6f2265f9ba5d870dc84a2bf5c2d0b9f590c5a` |
| SHA-256 do rollback compacto | `885161be12f48bb6ff2d1d4c2ca7a6f54b4ccb16490ebc6250d0af1d459c207b` |
| Ativação em homologação | 12h28min57s de Brasília |
| Ativação em produção | 12h30min43s de Brasília |

## Validação

- Na ficha da loja, o Financeiro busca clientes por nome e abre a ficha financeira pelo identificador do cadastro. Buscas protegidas por referência completa ou parcial saem do campo e deixam de consultar a lista. Análise e Administração mantêm a busca por CPF. Os lembretes abrem a ficha correspondente ao papel do operador.
- Passaram lint, tipos, build, 1.783 testes Node e a verificação da imagem isolada. Financeiro, Análise e Administração passaram no Chromium com MFA, com busca de clientes, abertura pelos lembretes, ficha, Atendimento e limpeza dos dados sintéticos. A referência parcial apontada na revisão independente tem teste de regressão.
- O build foi feito no Windows. A montagem Docker reutilizou a base Linux conferida, sem compilar o app na VPS. O release manteve os 213 recibos dos bancos e os mesmos arquivos de migrations e de testes SQL. O rollback compacto de 13.118.064 bytes foi conferido em produção e homologação, e a imagem anterior passou em um contêiner separado.
- Os backups prévios tiveram os hashes validados e os agendadores foram retomados. Os endpoints internos responderam prontidão e login. Os painéis públicos responderam manutenção HTTP 503, e a API recusou acesso anônimo com HTTP 401.

## Capacidade

A VPS tinha 109 MiB livres após a publicação. Em ensaio isolado, 16 arquivos novos ou alterados somaram 396.124 bytes e três arquivos obsoletos foram removidos. A imagem montada a partir dessas diferenças reproduziu os arquivos da imagem publicada, os caminhos, as permissões, a propriedade e a configuração de execução. O ensaio validou o caminho técnico. A integração ao procedimento de publicação e a ampliação da capacidade do servidor continuam pendentes.
