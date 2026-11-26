-- A store enters this pilot only after the creditor and its pricing policy are confirmed.
create table private.store_commission_price_eligibility (
  store_id uuid primary key references public.stores(id) on delete cascade
);
alter table private.store_commission_price_eligibility enable row level security;
revoke all on private.store_commission_price_eligibility from public,anon,authenticated,service_role;

alter table public.applications
  add column proposed_cash_price_cents bigint,
  add column proposed_commission_rate_bps integer,
  add constraint application_customer_price_commission check (
    (proposed_cash_price_cents is null and proposed_commission_rate_bps is null)
    or (proposed_cash_price_cents is not null and proposed_cash_price_cents between 1 and 99999999999
      and proposed_commission_rate_bps is not null and proposed_commission_rate_bps between 1 and 10000
      and proposed_entry_cents<proposed_cash_price_cents
      and proposed_sale_amount_cents between proposed_cash_price_cents+1 and 99999999999
      and proposed_sale_amount_cents-proposed_cash_price_cents=round(proposed_cash_price_cents::numeric*proposed_commission_rate_bps/10000))
  );
grant update(proposed_cash_price_cents) on public.applications to authenticated;

alter table public.sales add column cash_price_cents bigint,
  add constraint sale_customer_price_commission check (cash_price_cents is null or (
    cash_price_cents>entry_cents and cash_price_cents>0 and commission_cents>0
    and sale_amount_cents-cash_price_cents=commission_cents
    and commission_cents=round(cash_price_cents::numeric*commission_rate_bps/10000)
  ));

create function private.customer_price_contract_supported(p_body text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(p_body like '%Preço à vista da compra: {{valor_venda}}%' and p_body like '%{{valor_financiado}}%'
    and p_body like '%{{cet_anual}}%' and p_body like '%{{total_a_prazo}}%',false);
$$;
revoke all on function private.customer_price_contract_supported(text) from public,anon,authenticated,service_role;

create function public.store_commission_in_price_available()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.store_commission_price_eligibility e where e.store_id=(select private.current_store_id()))
    and (select private.store_can('propostas_criar'))
    and private.customer_price_contract_supported((select body from public.contract_templates order by version desc limit 1));
$$;
revoke all on function public.store_commission_in_price_available() from public,anon,authenticated,service_role;
grant execute on function public.store_commission_in_price_available() to authenticated;

create function private.set_application_customer_price_commission()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_commission bigint;
begin
  if tg_op='UPDATE' then
    if old.status<>'draft' and (new.proposed_cash_price_cents is distinct from old.proposed_cash_price_cents
      or (old.proposed_cash_price_cents is not null and new.proposed_sale_amount_cents is distinct from old.proposed_sale_amount_cents)) then
      raise exception 'submitted customer price is fixed' using errcode='P0C01';
    end if;
    if new.proposed_cash_price_cents is not distinct from old.proposed_cash_price_cents
      and new.proposed_sale_amount_cents is not distinct from old.proposed_sale_amount_cents
      and new.store_id is not distinct from old.store_id then
      new.proposed_commission_rate_bps:=old.proposed_commission_rate_bps;
      return new;
    end if;
  end if;
  if new.proposed_cash_price_cents is null then
    new.proposed_commission_rate_bps:=null;
    return new;
  end if;
  if not exists(select 1 from private.store_commission_price_eligibility e where e.store_id=new.store_id)
    or not private.customer_price_contract_supported((select body from public.contract_templates order by version desc limit 1)) then
    raise exception 'customer price commission unavailable for unit' using errcode='P0C01';
  end if;
  select coalesce(st.commission_rate_bps,s.commission_rate_bps) into new.proposed_commission_rate_bps
    from public.stores st cross join public.platform_settings s where st.id=new.store_id and s.singleton;
  v_commission:=round(new.proposed_cash_price_cents::numeric*new.proposed_commission_rate_bps/10000)::bigint;
  if v_commission is null or v_commission<=0 or new.proposed_sale_amount_cents-new.proposed_cash_price_cents<>v_commission then
    raise exception 'customer price commission changed' using errcode='P0C01';
  end if;
  return new;
end;
$$;
revoke all on function private.set_application_customer_price_commission() from public,anon,authenticated,service_role;
create trigger applications_customer_price_commission before insert or update of proposed_cash_price_cents,proposed_sale_amount_cents,
  proposed_commission_rate_bps,store_id on public.applications for each row execute function private.set_application_customer_price_commission();

