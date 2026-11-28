# Publicação dbfefbf2a75c em 28/11/2026

A versão `dbfefbf2a75c2502ce652223829d74f2f3654c7a` está em `main` e na tag `release-dbfefbf2a75c`. Os contêineres de homologação e produção executam a mesma imagem.

| Evidência | Valor |
| --- | --- |
| Imagem ativa | `sha256:adde6b3e7affea83178be6237ce77bcc3f1df6b428de7e082ec850d08e530180` |
| Imagem-base e alvo do rollback | `sha256:d8671a288e83a60f469478baaefdcc317100046e829148731d18f4b9f89ead0d` |
| Ativação em homologação | 12h44min31s de Brasília |
| Ativação em produção | 12h46min27s de Brasília |
| Tamanho do arquivo incremental enviado à VPS | 13.792 bytes |
| Tamanho do pacote completo guardado localmente | 13.831.321 bytes |
| SHA-256 do arquivo incremental | `c55a74d6424d0b74a0637f847d2e24cb6ac9d7aa5da148d6ad92b0f9c3ad50c0` |
| SHA-256 do pacote completo | `2d872374048a5e923d79b3fa47d396a83c98f1b2e3515e1f3e12958748328ee9` |
| SHA-256 do rollback compacto | `fc6a5ca783ce2506b37efe92948a09e0bfed2254097e1a4df59bcf3644a4b47b` |

- O verificador comparou a árvore de arquivos resultante com o build completo. Também conferiu digest, camadas e configuração da imagem-base, módulos Linux e documentos rastreados. Um ensaio com hash incorreto foi recusado. O modo completo igualmente processou os manifestos de releases anteriores, incluindo o de uma migration.
- Passaram lint, tipos, build, 1.783 testes Node, 23 testes Python e as verificações de sintaxe. Um teste Python foi pulado pela condição do ambiente. Os testes novos cobriram pacotes corrompidos, caminhos inválidos, troca de tipo de arquivo, aliases do Pino e remoções em lote.
- Os três papéis passaram em homologação com MFA no Atendimento, na lista de clientes da loja e em lembretes. A imagem anterior passou no teste separado com MFA e anexos. Os dados sintéticos foram removidos e as sessões de teste foram encerradas.
- O rollback compacto de 13.118.567 bytes foi verificado em ambos os ambientes. Os hashes dos backups e os 213 recibos de cada banco foram conferidos. Os agendadores voltaram a rodar. O monitor externo confirmou manutenção HTTP 503 nos painéis e HTTP 401 na API anônima.
- Antes da montagem foram recuperados 71 MiB com a remoção, por ID, do cache privado de contexto criado no release anterior. A montagem incremental consumiu cerca de 2 MiB na VPS. Ao terminar a publicação, a partição ainda mostrava 152 MiB livres. [Runbook](../../../deploy/release/README.md)
