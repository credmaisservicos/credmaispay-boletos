-- Administrator (CredMaisPay) address: saved with the carnet contact, printed on the carnet and
-- available in the contract as {{endereco_credora}}.

alter table public.platform_settings
  add column beneficiary_address text not null default ''
  check (length(beneficiary_address) <= 300);

drop function public.set_beneficiary_contact(text, text, text, text);

create function public.set_beneficiary_contact(p_legal_name text, p_cnpj text, p_phone text, p_email text, p_address text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cnpj text := upper(regexp_replace(coalesce(p_cnpj, ''), '[^0-9A-Za-z]', '', 'g'));
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_cnpj <> '' and not private.valid_cnpj(v_cnpj) then raise exception 'invalid cnpj' using errcode = '22023'; end if;
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = '22023'; end if;
  update public.platform_settings
  set beneficiary_legal_name = left(trim(coalesce(p_legal_name, '')), 180),
      beneficiary_cnpj = v_cnpj,
      support_phone = left(trim(coalesce(p_phone, '')), 30),
      support_email = v_email,
      beneficiary_address = left(trim(coalesce(p_address, '')), 300),
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$;

revoke all on function public.set_beneficiary_contact(text, text, text, text, text) from public, anon;
grant execute on function public.set_beneficiary_contact(text, text, text, text, text) to authenticated;

create or replace function private.render_contract(p_sale_id uuid)
returns table(version integer, body text)
language plpgsql
stable security definer
set search_path to ''
as $function$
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
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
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
    '{{documento_credora}}', coalesce('CNPJ ' || nullif(regexp_replace(s.beneficiary_cnpj, '([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})', '\1.\2.\3/\4-\5'), ''), 'CNPJ não informado')),
    '{{endereco_credora}}', coalesce(nullif(s.beneficiary_address, ''), 'endereço informado no carnê')),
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
end; $function$;

-- The current contract text names the administrator's address too (new version; signed contracts keep theirs).
insert into public.contract_templates (version, body)
select t.version + 1, replace(t.body, '{{documento_credora}}, atendimento', '{{documento_credora}}, {{endereco_credora}}, atendimento')
from (select version, body from public.contract_templates order by version desc limit 1) t
where t.body like '%{{documento_credora}}, atendimento%' and t.body not like '%{{endereco_credora}}%';