create function private.check_approved_customer_price()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_app public.applications;
begin
  if new.action<>'approved' then return new; end if;
  select * into v_app from public.applications where id=new.application_id and store_id=new.store_id and proposed_cash_price_cents is not null for share;
  if v_app.proposed_cash_price_cents is not null and (
    new.approved_sale_amount_cents is distinct from v_app.proposed_sale_amount_cents
    or new.approved_entry_cents>=v_app.proposed_cash_price_cents
    or not private.customer_price_contract_supported((select body from public.contract_templates order by version desc limit 1))
  ) then raise exception 'the customer price and commission require a new quote' using errcode='P0C01'; end if;
  return new;
end;
$$;
revoke all on function private.check_approved_customer_price() from public,anon,authenticated,service_role;
create trigger decisions_check_customer_price before insert or update of approved_sale_amount_cents,approved_entry_cents,action
  on public.application_decisions for each row execute function private.check_approved_customer_price();

create or replace function private.set_sale_commission()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_app public.applications;
begin
  select * into v_app from public.applications where id=new.application_id and store_id=new.store_id;
  new.cash_price_cents:=v_app.proposed_cash_price_cents;
  if new.cash_price_cents is not null then
    if new.sale_amount_cents is distinct from v_app.proposed_sale_amount_cents then
      raise exception 'sale does not match the agreed customer price' using errcode='P0C01';
    end if;
    new.commission_rate_bps:=v_app.proposed_commission_rate_bps;
    new.commission_cents:=new.sale_amount_cents-new.cash_price_cents;
  else
    select coalesce(st.commission_rate_bps,s.commission_rate_bps,0) into new.commission_rate_bps
      from public.platform_settings s left join public.stores st on st.id=new.store_id where s.singleton;
    new.commission_rate_bps:=coalesce(new.commission_rate_bps,0);
    new.commission_cents:=round(new.sale_amount_cents::numeric*new.commission_rate_bps/10000)::bigint;
  end if;
  return new;
end;
$$;

create function private.preserve_sale_customer_price()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.cash_price_cents is distinct from old.cash_price_cents or (old.cash_price_cents is not null and
    row(new.sale_amount_cents,new.commission_cents,new.commission_rate_bps,new.entry_cents) is distinct from
    row(old.sale_amount_cents,old.commission_cents,old.commission_rate_bps,old.entry_cents)) then
    raise exception 'sale customer price is immutable' using errcode='P0C01';
  end if;
  return new;
end;
$$;
revoke all on function private.preserve_sale_customer_price() from public,anon,authenticated,service_role;
create trigger sales_preserve_customer_price before update of cash_price_cents,sale_amount_cents,commission_cents,commission_rate_bps,entry_cents
  on public.sales for each row execute function private.preserve_sale_customer_price();


create or replace function private.cet_annual_rate(p_sale_id uuid)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_start date;
  v_financed numeric;
  v_total numeric;
  v_min_days integer;
  v_low numeric := 0;
  v_high numeric;
  v_mid numeric;
  v_pv numeric;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then return null; end if;
  v_start := (v_sale.created_at at time zone 'America/Sao_Paulo')::date;
  v_financed := coalesce(v_sale.cash_price_cents,v_sale.sale_amount_cents) - v_sale.entry_cents;
  if v_financed <= 0 then return 0; end if;
  select sum(i.amount_cents), min(greatest(i.due_on - v_start, 1))
    into v_total, v_min_days from public.installments i where i.sale_id = p_sale_id;
  if coalesce(v_total, 0) <= v_financed then return 0; end if;

  -- Discounting all payments at the earliest due date gives an upper bound for the root.
  v_high := ln(v_total / v_financed) * 365 / v_min_days;
  for step in 1..100 loop
    v_mid := (v_low + v_high) / 2;
    select sum(i.amount_cents * exp(-v_mid * greatest(i.due_on - v_start, 1) / 365.0))
      into v_pv from public.installments i where i.sale_id = p_sale_id;
    if v_pv > v_financed then v_low := v_mid; else v_high := v_mid; end if;
  end loop;
  return exp((v_low + v_high) / 2) - 1;
end; $$;
revoke all on function private.cet_annual_rate(uuid) from public;

