CREATE OR REPLACE FUNCTION public.register_agreement_boleto(p_id uuid, p_boleto_url text, p_digitable_line text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_item public.agreement_installments;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://' or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto' using errcode = '22023';
  end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found or v_item.status <> 'open' then raise exception 'agreement installment not open' using errcode = '22023'; end if;
  if v_item.boleto_url is not null then raise exception 'existing boleto requires audited correction' using errcode = '22023'; end if;
  update public.agreement_installments set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
end;
$$;
