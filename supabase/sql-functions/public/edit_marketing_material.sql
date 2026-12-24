CREATE OR REPLACE FUNCTION public.edit_marketing_material(p_id uuid, p_data jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.marketing_materials; v_path text; v_object storage.objects;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select * into v_row from public.marketing_materials where id = p_id for update;
  if not found or v_row.deletion_pending then raise exception 'material unavailable' using errcode = '22023'; end if;
  v_path := coalesce(nullif(p_data->>'object_path', ''), v_row.object_path);
  if v_path <> v_row.object_path then
    perform 1 from public.marketing_material_cleanup where object_path = v_path and material_id = p_id and upload_reservation and eligible_after > now() and claimed_at is null for update;
    if not found then raise exception 'replacement reservation required' using errcode = '22023'; end if;
    select * into v_object from storage.objects where bucket_id = 'marketing-materials' and name = v_path;
    if not found or v_object.owner_id is distinct from (select auth.uid())::text then raise exception 'uploaded file required' using errcode = '22023'; end if;
    if (v_object.metadata->>'size')::bigint is distinct from (p_data->>'size')::bigint or v_object.metadata->>'mimetype' is distinct from p_data->>'mime_type' then raise exception 'file metadata mismatch' using errcode = '22023'; end if;
    delete from public.marketing_material_cleanup where object_path = v_path;
    insert into public.marketing_material_cleanup(object_path, material_id) values(v_row.object_path, p_id);
  end if;
  update public.marketing_materials set title = trim(p_data->>'title'), kind = p_data->>'kind', description = nullif(trim(p_data->>'description'), ''), caption = nullif(trim(p_data->>'caption'), ''),
    audience = p_data->>'audience', segment = case when p_data->>'audience' = 'segment' then nullif(p_data->>'segment', '') end,
    store_id = case when p_data->>'audience' = 'store' then (p_data->>'store_id')::uuid end,
    starts_on = nullif(p_data->>'starts_on', '')::date, ends_on = nullif(p_data->>'ends_on', '')::date, object_path = v_path,
    mime_type = case when v_path <> v_row.object_path then p_data->>'mime_type' else mime_type end,
    file_size_bytes = case when v_path <> v_row.object_path then (p_data->>'size')::bigint else file_size_bytes end where id = p_id;
  insert into public.admin_management_history(entity, entity_id, operation, before_data, after_data, actor_id)
  values('material', p_id::text, 'updated', to_jsonb(v_row), (select to_jsonb(m) from public.marketing_materials m where id = p_id), (select auth.uid()));
end; $$;
