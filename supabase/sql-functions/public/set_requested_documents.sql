CREATE OR REPLACE FUNCTION public.set_requested_documents(p_application_id uuid, p_types text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_decision uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select id into v_decision from public.application_decisions where application_id = p_application_id order by created_at desc limit 1;
  if v_decision is null or not exists (select 1 from public.application_decisions where id = v_decision and action = 'needs_information') then
    raise exception 'last decision is not a request for information' using errcode = '22023';
  end if;
  update public.application_decisions set requested_documents = coalesce(p_types, '{}') where id = v_decision;
end; $$;
