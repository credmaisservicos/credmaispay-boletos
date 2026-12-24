CREATE OR REPLACE FUNCTION private.store_event_visible(p_ctx jsonb, p_store uuid, p_application uuid, p_event text, p_href text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((p_ctx->>'operator')::boolean, false) or (p_store is not null and p_store = (p_ctx->>'store')::uuid
    and case
      when p_event like 'document.%' or p_event like 'upload.%' then
        (p_ctx->>'documentos_ler')::boolean and (p_application is null or exists(select 1 from public.applications a
          where a.id = p_application and a.store_id = (p_ctx->>'store')::uuid
            and ((p_ctx->>'sees_all')::boolean or a.created_by = (p_ctx->>'uid')::uuid)))
      when p_event like 'support.%' or p_href like '/loja/suporte%' then (p_ctx->>'suporte_ler')::boolean
      when p_event like 'fee.%' or p_href like '/loja/mensalidade%' then (p_ctx->>'mensalidade_ler')::boolean
      when p_event like 'payout.%' or p_href like '/loja/repasses%' then (p_ctx->>'repasses_ler')::boolean
      when p_event like 'consultation.%' or p_event like 'bureau.%' or p_href like '/loja/consultas%' then (p_ctx->>'consultas_ler')::boolean
      when p_event like 'customer.%' or p_href like '/loja/clientes%' then (p_ctx->>'clientes_ler')::boolean
      when p_event like 'stock.%' or p_href like '/loja/produtos%' then (p_ctx->>'produtos_ler')::boolean
      when p_application is not null then
        (p_ctx->>'propostas_ler')::boolean and exists(select 1 from public.applications a
          where a.id = p_application and a.store_id = (p_ctx->>'store')::uuid
            and ((p_ctx->>'sees_all')::boolean or a.created_by = (p_ctx->>'uid')::uuid))
      when p_event like 'pre_application.%' or p_href like '/loja/fichas%' then
        (p_ctx->>'propostas_ler')::boolean and (p_ctx->>'sees_all')::boolean
      when p_event like 'application.%' or p_event like 'sale.%' or p_event like 'contract.%' then
        (p_ctx->>'propostas_ler')::boolean and (p_ctx->>'sees_all')::boolean
      else true
    end)
$$;
