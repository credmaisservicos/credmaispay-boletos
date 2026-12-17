-- CredCompras replaces CredMaisPay in user-facing text produced by the database:
-- the contract creditor fallback, the restriction signal and the team name shown to stores.
-- Bodies are the latest definitions with only that text changed; stored contracts and history keep their original text.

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
    '{{credora}}', coalesce(nullif(s.beneficiary_legal_name, ''), 'CredCompras')),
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

create or replace function public.application_attention_signals(p_application_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_app public.applications;
  v_customer public.customers;
  v_signals jsonb := '[]'::jsonb;
  v_count bigint;
  v_commitment jsonb;
begin
  if not (select private.is_operator()) and (select auth.role()) is distinct from 'service_role' then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then return '[]'::jsonb; end if;
  select * into v_customer from public.customers where id = v_app.customer_id;

  select count(distinct cpf) into v_count from public.customers where regexp_replace(phone, '\D', '', 'g') = regexp_replace(v_customer.phone, '\D', '', 'g') and cpf <> v_customer.cpf;
  if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'phone', 'text', format('O mesmo telefone aparece em %s outro(s) CPF(s).', v_count)); end if;
  if coalesce(v_customer.email, '') <> '' then
    select count(distinct cpf) into v_count from public.customers where lower(email) = lower(v_customer.email) and cpf <> v_customer.cpf;
    if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'email', 'text', format('O mesmo e-mail aparece em %s outro(s) CPF(s).', v_count)); end if;
  end if;
  if coalesce(v_customer.postal_code, '') <> '' and coalesce(v_customer.address_number, '') <> '' then
    select count(distinct cpf) into v_count from public.customers
    where postal_code = v_customer.postal_code and lower(trim(address_number)) = lower(trim(v_customer.address_number)) and cpf <> v_customer.cpf;
    if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'address', 'text', format('O mesmo endereço (CEP e número) aparece em %s outro(s) CPF(s).', v_count)); end if;
  end if;
  select count(distinct a.store_id) into v_count from public.applications a join public.customers c on c.id = a.customer_id
  where c.cpf = v_customer.cpf and a.id <> v_app.id and a.submitted_at > now() - interval '7 days' and a.store_id <> v_app.store_id;
  if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'stores', 'text', format('Este CPF pediu crédito em %s outra(s) loja(s) nos últimos 7 dias.', v_count)); end if;
  select count(*) into v_count from public.applications a join public.customers c on c.id = a.customer_id
  where c.cpf = v_customer.cpf and a.id <> v_app.id and a.status = 'rejected' and a.updated_at > now() - interval '90 days';
  if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'rejected', 'text', format('%s solicitação(ões) recusada(s) deste CPF nos últimos 90 dias.', v_count)); end if;
  if exists (select 1 from public.cpf_restrictions r where r.cpf = v_customer.cpf and r.removed_at is null) then
    v_signals := v_signals || jsonb_build_object('kind', 'restriction', 'text', 'CPF na lista de restrição da CredCompras.');
  end if;
  if v_customer.birth_date is not null and v_customer.birth_date > (current_date - interval '18 years') then
    v_signals := v_signals || jsonb_build_object('kind', 'age', 'text', 'Data de nascimento indica menos de 18 anos.');
  end if;
  v_commitment := public.application_income_commitment(p_application_id);
  if (v_commitment ->> 'ratio')::numeric > 0.3 then
    v_signals := v_signals || jsonb_build_object('kind', 'commitment', 'text', format('Parcelas somam %s%% da renda informada.', round((v_commitment ->> 'ratio')::numeric * 100)));
  end if;
  return v_signals;
end; $function$;

create or replace function public.application_document_access(p_application_id uuid)
returns table (accessed_at timestamptz,document_type text,actor text,actor_kind text)
language plpgsql stable security definer set search_path='' as $$
declare v_operator boolean:=(select private.operator_can_read_credit_documents());
begin
  if not exists(select 1 from public.applications a where a.id=p_application_id and
    (v_operator or (a.store_id=(select private.current_store_id()) and (select private.store_can('documentos_ler'))
      and (select private.can_see_application(a.id))))) then raise exception 'document access denied' using errcode='42501'; end if;
  return query select e.created_at,e.details->>'document_type',
    case when m.role in ('operator','operator_function') and not v_operator then 'CredCompras' else coalesce(u.email::text,'Usuário removido') end,
    case when m.role in ('operator','operator_function') then 'operator' else 'store' end
  from public.audit_events e left join auth.users u on u.id=e.actor_id
  left join public.user_memberships m on m.user_id=e.actor_id
  where e.application_id=p_application_id and e.event_type='document.accessed'
  order by e.created_at desc limit 200;
end $$;

create or replace function public.network_activity(p_store uuid, p_user uuid default null, p_offset integer default 0)
returns table (id uuid, event_type text, created_at timestamptz, actor_name text, protocol text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_store is null or not exists (select 1 from private.network_units() n where n.store_id = p_store) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  return query
  select e.id, e.event_type, e.created_at,
    case when e.actor_id is null then null
      -- Operators of CredCompras are never named to a store.
      when m.role in ('operator', 'operator_function') or m.user_id is null then 'CredCompras'
      else coalesce(nullif(m.display_name, ''), u.email::text, 'Pessoa da equipe') end,
    a.protocol::text
  from public.audit_events e
  left join public.user_memberships m on m.user_id = e.actor_id
  left join auth.users u on u.id = e.actor_id
  left join public.applications a on a.id = e.application_id and a.store_id = e.store_id
  where e.store_id = p_store and (p_user is null or e.actor_id = p_user)
    and e.event_type not in ('payout.disputed', 'store.onboarding_idle', 'bureau.pdf_downloaded', 'contract.identity_evidence_opened')
    and e.event_type not like '%accessed' and e.event_type not like 'settings.%'
  order by e.created_at desc, e.id desc
  offset greatest(p_offset, 0) limit 31;
end;
$$;
