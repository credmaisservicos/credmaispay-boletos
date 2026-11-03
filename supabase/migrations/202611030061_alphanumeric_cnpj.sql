-- Alphanumeric CNPJ (Receita Federal, issued from July 2026): 12 letters or digits plus 2 check digits.
-- Letters are kept (upper case) instead of being stripped; the check digit uses ASCII code minus 48 per
-- character, which gives the same result as before for numeric CNPJs.
alter table public.stores drop constraint stores_cnpj_check;
alter table public.stores add constraint stores_cnpj_check check (cnpj is null or cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$');
alter table public.platform_settings drop constraint platform_settings_beneficiary_cnpj_check;
alter table public.platform_settings add constraint platform_settings_beneficiary_cnpj_check check (beneficiary_cnpj ~ '^([0-9A-Z]{12}[0-9]{2})?$');

CREATE OR REPLACE FUNCTION public.update_store_billing_profile(p_legal_name text, p_cnpj text, p_phone text, p_email text, p_postal_code text, p_address_line text, p_address_number text, p_address_complement text, p_neighborhood text, p_city text, p_state text, p_logo_path text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_store_id uuid;
  v_cnpj text;
begin
  if not (select private.is_store_admin()) then
    raise exception 'store administrator access required' using errcode = '42501';
  end if;

  v_store_id := (select private.current_store_id());
  if v_store_id is null then
    raise exception 'active store required' using errcode = '42501';
  end if;

  v_cnpj := nullif(upper(regexp_replace(coalesce(p_cnpj, ''), '[^0-9A-Za-z]', '', 'g')), '');
  if v_cnpj is not null and not private.valid_cnpj(v_cnpj) then
    raise exception 'invalid cnpj' using errcode = '22023';
  end if;
  if p_state is not null and trim(p_state) <> '' and upper(trim(p_state)) !~ '^[A-Z]{2}$' then
    raise exception 'invalid state' using errcode = '22023';
  end if;
  if p_logo_path is not null and split_part(p_logo_path, '/', 1) <> v_store_id::text then
    raise exception 'invalid logo path' using errcode = '42501';
  end if;

  update public.stores
  set legal_name = nullif(trim(p_legal_name), ''),
      cnpj = v_cnpj,
      phone = nullif(trim(p_phone), ''),
      email = nullif(lower(trim(p_email)), ''),
      postal_code = nullif(regexp_replace(coalesce(p_postal_code, ''), '[^0-9]', '', 'g'), ''),
      address_line = nullif(trim(p_address_line), ''),
      address_number = nullif(trim(p_address_number), ''),
      address_complement = nullif(trim(p_address_complement), ''),
      neighborhood = nullif(trim(p_neighborhood), ''),
      city = nullif(trim(p_city), ''),
      state = nullif(upper(trim(p_state)), ''),
      logo_path = p_logo_path
  where id = v_store_id;

  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store_id, (select auth.uid()), 'store.billing_profile_updated', jsonb_build_object('updated', true));
end;
$function$
;

CREATE OR REPLACE FUNCTION public.set_beneficiary_contact(p_legal_name text, p_cnpj text, p_phone text, p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.render_contract(p_sale_id uuid)
 RETURNS TABLE(version integer, body text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    '{{documento_credora}}', coalesce('CNPJ ' || nullif(regexp_replace(s.beneficiary_cnpj, '([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})', '\1.\2.\3/\4-\5'), ''), 'CNPJ não informado')),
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
end; $function$
;

CREATE OR REPLACE FUNCTION private.valid_cnpj(p text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare v text := upper(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z]', '', 'g')); w1 integer[] := '{5,4,3,2,9,8,7,6,5,4,3,2}'; w2 integer[] := '{6,5,4,3,2,9,8,7,6,5,4,3,2}'; s integer; d1 integer; d2 integer;
begin
  if v !~ '^[0-9A-Z]{12}[0-9]{2}$' or v ~ '^(.)\1{13}$' then return false; end if;
  s := 0; for i in 1..12 loop s := s + (ascii(substr(v, i, 1)) - 48) * w1[i]; end loop;
  d1 := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  s := 0; for i in 1..13 loop s := s + (ascii(substr(v, i, 1)) - 48) * w2[i]; end loop;
  d2 := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  return d1 = substr(v, 13, 1)::integer and d2 = substr(v, 14, 1)::integer;
end; $function$;

CREATE OR REPLACE FUNCTION private.apply_store_registration(p_store_id uuid, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_type text := coalesce(p ->> 'person_type', 'pj');
  v_cnpj text := nullif(upper(regexp_replace(coalesce(p ->> 'cnpj', ''), '[^0-9A-Za-z]', '', 'g')), '');
  v_owner text := nullif(regexp_replace(coalesce(p ->> 'owner_cpf', ''), '\D', '', 'g'), '');
  v_resp_cpf text := nullif(regexp_replace(coalesce(p ->> 'responsible_cpf', ''), '\D', '', 'g'), '');
  v_text text;
begin
  if v_type not in ('pj', 'pf') then raise exception 'invalid person type' using errcode = '22023'; end if;
  if v_type = 'pj' and (v_cnpj is null or not private.valid_cnpj(v_cnpj)) then raise exception 'invalid cnpj' using errcode = '22023'; end if;
  if v_type = 'pf' and (v_owner is null or not private.valid_cpf(v_owner)) then raise exception 'invalid cpf' using errcode = '22023'; end if;
  if v_resp_cpf is not null and not private.valid_cpf(v_resp_cpf) then raise exception 'invalid responsible cpf' using errcode = '22023'; end if;
  if v_type = 'pj' and exists (select 1 from public.stores where cnpj = v_cnpj and id <> p_store_id) then raise exception 'cnpj already registered' using errcode = '23505'; end if;
  if v_type = 'pf' and exists (select 1 from public.stores where owner_cpf = v_owner and person_type = 'pf' and id <> p_store_id) then raise exception 'cpf already registered' using errcode = '23505'; end if;
  foreach v_text in array array['legal_name', 'segment', 'responsible_name', 'responsible_phone', 'phone', 'email', 'postal_code', 'address_line', 'address_number', 'neighborhood', 'city', 'state'] loop
    if nullif(trim(coalesce(p ->> v_text, '')), '') is null then raise exception 'missing %', v_text using errcode = '22023'; end if;
  end loop;
  update public.stores set
    name = trim(coalesce(nullif(trim(p ->> 'name'), ''), name)),
    person_type = v_type,
    cnpj = case when v_type = 'pj' then v_cnpj end,
    owner_cpf = case when v_type = 'pf' then v_owner end,
    legal_name = left(trim(p ->> 'legal_name'), 180),
    segment = p ->> 'segment',
    segment_other = case when p ->> 'segment' = 'outro' then nullif(left(trim(coalesce(p ->> 'segment_other', '')), 80), '') end,
    state_registration = nullif(left(trim(coalesce(p ->> 'state_registration', '')), 30), ''),
    opening_date = nullif(p ->> 'opening_date', '')::date,
    monthly_revenue_cents = nullif(p ->> 'monthly_revenue_cents', '')::bigint,
    responsible_name = trim(p ->> 'responsible_name'),
    responsible_cpf = coalesce(v_resp_cpf, case when v_type = 'pf' then v_owner end),
    responsible_phone = regexp_replace(p ->> 'responsible_phone', '\D', '', 'g'),
    responsible_email = nullif(lower(trim(coalesce(p ->> 'responsible_email', ''))), ''),
    phone = left(trim(p ->> 'phone'), 30),
    whatsapp = nullif(regexp_replace(coalesce(p ->> 'whatsapp', ''), '\D', '', 'g'), ''),
    email = lower(trim(p ->> 'email')),
    website = nullif(left(trim(coalesce(p ->> 'website', '')), 160), ''),
    postal_code = regexp_replace(p ->> 'postal_code', '\D', '', 'g'),
    address_line = left(trim(p ->> 'address_line'), 180),
    address_number = left(trim(p ->> 'address_number'), 30),
    address_complement = nullif(left(trim(coalesce(p ->> 'address_complement', '')), 100), ''),
    neighborhood = left(trim(p ->> 'neighborhood'), 100),
    city = left(trim(p ->> 'city'), 100),
    state = upper(trim(p ->> 'state'))
  where id = p_store_id;
end; $function$
;

CREATE OR REPLACE FUNCTION private.person_document(p_type text, p_cnpj text, p_cpf text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_type = 'pf' and p_cpf is not null then 'CPF ' || regexp_replace(p_cpf, '(\d{3})(\d{3})(\d{3})(\d{2})', '\1.\2.\3-\4')
    when p_cnpj is not null then 'CNPJ ' || regexp_replace(p_cnpj, '([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})', '\1.\2.\3/\4-\5')
    else 'documento não informado' end
$function$
;
