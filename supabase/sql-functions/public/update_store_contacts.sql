CREATE OR REPLACE FUNCTION public.update_store_contacts(p_phone text, p_email text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_store uuid := (select private.current_store_id());
  v_phone text := nullif(trim(p_phone), '');
  v_email text := nullif(lower(trim(p_email)), '');
begin
  if v_store is null or not (select private.is_store_admin()) then
    raise exception 'store administrator access required' using errcode = '42501';
  end if;
  if length(v_phone) > 30 or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid store contact' using errcode = '22023';
  end if;

  update public.stores set phone = v_phone, email = v_email where id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.billing_profile_updated', jsonb_build_object('updated', true));
end;
$_$;
