CREATE OR REPLACE FUNCTION public.reanalyze_store_signup(p_id uuid, p_reason text, p_document_path text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_row public.store_signup_requests; v_id uuid; v_data jsonb;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.store_signup_requests where id = p_id for update;
  if not found or v_row.status <> 'rejected' then raise exception 'rejected request required' using errcode = '22023'; end if;
  v_data := v_row.data;
  if coalesce(v_row.data->>'person_type', 'pj') = 'pj' then
    if coalesce(p_document_path, '') !~ '^signup/[0-9a-f-]{36}[.](jpg|png|pdf)$' or p_document_path = v_row.data->>'cnpj_card_object_path'
      or not exists(select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = p_document_path)
      or exists(select 1 from public.store_signup_requests where data->>'cnpj_card_object_path' = p_document_path)
      then raise exception 'new document copy required: return for correction' using errcode = '22023'; end if;
    perform 1 from public.store_signup_document_uploads where object_path = p_document_path and cleanup_claimed_at is null and created_at > now() - interval '1 hour' for update;
    if not found then raise exception 'document reservation required' using errcode = '22023'; end if;
    v_data := jsonb_set(v_data, '{cnpj_card_object_path}', to_jsonb(p_document_path));
  end if;
  if exists(select 1 from public.store_signup_requests where parent_request_id = p_id) then raise exception 'revision already exists' using errcode = '22023'; end if;
  insert into public.store_signup_requests(data, origin, parent_request_id) values(v_data, 'revision', p_id) returning id into v_id;
  delete from public.store_signup_document_uploads where object_path = p_document_path;
  insert into public.admin_management_history(entity, entity_id, operation, reason, before_data, after_data, actor_id)
  values('signup', p_id::text, 'reanalyzed', trim(p_reason), to_jsonb(v_row), jsonb_build_object('revision_id', v_id), (select auth.uid()));
  return v_id;
end; $_$;
