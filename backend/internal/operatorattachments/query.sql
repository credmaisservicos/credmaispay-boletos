-- name: OperatorAttachmentAccessGate :one
SELECT
  private.operator_attachment_access_allowed() AS access_allowed;

-- name: VisibleCustomerAttachment :one
SELECT request_id, storage_removed_at
FROM public.customer_request_attachments
WHERE id::text = lower($1)
LIMIT 1;

-- name: OperatorCustomerAttachmentAccess :one
SELECT to_jsonb(access) AS data
FROM private.operator_customer_attachment_access(sqlc.arg(attachment_id)::uuid, sqlc.arg(request_id)::uuid) AS access;
