-- Every open installment can receive its boleto, also when it is already overdue or the previous
-- emission failed, so the customer can always pay any installment (including in advance).
CREATE OR REPLACE FUNCTION public.register_installment_boleto(p_installment_id uuid, p_boleto_url text, p_digitable_line text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_installment public.installments;
  v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048
    or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto details' using errcode = '22023';
  end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status not in ('scheduled', 'overdue', 'failed') or v_installment.boleto_url is not null then
    raise exception 'installment already has a boleto or cannot be issued' using errcode = '22023';
  end if;
  update public.installments
  set status = case when v_installment.status = 'overdue' then 'overdue' else 'issued' end,
      boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), ''), issued_at = now()
  where id = v_installment.id;
  select s.application_id into v_application_id
  from public.sales s where s.id = v_installment.sale_id and s.store_id = v_installment.store_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'boleto.registered',
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number, 'registered_by', 'operator'));
end;
$function$;
