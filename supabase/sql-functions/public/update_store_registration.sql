CREATE OR REPLACE FUNCTION public.update_store_registration(p_store_id uuid, p_data jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'store not found' using errcode = '22023'; end if;
  if length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120 then raise exception 'invalid name' using errcode = '22023'; end if;
  perform private.apply_store_registration(p_store_id, p_data);
  insert into public.audit_events (store_id, actor_id, event_type) values (p_store_id, (select auth.uid()), 'store.registration_updated');
end; $$;
