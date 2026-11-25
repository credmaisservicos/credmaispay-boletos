create function private.installment_bundle_eligible(p_item public.installments, p_today date)
returns boolean language sql stable set search_path = '' as $$
  select (p_item).installment_number between 1 and 48 and (p_item).status not in ('paid','cancelled')
    and (p_item).agreement_id is null and (p_item).due_on < p_today
    and (p_item).boleto_url is null and (p_item).digitable_line is null
    and not ((p_item).provider_charge_id is not null and (p_item).pix_copy_paste is null)
    and not ((p_item).pix_copy_paste is not null and (p_item).pix_expires_at > now());
$$;
revoke all on function private.installment_bundle_eligible(public.installments, date) from public, anon, authenticated;

-- Redact payment instructions in the same snapshot that reads the pause state.
create or replace function public.pay_link_view(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if v_sale_id is null then return null; end if;
  update public.payment_links set last_viewed_at = now(), view_count = view_count + 1
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  with payment_state as materialized (
    select private.customer_payment_proof_pending(v_sale_id) as paused,
      exists (select 1 from public.sale_payoffs p where p.sale_id = v_sale_id and p.status = 'open' and p.charge_expires_at > now()) as has_payoff
  ), items as (
    select i.installment_number as number, i.due_on, i.amount_cents,
           (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.amount_cents, i.due_on, v_today) else 0 end)::bigint as updated_cents,
           case when not state.paused and i.boleto_url ~ '^https://' then i.boleto_url end as boleto_url,
           case when not state.paused then i.digitable_line end as digitable_line,
           (not state.paused and (i.boleto_url is not null or i.digitable_line is not null
             or (i.provider_charge_id is not null and i.pix_copy_paste is null))) as has_boleto_charge,
           (not state.paused and not state.has_payoff and private.installment_bundle_eligible(i, v_today) is true) as bundle_eligible
    from public.installments i
    cross join payment_state state
    where i.sale_id = v_sale_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null
  ), agreement_items as (
    select ai.number, ai.is_entry, ai.due_on, ai.amount_cents,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint as updated_cents,
           case when not state.paused and ai.boleto_url ~ '^https://' then ai.boleto_url end as boleto_url,
           case when not state.paused then ai.digitable_line end as digitable_line
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    cross join payment_state state
    where ag.sale_id = v_sale_id and ag.status = 'active' and ai.status = 'open'
  )
  select jsonb_build_object(
    'customer_first_name', split_part(c.full_name, ' ', 1), 'protocol', a.protocol, 'description', a.sale_description,
    'store_name', st.name, 'today', v_today, 'payment_paused', state.paused,
    'late_fee_bps', ps.late_fee_bps, 'late_interest_monthly_bps', ps.late_interest_monthly_bps,
    'support_phone', ps.support_phone, 'support_email', ps.support_email,
    'installments', coalesce((select jsonb_agg(to_jsonb(x) order by x.number) from items x), '[]'::jsonb),
    'agreement_installments', coalesce((select jsonb_agg(to_jsonb(y) order by y.number) from agreement_items y), '[]'::jsonb),
    'open_cents', (select coalesce(sum(x.updated_cents), 0) from items x) + (select coalesce(sum(y.updated_cents), 0) from agreement_items y),
    'overdue_count', (select count(*) from items x where x.due_on < v_today)
  ) into v_result
  from public.sales s
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = s.store_id
  cross join public.platform_settings ps
  cross join payment_state state
  where s.id = v_sale_id and s.id = private.payment_link_sale(p_token) and ps.singleton;
  return v_result;
end;
$$;

