CREATE OR REPLACE FUNCTION public.claim_marketing_material_cleanup(p_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_path text;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  perform 1 from public.marketing_materials where id = p_id for update;
  if not found then raise exception 'material not found' using errcode = 'P0002'; end if;
  select object_path into v_path from public.marketing_material_cleanup where material_id = p_id and eligible_after <= now()
    and (claimed_at is null or claimed_at < now() - interval '5 minutes') order by created_at limit 1 for update;
  if v_path is not null then update public.marketing_material_cleanup set claimed_at = now() where object_path = v_path; end if;
  return v_path;
end; $$;
