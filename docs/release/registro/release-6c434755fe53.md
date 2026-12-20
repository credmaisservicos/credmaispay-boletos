# Release 6c434755fe53

- SHA `6c434755fe53` (PR #122: visibilidade de `audit_events` e `user_notifications` para a loja calculada uma vez por consulta; PRs #121 e #123: rótulo `coolify.managed=true` nas imagens e remoção de `.pyc`). Imagem `sha256:b2de8da8a20b515111018095ffcff6dcd27670af7749767f14322834f6794671`, incremental sobre `release-332d9a7c9592` (remontada em 20/12 com o rótulo, `sha256:60df3841…`), BuildKit.
- Migration: `202612200548_store_event_visibility_context.sql`, ensaiada com `BEGIN … ROLLBACK` (regra antiga e nova iguais para os 11 usuários de loja, ~4.500 linhas) e aplicada após o backup `pre-6c434755fe53-20261220T082504Z.sql.gz`. Contagem de eventos da loja: 6.170 → 70 ms.
- Portão: suíte SQL completa no sandbox (286/286), `tests/release_overlay_test.py` (6/6), contêiner isolado e `activate.sh --check` aprovados; produção 20/12/2026 08:25 UTC pelo agente.
- Antes deste release, a limpeza diária do Coolify tinha apagado a imagem em uso de 332d9a7c; ela foi remontada a partir do pacote do release e do arquivo `rollback-image-e201….tar.gz` e ativada às 20/12 com o mesmo conteúdo (ver PR #121).
- Rollback: `crediario-boletos:rollback-pre-6c434755fe53` (com rótulo, preservado pela limpeza).