-- The quote is shared by the authenticated app and the public link.
create or replace function private.bundle_quote(p_sale_id uuid, p_numbers integer[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_numbers integer[]; v_sale record; v_items jsonb; v_ids uuid[]; v_total bigint; v_count integer;
  v_charge public.installment_bundles; v_last text;
begin
  select array_agg(distinct n order by n) into v_numbers from unnest(p_numbers) as n where n between 1 and 48;
  if p_numbers is null or v_numbers is null or cardinality(v_numbers) <> cardinality(p_numbers) or cardinality(v_numbers) < 2 then return null; end if;
  select s.id, a.protocol, c.full_name, c.cpf, c.email into v_sale
  from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
  where s.id=p_sale_id and s.status='active';
  if not found
    or private.customer_payment_proof_pending(p_sale_id)
    or exists(select 1 from public.sale_payoffs p where p.sale_id=p_sale_id and p.status='open' and p.charge_expires_at>now()) then return null; end if;
  select jsonb_agg(jsonb_build_object('installment_id',x.id,'installment_number',x.installment_number,'due_on',x.due_on,
           'amount_cents',x.amount_cents,'late_charges_cents',x.late,'pay_cents',x.amount_cents+x.late) order by x.installment_number),
         array_agg(x.id order by x.installment_number),sum(x.amount_cents+x.late),count(*)
    into v_items,v_ids,v_total,v_count
  from (
    select i.id,i.installment_number,i.due_on,i.amount_cents,private.late_charges_cents(i.amount_cents,i.due_on,v_today) as late
    from public.installments i
    where i.sale_id=v_sale.id and i.installment_number=any(v_numbers)
      and private.installment_bundle_eligible(i, v_today)
  ) x;
  if v_count is distinct from cardinality(v_numbers) then return null; end if;
  select * into v_charge from public.installment_bundles
  where sale_id=v_sale.id and status='open' and installment_ids=v_ids and amount_cents=v_total and charge_expires_at>now();
  if not found and exists(select 1 from public.installment_bundles where sale_id=v_sale.id and status='open' and charge_expires_at>now()) then return null; end if;
  select charge_id into v_last from public.installment_bundles where sale_id=v_sale.id and installment_ids=v_ids order by created_at desc limit 1;
  return jsonb_build_object(
    'sale_id',v_sale.id,'protocol',v_sale.protocol,'payer_name',v_sale.full_name,'payer_cpf',v_sale.cpf,'payer_email',v_sale.email,
    'numbers',to_jsonb(v_numbers),'items',v_items,'amount_cents',v_total,'last_charge_id',v_last,
    'pix_copy_paste',v_charge.pix_copy_paste,'pix_expires_at',v_charge.charge_expires_at);
end;
$$;

-- Recheck under the sale lock before returning or attaching any individual Pix.
create or replace function public.complete_installment_pix(p_kind text, p_id uuid, p_charge_id text default null,
  p_copy_paste text default null, p_expires_at timestamptz default null, p_amount_cents bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_item public.installments; v_agreement_item public.agreement_installments; v_sale public.sales; v_sale_id uuid;
  v_store uuid; v_charge text; v_copy text; v_expiry timestamptz; v_amount bigint; v_payable boolean;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_kind = 'installment' then
    select sale_id into v_sale_id from public.installments where id = p_id;
    if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
    select * into v_sale from public.sales where id = v_sale_id for update;
    if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
    select * into v_item from public.installments where id = p_id for update;
    if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
    v_payable := v_item.sale_id = v_sale.id and v_sale.status = 'active'
      and v_item.status not in ('paid','cancelled') and v_item.agreement_id is null
      and v_item.boleto_url is null and v_item.digitable_line is null
      and not (v_item.provider_charge_id is not null and v_item.pix_copy_paste is null)
      and not exists (select 1 from public.sale_payoffs p where p.sale_id = v_sale.id and p.status = 'open' and p.charge_expires_at > now())
      and not exists (select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open'
        and b.charge_expires_at>now() and v_item.id=any(b.installment_ids))
      and not private.customer_payment_proof_pending(v_sale.id);
    v_store := v_item.store_id; v_charge := v_item.provider_charge_id; v_copy := v_item.pix_copy_paste;
    v_expiry := v_item.pix_expires_at; v_amount := v_item.amount_cents;
  elsif p_kind = 'agreement_installment' then
    select a.sale_id into v_sale_id
    from public.agreement_installments ai join public.agreements a on a.id = ai.agreement_id
    where ai.id = p_id;
    if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
    select * into v_sale from public.sales where id = v_sale_id for update;
    if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
    select * into v_agreement_item from public.agreement_installments where id = p_id for update;
    if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
    v_payable := v_sale.status = 'active' and v_agreement_item.status = 'open' and v_agreement_item.boleto_url is null
      and v_agreement_item.digitable_line is null and exists (select 1 from public.agreements a
      where a.id = v_agreement_item.agreement_id and a.status = 'active' and a.sale_id = v_sale.id)
      and not private.customer_payment_proof_pending(v_sale.id);
    v_store := v_agreement_item.store_id; v_charge := v_agreement_item.pix_charge_id; v_copy := v_agreement_item.pix_copy_paste;
    v_expiry := v_agreement_item.pix_expires_at; v_amount := v_agreement_item.amount_cents;
  else raise exception 'invalid kind' using errcode = '22023'; end if;
  if p_charge_id is not null and (length(p_charge_id) not between 1 and 120 or length(coalesce(p_copy_paste,'')) not between 1 and 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' or p_amount_cents is null or p_amount_cents < v_amount) then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  if not v_payable then return jsonb_build_object('unavailable',true); end if;
  if v_copy is not null and v_expiry > now() then
    if p_charge_id is not null and p_charge_id is distinct from v_charge then return jsonb_build_object('unavailable',true); end if;
    select h.amount_cents into v_amount from public.bank_charge_history h where h.charge_id = v_charge;
    return jsonb_build_object('copyPaste',v_copy,'expiresAt',v_expiry,'amountCents',v_amount);
  end if;
  if p_charge_id is null then return null; end if;
  if p_expires_at <= now() then return jsonb_build_object('unavailable',true); end if;
  perform private.remember_bank_charge(p_charge_id,p_kind,p_id,v_store,p_amount_cents,p_expires_at);
  if p_kind = 'installment' then
    perform public.attach_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  else
    perform public.attach_agreement_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  end if;
  return jsonb_build_object('copyPaste',p_copy_paste,'expiresAt',p_expires_at,'amountCents',p_amount_cents);
end $$;
