# Publicação b5572c35e7d4 em 28/11/2026

O commit `b5572c35e7d45cb88a0be52dd94986a4151caaab` está em `main` e na tag `release-b5572c35e7d4`. A mesma imagem está ativa em homologação e produção.

| Evidência | Valor |
| --- | --- |
| Versão anterior | `3b56ba65c2d4757b726a8457ba9b3ded806ba791` |
| Base Linux conferida | `8d4af7012aa983a981d868d78f0db569acbec381` |
| SHA-256 do pacote do build local | `ede137d9090d006b9d6476db80315b1eeda0b2ab4f6a5e96397ce09061c120fb` |
| Imagem ativa | `sha256:8593f5292c65cc4c042c15bf1a4cf488b14bfecbbb84b7f6d1e9e434965aa3da` |
| Ativação em homologação | 11h27min18s de Brasília |
| Ativação em produção | 11h33min29s de Brasília |
| Migration `202611280499_operator_customer_request_inbox.sql` | `795ea47a0fd2600318b0dd87e8c1ed16f8068fc9404a877db685c4c2b71504b5` |
| Imagem de reversão verificada | `sha256:cc668fe294ad36f8cabdc296e239e055baeb2e312d87ff71a2c43172e1370d5e` |
| SHA-256 do arquivo de reversão | `a4a7db605fa82f600f7edd13240fdb910d4c0a0584586c5374bec68b60a91351` |

## Validação

- O PostgreSQL confirmou CPF mascarado no retorno ao Financeiro, busca por CPF restrita ao crédito e contatos do pedido selecionado fora da página. A sessão sem MFA e a loja foram recusadas. O ensaio usou CPFs e contatos sintéticos distintos e foi revertido.
- O Chromium conferiu os papéis Financeiro, Análise e Administração com MFA. Os dois formatos de anexo real de homologação passaram. A chave antiga com CPF ficou no servidor e o arquivo moderno abriu pelo link assinado. Os objetos, pedidos e sessões sintéticos foram removidos ou desativados.
- Passaram lint, tipos, build, 1.781 testes Node e 253 arquivos SQL. Os bancos registraram 212 recibos iguais, conferidos contra os blobs do Git.
- O artefato publicado coincide nos dois ambientes. Os backups prévios e a tag de reversão foram conferidos. A imagem anterior iniciou isolada no banco de homologação atualizado e passou em prontidão, login e redirecionamento de página protegida. Os painéis públicos continuam em manutenção e a API anônima retorna HTTP 401.
- Esta versão transfere a caixa e o download para as novas consultas. A permissão direta antiga é retirada após essa troca, de forma que o rollback seguinte volte para uma imagem compatível.

## Espaço no servidor

Dois pares de arquivos de reversão continham a mesma imagem e as mesmas camadas. Em cada par, o arquivo que permanece acessível aos dois releases foi conferido. O original de cada cópia pode ser remontado com o prefixo comum e a cauda preservada. A reconstrução em fluxo bateu com os SHA-256 originais antes e depois da troca. Foram recuperados 1.271.033.856 bytes. Os recibos estão em `/opt/crediario-boletos/releases/rollback-duplicate-bytes-20261128`. Cada `receipt.json` identifica o arquivo base, o comprimento do prefixo e os hashes da cauda e do arquivo original.

As imagens antigas retiradas do cache tinham arquivos de reversão com SHA-256 e identidade OCI conferidos. Os recibos em `/opt/crediario-boletos/releases/retired-image-cache-20261128` registram o arquivo e as tags para restauração. A retirada alcançou apenas imagens sem contêiner e do repositório do app.

Uma prova em memória conferiu dois arquivos de imagens diferentes com a mesma base Linux. Dos 105 arquivos OCI da imagem testada, 98 coincidiam e somavam 554.135.726 bytes. A reconstrução usou o arquivo de base e 13.106.567 bytes de conteúdo próprio, incluindo os metadados. O Docker carregou a imagem com o identificador original. O ensaio foi removido após a conferência. A integração dessa forma de armazenamento no fluxo padrão segue aberta.
