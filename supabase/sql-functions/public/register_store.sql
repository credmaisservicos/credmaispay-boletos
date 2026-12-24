CREATE OR REPLACE FUNCTION public.register_store(p_data jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_id uuid; v_slug text := lower(trim(coalesce(p_data ->> 'slug', '')));
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120 then raise exception 'invalid name' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,120}$' then raise exception 'invalid slug' using errcode = '22023'; end if;
  insert into public.stores (name, slug) values (trim(p_data ->> 'name'), v_slug) returning id into v_id;
  perform private.apply_store_registration(v_id, p_data);
  insert into public.audit_events (store_id, actor_id, event_type, details) values (v_id, (select auth.uid()), 'store.created', jsonb_build_object('complete', true));
  return v_id;
end; $_$;
