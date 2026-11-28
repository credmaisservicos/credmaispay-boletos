# Publicação de 27/11/2026

- Tag `release-8d4af7012aa9`, commit `8d4af7012aa983a981d868d78f0db569acbec381` em `main`. Execução e conferência pelo Codex.
- Imagem `sha256:b2367e9cd13754ce44efe8e356759020e5121b6e2b540febf3ec8c795b8defab`, sobre `3e77a9e8e4a7`. SHA-256 do pacote `0b46288363deb3020da00d9ec5a35ea4507c0fc8627318f69f57aba4627256e4`. O manifesto tem zero migrations.
- Lint, build com TypeScript, sintaxe dos scripts e 1.726 testes Node aprovados. A imagem isolada passou em login, CSS, proteção do painel e prévias. Os scripts versionados de verificação e ativação foram usados nos dois ambientes.
- Staging ativado às 22h58 de Brasília. A prova às 22h59 confirmou recusa da chamada sem autenticação, espera pelo bloqueio de um disparo em curso, ausência de novos disparos durante a pausa e as duas transições no painel do operador. A homologação terminou retomada e removeu os usuários sintéticos.
- Produção ativada às 22h59 de Brasília. Os dois ambientes ficaram saudáveis e `/api/ready` retornou `{"ready":true}`. O agendador publicado passou pela comparação byte a byte com o arquivo validado. Os dois logins internos e o CSS responderam 200, os logins públicos responderam 503 durante a manutenção e a API respondeu 401 à requisição anônima.
- Backup de staging `pre-8d4af7012aa9-20261128T015846Z.sql.gz`, SHA-256 `1f4134db328abc5a794eb5b205d7e1717625b8912a18eadb4b36b9cc6433d0e4`. Backup de produção `pre-8d4af7012aa9-20261128T015944Z.sql.gz`, SHA-256 `4ff313b96ccf98c536c50b49b41343b6b2b17c944b8e21dabeb0d148595e4841`. Os dois checksums foram reconferidos após a ativação.
- A tag `crediario-boletos:rollback-pre-8d4af7012aa9` aponta para `3e77a9e8e4a7`. As versões anteriores dos agendadores estão em `/opt/crediario-boletos/releases/8d4af7012aa9/`.
