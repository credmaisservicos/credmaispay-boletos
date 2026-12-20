-- The store-side visibility of audit events and notifications ran private.store_data_event_visible() for every row.
-- Each call re-resolved the active unit and the staff capabilities (about 13 ms per row), so the store history page
-- spent seconds per load. The session part is now computed once per query (an initplan in the policy) and passed
-- to a per-row check that only does one indexed lookup on applications. Same rules as store_data_event_visible.

create function private.store_event_context()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when (select private.is_operator()) then jsonb_build_object('operator', true)
  else jsonb_build_object(
    'operator', false,
    'store', (select private.current_store_id()),
    'uid', (select auth.uid()),
    'sees_all', coalesce((select private.store_sees_all()), false),
    'documentos_ler', coalesce((select private.store_can('documentos_ler')), false),
    'suporte_ler', coalesce((select private.store_can('suporte_ler')), false),
    'mensalidade_ler', coalesce((select private.store_can('mensalidade_ler')), false),
    'repasses_ler', coalesce((select private.store_can('repasses_ler')), false),
    'consultas_ler', coalesce((select private.store_can('consultas_ler')), false),
    'clientes_ler', coalesce((select private.store_can('clientes_ler')), false),
    'produtos_ler', coalesce((select private.store_can('produtos_ler')), false),
    'propostas_ler', coalesce((select private.store_can('propostas_ler')), false))
  end
$$;

create function private.store_event_visible(p_ctx jsonb, p_store uuid, p_application uuid, p_event text, p_href text)
returns boolean language sql stable security definer set search_path = '' as $$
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

revoke all on function private.store_event_context() from public, anon;
revoke all on function private.store_event_visible(jsonb, uuid, uuid, text, text) from public, anon;
grant execute on function private.store_event_context() to authenticated;
grant execute on function private.store_event_visible(jsonb, uuid, uuid, text, text) to authenticated;

alter policy user_notifications_staff_capability on public.user_notifications
  using (private.store_event_visible((select private.store_event_context()), store_id, application_id, event_type, href));
alter policy audit_events_staff_capability on public.audit_events
  using (private.store_event_visible((select private.store_event_context()), store_id, application_id, event_type, null));
