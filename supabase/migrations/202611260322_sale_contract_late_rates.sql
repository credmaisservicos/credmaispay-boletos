alter table public.sales
  add column late_fee_bps integer check (late_fee_bps between 0 and 200),
  add column late_interest_monthly_bps integer check (late_interest_monthly_bps between 0 and 100),
  add constraint sales_contract_late_rates_pair
    check ((late_fee_bps is null) = (late_interest_monthly_bps is null));

-- Recognize the two standard clauses and leave custom, conflicting, or unsupported terms for review.
create function private.contract_late_rates(p_body text)
returns table(fee_bps integer,interest_bps integer)
language sql immutable strict set search_path='' as $$
  with matches as (
    select replace(m[1],',','.')::numeric*100 fee,replace(m[2],',','.')::numeric*100 interest
    from regexp_matches(p_body,
      '(?:^|\n)(?:Sobre a parcela vencida incidem |4\. ATRASO\. )multa de ([0-9]{1,3}(?:[.,][0-9]{1,2})?)% e juros de ([0-9]{1,3}(?:[.,][0-9]{1,2})?)% ao mês, proporcionais aos dias',
      'gi') m
  )
  select min(fee)::integer,min(interest)::integer from matches
  having count(*)=1 and min(fee) between 0 and 200 and min(interest) between 0 and 100;
$$;

with proven as (
  select c.sale_id,r.fee_bps,r.interest_bps
  from public.sale_contracts c cross join lateral private.contract_late_rates(c.body) r
  where c.accepted_at is not null and c.accepted_sha256=c.body_sha256
    and c.body_sha256=encode(extensions.digest(c.body,'sha256'),'hex')
)
update public.sales s set late_fee_bps=p.fee_bps,late_interest_monthly_bps=p.interest_bps
from proven p where s.id=p.sale_id;

create function private.snapshot_contract_late_rates()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.accepted_sha256=new.body_sha256 and new.body_sha256=encode(extensions.digest(new.body,'sha256'),'hex') then
    update public.sales s set late_fee_bps=r.fee_bps,late_interest_monthly_bps=r.interest_bps
    from private.contract_late_rates(new.body) r where s.id=new.sale_id and s.late_fee_bps is null;
  end if;
  return null;
end;
$$;

create trigger sale_contracts_accepted_late_rates
after insert or update of status on public.sale_contracts
for each row when (new.status='accepted') execute function private.snapshot_contract_late_rates();

create function private.late_charges_cents(p_sale_id uuid,p_amount_cents bigint,p_due_on date,p_on date)
returns bigint language sql stable security definer set search_path='' as $$
  select case when p_on<=d.effective_day then 0::bigint else
    (round(p_amount_cents::numeric*coalesce(s.late_fee_bps,0)/10000)
      +round(p_amount_cents::numeric*coalesce(s.late_interest_monthly_bps,0)/10000*(p_on-d.effective_day)/30))::bigint
  end
  from public.sales s
  cross join lateral (select private.collection_effective_due_on(p_due_on) as effective_day offset 0) d
  where s.id=p_sale_id;
$$;

revoke all on function private.contract_late_rates(text),private.snapshot_contract_late_rates(),
  private.late_charges_cents(uuid,bigint,date,date) from public,anon,authenticated,service_role;
grant execute on function private.contract_late_rates(text),private.late_charges_cents(uuid,bigint,date,date) to postgres;

-- Every financial path supplies the sale rather than looking up current settings.

CREATE OR REPLACE FUNCTION private.agreement_offer_quote(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_sale record;
  v_ids uuid[];
  v_original bigint;
  v_late bigint;
  v_oldest date;
  v_discount_bps integer;
  v_discount bigint;
  v_total bigint;
  v_options jsonb;
begin
  select * into v_settings from public.platform_settings where singleton;
  if not coalesce(v_settings.agreement_offers_enabled, false) then return null; end if;
  select s.id, s.store_id, s.application_id, a.protocol, a.sale_description into v_sale
  from public.sales s join public.applications a on a.id = s.application_id
  where s.id = p_sale_id and s.status = 'active'
    and not exists (select 1 from public.agreements g where g.sale_id = s.id and g.status = 'active');
  if not found then return null; end if;
  select array_agg(i.id order by i.installment_number), sum(i.amount_cents), sum(private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today)), min(i.due_on)
  into v_ids, v_original, v_late, v_oldest
  from public.installments i
  where i.sale_id = v_sale.id and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today;
  if v_ids is null or v_today - v_oldest > v_settings.agreement_offer_max_overdue_days then return null; end if;
  v_discount_bps := least(v_settings.agreement_offer_discount_bps, v_settings.agreement_max_discount_bps);
  v_discount := round(v_late::numeric * v_discount_bps / 10000)::bigint;
  v_total := v_original + v_late - v_discount;
  select jsonb_agg(jsonb_build_object('count', n, 'part_cents', ceil(v_total::numeric / n)::bigint) order by n) into v_options
  from generate_series(2, v_settings.agreement_offer_max_installments) as n
  where ceil(v_total::numeric / n) >= v_settings.agreement_offer_min_part_cents;
  if v_options is null then return null; end if;
  return jsonb_build_object(
    'sale_id', v_sale.id, 'store_id', v_sale.store_id, 'application_id', v_sale.application_id, 'protocol', v_sale.protocol, 'product', v_sale.sale_description,
    'installment_ids', to_jsonb(v_ids), 'installments', cardinality(v_ids), 'original_cents', v_original, 'late_charges_cents', v_late,
    'discount_bps', v_discount_bps, 'discount_cents', v_discount, 'total_cents', v_total, 'first_due_on', v_today + 7, 'options', v_options);
end;
$function$;

