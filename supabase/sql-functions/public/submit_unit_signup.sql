CREATE OR REPLACE FUNCTION public.submit_unit_signup(p_data jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_user uuid := (select auth.uid());
  v_email text;
  v_data jsonb;
  v_document text;
  v_id uuid;
  v_from text;
begin
  if v_user is null or not (select private.is_store_admin()) then raise exception 'store admin access required' using errcode = '42501'; end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_user;
  if v_email is null then raise exception 'store admin access required' using errcode = '42501'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120 then
    raise exception 'invalid data' using errcode = '22023';
  end if;
  select s.name into v_from from public.stores s where s.id = (select private.current_store_id());
  v_data := (p_data - 'cnpj_card_object_path' - 'owner_request') || jsonb_build_object(
    'responsible_email', v_email, 'cnpj_card_object_path', '', 'unit_of', coalesce(v_from, ''));
  if not private.valid_store_signup_identity(v_data) then raise exception 'invalid identity' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('store_unit_signup'), hashtext(v_user::text));
  if (select count(*) from public.store_signup_requests r where r.owner_user_id = v_user and r.status in ('pending', 'needs_correction')) >= 10 then
    raise exception 'too many pending units' using errcode = '22023';
  end if;
  v_document := upper(regexp_replace(coalesce(nullif(v_data ->> 'cnpj', ''), nullif(v_data ->> 'owner_cpf', '')), '[^0-9A-Za-z]', '', 'g'));
  -- Same document waiting or approved for someone else (or for this owner and the same address): refused. An approved
  -- request whose store this owner administers does not count against them (one company, several units).
  if v_document is not null and exists (
      select 1 from public.store_signup_requests r
      where r.status in ('pending', 'approved', 'needs_correction')
        and upper(regexp_replace(coalesce(nullif(r.data ->> 'cnpj', ''), nullif(r.data ->> 'owner_cpf', ''), ''), '[^0-9A-Za-z]', '', 'g')) = v_document
        and not (r.status = 'approved' and r.store_id is not null and private.owner_has_unit(v_user, r.store_id)
          and not (coalesce(r.data ->> 'postal_code', '') = coalesce(v_data ->> 'postal_code', '')
            and coalesce(r.data ->> 'address_number', '') = coalesce(v_data ->> 'address_number', '')))
        and (r.owner_user_id is distinct from v_user or r.status = 'approved'
          or (coalesce(r.data ->> 'postal_code', '') = coalesce(v_data ->> 'postal_code', '')
            and coalesce(r.data ->> 'address_number', '') = coalesce(v_data ->> 'address_number', '')))) then
    raise exception 'already submitted' using errcode = '22023';
  end if;
  insert into public.store_signup_requests (invite_id, data, origin, owner_user_id) values (null, v_data, 'unit', v_user) returning id into v_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values ((select private.current_store_id()), v_user, 'store.unit_requested', jsonb_build_object('request_id', v_id, 'name', v_data ->> 'name'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', v_data ->> 'name', 'origin', 'unit'));
  return v_id;
end; $$;
