-- Narrow signatures used by this package. Implementations and authorization
-- remain owned by the versioned Supabase migrations.
CREATE SCHEMA private;
CREATE FUNCTION private.is_operator() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.store_access_terms_required() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION private.operator_attachment_access_allowed() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE TABLE public.customer_request_attachments (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL,
  storage_removed_at timestamptz
);
CREATE FUNCTION private.operator_customer_attachment_access(uuid, uuid)
RETURNS TABLE (object_path text, mime_type text, storage_removed_at timestamptz)
LANGUAGE sql AS $$ SELECT NULL::text, NULL::text, NULL::timestamptz $$;
