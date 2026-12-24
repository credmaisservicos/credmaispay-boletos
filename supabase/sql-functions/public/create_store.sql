CREATE OR REPLACE FUNCTION public.create_store(p_name text, p_slug text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store_id uuid;
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  insert into public.stores (name, slug)
  values (trim(p_name), lower(trim(p_slug)))
  returning id into v_store_id;
  insert into public.audit_events (store_id, actor_id, event_type)
  values (v_store_id, (select auth.uid()), 'store.created');
  return v_store_id;
end;
$$;
