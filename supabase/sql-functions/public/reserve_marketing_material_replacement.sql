CREATE OR REPLACE FUNCTION public.reserve_marketing_material_replacement(p_id uuid, p_path text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  perform 1 from public.marketing_materials where id = p_id and not deletion_pending for update;
  if not found or coalesce(p_path, '') !~ '^materiais/[0-9a-f-]{36}[.](png|jpg|webp|pdf|mp4)$' then raise exception 'invalid replacement' using errcode = '22023'; end if;
  if exists(select 1 from storage.objects where bucket_id = 'marketing-materials' and name = p_path) then raise exception 'path already used' using errcode = '22023'; end if;
  insert into public.marketing_material_cleanup(object_path, material_id, eligible_after, upload_reservation) values(p_path, p_id, now() + interval '1 hour', true);
end; $_$;
