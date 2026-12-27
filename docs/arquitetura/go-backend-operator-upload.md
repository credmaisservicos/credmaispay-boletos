# Fatia Go: anexo em atendimento do operador

Rota migrada de forma incremental: `POST /api/operador/atendimentos/anexo`.

## Fluxo preservado

1. O Route Handler Next mantém `getAccessContext()` e encaminha o JWT verificado ao backend interno somente quando `GO_BACKEND_INTERNAL_URL` está configurada. Sem a variável, o handler Supabase existente continua como fallback.
2. O Go verifica `private.operator_attachment_access_allowed()`, que preserva operador ativo, MFA, `operator_role` conhecido e aceite de termos.
3. O pedido precisa ser legível por RLS antes de qualquer gravação no Storage.
4. O corpo multipart é limitado a 10 MiB + 64 KiB; o arquivo é limitado a 10 MiB e validado pelos bytes PNG, JPEG ou PDF, sem confiar no MIME declarado.
5. O objeto vai para o bucket privado `customer-attachments`, sob `requests/<request_id>/<uuid>.<ext>`.
6. A RPC existente `register_operator_request_attachment` continua impondo pedido aberto, máximo de dez anexos e auditoria. Se o registro falhar, o Go tenta remover o objeto recém enviado.
7. O redirect de sucesso/erro preserva `/operador/atendimentos?pedido=<id>&anexo=<flag>#detalhe`.

## Prova executada

- `go test ./...` e `go vet ./...` no sandbox com Go 1.27.5.
- `go test -race ./internal/operatorattachments -run TestOperatorAttachmentRouteAgainstDisposablePostgres -count=1` contra contêiner temporário PostgreSQL 17. O teste executa a função real extraída da migration `202611120175_security_fixes.sql`, valida upload e auditoria, recusa MFA ausente e pedido fechado, e confirma limpeza do objeto em falha.
- Testes do cliente de Storage verificam endpoint, cabeçalhos, bytes enviados e remoção.

## Limites da fatia

Nenhuma migration nova foi necessária; a regra de negócio permanece na RPC existente. O fallback Next continua ativo. A rota Go só receberá tráfego depois de provisionar serviço, JWT, login PostgreSQL restrito e Storage no ambiente correspondente. Nenhuma configuração de produção foi alterada.
