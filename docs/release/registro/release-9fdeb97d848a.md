# Publicação 9fdeb97d848a em 28/11/2026

O commit `9fdeb97d848a39d877acc576676f64321c561512` está em `main` e na tag `release-9fdeb97d848a`. A mesma imagem está saudável em homologação e produção.

| Evidência | Valor |
| --- | --- |
| Imagem ativa | `sha256:98e83ff47d98ef8efe73d380ff85928d4408b4b0d91ffab116937806125b518e` |
| Imagem anterior e alvo de rollback | `sha256:544d5d2026610a8b95797c05e8b85a6dd654488e6f4ca008b8b2d4e1f1369af9` |
| Ativação em homologação | 12h15min59s de Brasília |
| Ativação em produção | 12h17min23s de Brasília |
| Tamanho do arquivo compacto compartilhado | 13.118.138 bytes |
| SHA-256 de `unique.zip` | `8744d105689456d2d402663577f3fbab748c522a53cb3c6ffa02bff457229afb` |
| SHA-256 do arquivo de base | `5eed5d91539873e87a23581c21ed01b9ca78ad4aaedb6819af9125c12330cf5e` |

- A mudança está nos scripts de publicação. O pacote da aplicação manteve o SHA-256 `8d97c4061fd863dd09ec508c87acdb3ca46e5be7fe590b1cfc6f0928971f31bd`. A imagem da contingência preservou todas as camadas e as configurações de execução, com o rótulo do novo commit. A verificação isolada conferiu login, CSS e quatro prévias.
- Passaram lint, tipos, build, 1.781 testes Node, 17 testes Python e a verificação de sintaxe do shell. Um teste Python foi pulado pela condição do ambiente. A suíte SQL anterior passou em 254 arquivos, e a comparação com este release confirmou os mesmos arquivos de migration, testes de banco e executor. Os 213 recibos de cada ambiente são idênticos e coincidem com os blobs do Git.
- A reconstrução produziu o digest esperado no Docker. Em um ensaio isolado, a imagem descartável foi removida do cache do daemon e recuperada a partir do arquivo compacto e da base. O modo completo regenerou um arquivo sem checksum mesmo com a base compacta configurada.
- Financeiro, Análise e Administração passaram pelo Atendimento com MFA em homologação. Foram conferidos a busca permitida, os contatos, a ficha e os dois formatos de anexo. A imagem anterior também passou em um contêiner temporário. Foram retirados os objetos do ensaio e encerradas as sessões sintéticas.
- Os agendadores foram retomados e os backups prévios tiveram seus hashes conferidos. A API recusou acesso anônimo com HTTP 401. Os painéis públicos continuam em manutenção com HTTP 503.
- Há 365 MiB livres na VPS. O formato compacto evita uma nova cópia completa quando há camadas compartilhadas, e seu arquivo de base permanece retido. A recuperação em outro host segue entre as pendências. [Procedimento de publicação](../../../deploy/release/README.md)
