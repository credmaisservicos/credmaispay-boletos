CREATE OR REPLACE FUNCTION public.store_cpf_lookup(p_cpf text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if not (select private.is_operator()) and not ((select private.store_can('clientes_ler')) and (select private.store_can('propostas_criar'))) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not private.valid_cpf(v_cpf) then return jsonb_build_object('error', 'invalid_cpf'); end if;
  if (select count(*) from public.audit_events where actor_id = (select auth.uid()) and event_type = 'cpf.lookup' and created_at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('error', 'too_many');
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'cpf.lookup', jsonb_build_object('cpf_end', right(v_cpf, 4)));

  with cust as (select c.id, c.store_id from public.customers c where c.cpf = v_cpf),
  sale_rows as (
    select s.* from public.sales s join public.applications a on a.id = s.application_id
    where a.customer_id in (select id from cust)
  ),
  open_items as (
    select i.* from public.installments i
    where i.sale_id in (select id from sale_rows where status = 'active') and i.status not in ('paid', 'cancelled') and i.agreement_id is null
  )
  select jsonb_build_object(
    'cpf', v_cpf,
    'known', exists (select 1 from cust),
    'customer_id', (select id from cust where store_id = v_store limit 1),
    'name', (select c.full_name from public.customers c where c.cpf = v_cpf and c.store_id = v_store limit 1),
    'active_purchases', (select count(*) from sale_rows where status = 'active'),
    'finished_purchases', (select count(*) from sale_rows s where s.status <> 'active' and s.status <> 'cancelled'),
    'open_cents', coalesce((select sum(amount_cents) from open_items), 0),
    'late_installments', (select count(*) from open_items where due_on < v_today),
    'max_days_late', coalesce((select max(v_today - due_on) from open_items where due_on < v_today), 0),
    'paid_installments', (select count(*) from public.installments i where i.sale_id in (select id from sale_rows) and i.status = 'paid'),
    'pending_applications', (select count(*) from public.applications a where a.customer_id in (select id from cust) and a.status in ('submitted', 'in_review', 'needs_information')),
    'restricted', exists (select 1 from public.cpf_restrictions r where r.cpf = v_cpf and r.removed_at is null),
    'limit_cents', (select l.limit_cents from public.cpf_credit_limits l where l.cpf = v_cpf)
  ) into v_result;
  return v_result;
end; $$;
