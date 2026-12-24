CREATE OR REPLACE FUNCTION public.reserve_agreement_boletos(p_sale_id uuid DEFAULT NULL::uuid, p_installment_ids uuid[] DEFAULT NULL::uuid[], p_proposal_id uuid DEFAULT NULL::uuid, p_discount_bps integer DEFAULT NULL::integer, p_entry_cents bigint DEFAULT NULL::bigint, p_installment_count integer DEFAULT NULL::integer, p_first_due_on date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_numbers integer[];
  v_id uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_charges_on date:=v_today;
  v_original bigint;
  v_late bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if p_proposal_id is not null then
    select a.sale_id,a.installment_ids,a.discount_bps,a.entry_cents,a.installment_count,greatest(a.first_due_on,v_today),
      least(v_today,greatest((a.created_at at time zone 'America/Sao_Paulo')::date,v_today-5))
    into p_sale_id,p_installment_ids,p_discount_bps,p_entry_cents,p_installment_count,p_first_due_on,v_charges_on
    from public.agreement_proposals a
    where a.id=p_proposal_id and a.status='accepted';
    if not found then return null; end if;
  end if;
  if not coalesce(p_discount_bps between 0 and 10000 and p_entry_cents>=0 and p_installment_count between 1 and 48
    and p_first_due_on between v_today and v_today+90,false) then return null; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' or v_sale.cancellation_pending_at>now()-interval '10 minutes'
    or exists(select 1 from public.agreements a where a.sale_id=p_sale_id and a.status='active') then return null; end if;
  delete from public.sale_payment_creations where sale_id=p_sale_id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id) then return null; end if;
  v_numbers:=private.agreement_installment_numbers(p_sale_id,p_installment_ids);
  if v_numbers is null or private.agreement_payment_blocked(p_sale_id,p_installment_ids,true) then return null; end if;
  select sum(i.amount_cents),sum(private.late_charges_cents(v_sale.id, i.amount_cents,i.due_on,v_charges_on))
  into v_original,v_late from public.installments i where i.id=any(p_installment_ids);
  if v_original+v_late-round(v_late::numeric*p_discount_bps/10000)-p_entry_cents<p_installment_count then return null; end if;
  insert into public.sale_payment_creations(sale_id,kind,bundle_numbers,agreement_actor_id,expires_at)
  values(p_sale_id,'agreement',v_numbers,(select auth.uid()),now()+interval '10 minutes') returning reservation_id into v_id;
  return jsonb_build_object('reservation_id',v_id,'boleto_charge_ids',private.reserved_installment_boleto_ids(p_sale_id,v_numbers));
end;
$$;
