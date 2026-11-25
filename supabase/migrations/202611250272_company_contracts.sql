-- A company sale identifies the company as buyer and keeps the approved representative
-- from the immutable sale snapshot. Existing PF templates and signature RPC grants remain in use.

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
    '{{valor_venda}}', private.brl(v_sale.sale_amount_cents)),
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
    'accepted_pdf_path', v_contract.accepted_pdf_path);
end;
$$;

create or replace function public.portal_accept_contract_with_evidence(
  p_token text, p_full_name text, p_sha256 text, p_accepted boolean, p_accepted_at timestamptz,
  p_pdf_sha256 text, p_pdf_path text, p_ip text, p_user_agent text
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_link public.customer_portal_links; v_contract public.sale_contracts; v_customer text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[0-9a-f]{64}$' or p_pdf_path is null or p_pdf_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' or p_accepted_at is null or p_accepted_at not between now() - interval '5 minutes' and now() + interval '10 seconds' then return 'invalid_evidence'; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return 'invalid_link'; end if;
  select * into v_link from public.customer_portal_links
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return 'invalid_link'; end if;
  if split_part(p_pdf_path, '/', 1) <> v_link.sale_id::text then return 'invalid_evidence'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'sale-contracts' and name = p_pdf_path and user_metadata->>'sha256' = p_pdf_sha256) then return 'invalid_evidence'; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select coalesce(s.buyer_company->>'representative_name', c.full_name) into v_customer from public.sales s
    join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
    where s.id = v_link.sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) is distinct from lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = p_accepted_at,
    accepted_name = left(trim(p_full_name), 180), accepted_ip = left(trim(coalesce(p_ip, '')), 100),
    accepted_user_agent = left(coalesce(p_user_agent, ''), 400), accepted_sha256 = v_contract.body_sha256,
    accepted_pdf_sha256 = p_pdf_sha256, accepted_pdf_path = p_pdf_path, accepted_channel = 'portal_link'
    where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    select v_contract.store_id, s.application_id, null, 'contract.accepted',
      jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version,
        'sha256', v_contract.body_sha256, 'pdf_sha256', p_pdf_sha256, 'ip', left(trim(coalesce(p_ip, '')), 100), 'channel', 'portal_link')
    from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end;
$$;

create or replace function public.customer_accept_contract_with_evidence(
  p_token text, p_sale_id uuid, p_full_name text, p_sha256 text, p_ip text, p_user_agent text,
  p_accepted boolean, p_accepted_at timestamptz, p_pdf_sha256 text, p_pdf_path text
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text; v_contract public.sale_contracts; v_name text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[0-9a-f]{64}$' or p_pdf_path is null or p_pdf_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' or split_part(p_pdf_path, '/', 1) <> p_sale_id::text or p_accepted_at is null or p_accepted_at not between now() - interval '5 minutes' and now() + interval '10 seconds' then return 'invalid_evidence'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'sale-contracts' and name = p_pdf_path and user_metadata->>'sha256' = p_pdf_sha256) then return 'invalid_evidence'; end if;
  v_cpf := private.customer_session_cpf(p_token);
  if v_cpf is null then return 'invalid_session'; end if;
  select sc.* into v_contract from public.sale_contracts sc
    join public.sales s on s.id = sc.sale_id join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where sc.sale_id = p_sale_id and c.cpf = v_cpf
      and (s.buyer_company is null or s.buyer_company->>'representative_cpf' = v_cpf) for update of sc;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select coalesce(s.buyer_company->>'representative_name', c.full_name) into v_name from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where s.id = p_sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) is distinct from lower(regexp_replace(trim(v_name), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = p_accepted_at, accepted_name = left(trim(p_full_name), 180),
    accepted_ip = left(trim(coalesce(p_ip, '')), 100), accepted_user_agent = left(coalesce(p_user_agent, ''), 400),
    accepted_sha256 = v_contract.body_sha256, accepted_pdf_sha256 = p_pdf_sha256, accepted_pdf_path = p_pdf_path, accepted_channel = 'customer_session'
    where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    select v_contract.store_id, s.application_id, null, 'contract.accepted',
      jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version,
        'sha256', v_contract.body_sha256, 'pdf_sha256', p_pdf_sha256, 'channel', 'customer_session')
    from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end;
$$;

create or replace function public.store_counter_accept_contract_with_evidence(
  p_sale_id uuid, p_full_name text, p_sha256 text, p_accepted boolean, p_accepted_at timestamptz,
  p_pdf_sha256 text, p_pdf_path text, p_ip text, p_user_agent text
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_sale public.sales; v_contract public.sale_contracts; v_customer text;
begin
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[0-9a-f]{64}$' or p_pdf_path is null or p_pdf_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' or split_part(p_pdf_path, '/', 1) <> p_sale_id::text or p_accepted_at is null or p_accepted_at not between now() - interval '5 minutes' and now() + interval '10 seconds' then return 'invalid_evidence'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'sale-contracts' and name = p_pdf_path and user_metadata->>'sha256' = p_pdf_sha256) then return 'invalid_evidence'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.store_can('vender')) then raise exception 'sales capability required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return 'not_found'; end if;
  if not (select private.store_sees_all()) and not exists (
    select 1 from public.applications a where a.id = v_sale.application_id and a.created_by = (select auth.uid())
  ) then return 'not_found'; end if;
  if not exists (select 1 from public.customer_verifications v where v.application_id = v_sale.application_id and v.verified_at > now() - interval '24 hours') then return 'not_verified'; end if;
  select * into v_contract from public.sale_contracts where sale_id = p_sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select coalesce(v_sale.buyer_company->>'representative_name', c.full_name) into v_customer from public.applications a join public.customers c on c.id = a.customer_id where a.id = v_sale.application_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) is distinct from lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = p_accepted_at,
    accepted_name = left(trim(p_full_name), 180), accepted_ip = left(trim(coalesce(p_ip, '')), 100),
    accepted_user_agent = left('balcao da loja · ' || coalesce(p_user_agent, ''), 400),
    accepted_sha256 = v_contract.body_sha256, accepted_pdf_sha256 = p_pdf_sha256, accepted_pdf_path = p_pdf_path, accepted_channel = 'counter_verified'
    where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_store, v_sale.application_id, (select auth.uid()), 'contract.accepted',
      jsonb_build_object('sale_id', p_sale_id, 'version', v_contract.template_version,
        'sha256', v_contract.body_sha256, 'pdf_sha256', p_pdf_sha256, 'ip', left(trim(coalesce(p_ip, '')), 100), 'channel', 'counter_verified'));
  return 'accepted';
end;
$$;
