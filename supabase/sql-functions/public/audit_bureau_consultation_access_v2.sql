CREATE OR REPLACE FUNCTION public.audit_bureau_consultation_access_v2(p_consultation_id uuid, p_access_type text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_consultation public.bureau_consultations;
begin
  if (select auth.uid()) is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_access_type not in ('view', 'pdf_download') then raise exception 'invalid access type' using errcode = '22023'; end if;
  select * into v_consultation from public.bureau_consultations where id = p_consultation_id;
  if not found then raise exception 'consultation not found' using errcode = 'P0002'; end if;
  if not (select private.is_operator()) and (
    v_consultation.store_id is distinct from (select private.current_store_id())
    or not (select private.store_can('consultas_ler'))
  ) then raise exception 'consultation access denied' using errcode = '42501'; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (
    v_consultation.store_id, v_consultation.application_id, (select auth.uid()),
    case when p_access_type = 'pdf_download' then 'bureau.pdf_downloaded' else 'bureau.result_accessed' end,
    jsonb_build_object('consultation_id', v_consultation.id, 'source', v_consultation.source, 'access_type', p_access_type)
  );
end;
$$;
