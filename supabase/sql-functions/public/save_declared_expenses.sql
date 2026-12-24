CREATE OR REPLACE FUNCTION public.save_declared_expenses(p_application_id uuid, p_items jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_store uuid := (select private.current_store_id());
  v_item jsonb;
begin
  if v_store is null or not ((select private.store_can('propostas_criar')) or (select private.store_can('propostas_complementar'))) then raise exception 'store access required' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 12 then raise exception 'invalid expenses' using errcode = '22023'; end if;
  perform 1 from public.applications a where a.id = p_application_id and a.store_id = v_store
    and a.status in ('draft', 'needs_information')
    and ((select private.store_sees_all()) or a.created_by = (select auth.uid()))
    and ((select private.store_can('propostas_complementar'))
      or (a.status = 'draft' and a.created_by = (select auth.uid()) and (select private.store_can('propostas_criar'))))
    for update;
  if not found then raise exception 'application not editable' using errcode = 'P0002'; end if;
  delete from public.application_declared_expenses where application_id = p_application_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item -> 'monthly_cents') is distinct from 'number' or (v_item ->> 'monthly_cents') !~ '^[0-9]{1,9}$' then
      raise exception 'invalid expense value' using errcode = '22023';
    end if;
    insert into public.application_declared_expenses (application_id, store_id, category, monthly_cents)
    values (p_application_id, v_store, v_item ->> 'category', (v_item ->> 'monthly_cents')::bigint);
  end loop;
end; $_$;
