CREATE OR REPLACE FUNCTION public.set_store_logo(p_path text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_store uuid := (select private.current_store_id());
  v_old text;
begin
  if v_store is null or not (select private.is_store_admin()) then
    raise exception 'store administrator access required' using errcode = '42501';
  end if;
  if p_path is not null and p_path !~ ('^' || v_store::text || '/logo-[0-9]{13}\.(png|jpg|webp)$') then
    raise exception 'invalid logo path' using errcode = '22023';
  end if;
  select s.logo_path into v_old from public.stores s where s.id = v_store for update;
  update public.stores set logo_path = p_path where id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.logo_updated', jsonb_build_object('removed', p_path is null));
  return v_old;
end; $_$;
