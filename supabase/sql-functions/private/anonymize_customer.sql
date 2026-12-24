CREATE OR REPLACE FUNCTION private.anonymize_customer(p_cpf text, p_request_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_years integer; v_last timestamptz; v_rows integer;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_cpf is null or p_cpf !~ '^[0-9]{11}$' then return 'invalid'; end if;
  if not exists (select 1 from public.customers where cpf = p_cpf) then return 'not_found'; end if;
  if exists (
    select 1 from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where c.cpf = p_cpf and s.status <> 'cancelled' and i.status not in ('paid', 'cancelled')
  ) or exists (
    select 1 from public.agreements g join public.sales s on s.id = g.sale_id join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where c.cpf = p_cpf and g.status = 'active'
  ) then return 'open_debt'; end if;
  if exists (
    select 1 from public.applications a join public.customers c on c.id = a.customer_id
    where c.cpf = p_cpf and a.status in ('submitted', 'in_review', 'approved')
      and not exists (select 1 from public.sales s where s.application_id = a.id)
  ) then return 'in_progress'; end if;
  select lgpd_retention_years into v_years from public.platform_settings where singleton;
  select greatest(max(s.created_at), max(i.paid_at)) into v_last
  from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  left join public.installments i on i.sale_id = s.id where c.cpf = p_cpf;
  if v_last is not null and v_last > now() - make_interval(years => coalesce(v_years, 5)) then return 'retention'; end if;

  update public.customers set full_name = 'Titular anonimizado', birth_date = null, phone = '', email = '', postal_code = null,
    address_line = null, address_number = null, address_complement = null, neighborhood = null, city = null, state = null,
    occupation = null, monthly_income_cents = null, updated_at = now()
  where cpf = p_cpf;
  get diagnostics v_rows = row_count;
  delete from public.customer_references where customer_id in (select id from public.customers where cpf = p_cpf);
  delete from public.store_customer_notes where customer_id in (select id from public.customers where cpf = p_cpf);
  delete from public.customer_sessions where cpf = p_cpf;
  delete from public.customer_passkeys where cpf = p_cpf;
  update public.customer_requests set customer_name = 'Titular anonimizado', message = '[anonimizado]', response = null where cpf = p_cpf;
  if p_request_id is not null then
    update public.lgpd_requests set status = 'done', resolution = 'Dados pessoais anonimizados.', resolved_at = now() where id = p_request_id and cpf = p_cpf;
  end if;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'lgpd.anonymized', jsonb_build_object('records', v_rows, 'request_id', p_request_id));
  return 'ok';
end $_$;
