CREATE OR REPLACE FUNCTION public.add_cpf_restriction(p_cpf text, p_reason text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_id uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_cpf !~ '^\d{11}$' then raise exception 'invalid cpf' using errcode = '22023'; end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'reason required' using errcode = '22023'; end if;
  if exists (select 1 from public.cpf_restrictions where cpf = v_cpf and removed_at is null) then
    raise exception 'cpf already restricted' using errcode = '23505';
  end if;
  insert into public.cpf_restrictions (cpf, reason, created_by) values (v_cpf, trim(p_reason), (select auth.uid())) returning id into v_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'restriction.added', jsonb_build_object('restriction_id', v_id, 'cpf_end', right(v_cpf, 4)));
  return v_id;
end;
$_$;
