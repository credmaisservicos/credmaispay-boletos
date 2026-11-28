# Publicação 3b56ba65c2d4 em 28/11/2026

O commit `3b56ba65c2d4757b726a8457ba9b3ded806ba791` está em `main` e na tag `release-3b56ba65c2d4`. A mesma imagem está ativa em homologação e produção.

| Evidência | Valor |
| --- | --- |
| Versão anterior | `6eb139a184e5d8c8a826429e38b8e2701dd73e1e` |
| Base Linux conferida | `8d4af7012aa983a981d868d78f0db569acbec381` |
| SHA-256 do pacote do build local | `f199b560465bb47a496e9da2f2217df9055cce4a54b285d196855e8cfba06c3b` |
| Imagem ativa | `sha256:cc668fe294ad36f8cabdc296e239e055baeb2e312d87ff71a2c43172e1370d5e` |
| Ativação em homologação | 11h10min24s de Brasília |
| Ativação em produção | 11h11min27s de Brasília |
| Migrations | Nenhuma. Os 211 recibos de cada ambiente continuam iguais até a migration 498. |
| Imagem de reversão verificada | `sha256:27aa18b73006ca42608a14e95d0f92e5582c8e19d398de72029543b099c86081` |
| SHA-256 do arquivo de reversão | `e9e240a9df8059475b2b30ca075d8b8a7f49b42c89423482f0f01ceacf4c33a6` |

## Validação

- O Chromium abriu o mesmo atendimento sintético com MFA para Financeiro, Análise e Administração. O Financeiro viu só os dois últimos dígitos, seguiu o link opaco para a ficha financeira e conferiu o CPF mascarado nela. Análise e Administração abriram a ficha completa. Foram conferidos os endereços de telefone e WhatsApp e a conversa. A prova removeu o atendimento, desativou os vínculos e encerrou as sessões sintéticas.
- Lint, tipos, build e 1.780 de 1.780 testes Node passaram. O Git confirmou a equivalência do lockfile, migrations e testes SQL. A suíte anterior aplicou 485 migrations e passou em 252 de 252 arquivos.
- A imagem isolada iniciou com os mesmos módulos Linux e documentos da versão anterior. O release conferiu os backups prévios, a tag da imagem anterior e o arquivo de reversão. Os agendadores foram retomados. Os dois ambientes retornaram prontidão interna. Os painéis públicos mantiveram HTTP 503 por manutenção e a API anônima respondeu HTTP 401.
- A mudança limita o CPF apresentado no cabeçalho do Atendimento. A busca, a projeção da RPC e a leitura direta de dados legados seguem em revisão.

Dez expansões históricas de build foram arquivadas após conferência do conteúdo. O recibo é `archived-retired-runtime-builds-20261128-service.jsonl`. A partição ficou com 368 MiB livres após a publicação.