CREATE OR REPLACE FUNCTION private.bundle_quote(p_sale_id uuid, p_numbers integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    select i.id,i.installment_number,i.due_on,i.amount_cents,private.late_charges_cents(i.sale_id, i.amount_cents,i.due_on,v_today) as late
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
$function$;

CREATE OR REPLACE FUNCTION private.case_followup_balance(p_sale_id uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select case when s.status='active' then
  case when s.entry_status='pending' then s.entry_cents else 0 end
  +coalesce((select sum(i.amount_cents+private.late_charges_cents(s.id, i.amount_cents,i.due_on,(now() at time zone 'America/Sao_Paulo')::date)) from public.installments i where i.sale_id=s.id and i.status not in('paid','cancelled') and i.agreement_id is null),0)
  +coalesce((select sum(i.amount_cents+private.late_charges_cents(s.id, i.amount_cents,i.due_on,(now() at time zone 'America/Sao_Paulo')::date)) from public.agreement_installments i join public.agreements a on a.id=i.agreement_id where a.sale_id=s.id and a.status='active' and i.status='open'),0)
 else 0 end::bigint from public.sales s where s.id=p_sale_id;
$function$;

CREATE OR REPLACE FUNCTION private.customer_agreement_pix_target_before_proof_reconciliation(p_token text, p_sale_id uuid, p_number integer)
 RETURNS TABLE(agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  return query
    select ai.id,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents((select a.sale_id from public.agreements a where a.id=ai.agreement_id), ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and ai.number = p_number and c.cpf = v_cpf
      and ag.status = 'active' and ai.status = 'open';
end;
$function$;

CREATE OR REPLACE FUNCTION private.customer_installment_pix_target_before_proof_reconciliation(p_token text, p_sale_id uuid, p_number integer)
 RETURNS TABLE(installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone, has_boleto boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  return query
    select i.id,
      (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) else 0 end)::bigint,
      a.protocol, c.full_name, c.cpf, c.email, i.provider_charge_id, i.pix_copy_paste, i.pix_expires_at,
      (i.boleto_url is not null or i.digitable_line is not null or (i.provider_charge_id is not null and i.pix_copy_paste is null))
    from public.installments i
    join public.sales s on s.id = i.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and i.installment_number = p_number and c.cpf = v_cpf
      and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null
      and not exists (select 1 from public.sale_payoffs p where p.sale_id = s.id and p.status = 'open' and p.charge_expires_at > now())
      and not exists (select 1 from public.installment_bundles b where b.sale_id=s.id and b.status='open' and b.charge_expires_at>now() and i.id=any(b.installment_ids))
      and not exists (select 1 from public.customer_requests r where r.sale_id=s.id and r.kind='comprovante' and r.status='open');
end;
$function$;

CREATE OR REPLACE FUNCTION private.customer_overview_before_payment_proof_reconciliation(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cpf text := private.customer_session_cpf(p_token); v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_result jsonb;
begin
  if v_cpf is null then return null; end if;
  select jsonb_build_object(
    'cpf', v_cpf,
    'name', (select c.full_name from public.customers c where c.cpf = v_cpf order by c.updated_at desc limit 1),
    'today', v_today,
    'late_fee_bps', (select late_fee_bps from public.platform_settings where singleton),
    'late_interest_monthly_bps', (select late_interest_monthly_bps from public.platform_settings where singleton),
    'support', (select jsonb_build_object('phone', nullif(support_phone, ''), 'email', nullif(support_email, ''), 'legal_name', nullif(beneficiary_legal_name, '')) from public.platform_settings where singleton),
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sale_id', s.id, 'late_fee_bps', s.late_fee_bps, 'late_interest_monthly_bps', s.late_interest_monthly_bps,
        'protocol', a.protocol, 'product', coalesce(nullif(a.sale_description, ''), 'Compra no crediÃ¡rio'),
        'store', st.name, 'store_phone', st.phone, 'created_at', s.created_at, 'status', s.status,
        'sale_amount_cents', s.sale_amount_cents, 'entry_cents', s.entry_cents, 'entry_status', s.entry_status, 'entry_paid_at', s.entry_paid_at, 'entry_charge_method', coalesce(s.entry_charge_method, 'customer_pix'),
        'entry_pix', case when s.entry_status = 'pending' and s.entry_charge_expires_at > now() and coalesce(s.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then s.entry_pix_copy_paste end,
        'installment_count', s.installment_count, 'frequency', s.payment_frequency, 'addon_rate_bps', s.addon_rate_bps, 'total_installments_cents', s.total_installments_cents,
        'contract', (select jsonb_build_object('status', sc.status, 'accepted_at', sc.accepted_at, 'sha256', sc.body_sha256) from public.sale_contracts sc where sc.sale_id = s.id and sc.status <> 'cancelled'),
        'installments', coalesce((select jsonb_agg(jsonb_build_object(
          'number', i.installment_number, 'due_on', i.due_on, 'amount_cents', i.amount_cents, 'status', i.status, 'paid_at', i.paid_at,
          'has_boleto_charge', (i.provider_charge_id is not null and i.pix_copy_paste is null),
          'paid_amount_cents', i.paid_amount_cents, 'renegotiated', i.agreement_id is not null,
          'boleto_url', case when i.status not in ('paid', 'cancelled') then i.boleto_url end, 'digitable_line', case when i.status not in ('paid', 'cancelled') then i.digitable_line end,
          'updated_cents', case when i.status not in ('paid', 'cancelled') and i.due_on < v_today then i.amount_cents + private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) end
        ) order by i.installment_number) from public.installments i where i.sale_id = s.id), '[]'::jsonb),
        'agreement', (select jsonb_build_object('total_cents', ag.total_cents, 'status', ag.status, 'created_at', ag.created_at, 'installments', coalesce((select jsonb_agg(jsonb_build_object(
            'number', ai.number, 'is_entry', ai.is_entry, 'due_on', ai.due_on, 'amount_cents', ai.amount_cents, 'status', ai.status, 'paid_at', ai.paid_at,
            'paid_amount_cents', ai.paid_amount_cents,
            'boleto_url', case when ai.status = 'open' then ai.boleto_url end, 'digitable_line', case when ai.status = 'open' then ai.digitable_line end,
            'updated_cents', case when ai.status = 'open' and ai.due_on < v_today then ai.amount_cents + private.late_charges_cents(s.id, ai.amount_cents, ai.due_on, v_today) end
          ) order by ai.number) from public.agreement_installments ai where ai.agreement_id = ag.id), '[]'::jsonb))
          from public.agreements ag where ag.sale_id = s.id and ag.status <> 'cancelled' order by ag.created_at desc limit 1)
      ) order by s.created_at desc)
      from public.customers c
      join public.applications a on a.customer_id = c.id
      join public.sales s on s.application_id = a.id
      join public.stores st on st.id = s.store_id
      where c.cpf = v_cpf), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'message', r.message, 'status', r.status, 'response', r.response, 'created_at', r.created_at, 'responded_at', r.responded_at, 'sale_id', r.sale_id, 'protocol', (select a.protocol from public.sales s join public.applications a on a.id = s.application_id where s.id = r.sale_id)) order by r.created_at desc) from public.customer_requests r where r.cpf = v_cpf), '[]'::jsonb)
  ) into v_result;
  return v_result;
