CREATE OR REPLACE FUNCTION public.attach_agreement_installment_charge(p_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone, p_amount_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_item public.agreement_installments;
  v_agreement public.agreements;
  v_application_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id;
  if v_item.status <> 'open' or v_agreement.status <> 'active' then raise exception 'agreement installment is not payable' using errcode = '22023'; end if;
  if v_item.pix_copy_paste is not null and v_item.pix_expires_at > now() then raise exception 'a pix charge is still active' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' or p_amount_cents < v_item.amount_cents then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.agreement_installments set pix_charge_id = p_charge_id, pix_copy_paste = p_copy_paste, pix_expires_at = p_expires_at where id = v_item.id;
  select application_id into v_application_id from public.sales where id = v_agreement.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_item.store_id, v_application_id, null, 'agreement.installment_pix_created',
    jsonb_build_object('agreement_id', v_agreement.id, 'installment_number', v_item.number, 'amount_cents', p_amount_cents, 'expires_at', p_expires_at));
end;
$$;
