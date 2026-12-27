-- Narrow signatures used by this package. Implementations and authorization
-- remain owned by the versioned Supabase migrations.
CREATE SCHEMA private;
CREATE FUNCTION private.store_can(text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION private.current_store_id() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
CREATE FUNCTION public.store_billing_block(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.store_access_terms_required() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.store_benchmarks() RETURNS jsonb LANGUAGE sql AS $$ SELECT NULL::jsonb $$;
CREATE FUNCTION public.store_customer_list(
  uuid, text, text, text, bigint, integer, integer, text
) RETURNS TABLE (total_count bigint) LANGUAGE sql AS $$ SELECT NULL::bigint $$;
CREATE FUNCTION public.store_repurchase_candidates() RETURNS TABLE (customer_id uuid) LANGUAGE sql AS $$ SELECT NULL::uuid $$;
