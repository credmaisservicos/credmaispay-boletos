CREATE OR REPLACE FUNCTION private.store_event_context() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