end; $function$;

CREATE OR REPLACE FUNCTION private.pay_link_agreement_pix_target_before_proof_reconciliation(p_token text, p_number integer)
 RETURNS TABLE(agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  return query
    select ai.id,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents((select a.sale_id from public.agreements a where a.id=ai.agreement_id), ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and ai.number = p_number and ag.status = 'active' and ai.status = 'open';
end;
$function$;

CREATE OR REPLACE FUNCTION private.pay_link_installment_pix_target_before_proof_reconciliation(p_token text, p_number integer)
 RETURNS TABLE(installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone, has_boleto boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  return query
    select i.id,
           (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email,
           i.provider_charge_id, i.pix_copy_paste, i.pix_expires_at,
           (i.provider_charge_id is not null and i.pix_copy_paste is null)
    from public.installments i
    join public.sales s on s.id = i.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and i.installment_number = p_number
      and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.portal_agreement_pix_target_before_proof_reconciliation(p_token text, p_number integer)
 RETURNS TABLE(agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_sale_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if p_number is null or p_number not between 1 and 360
    or exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open') then return; end if;
  return query
    select ai.id,
      (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents((select a.sale_id from public.agreements a where a.id=ai.agreement_id), ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
      a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and ai.number = p_number and s.status = 'active' and ag.status = 'active' and ai.status = 'open'
      and not exists(select 1 from public.customer_requests r where r.sale_id = s.id and r.kind = 'comprovante' and r.status = 'open');
end; $function$;

CREATE OR REPLACE FUNCTION private.portal_installment_pix_target_before_proof_reconciliation(p_token text, p_number integer)
 RETURNS TABLE(installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone, has_boleto boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  return query
    select i.id,
           (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email,
           i.provider_charge_id, i.pix_copy_paste, i.pix_expires_at,
           (i.provider_charge_id is not null and i.pix_copy_paste is null)
    from public.installments i
    join public.sales s on s.id = i.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and i.installment_number = p_number
      and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.portal_view_before_proof_gate(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_link public.customer_portal_links;
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_sale from public.sales where id = v_link.sale_id;
  update public.customer_portal_links set last_viewed_at = now(), view_count = view_count + 1 where id = v_link.id;

  select jsonb_build_object(
    'customer_first_name', split_part(c.full_name, ' ', 1),
    'protocol', a.protocol,
    'description', a.sale_description,
    'store_name', st.name,
    'store_phone', st.phone,
    'sale_status', v_sale.status,
    'sale_amount_cents', v_sale.sale_amount_cents,
    'entry_cents', v_sale.entry_cents,
    'entry_status', v_sale.entry_status,
    'entry_charge_method', coalesce(v_sale.entry_charge_method, 'customer_pix'),
    'entry_paid_at', v_sale.entry_paid_at,
    'entry_pix', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() and coalesce(v_sale.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then v_sale.entry_pix_copy_paste end,
    'entry_pix_expires_at', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() and coalesce(v_sale.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then v_sale.entry_charge_expires_at end,
    'installment_count', v_sale.installment_count,
    'payment_frequency', v_sale.payment_frequency,
    'late_fee_bps', coalesce(v_sale.late_fee_bps,0),
    'late_interest_monthly_bps', coalesce(v_sale.late_interest_monthly_bps,0),
    'beneficiary_legal_name', s.beneficiary_legal_name,
    'beneficiary_cnpj', s.beneficiary_cnpj,
    'support_phone', s.support_phone,
    'support_email', s.support_email,
    'today', v_today,
    'installments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'number', i.installment_number,
        'due_on', i.due_on,
        'amount_cents', i.amount_cents,
        'status', i.status,
        'paid_at', i.paid_at,
        'has_boleto_charge', (i.provider_charge_id is not null and i.pix_copy_paste is null),
        'paid_amount_cents', i.paid_amount_cents,
        'boleto_url', case when i.status not in ('paid', 'cancelled') then i.boleto_url end,
        'digitable_line', case when i.status not in ('paid', 'cancelled') then i.digitable_line end,
        'updated_cents', case when i.status not in ('paid', 'cancelled') and i.due_on < v_today
          then i.amount_cents + private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) end
      ) order by i.installment_number)
      from public.installments i where i.sale_id = v_sale.id and i.agreement_id is null
    ), '[]'::jsonb),
    'agreement', (
      select jsonb_build_object('total_cents', a.total_cents, 'installment_count', (select count(*) from public.agreement_installments x where x.agreement_id = a.id),
        'installments', coalesce((select jsonb_agg(jsonb_build_object(
          'number', ai.number, 'is_entry', ai.is_entry, 'due_on', ai.due_on, 'amount_cents', ai.amount_cents, 'status', ai.status, 'paid_at', ai.paid_at,
          'paid_amount_cents', ai.paid_amount_cents,
          'boleto_url', case when ai.status = 'open' then ai.boleto_url end,
          'digitable_line', case when ai.status = 'open' then ai.digitable_line end,
          'updated_cents', case when ai.status = 'open' and ai.due_on < v_today then ai.amount_cents + private.late_charges_cents(v_sale.id, ai.amount_cents, ai.due_on, v_today) end
        ) order by ai.number) from public.agreement_installments ai where ai.agreement_id = a.id), '[]'::jsonb))
      from public.agreements a where a.sale_id = v_sale.id and a.status in ('active', 'completed')
      order by a.created_at desc limit 1
    )
  ) into v_result
  from public.applications a
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings s
  where a.id = v_sale.application_id and s.singleton;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION private.reserve_manual_payment_writeoff_before_manual_boleto_guard(p_kind text, p_id uuid, p_paid_on date, p_received_cents bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale_id uuid; v_sale public.sales; v_installment public.installments; v_agreement_item public.agreement_installments;
  v_agreement public.agreements; v_claim uuid; v_charges jsonb; v_authorizations jsonb;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_received bigint; v_max bigint;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 then raise exception 'invalid payment date' using errcode='22023'; end if;
  if p_kind='installment' then
    select sale_id into v_sale_id from public.installments where id=p_id;
    if not found then return jsonb_build_object('unavailable',true); end if;
    select * into v_sale from public.sales where id=v_sale_id for update;
    if not found then return jsonb_build_object('unavailable',true); end if;
    select * into v_installment from public.installments where id=p_id for update;
    if not found or v_installment.sale_id<>v_sale.id or v_installment.status in ('paid','cancelled') then return jsonb_build_object('unavailable',true); end if;
    v_max:=v_installment.amount_cents+private.late_charges_cents(v_sale_id, v_installment.amount_cents,v_installment.due_on,p_paid_on);
    v_received:=coalesce(p_received_cents,v_max);
    if v_received<v_installment.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  elsif p_kind='agreement_installment' then
    select a.sale_id into v_sale_id from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id where ai.id=p_id;
    if not found then return jsonb_build_object('unavailable',true); end if;
    select * into v_sale from public.sales where id=v_sale_id for update;
    if not found then return jsonb_build_object('unavailable',true); end if;
    select * into v_agreement_item from public.agreement_installments where id=p_id for update;
    if not found or v_agreement_item.status<>'open' then return jsonb_build_object('unavailable',true); end if;
    select * into v_agreement from public.agreements where id=v_agreement_item.agreement_id for update;
    if not found or v_agreement.status<>'active' or v_agreement.sale_id<>v_sale.id then return jsonb_build_object('unavailable',true); end if;
    -- A manually registered boleto has no provider ID to cancel or reconcile, so leave it untouched.
    if v_agreement_item.boleto_url is not null and coalesce(v_agreement_item.pix_charge_id,'') not like 'asaas:%' then
      raise exception 'manual boleto without a tracked Asaas charge' using errcode='22023';
    end if;
    v_max:=v_agreement_item.amount_cents+private.late_charges_cents(v_sale_id, v_agreement_item.amount_cents,v_agreement_item.due_on,p_paid_on);
    v_received:=coalesce(p_received_cents,v_max);
    if v_received<v_agreement_item.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  elsif p_kind='entry' then
    if p_received_cents is not null then raise exception 'entry received amount is not supported' using errcode='22023'; end if;
    select * into v_sale from public.sales where id=p_id for update;
    if not found or v_sale.entry_status<>'pending' then return jsonb_build_object('unavailable',true); end if;
    v_sale_id:=v_sale.id;
  else raise exception 'invalid payment kind' using errcode='22023'; end if;

  delete from public.sale_payment_creations where sale_id=v_sale_id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id) then return jsonb_build_object('busy',true); end if;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,agreement_installment_id,expires_at)
  values(v_sale_id,'manual_writeoff',case when p_kind='installment' then p_id end,case when p_kind='agreement_installment' then p_id end,now()+interval '10 minutes')
  returning reservation_id into v_claim;

  if p_kind='installment' then
    if exists(select 1 from public.asaas_operations o where o.kind='charge' and o.state in ('creating','uncertain') and o.remote_id is null and (
      o.target_reference='installment:'||p_id::text or o.target_reference='payoff:'||v_sale_id::text
      or (o.target_reference='bundle:'||v_sale_id::text and exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[p_id]::uuid[])))) then
      delete from public.sale_payment_creations where reservation_id=v_claim; return jsonb_build_object('busy',true);
    end if;
    select coalesce(jsonb_agg(distinct charge_id),'[]'::jsonb) into v_charges from (
      select i.provider_charge_id as charge_id from public.installments i where i.id=p_id and i.provider_charge_id like 'asaas:%'
      union select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null and o.target_reference='installment:'||p_id::text
      union select b.charge_id from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[p_id]::uuid[] and b.charge_id like 'asaas:%'
      union select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null and o.target_reference='bundle:'||v_sale_id::text and exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[p_id]::uuid[] and b.charge_id='asaas:'||o.environment||':'||o.remote_id)
      union select p.charge_id from public.sale_payoffs p where p.sale_id=v_sale_id and p.status='open' and p.charge_id like 'asaas:%'
      union select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null and o.target_reference='payoff:'||v_sale_id::text
    ) charges;
    v_authorizations:='[]'::jsonb;
  elsif p_kind='agreement_installment' then
    if exists(select 1 from public.asaas_operations o where o.kind='charge' and o.state in ('creating','uncertain') and o.remote_id is null and o.target_reference='agreement_installment:'||p_id::text) then
      delete from public.sale_payment_creations where reservation_id=v_claim; return jsonb_build_object('busy',true);
    end if;
    select coalesce(jsonb_agg(distinct charge_id),'[]'::jsonb) into v_charges from (
      select ai.pix_charge_id as charge_id from public.agreement_installments ai where ai.id=p_id and ai.pix_charge_id like 'asaas:%'
      union select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null and o.target_reference='agreement_installment:'||p_id::text
    ) charges;
    v_authorizations:='[]'::jsonb;
  else
    select coalesce(jsonb_agg(distinct charge_id),'[]'::jsonb) into v_charges from (select v_sale.entry_charge_id as charge_id where v_sale.entry_charge_id like 'asaas:%') charges;
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'remote_id',remote_id) order by id),'[]'::jsonb) into v_authorizations
      from public.pix_automatic_authorizations where sale_id=v_sale_id and status in ('created','active');
  end if;
  return jsonb_build_object('reservation_id',v_claim,'charge_ids',v_charges,'authorizations',v_authorizations);
end; $function$;

CREATE OR REPLACE FUNCTION private.sale_payoff_items(p_sale_id uuid, p_on date)
 RETURNS TABLE(installment_id uuid, installment_number integer, due_on date, amount_cents bigint, late_charges_cents bigint, discount_cents bigint, pay_cents bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select x.id, x.installment_number, x.due_on, x.amount_cents, x.late, x.discount, x.amount_cents + x.late - x.discount
  from (
    select i.id, i.installment_number, i.due_on, i.amount_cents,
           case when i.due_on < p_on then private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, p_on) else 0 end as late,
           -- Floor-based principal share: the add-on removed is rounded up, in the customer's favor.
           case when i.due_on > p_on then greatest(i.amount_cents - (r.upto_cents - r.before_cents), 0) else 0 end as discount
    from public.installments i
    cross join lateral private.installment_principal_range(i.id) r
    where i.sale_id = p_sale_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null
  ) x
  order by x.installment_number;
$function$;

CREATE OR REPLACE FUNCTION public.claim_promise_deliveries(p_limit integer DEFAULT 50, p_pix boolean DEFAULT false)
 RETURNS TABLE(delivery_id uuid, delivery_token uuid, payload jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; r record; d public.operational_deliveries; v_cpf text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for r in
    select cc.id, cc.sale_id, s.store_id from public.collection_contacts cc join public.sales s on s.id = cc.sale_id
    where cc.outcome = 'promised' and cc.promise_status = 'open' and cc.promised_on = v_today
      and cc.promise_reminded_at is null and s.status = 'active'
      and not exists (select 1 from public.collection_contacts n where n.sale_id = cc.sale_id and n.created_at > cc.created_at)
      and exists (select 1 from public.installments i where i.sale_id = cc.sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null and i.due_on <= v_today)
      and private.operational_delivery_due('promise:' || cc.id)
    order by cc.created_at, cc.id limit least(greatest(coalesce(p_limit,50),1),200) for update of cc skip locked
  loop
    d := private.reserve_operational_delivery('promise', 'promise:' || r.id, r.id, r.store_id);
    if d.id is null then continue; end if;
    select c.cpf into v_cpf from public.sales s join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id where s.id = r.sale_id;
    -- Contact recovery takes the same lock before invalidating links and replacing contacts.
    perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
    delivery_id := d.id; delivery_token := d.claim_token;
    select jsonb_build_object('contact_id', r.id, 'sale_id', r.sale_id, 'customer_name', c.full_name,
      'phone', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('whatsapp','all')) then null else c.phone end,
      'email', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('email','all')) then null else c.email end,
      'protocol', a.protocol, 'open_cents', (select coalesce(sum(i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents,i.due_on,v_today) else 0 end),0)
        from public.installments i where i.sale_id = r.sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null and i.due_on <= v_today),
      'pay_token', case when coalesce(p_pix,false) then private.issue_payment_link(r.sale_id,'promise') end)
    into payload from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = r.sale_id;
    return next;
  end loop;
