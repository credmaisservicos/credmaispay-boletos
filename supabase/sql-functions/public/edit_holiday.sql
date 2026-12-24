CREATE OR REPLACE FUNCTION public.edit_holiday(p_original_day date, p_day date, p_name text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.holidays;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_day is null or length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'invalid holiday' using errcode = '22023'; end if;
  select * into v_row from public.holidays where day = p_original_day for update;
  if not found then raise exception 'holiday not found' using errcode = 'P0002'; end if;
  update public.holidays set day = p_day, name = trim(p_name) where day = p_original_day;
  insert into public.admin_management_history(entity, entity_id, operation, before_data, after_data, actor_id) values('holiday', p_day::text, 'updated', to_jsonb(v_row), jsonb_build_object('day', p_day, 'name', trim(p_name)), (select auth.uid()));
end; $$;
