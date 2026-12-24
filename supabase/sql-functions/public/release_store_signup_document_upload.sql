CREATE OR REPLACE FUNCTION public.release_store_signup_document_upload(p_upload_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_upload public.store_signup_document_uploads;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_upload from public.store_signup_document_uploads where id = p_upload_id for update;
  if not found then return; end if;
  if v_upload.object_path is not null and exists (
    select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_upload.object_path
  ) then raise exception 'document still exists in storage' using errcode = '22023'; end if;
  delete from public.store_signup_document_uploads where id = v_upload.id;
end; $$;
