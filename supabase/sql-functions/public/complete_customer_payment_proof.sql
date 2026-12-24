CREATE OR REPLACE FUNCTION public.complete_customer_payment_proof(p_reservation_id uuid, p_message text, p_charge_ids jsonb, p_authorizations jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_claim public.sale_payment_creations; v_sale public.sales; v_cpf text; v_name text; v_request_id uuid; v_store uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_message is null or length(trim(p_message)) not between 3 and 2000 then raise exception 'invalid proof message' using errcode = '22023'; end if;
  select * into v_claim from public.sale_payment_creations where reservation_id = p_reservation_id and kind = 'payment_proof' and expires_at > now() for update;
  if not found then raise exception 'payment proof reservation expired' using errcode = '22023'; end if;
  if p_charge_ids is distinct from coalesce(v_claim.proof_charge_ids, '[]'::jsonb)
    or p_authorizations is distinct from coalesce(v_claim.proof_authorizations, '[]'::jsonb) then
    raise exception 'payment cancellation set changed' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = v_claim.sale_id for update;
  if not found or v_sale.status = 'cancelled' then raise exception 'sale unavailable' using errcode = '22023'; end if;
  select c.cpf, c.full_name into v_cpf, v_name from public.applications a join public.customers c on c.id = a.customer_id where a.id = v_sale.application_id;
  if v_cpf is null then raise exception 'customer unavailable' using errcode = '22023'; end if;

  select id into v_request_id from public.customer_requests where sale_id = v_sale.id and cpf = v_cpf and kind = 'comprovante' and status = 'open' limit 1 for update;
  if v_request_id is null then
    if (select count(*) from public.customer_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 10 then
      raise exception 'too many customer requests' using errcode = '22023';
    end if;
    insert into public.customer_requests(cpf, customer_name, store_id, sale_id, kind, message)
      values(v_cpf, v_name, v_sale.store_id, v_sale.id, 'comprovante', trim(p_message)) returning id into v_request_id;
    insert into public.user_notifications(user_id, store_id, event_type, href, details)
      select m.user_id, v_sale.store_id, 'customer.request', '/operador/atendimentos', jsonb_build_object('kind', 'comprovante', 'name', v_name, 'request_id', v_request_id)
      from public.user_memberships m where m.role = 'operator' and m.active;
  end if;

  update public.asaas_operations o set state = 'closed', updated_at = now()
    where o.kind = 'charge' and o.state in ('creating', 'created', 'uncertain') and o.remote_id is not null
      and ('asaas:' || o.environment || ':' || o.remote_id) in (select jsonb_array_elements_text(p_charge_ids));
  update public.pix_automatic_authorizations pa set status = 'cancelled', cancellation_reason = 'Comprovante em análise', updated_at = now()
    where pa.id in (select (value->>'id')::uuid from jsonb_array_elements(p_authorizations) as items(value))
      and pa.sale_id = v_sale.id and pa.status in ('created', 'active');
  update public.sales set entry_pix_copy_paste = null, entry_charge_expires_at = now()
    where id = v_sale.id and entry_status = 'pending';
  update public.installments set provider_charge_id = null, pix_copy_paste = null, pix_expires_at = now(), boleto_url = null, digitable_line = null
    where sale_id = v_sale.id and status not in ('paid', 'cancelled');
  update public.agreement_installments ai set pix_charge_id = null, pix_copy_paste = null, pix_expires_at = now(), boleto_url = null, digitable_line = null
    from public.agreements a where ai.agreement_id = a.id and a.sale_id = v_sale.id and ai.status = 'open';
  update public.installment_bundles set status = 'replaced', charge_expires_at = now() where sale_id = v_sale.id and status = 'open';
  update public.sale_payoffs set status = 'replaced', charge_expires_at = now() where sale_id = v_sale.id and status = 'open';
  delete from public.sale_payment_creations where reservation_id = p_reservation_id;
  return jsonb_build_object('request_id', v_request_id);
end; $$;
