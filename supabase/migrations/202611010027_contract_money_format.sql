-- Contract text: Brazilian money and percent format (the database locale formats numbers in English).

create function private.brl(p_cents bigint)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'R$ ' || translate(trim(to_char(p_cents / 100.0, 'FM999G999G990D00')), ',.', '.,')
$$;

create function private.pct(p_bps integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select translate(trim(to_char(p_bps / 100.0, 'FM990D00')), ',.', '.,') || '%'
$$;
revoke all on function private.brl(bigint) from public;
revoke all on function private.pct(integer) from public;

create or replace function private.render_contract(p_sale_id uuid)
returns table (version integer, body text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_template public.contract_templates;
  v_sale public.sales;
  v_text text;
  v_money text := 'FM999G999G990D00';
  v_dues text;
begin
  select * into v_template from public.contract_templates order by version desc limit 1;
  if not found then return; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  select string_agg(i.installment_number || 'ª: ' || to_char(i.due_on, 'DD/MM/YYYY') || ' - ' || private.brl(i.amount_cents), '; ' order by i.installment_number)
    into v_dues from public.installments i where i.sale_id = v_sale.id;
  select replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    v_template.body,
    '{{cliente}}', c.full_name),
    '{{cpf}}', regexp_replace(c.cpf, '(\d{3})(\d{3})(\d{3})(\d{2})', '\1.\2.\3-\4')),
    '{{loja}}', coalesce(nullif(st.legal_name, ''), st.name)),
    '{{protocolo}}', a.protocol),
    '{{produto}}', coalesce(nullif(a.sale_description, ''), 'Compra no crediário')),
    '{{valor_venda}}', private.brl(v_sale.sale_amount_cents)),
    '{{entrada}}', private.brl(v_sale.entry_cents)),
    '{{parcelas}}', v_sale.installment_count::text),
    '{{total_parcelas}}', private.brl(v_sale.total_installments_cents)),
    '{{vencimentos}}', coalesce(v_dues, '')),
    '{{multa}}', private.pct(s.late_fee_bps)),
    '{{juros}}', private.pct(s.late_interest_monthly_bps) || ' ao mês'),
    '{{credora}}', coalesce(nullif(s.beneficiary_legal_name, ''), 'CredMaisPay')),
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
end;
$$;
