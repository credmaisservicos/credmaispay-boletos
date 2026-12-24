CREATE OR REPLACE FUNCTION public.set_store_notes(p_store_id uuid, p_notes text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'store not found' using errcode = '22023'; end if;
  if length(coalesce(p_notes, '')) > 4000 then raise exception 'notes too long' using errcode = '22023'; end if;
  insert into public.store_controls (store_id, internal_notes, updated_by) values (p_store_id, trim(coalesce(p_notes, '')), (select auth.uid()))
  on conflict (store_id) do update set internal_notes = excluded.internal_notes, updated_by = excluded.updated_by, updated_at = now();
end; $$;
