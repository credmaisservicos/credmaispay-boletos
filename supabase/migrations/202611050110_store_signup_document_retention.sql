-- Clear the database pointer only after Storage confirms removal and the request is no longer active.
create or replace function public.audit_store_signup_document_access(p_request_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_path text;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select r.data ->> 'cnpj_card_object_path' into v_path
  from public.store_signup_requests r
  where r.id = p_request_id and (
    r.status = 'pending' or (r.status = 'approved' and exists (
      select 1 from public.stores s where s.id = r.store_id and s.active
    ))
  );
  if v_path is null or not exists (
    select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_path
  ) then raise exception 'document not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_cnpj_document_view', jsonb_build_object('request_id', p_request_id));
  return v_path;
end; $$;

create function public.clear_store_signup_cnpj_card(p_request_id uuid, p_object_path text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_request public.store_signup_requests;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_object_path, '') !~ '^signup/[0-9a-f-]{36}\.(jpg|png|pdf)$' then
    raise exception 'invalid document path' using errcode = '22023';
  end if;
  select * into v_request from public.store_signup_requests where id = p_request_id for update;
  if not found or v_request.data ->> 'cnpj_card_object_path' is distinct from p_object_path then
    raise exception 'document reference changed' using errcode = '22023';
  end if;
  if v_request.status = 'approved' then
    if not exists (select 1 from public.stores where id = v_request.store_id and not active) then
      raise exception 'store must be inactive before document cleanup' using errcode = '22023';
    end if;
  elsif v_request.status <> 'rejected' then
    raise exception 'signup request is still active' using errcode = '22023';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = p_object_path) then
    raise exception 'document still exists in storage' using errcode = '22023';
  end if;
  update public.store_signup_requests
  set data = data - 'cnpj_card_object_path'
  where id = p_request_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_request.store_id, (select auth.uid()), 'store.signup_cnpj_document_deleted',
    jsonb_build_object('request_id', p_request_id, 'status', v_request.status));
end; $$;

revoke all on function public.clear_store_signup_cnpj_card(uuid, text) from public, anon;
grant execute on function public.clear_store_signup_cnpj_card(uuid, text) to authenticated;