create or replace function private.render_contract(p_sale_id uuid)
returns table(version integer, body text)
language plpgsql stable security definer set search_path = '' as $function$
declare
  v_template public.contract_templates;
  v_sale public.sales;
  v_text text;
  v_dues text;
  v_rate numeric;
  v_company_party text;
begin
  select * into v_template from public.contract_templates order by version desc limit 1;
  if not found then return; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if v_sale.cash_price_cents is not null then
    if not private.customer_price_contract_supported(v_template.body) then
      raise exception 'customer price contract template incomplete' using errcode='P0C01';
    end if;
    v_template.body:=replace(v_template.body,'Preço à vista da compra: {{valor_venda}}',
      'Preço à vista da compra: {{valor_venda}}'||chr(10)||
      'Comissão incluída no preço a prazo: '||private.brl(v_sale.commission_cents)||chr(10)||
      'Preço no crediário antes dos juros: '||private.brl(v_sale.sale_amount_cents));
  end if;
  if v_sale.buyer_company is not null then
    -- Keep the active template's terms, but never render the PF identification for a company.
    v_template.body := replace(replace(v_template.body,
      'CLIENTE: {{cliente}}, CPF {{cpf}}. Endereço: {{endereco_cliente}}.', '{{parte_compradora}}'),
      'CLIENTE: {{cliente}}, CPF {{cpf}}, {{endereco_cliente}}.', '{{parte_compradora}}');
    if position('{{parte_compradora}}' in v_template.body) = 0
      or position('{{cpf}}' in v_template.body) > 0
      or position('{{endereco_cliente}}' in v_template.body) > 0 then
      raise exception 'business contract template incompatible' using errcode = '22023';
    end if;
    v_company_party := format(
      E'CLIENTE — EMPRESA COMPRADORA: %s, %s. Endereço: %s.\nREPRESENTANTE DA EMPRESA: %s, %s, que assina em nome da empresa.',
      v_sale.buyer_company->>'legal_name', private.person_document('pj', v_sale.buyer_company->>'cnpj', null),
      v_sale.buyer_company->>'address',
      regexp_replace(v_sale.buyer_company->>'representative_name', '[[:cntrl:]]+', ' ', 'g'),
      private.person_document('pf', null, v_sale.buyer_company->>'representative_cpf')
    );
  end if;
  select string_agg(i.installment_number || 'ª parcela: ' || to_char(i.due_on, 'DD/MM/YYYY') || ' - ' || private.brl(i.amount_cents), E'\n' order by i.installment_number)
    into v_dues from public.installments i where i.sale_id = v_sale.id;
  v_rate := coalesce(private.effective_monthly_rate(p_sale_id), 0);
  select
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    v_template.body,
    '{{cliente}}', coalesce(v_sale.buyer_company->>'legal_name', c.full_name)),
    '{{cpf}}', regexp_replace(c.cpf, '(\d{3})(\d{3})(\d{3})(\d{2})', '\1.\2.\3-\4')),
    '{{endereco_cliente}}', coalesce(nullif(concat_ws(', ', nullif(trim(c.address_line), ''),
      case when nullif(trim(c.address_line), '') is not null then coalesce(nullif(trim(c.address_number), ''), 's/n') end,
      nullif(trim(c.address_complement), ''), nullif(trim(c.neighborhood), ''),
      nullif(concat_ws('/', nullif(trim(c.city), ''), nullif(trim(c.state), '')), ''),
      case when nullif(trim(c.postal_code), '') is not null then 'CEP ' || regexp_replace(c.postal_code, '(\d{5})(\d{3})', '\1-\2') end), ''), 'Endereço não informado')),
    '{{loja}}', coalesce(nullif(st.legal_name, ''), st.name)),
    '{{documento_loja}}', private.person_document(st.person_type, st.cnpj, st.owner_cpf)),
    '{{endereco_loja}}', coalesce(nullif(concat_ws(', ', nullif(trim(st.address_line), ''), nullif(trim(st.address_number), ''),
      nullif(trim(st.address_complement), ''), nullif(trim(st.neighborhood), ''),
      nullif(concat_ws('/', nullif(trim(st.city), ''), nullif(trim(st.state), '')), '')), ''), 'Endereço não informado')),
    '{{protocolo}}', a.protocol),
    '{{produto}}', coalesce(nullif(a.sale_description, ''), 'Compra no crediário')),
    '{{valor_venda}}', private.brl(coalesce(v_sale.cash_price_cents,v_sale.sale_amount_cents))),
    '{{entrada}}', private.brl(v_sale.entry_cents)),
    '{{valor_financiado}}', private.brl(v_sale.sale_amount_cents - v_sale.entry_cents)),
    '{{acrescimo_total}}', private.brl(greatest(v_sale.total_installments_cents - (v_sale.sale_amount_cents - v_sale.entry_cents), 0))),
    '{{total_a_prazo}}', private.brl(v_sale.entry_cents + v_sale.total_installments_cents)),
    '{{taxa_mensal}}', private.rate_text(v_rate)),
    '{{taxa_anual}}', private.rate_text(power(1 + v_rate, 12) - 1)),
    '{{cet_anual}}', private.rate_text(coalesce(private.cet_annual_rate(p_sale_id), 0))),
    '{{parcelas}}', v_sale.installment_count::text),
    '{{frequencia}}', case v_sale.payment_frequency when 'weekly' then 'semanal' when 'fortnightly' then 'quinzenal' else 'mensal' end),
    '{{total_parcelas}}', private.brl(v_sale.total_installments_cents)),
    '{{vencimentos}}', coalesce(v_dues, '')),
    '{{multa}}', private.pct(s.late_fee_bps)),
    '{{juros}}', private.pct(s.late_interest_monthly_bps) || ' ao mês'),
    '{{credora}}', coalesce(nullif(s.beneficiary_legal_name, ''), 'CredMaisPay')),
    '{{documento_credora}}', coalesce('CNPJ ' || nullif(regexp_replace(s.beneficiary_cnpj, '([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})', '\1.\2.\3/\4-\5'), ''), 'CNPJ não informado')),
    '{{endereco_credora}}', coalesce(nullif(s.beneficiary_address, ''), 'Endereço não informado')),
    '{{contato_credora}}', coalesce(nullif(concat_ws(' · ', nullif(s.support_phone, ''), nullif(s.support_email, '')), ''), 'Canais informados no carnê')),
    '{{data}}', to_char((now() at time zone 'America/Sao_Paulo')::date, 'DD/MM/YYYY'))
  into v_text
  from public.applications a
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings s
  where a.id = v_sale.application_id and s.singleton;
  version := v_template.version;
  body := case when v_company_party is not null then replace(v_text, '{{parte_compradora}}', v_company_party) else v_text end;
  return next;
