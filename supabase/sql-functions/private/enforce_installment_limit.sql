CREATE OR REPLACE FUNCTION private.enforce_installment_limit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_count integer; v_max integer;
begin
  if tg_table_name = 'application_decisions' then
    if new.action <> 'approved' or new.approved_installment_count is null then return new; end if;
    select store_id into v_store from public.applications where id = new.application_id;
    v_count := new.approved_installment_count;
  elsif tg_table_name = 'applications' then
    v_store := new.store_id; v_count := new.proposed_installment_count;
  else
    v_store := new.store_id; v_count := new.installment_count;
  end if;
  v_max := private.store_max_installments(v_store);
  if v_max is not null and v_count > v_max then
    raise exception 'parcelas_acima_do_limite: no máximo % parcelas para esta loja', v_max using errcode = '22023';
  end if;
  return new;
end; $$;
