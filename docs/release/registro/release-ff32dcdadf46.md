# Release ff32dcdadf46

- **Commit e conteúdo:** SHA `ff32dcdadf46`, PR #177.
  - A limpeza de órfãos deixa de apagar documentos de fichas online que não foram descartadas.
  - A análise mostra a sugestão da IA em uma linha: Aprovar, Pedir informações ou Não aprovar, com o motivo.
- **Migration:** `202612220559_keep_online_form_documents.sql`, ensaiada com ROLLBACK e aplicada com backup `/opt/crediario/backups/pre-ff32dcdadf46-20261222T145407Z.sql.gz`.
- **Imagem:** `sha256:baea5b8e0203a4fb08111588b3c08b23f04117118b1679168fbd76151b197970`, incremental sobre `release-82981b3f0619`.
- **Publicação:** produção em 22/12/2026 às 14:55 UTC, pelo agente. Contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-ff32dcdadf46`.

## Incidente: documentos de fichas online apagados (18 e 19/12/2026)

- **Causa:** `orphan_document_objects` tratava como órfão todo arquivo de sessão de envio já expirada que não estava em `application_documents`.
  - As fichas online ficavam esperando a loja depois que o link do cliente expirava, então os arquivos eram apagados.
  - Foram 110 arquivos, com registros mantidos e objetos removidos do storage.
- **Detecção:** em 22/12, as 15 fichas convertidas em solicitações tiveram parecer da IA "documentos indisponíveis".
- **Recuperação, em 22/12:**
  - 106 arquivos restaurados dos snapshots de storage de 12 a 17/12 (`/opt/crediario/backups/snapshot-*/storage.tar.gz`) pela API de storage, no mesmo caminho e sem sobrescrever nada. As cópias temporárias foram apagadas.
  - Dos 90 documentos das 15 solicitações, 86 voltaram. Os 4 restantes foram enviados em 18/12, depois do último snapshot que os teria; o operador deve pedi-los ao cliente.
  - As 15 análises da IA feitas sem documentos foram copiadas para `/root/recover-sessions-20261222/ai-reviews-online-before.csv` (modo 600), registradas como `ai.review_reset` em `audit_events` e refeitas pela fila.
- **Prevenção:** a migration acima. O teste SQL `tests/db/orphan-upload-session-retention.sql` cobre ficha em espera e ficha descartada.