end; $function$;

create or replace function public.portal_contract(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_link public.customer_portal_links; v_contract public.sale_contracts;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v_link from public.customer_portal_links
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id and status <> 'cancelled';
  if not found then return null; end if;
  return jsonb_build_object('sale_id', v_contract.sale_id, 'status', v_contract.status, 'body', v_contract.body, 'sha256', v_contract.body_sha256,
    'accepted_at', v_contract.accepted_at, 'accepted_name', v_contract.accepted_name,
    'accepted_pdf_sha256', v_contract.accepted_pdf_sha256, 'accepted_pdf_path', v_contract.accepted_pdf_path, 'version', v_contract.template_version,
    'cash_price_cents', (select s.cash_price_cents from public.sales s where s.id = v_contract.sale_id));
end;
$$;

create or replace function public.customer_contract(p_token text, p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_contract public.sale_contracts;
begin
  if v_cpf is null then return null; end if;
  select sc.* into v_contract from public.sale_contracts sc
    join public.sales s on s.id = sc.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where sc.sale_id = p_sale_id and c.cpf = v_cpf and sc.status <> 'cancelled'
      and (s.buyer_company is null or s.buyer_company->>'representative_cpf' = v_cpf);
  if not found then return null; end if;
  return jsonb_build_object('body', v_contract.body, 'sha256', v_contract.body_sha256,
    'version', v_contract.template_version, 'status', v_contract.status, 'accepted_at', v_contract.accepted_at,
    'accepted_name', v_contract.accepted_name, 'accepted_pdf_sha256', v_contract.accepted_pdf_sha256,
    'accepted_pdf_path', v_contract.accepted_pdf_path,
    'needs_recent_auth', v_contract.status = 'pending' and not private.customer_session_recent_for_contract(p_token),
    'cash_price_cents', (select s.cash_price_cents from public.sales s where s.id = v_contract.sale_id));
end;
$$;

notify pgrst,'reload schema';
