CREATE OR REPLACE FUNCTION public.save_application_checklist(p_application_id uuid, p_items text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_store uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if v_store is null then raise exception 'application not found' using errcode = '22023'; end if;
  if cardinality(coalesce(p_items, '{}')) > 30 or exists (select 1 from unnest(coalesce(p_items, '{}')) item where item !~ '^[a-z_]{2,40}$') then
    raise exception 'invalid items' using errcode = '22023';
  end if;
  insert into public.application_checklists (application_id, store_id, items, updated_by) values (p_application_id, v_store, coalesce(p_items, '{}'), (select auth.uid()))
  on conflict (application_id) do update set items = excluded.items, updated_by = excluded.updated_by, updated_at = now();
end; $_$;