end; $function$;

CREATE OR REPLACE FUNCTION public.create_agreement(p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint, p_installment_count integer, p_first_due_on date, p_note text DEFAULT NULL::text, p_charges_on date DEFAULT NULL::date, p_reservation_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_charges_on date;
  v_item record;
  v_original bigint := 0;
  v_late bigint := 0;
  v_share bigint := 0;
  v_discount bigint;
  v_total bigint;
  v_rest bigint;
  v_part bigint;
  v_remainder bigint;
  v_agreement uuid;
  v_offset integer;
  v_numbers integer[];
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  -- Late fees as of p_charges_on (the day of an accepted proposal, at most 5 days ago); default today.
  v_charges_on := least(v_today, greatest(coalesce(p_charges_on, v_today), v_today - 5));
  if p_installment_ids is null or cardinality(p_installment_ids) = 0 or p_discount_bps is null or p_discount_bps not between 0 and 10000
    or p_entry_cents is null or p_entry_cents < 0 or p_installment_count is null or p_installment_count not between 1 and 48
    or p_first_due_on is null or p_first_due_on < v_today or p_first_due_on > v_today + 90 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid agreement terms' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' or v_sale.cancellation_pending_at>now()-interval '10 minutes' then raise exception 'sale not active' using errcode = '22023'; end if;
  if exists (select 1 from public.agreements where sale_id = v_sale.id and status = 'active') then
    raise exception 'sale already has an active agreement' using errcode = '22023';
  end if;
  v_numbers:=private.agreement_installment_numbers(p_sale_id,p_installment_ids);
  if v_numbers is null or private.agreement_payment_blocked(p_sale_id,p_installment_ids,false) then
    raise exception 'agreement has unsettled payment instructions' using errcode='22023';
  end if;
  if (p_reservation_id is null and exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id and expires_at>now()))
    or (p_reservation_id is not null and not exists(select 1 from public.sale_payment_creations
      where sale_id=p_sale_id and kind='agreement' and reservation_id=p_reservation_id and expires_at>now()
        and agreement_actor_id=(select auth.uid()) and bundle_numbers=v_numbers)) then
    raise exception 'agreement payment reservation changed' using errcode='55P03';
  end if;
  if (select count(*) from public.installments where id = any(p_installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled'))
    <> cardinality(p_installment_ids) then
    raise exception 'installments must be open and belong to the sale' using errcode = '22023';
  end if;

  insert into public.agreements (store_id, sale_id, original_cents, late_charges_cents, discount_cents, total_cents, entry_cents, installment_count, store_share_cents, note, created_by)
  values (v_sale.store_id, v_sale.id, 1, 0, 0, 1, 0, p_installment_count, 0, nullif(trim(p_note), ''), (select auth.uid()))
  returning id into v_agreement;

  for v_item in
    select i.id, i.status, i.amount_cents, i.due_on, r.before_cents, r.upto_cents
    from public.installments i cross join lateral private.installment_principal_range(i.id) r
    where i.id = any(p_installment_ids) order by i.installment_number
    for update of i
  loop
    insert into public.agreement_items (agreement_id, installment_id, previous_status, amount_cents, late_charges_cents, store_share_cents)
    values (v_agreement, v_item.id, v_item.status, v_item.amount_cents,
      private.late_charges_cents(v_sale.id, v_item.amount_cents, v_item.due_on, v_charges_on),
      private.net_payout_cents(v_sale.id, v_sale.entry_cents + v_item.before_cents, v_sale.entry_cents + v_item.upto_cents));
    update public.installments set status = 'cancelled', agreement_id = v_agreement where id = v_item.id;
    update public.notification_jobs set status = 'cancelled', updated_at = now() where installment_id = v_item.id and status = 'scheduled';
  end loop;
  select sum(amount_cents), sum(late_charges_cents), sum(store_share_cents) into v_original, v_late, v_share
  from public.agreement_items where agreement_id = v_agreement;

  v_discount := round(v_late::numeric * p_discount_bps / 10000)::bigint;
  v_total := v_original + v_late - v_discount;
  if p_entry_cents >= v_total then raise exception 'entry must be lower than the total' using errcode = '22023'; end if;
  update public.agreements set original_cents = v_original, late_charges_cents = v_late, discount_cents = v_discount,
    total_cents = v_total, entry_cents = p_entry_cents, store_share_cents = v_share
  where id = v_agreement;

  v_offset := 0;
  if p_entry_cents > 0 then
    insert into public.agreement_installments (agreement_id, store_id, number, is_entry, due_on, amount_cents)
    values (v_agreement, v_sale.store_id, 1, true, v_today, p_entry_cents);
    v_offset := 1;
  end if;
  v_rest := v_total - p_entry_cents;
  v_part := v_rest / p_installment_count;
  v_remainder := v_rest - v_part * p_installment_count;
  insert into public.agreement_installments (agreement_id, store_id, number, due_on, amount_cents)
  select v_agreement, v_sale.store_id, v_offset + n,
    (p_first_due_on + make_interval(months => n - 1))::date,
    v_part + case when n <= v_remainder then 1 else 0 end
  from generate_series(1, p_installment_count) as s(n);

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'agreement.created',
    jsonb_build_object('agreement_id', v_agreement, 'installments', cardinality(p_installment_ids), 'total_cents', v_total,
      'discount_cents', v_discount, 'store_share_cents', v_share));
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
  return v_agreement;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_agreement_proposal(p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint, p_installment_count integer, p_first_due_on date, p_total_cents bigint, p_part_cents bigint, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale public.sales;
  v_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_original bigint;
  v_late bigint;
  v_total bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_installment_ids is null or cardinality(p_installment_ids) = 0 or p_discount_bps is null or p_discount_bps not between 0 and 10000
    or p_entry_cents is null or p_entry_cents < 0 or p_installment_count is null or p_installment_count not between 1 and 48
    or p_first_due_on is null or p_first_due_on < v_today or p_first_due_on > v_today + 90 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid agreement terms' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id and status = 'active';
  if not found then raise exception 'sale not active' using errcode = '22023'; end if;
  if (select count(*) from public.installments where id = any(p_installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled'))
    <> cardinality(p_installment_ids) then
    raise exception 'installments must be open and belong to the sale' using errcode = '22023';
  end if;
  select coalesce(sum(i.amount_cents), 0), coalesce(sum(private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today)), 0)
  into v_original, v_late
  from public.installments i where i.id = any(p_installment_ids);
  v_total := v_original + v_late - round(v_late::numeric * p_discount_bps / 10000)::bigint;
  if p_entry_cents >= v_total then raise exception 'entry must be lower than the total' using errcode = '22023'; end if;
  update public.agreement_proposals set status = 'expired' where sale_id = p_sale_id and status = 'pending';
  insert into public.agreement_proposals (sale_id, store_id, installment_ids, discount_bps, entry_cents, installment_count, first_due_on, total_cents, part_cents, note, created_by)
  values (p_sale_id, v_sale.store_id, p_installment_ids, p_discount_bps, p_entry_cents, p_installment_count, p_first_due_on, v_total,
    ceil((v_total - p_entry_cents)::numeric / p_installment_count)::bigint, nullif(trim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.customer_renegotiation(p_token text, p_sale_id uuid, p_entry bigint, p_count integer, p_capacity bigint, p_submit boolean DEFAULT false, p_expected_total bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cpf text:=private.customer_session_cpf(p_token); v_sale public.sales; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
 v_total bigint; v_left bigint; v_count integer; v_values bigint[]; v_request text; v_existing uuid; v_message text;
begin
 if v_cpf is null then return jsonb_build_object('error','invalid_session'); end if;
 select s.* into v_sale from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
 where s.id=p_sale_id and c.cpf=v_cpf and s.status='active' for update of s;
 if not found then return jsonb_build_object('error','invalid'); end if;
 v_total:=case when v_sale.entry_status='pending' then v_sale.entry_cents else 0 end;
 select v_total+coalesce(sum(i.amount_cents+private.late_charges_cents(v_sale.id, i.amount_cents,i.due_on,v_today)),0) into v_total
 from public.installments i where i.sale_id=v_sale.id and i.status not in('paid','cancelled') and i.agreement_id is null;
 select v_total+coalesce(sum(i.amount_cents+private.late_charges_cents(v_sale.id, i.amount_cents,i.due_on,v_today)),0) into v_total
 from public.agreement_installments i join public.agreements a on a.id=i.agreement_id
 where a.sale_id=v_sale.id and a.status='active' and i.status='open';
 if p_entry is null or p_count is null or p_capacity is null or v_total<1 or p_entry<0 or p_entry>=v_total or p_count<0 or p_count>48 or p_capacity<0 then return jsonb_build_object('error','invalid'); end if;
 v_left:=v_total-p_entry;
 v_count:=case when p_count>0 then p_count when p_capacity>0 then least(49,ceil(v_left::numeric/p_capacity))::integer else 0 end;
 if v_count<1 or v_count>48 or v_count>v_left then return jsonb_build_object('error','invalid');end if;
 select array_agg(v_left/v_count+case when n<=v_left%v_count then 1 else 0 end order by n) into v_values from generate_series(1,v_count) n;
 if p_capacity>0 and v_values[1]>p_capacity then return jsonb_build_object('error','invalid');end if;
 if p_submit then
  if p_expected_total is distinct from v_total then return jsonb_build_object('error','changed');end if;
  select r.id into v_existing from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id
   where q.sale_id=v_sale.id and r.cpf=v_cpf and r.status in('open','answered') order by r.created_at desc limit 1;
  if v_existing is not null then return jsonb_build_object('request_id',v_existing,'duplicate',true);end if;
  v_message:=format('Proposta de renegociaÃ§Ã£o para anÃ¡lise humana. DÃ­vida consultada: %s centavos. Entrada: %s centavos. Parcelas mensais em centavos: %s. Total sem desconto: %s centavos. SimulaÃ§Ã£o sem aceite e sem alteraÃ§Ã£o da dÃ­vida.',v_total,p_entry,array_to_string(v_values,', '),v_total);
  v_request:=public.customer_create_request(p_token,'renegociacao',v_sale.id,v_message);
  if v_request !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error',v_request);end if;
  insert into public.customer_renegotiation_requests(request_id,sale_id,total_cents,entry_cents,installment_cents) values(v_request::uuid,v_sale.id,v_total,p_entry,v_values);
  return jsonb_build_object('request_id',v_request);
 end if;
 return jsonb_build_object('total_cents',v_total,'entry_cents',p_entry,'installments',v_values,'as_of',v_today);
end $function$;

CREATE OR REPLACE FUNCTION public.mark_agreement_installment_paid(p_id uuid, p_paid_on date, p_note text DEFAULT NULL::text, p_received_cents bigint DEFAULT NULL::bigint, p_reservation_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_item public.agreement_installments; v_agreement public.agreements; v_sale public.sales; v_sale_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_max bigint; v_received bigint; v_before bigint; v_share bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation_id,'agreement_installment',p_id,p_paid_on,p_received_cents) then
    raise exception 'write-off authorization required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then raise exception 'invalid payment date or note' using errcode='22023'; end if;
  select a.sale_id into v_sale_id from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id where ai.id=p_id;
  if not found then raise exception 'agreement installment not found' using errcode='P0002'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id and agreement_installment_id=p_id and reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()) then raise exception 'write-off reservation required' using errcode='22023'; end if;
  select * into v_item from public.agreement_installments where id=p_id for update;
  if not found or v_item.status<>'open' then raise exception 'agreement installment not open' using errcode='22023'; end if;
  select * into v_agreement from public.agreements where id=v_item.agreement_id for update;
  if not found or v_agreement.status<>'active' or v_agreement.sale_id<>v_sale_id then raise exception 'agreement not active' using errcode='22023'; end if;
  select * into v_sale from public.sales where id=v_sale_id;
  v_max:=v_item.amount_cents+private.late_charges_cents(v_sale_id, v_item.amount_cents,v_item.due_on,p_paid_on);
  v_received:=coalesce(p_received_cents,v_max);
  if v_received<v_item.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  update public.agreement_installments set status='paid',paid_at=(p_paid_on+time '12:00') at time zone 'America/Sao_Paulo',paid_amount_cents=v_received,late_charges_cents=v_received-v_item.amount_cents where id=v_item.id;
  select coalesce(sum(amount_cents),0) into v_before from public.agreement_installments where agreement_id=v_agreement.id and number<v_item.number;
  v_share:=floor(v_agreement.store_share_cents::numeric*(v_before+v_item.amount_cents)/v_agreement.total_cents)::bigint-floor(v_agreement.store_share_cents::numeric*v_before/v_agreement.total_cents)::bigint;
  if v_share>0 then
    insert into public.store_payouts(store_id,sale_id,agreement_installment_id,source,amount_cents,gross_cents,commission_cents)
    values(v_agreement.store_id,v_agreement.sale_id,v_item.id,'agreement',v_share,v_item.amount_cents,0) on conflict do nothing;
  end if;
  if not exists(select 1 from public.agreement_installments where agreement_id=v_agreement.id and status='open') then update public.agreements set status='completed' where id=v_agreement.id; end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_agreement.store_id,v_sale.application_id,(select auth.uid()),'agreement.installment_paid',jsonb_build_object('agreement_id',v_agreement.id,'installment_number',v_item.number,'received_cents',v_received,'payout_cents',v_share,'paid_on',p_paid_on,'note',nullif(trim(p_note),'')));
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.mark_installment_paid(p_installment_id uuid, p_paid_on date, p_note text, p_received_cents bigint, p_reservation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_installment public.installments; v_sale_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_received bigint; v_max bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator finance access required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation_id,'installment',p_installment_id,p_paid_on,p_received_cents) then
    raise exception 'write-off authorization required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then raise exception 'invalid payment date or note' using errcode='22023'; end if;
  select sale_id into v_sale_id from public.installments where id=p_installment_id;
  if not found then raise exception 'installment not found' using errcode='P0002'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  select * into v_installment from public.installments where id=p_installment_id and sale_id=v_sale_id for update;
  if not found or v_installment.status in ('paid','cancelled') then raise exception 'installment already paid or cancelled' using errcode='22023'; end if;
  if not exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id and installment_id=p_installment_id and reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()) then raise exception 'write-off reservation required' using errcode='22023'; end if;
  v_max:=v_installment.amount_cents+private.late_charges_cents(v_sale_id, v_installment.amount_cents,v_installment.due_on,p_paid_on);
  v_received:=coalesce(p_received_cents,v_max);
  if v_received<v_installment.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  perform private.settle_installment(v_installment.id,(p_paid_on+time '12:00') at time zone 'America/Sao_Paulo','installment.paid_manual',(select auth.uid()),jsonb_build_object('method','manual','paid_on',p_paid_on,'note',nullif(trim(p_note),''),'received_cents',v_received));
  update public.installments set paid_amount_cents=v_received,late_charges_cents=v_received-v_installment.amount_cents where id=v_installment.id;
  update public.installment_bundles set status='replaced',charge_expires_at=now() where sale_id=v_sale_id and status='open' and installment_ids @> array[p_installment_id]::uuid[];
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.pay_link_view(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
           (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) else 0 end)::bigint as updated_cents,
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
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents(v_sale_id, ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint as updated_cents,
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
    'late_fee_bps', coalesce(s.late_fee_bps,0), 'late_interest_monthly_bps', coalesce(s.late_interest_monthly_bps,0),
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
$function$;

CREATE OR REPLACE FUNCTION public.reserve_agreement_boletos(p_sale_id uuid DEFAULT NULL::uuid, p_installment_ids uuid[] DEFAULT NULL::uuid[], p_proposal_id uuid DEFAULT NULL::uuid, p_discount_bps integer DEFAULT NULL::integer, p_entry_cents bigint DEFAULT NULL::bigint, p_installment_count integer DEFAULT NULL::integer, p_first_due_on date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.reserve_installment_pix(p_installment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale_id uuid; v_sale public.sales; v_item public.installments; v_result jsonb; v_claim uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_amount bigint;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select sale_id into v_sale_id from public.installments where id = p_installment_id;
  if not found then return jsonb_build_object('unavailable', true); end if;
  select * into v_sale from public.sales where id = v_sale_id for update;
  if not found then return jsonb_build_object('unavailable', true); end if;
  select * into v_item from public.installments where id = p_installment_id for update;
  if not found or v_item.sale_id is distinct from v_sale.id then
    return jsonb_build_object('unavailable', true);
  end if;

  -- An active payoff covers the whole sale. Reject before reusing an old Pix or
  -- reserving a new provider call, even if the lower-level completion guard changes.
  if exists (select 1 from public.sale_payoffs p
    where p.sale_id = v_sale.id and p.status = 'open' and p.charge_expires_at > now()) then
    return jsonb_build_object('unavailable', true);
  end if;

  -- Check the locked installment before reusing a Pix or reserving another provider call.
  if v_item.boleto_url is not null or v_item.digitable_line is not null then
    return jsonb_build_object('unavailable', true);
  end if;
  v_result := public.complete_installment_pix('installment', p_installment_id);
  if v_result is not null then return v_result; end if;
  delete from public.sale_payment_creations where sale_id = v_sale.id and expires_at <= now();
  if exists (select 1 from public.sale_payment_creations c where c.sale_id = v_sale.id) then
    return jsonb_build_object('busy', true);
  end if;
  if v_sale.status <> 'active' or v_item.status in ('paid','cancelled') or v_item.agreement_id is not null then
    return jsonb_build_object('unavailable', true);
  end if;
  v_amount := v_item.amount_cents + case when v_item.due_on < v_today
    then private.late_charges_cents(v_sale_id, v_item.amount_cents, v_item.due_on, v_today) else 0 end;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
  values(v_sale.id,'installment',v_item.id,now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',v_amount,'previous_charge_id',v_item.provider_charge_id);
end;
$function$;

-- Return the contract rates with reminder claims to keep messages in sync with settlement.
drop function public.claim_due_notification_jobs(text[],integer,boolean);
create or replace function public.claim_due_notification_jobs(p_channels text[],p_limit integer default 25,p_pix boolean default false)
returns table(job_id uuid,channel text,customer_email text,customer_phone text,customer_name text,
  due_on date,amount_cents bigint,boleto_url text,digitable_line text,protocol text,reminder_kind text,pay_token text,late_fee_bps integer,late_interest_monthly_bps integer)
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_pix boolean := coalesce(p_pix,false); v_ids uuid[]; v_cpf text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_channels is null or cardinality(p_channels) = 0
    or exists(select 1 from unnest(p_channels) channels(value) where value not in ('email','whatsapp')) then
    raise exception 'invalid notification channels' using errcode = '22023'; end if;
  update public.notification_jobs set status = 'failed',last_error_code = 'delivery_result_unknown',updated_at = now()
    where status = 'sending' and updated_at < now() - interval '15 minutes';
  with candidates as (
    select j.id from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id and i.store_id = j.store_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
    left join public.agreements ag on ag.id = ai.agreement_id
    left join public.sales sx on sx.id = coalesce(i.sale_id,ag.sale_id)
    where j.status = 'scheduled' and j.scheduled_on <= v_today and j.channel = any(p_channels) and (
      (i.id is not null and i.status in ('issued','sent','overdue') and i.boleto_url is not null)
      or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is not null)
      or (v_pix and j.scheduled_on >= v_today - 2 and sx.status = 'active' and (
        (i.id is not null and i.status in ('scheduled','issued','sent','overdue') and i.boleto_url is null)
        or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is null))))
    order by j.scheduled_on,j.created_at limit least(greatest(coalesce(p_limit,25),1),100) for update of j skip locked
  ), claimed as (
    update public.notification_jobs j set status = 'sending',attempts = j.attempts + 1,updated_at = now()
      from candidates c where j.id = c.id returning j.id
  ) select array_agg(c.id) into v_ids from claimed c;
  for v_cpf in
    select distinct cu.cpf from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids) order by cu.cpf
  loop perform pg_advisory_xact_lock(hashtextextended(v_cpf,0)); end loop;
  return query
    select j.id,j.channel,cu.email,cu.phone,cu.full_name,coalesce(i.due_on,ai.due_on),coalesce(i.amount_cents,ai.amount_cents),
      coalesce(i.boleto_url,ai.boleto_url),coalesce(i.digitable_line,ai.digitable_line),a.protocol,j.reminder_kind,
      case when v_pix then private.issue_payment_link(s.id,'reminder') end,
      s.late_fee_bps,s.late_interest_monthly_bps
    from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids);
end; $$;
revoke all on function public.claim_due_notification_jobs(text[],integer,boolean) from public,anon,authenticated;
grant execute on function public.claim_due_notification_jobs(text[],integer,boolean) to service_role;
