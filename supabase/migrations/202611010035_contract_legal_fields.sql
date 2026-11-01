-- Contract placeholders required by consumer law (CDC art. 52 and art. 54-B): financed amount,
-- total price on credit, effective monthly/annual rate (CET, from the real due dates), payment
-- frequency, customer address and full identification of store and CredMaisPay.

-- Effective monthly rate: i such that financed = sum(amount_k / (1+i)^(days_k/30)), by bisection.
create function private.effective_monthly_rate(p_sale_id uuid)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  v_sale public.sales; v_start date; v_low numeric := 0; v_high numeric := 2; v_mid numeric; v_pv numeric; v_financed numeric;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then return null; end if;
  v_start := (v_sale.created_at at time zone 'America/Sao_Paulo')::date;
  v_financed := v_sale.sale_amount_cents - v_sale.entry_cents;
  if v_financed <= 0 then return 0; end if;
  if (select coalesce(sum(amount_cents), 0) from public.installments where sale_id = p_sale_id) <= v_financed then return 0; end if;
  for step in 1..80 loop
    v_mid := (v_low + v_high) / 2;
    select sum(i.amount_cents / power(1 + v_mid, greatest(i.due_on - v_start, 1) / 30.0)) into v_pv from public.installments i where i.sale_id = p_sale_id;
    if v_pv > v_financed then v_low := v_mid; else v_high := v_mid; end if;
  end loop;
  return v_mid;
end; $$;
revoke all on function private.effective_monthly_rate(uuid) from public;

create function private.rate_text(p_rate numeric)
returns text language sql immutable set search_path = '' as $$
  select replace(trim(to_char(round(p_rate * 100, 2), 'FM9999990D00')), '.', ',') || '%'
$$;
revoke all on function private.rate_text(numeric) from public;

create function private.person_document(p_type text, p_cnpj text, p_cpf text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_type = 'pf' and p_cpf is not null then 'CPF ' || regexp_replace(p_cpf, '(\d{3})(\d{3})(\d{3})(\d{2})', '\1.\2.\3-\4')
    when p_cnpj is not null then 'CNPJ ' || regexp_replace(p_cnpj, '(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})', '\1.\2.\3/\4-\5')
    else 'documento não informado' end
$$;
revoke all on function private.person_document(text, text, text) from public;

create or replace function private.render_contract(p_sale_id uuid)
returns table (version integer, body text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_template public.contract_templates;
  v_sale public.sales;
  v_text text;
  v_dues text;
  v_rate numeric;
begin
  select * into v_template from public.contract_templates order by version desc limit 1;
  if not found then return; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  select string_agg(i.installment_number || 'ª: ' || to_char(i.due_on, 'DD/MM/YYYY') || ' - ' || private.brl(i.amount_cents), '; ' order by i.installment_number)
    into v_dues from public.installments i where i.sale_id = v_sale.id;
  v_rate := coalesce(private.effective_monthly_rate(p_sale_id), 0);
  select
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    v_template.body,
    '{{cliente}}', c.full_name),
    '{{cpf}}', regexp_replace(c.cpf, '(\d{3})(\d{3})(\d{3})(\d{2})', '\1.\2.\3-\4')),
    '{{endereco_cliente}}', concat_ws(', ', c.address_line, coalesce(c.address_number, 's/n'), nullif(c.address_complement, ''), c.neighborhood, c.city || '/' || c.state, 'CEP ' || regexp_replace(coalesce(c.postal_code, ''), '(\d{5})(\d{3})', '\1-\2'))),
    '{{loja}}', coalesce(nullif(st.legal_name, ''), st.name)),
    '{{documento_loja}}', private.person_document(st.person_type, st.cnpj, st.owner_cpf)),
    '{{endereco_loja}}', coalesce(nullif(concat_ws(', ', st.address_line, st.address_number, nullif(st.address_complement, ''), st.neighborhood, nullif(st.city, '') || '/' || st.state), ''), 'endereço não informado')),
    '{{protocolo}}', a.protocol),
    '{{produto}}', coalesce(nullif(a.sale_description, ''), 'Compra no crediário')),
    '{{valor_venda}}', private.brl(v_sale.sale_amount_cents)),
    '{{entrada}}', private.brl(v_sale.entry_cents)),
    '{{valor_financiado}}', private.brl(v_sale.sale_amount_cents - v_sale.entry_cents)),
    '{{acrescimo_total}}', private.brl(greatest(v_sale.total_installments_cents - (v_sale.sale_amount_cents - v_sale.entry_cents), 0))),
    '{{total_a_prazo}}', private.brl(v_sale.entry_cents + v_sale.total_installments_cents)),
    '{{taxa_mensal}}', private.rate_text(v_rate)),
    '{{taxa_anual}}', private.rate_text(power(1 + v_rate, 12) - 1)),
    '{{parcelas}}', v_sale.installment_count::text),
    '{{frequencia}}', case v_sale.payment_frequency when 'weekly' then 'semanal' when 'fortnightly' then 'quinzenal' else 'mensal' end),
    '{{total_parcelas}}', private.brl(v_sale.total_installments_cents)),
    '{{vencimentos}}', coalesce(v_dues, '')),
    '{{multa}}', private.pct(s.late_fee_bps)),
    '{{juros}}', private.pct(s.late_interest_monthly_bps) || ' ao mês'),
    '{{credora}}', coalesce(nullif(s.beneficiary_legal_name, ''), 'CredMaisPay')),
    '{{documento_credora}}', coalesce('CNPJ ' || nullif(regexp_replace(s.beneficiary_cnpj, '(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})', '\1.\2.\3/\4-\5'), ''), 'CNPJ não informado')),
    '{{contato_credora}}', coalesce(nullif(concat_ws(' · ', nullif(s.support_phone, ''), nullif(s.support_email, '')), ''), 'canais informados no carnê')),
    '{{data}}', to_char((now() at time zone 'America/Sao_Paulo')::date, 'DD/MM/YYYY'))
  into v_text
  from public.applications a
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings s
  where a.id = v_sale.application_id and s.singleton;
  version := v_template.version;
  body := v_text;
  return next;
end; $$;
