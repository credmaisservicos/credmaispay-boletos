CREATE OR REPLACE FUNCTION public.claim_push_due_reminders(p_limit integer DEFAULT 200) RETURNS TABLE(cpf text, kind text, due_on date, amount_cents bigint, store_name text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
  return query
    with due as (
      select i.id, c.cpf, case when i.due_on = v_today then 'due_today' else 'due_' || coalesce(pref.days_before, 3)::text end as kind,
        i.due_on, i.amount_cents, st.name
      from public.installments i
      join public.sales s on s.id = i.sale_id
      join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id
      join public.stores st on st.id = i.store_id
      left join public.customer_push_preferences pref on pref.cpf = c.cpf
      where i.due_on in (v_today, v_today + 1, v_today + 3, v_today + 7)
        and i.due_on in (v_today, v_today + coalesce(pref.days_before, 3)) and s.status = 'active'
        and i.status not in ('paid', 'cancelled') and i.agreement_id is null
        and exists (select 1 from public.push_subscriptions p where p.customer_cpf = c.cpf and p.area = 'customer')
        and not exists (select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel = 'all')
        and not exists (select 1 from public.push_due_reminders r where r.installment_id = i.id
          and ((i.due_on = v_today and r.kind = 'due_today') or (i.due_on <> v_today and r.kind <> 'due_today')))
      order by i.due_on, i.id
      limit greatest(1, least(coalesce(p_limit, 200), 1000))
    ), claimed as (
      insert into public.push_due_reminders (installment_id, kind)
      select due.id, due.kind from due on conflict do nothing
      returning installment_id, push_due_reminders.kind
    )
    select due.cpf, due.kind, due.due_on, due.amount_cents, due.name
    from due join claimed on claimed.installment_id = due.id and claimed.kind = due.kind;
end; $$;
