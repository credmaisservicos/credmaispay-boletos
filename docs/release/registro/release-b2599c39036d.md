# Publicação b2599c39036d em 28/11/2026

O commit b2599c39036d717e78ddaf19c94098cbab7213b7 foi publicado em main e na tag release-b2599c39036d. A imagem sha256:b78b06299e9dfe9a13d3aa5e30d111bbe62607be41c043da95e8370b10a15712 ficou ativa em homologação às 13h01min58s e em produção às 13h04min24s de Brasília.

- A migration 202611280501 retira de sessões anônimas e autenticadas a leitura direta da chave aceita do PDF. Preserva os metadados e a leitura do próprio objeto pelo servidor depois da auditoria. SHA-256 da migration 536a85e68ca4140466c65fc7822f3dc502b38dbf2c89a41c1efd3e36fc53e3dc.
- Passaram 255 arquivos SQL após 488 migrations no PostgreSQL descartável. A árvore da aplicação é a do pacote validado do release anterior. O pacote incremental de 61 bytes foi montado a partir daquela imagem e passou na conferência da árvore e nos testes isolados.
- A configuração de homologação, com MFA, entregou os bytes e o SHA-256 do PDF original para Financeiro e para a loja vinculada, na imagem atual e na de rollback. Sessões anônimas e a outra loja foram recusadas. A API direta recusou a chave com SQLSTATE 42501 para os dois perfis autorizados ao download e preservou os metadados. Foram registrados quatro acessos auditados, e os registros e sessões de teste foram retirados.
- Os dois bancos têm os mesmos 214 recibos, todos com hashes conferidos contra o Git. Os backups prévios e a imagem de reversão foram verificados. Prontidão e agendadores passaram. Os painéis públicos seguem em manutenção HTTP 503 e a API recusa acesso anônimo com HTTP 401.
- Foram removidos somente 28 caches privados e recuperáveis de contexto de build, com conferência da tag, do digest e do artefato de cada release. O BuildKit registrou 2,082 GB recuperados. A verificação final registrou 2.242 MiB livres.
