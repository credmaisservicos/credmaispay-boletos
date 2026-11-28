# Publicação dfb8cfd10136 em 28/11/2026

Commit completo `dfb8cfd10136f1ef13f59c67b531a2901c3afe82` registrado em `main` e na tag `release-dfb8cfd10136`.

| Evidência | Valor |
| --- | --- |
| Base da imagem | `8ee94171b51c0faa2b6ecbe9343861f18d9a3eb3` |
| SHA-256 do pacote do build local | `d6b01c0c5807873fd5c99cfb2f8a39e532bdf97715cf4bbe02c1d931db917397` |
| Imagem ativa nos dois ambientes | `sha256:6d5307f70b605f817dfc804ba9507190ea86c24a785f08e7e4062cacd1c458a9` |
| Ativação em homologação | 09h15min29s, horário de Brasília |
| Ativação em produção | 09h17min12s, horário de Brasília |
| Migration | `202611280497_validate_ficha_postal_code.sql` |
| SHA-256 da migration | `611685d5ec28f3cfa11caa75ada4bd2b45a0aa57a6aac0188351aaf5750f7dd1` |
| Imagem anterior conferida para reversão | `sha256:7f83a277a0be57e87127ca9d1c432b2c05b80edf27ec92e3fa8320d7262e4d32` |
| SHA-256 do arquivo preservado para reversão | `4058ca334eab65bf7999957909520f404d7da47a40a6cf833bb81cab71eadbf2` |

## Provas

- Na ficha pública, um CEP incompleto devolveu HTTP 400 e o foco ao campo. A correção com o mesmo identificador retornou HTTP 200 e o link de documentos. O CEP permanece opcional. Os testes SQL verificaram normalização com zero inicial e recuperação de um token histórico com o valor incompleto gravado.
- No candidato inicial de homologação, avançar com a autorização já marcada podia enviar a ficha que estava sendo corrigida. O candidato final abriu a revisão, manteve a autorização e registrou zero requisições de envio até o clique no botão final. Após um único POST, o navegador com MFA nativo abriu a confirmação com protocolo. O banco confirmou uma ficha pública, uma ficha da Rua e duas sessões de documentos para a unidade de QA. Os acessos e links sintéticos foram desativados.
- Lint, tipos, build e 1.779 de 1.779 testes Node passaram no commit publicado. A suíte SQL aplicou 484 migrations e aprovou 251 de 251 arquivos. A comparação Git confirmou os mesmos arquivos de migration e testes SQL no commit publicado. Os dois testes de idempotência também passaram no Postgres de homologação dentro de transações revertidas. Os dois bancos têm 210 recibos, com o mesmo hash para a migration 497.
- A imagem original de homologação foi restaurada durante a preparação do segundo candidato. A migration 497 já tinha sido aplicada em homologação com os mesmos bytes e o recibo foi preservado. Os backups de homologação e produção foram conferidos. A publicação reutilizou o mesmo arquivo de rollback validado e retomou os agendadores nos dois ambientes.
- Ambos os contêineres responderam internamente `{"ready":true}`. Os painéis públicos responderam 503 de manutenção e a API sem credencial respondeu 401.

## Espaço no servidor

A limpeza removeu 18 cópias expandidas de builds, após comparar todos os arquivos e as permissões com os pacotes de origem. Foram recuperados 1,34 GB. Os pacotes, os arquivos de rollback e os backups permaneceram nos respectivos diretórios. A medição após a publicação e a limpeza registrou 944 MB livres.
