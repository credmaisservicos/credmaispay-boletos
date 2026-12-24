CREATE OR REPLACE FUNCTION public.finish_marketing_material_cleanup(p_id uuid, p_path text, p_success boolean DEFAULT true) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.marketing_materials;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select * into v_row from public.marketing_materials where id = p_id for update;
  if not found then raise exception 'material not found' using errcode = 'P0002'; end if;
  if not p_success then
    update public.marketing_material_cleanup set claimed_at = null where material_id = p_id and object_path = p_path;
    return;
  end if;
  if exists(select 1 from storage.objects where bucket_id = 'marketing-materials' and name = p_path) then raise exception 'storage deletion not confirmed' using errcode = '22023'; end if;
  if v_row.object_path = p_path and not v_row.deletion_pending then raise exception 'current file must be preserved' using errcode = '22023'; end if;
  delete from public.marketing_material_cleanup where material_id = p_id and object_path = p_path and eligible_after <= now() and claimed_at is not null;
  if not found then raise exception 'cleanup not requested' using errcode = '22023'; end if;
  if v_row.deletion_pending and not exists(select 1 from public.marketing_material_cleanup where material_id = p_id) then
    delete from public.marketing_materials where id = p_id;
    insert into public.admin_management_history(entity, entity_id, operation, before_data, actor_id) values('material', p_id::text, 'deleted', to_jsonb(v_row), (select auth.uid()));
  end if;
end; $$;
