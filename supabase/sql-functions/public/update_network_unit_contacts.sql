CREATE OR REPLACE FUNCTION public.update_network_unit_contacts(p_store_id uuid, p_phone text, p_email text, p_whatsapp text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_phone text := nullif(trim(p_phone), '');
  v_email text := nullif(lower(trim(p_email)), '');
  v_whatsapp text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), '');
begin
  if p_store_id is null or not exists (select 1 from private.network_units() u where u.store_id = p_store_id) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  if length(v_phone) > 30 or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or (v_whatsapp is not null and v_whatsapp !~ '^[1-9][0-9]9?[0-9]{8}$') then
    raise exception 'invalid store contact' using errcode = '22023';
  end if;
  update public.stores set phone = v_phone, email = v_email, whatsapp = v_whatsapp where id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.contacts_updated_by_network',
    jsonb_build_object('phone', v_phone is not null, 'email', v_email is not null, 'whatsapp', v_whatsapp is not null));
end;
$_$;
