CREATE OR REPLACE FUNCTION public.finish_store_signup_document_upload_cleanup(p_upload_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_upload public.store_signup_document_uploads;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_upload from public.store_signup_document_uploads where id = p_upload_id for update;
  if not found then return; end if;
  if v_upload.cleanup_claimed_at is null then raise exception 'upload cleanup was not claimed' using errcode = '22023'; end if;
  if v_upload.object_path is not null and exists (
    select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_upload.object_path
  ) then raise exception 'document still exists in storage' using errcode = '22023'; end if;
  insert into public.audit_events (event_type, details)
  values (case when v_upload.object_path is null then 'store.signup_upload_reservation_expired' else 'store.signup_cnpj_orphan_deleted' end,
    jsonb_build_object('object_path', v_upload.object_path, 'attempts', v_upload.cleanup_attempts));
  delete from public.store_signup_document_uploads where id = v_upload.id;
end; $$;
