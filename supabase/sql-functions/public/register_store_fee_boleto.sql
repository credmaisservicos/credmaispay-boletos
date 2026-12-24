CREATE OR REPLACE FUNCTION public.register_store_fee_boleto(p_fee_id uuid, p_boleto_url text, p_digitable_line text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_fee public.store_fees;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048 or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto details' using errcode = '22023';
  end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  if v_fee.boleto_url is not null then raise exception 'existing boleto requires audited correction' using errcode = '22023'; end if;
  update public.store_fees set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.boleto_registered', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month));
end;
$_$;
