CREATE OR REPLACE FUNCTION public.operator_credit_mode() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_operator uuid;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;
  v_operator := private.single_credit_operator();
  return jsonb_build_object('single', v_operator is not null, 'operator_id', v_operator);
end;
$$;
