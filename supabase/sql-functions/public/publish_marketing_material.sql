CREATE OR REPLACE FUNCTION public.publish_marketing_material(p_title text, p_description text, p_kind text, p_object_path text, p_mime text, p_size bigint, p_audience text, p_segment text, p_starts_on date, p_ends_on date, p_caption text, p_store_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid; v_store record;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'marketing-materials' and o.name = p_object_path) then
    raise exception 'file not uploaded' using errcode = '22023';
  end if;
  if p_audience = 'store' and not exists (select 1 from public.stores s where s.id = p_store_id) then
    raise exception 'store not found' using errcode = '22023';
  end if;
  insert into public.marketing_materials (title, description, kind, object_path, mime_type, file_size_bytes, audience, segment, store_id, starts_on, ends_on, caption, created_by)
  values (trim(p_title), nullif(trim(coalesce(p_description, '')), ''), p_kind, p_object_path, p_mime, p_size, p_audience,
    case when p_audience = 'segment' then p_segment end, case when p_audience = 'store' then p_store_id end,
    p_starts_on, p_ends_on, nullif(trim(coalesce(p_caption, '')), ''), (select auth.uid()))
  returning id into v_id;
  if p_starts_on is null or p_starts_on <= (now() at time zone 'America/Sao_Paulo')::date then
    for v_store in select s.id from public.stores s where s.active and private.announcement_targets_store(p_audience, p_segment, p_store_id, s.id) loop
      perform private.notify_store(v_store.id, 'material.new', '/loja/materiais', null, jsonb_build_object('title', left(trim(p_title), 120)));
    end loop;
  end if;
  return v_id;
end; $$;
