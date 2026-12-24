CREATE OR REPLACE FUNCTION public.get_whatsapp_sender_config() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'managed', coalesce((select s.managed from public.whatsapp_sender_registry_state s where s.singleton), false),
    'instance_names', coalesce((select jsonb_agg(s.instance_name order by s.priority)
      from public.whatsapp_sender_instances s where s.priority in (1, 2)), '[]'::jsonb)
  );
$$;
