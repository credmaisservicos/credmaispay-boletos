CREATE OR REPLACE FUNCTION public.audit_store_signup_document_access(p_request_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
