CREATE OR REPLACE FUNCTION private.render_contract(p_sale_id uuid) RETURNS TABLE(version integer, body text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
end; $$;
