-- Boletos are issued in CredMaisPay's name. The operator can now register an issued boleto
-- for any store's installment; the store keeps the ability to register its own.

create or replace function public.register_installment_boleto(
  p_installment_id uuid,
  p_boleto_url text,
  p_digitable_line text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_installment public.installments;
  v_application_id uuid;
  v_is_operator boolean := (select private.is_operator());
  v_store_id uuid := (select private.current_store_id());
begin
  if not v_is_operator and v_store_id is null then
    raise exception 'store or operator access required' using errcode = '42501';
  end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048
    or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto details' using errcode = '22023';
  end if;
  select * into v_installment from public.installments
  where id = p_installment_id and (v_is_operator or store_id = v_store_id)
  for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status <> 'scheduled' or v_installment.boleto_url is not null then
    raise exception 'installment already has a boleto or cannot be issued' using errcode = '22023';
  end if;
  update public.installments
  set status = 'issued', boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), ''), issued_at = now()
  where id = v_installment.id;
  select s.application_id into v_application_id
  from public.sales s where s.id = v_installment.sale_id and s.store_id = v_installment.store_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'boleto.registered',
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number,
      'registered_by', case when v_is_operator then 'operator' else 'store' end));
end;
$$;

revoke all on function public.register_installment_boleto(uuid, text, text) from public, anon;
grant execute on function public.register_installment_boleto(uuid, text, text) to authenticated;
