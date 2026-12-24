CREATE OR REPLACE FUNCTION public.begin_marketing_material_deletion(p_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.marketing_materials;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.marketing_materials where id = p_id for update;
  if not found then raise exception 'material not found' using errcode = 'P0002'; end if;
  update public.marketing_materials set active = false, deletion_pending = true where id = p_id;
  insert into public.marketing_material_cleanup(object_path, material_id) values(v_row.object_path, p_id) on conflict do nothing;
  insert into public.admin_management_history(entity, entity_id, operation, reason, before_data, actor_id)
  values('material', p_id::text, 'deletion_started', trim(p_reason), to_jsonb(v_row), (select auth.uid()));
end; $$;
