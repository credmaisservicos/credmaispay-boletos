CREATE OR REPLACE FUNCTION public.customer_request_inbox_page(p_filter text DEFAULT 'abertos'::text, p_query text DEFAULT ''::text, p_store_id uuid DEFAULT NULL::uuid, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select public.operator_customer_request_inbox(p_filter, p_query, p_page, p_page_size, p_store_id)
    - array['selected', 'contacts'];
$$;
