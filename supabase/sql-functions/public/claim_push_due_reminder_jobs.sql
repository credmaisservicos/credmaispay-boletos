CREATE OR REPLACE FUNCTION public.claim_push_due_reminder_jobs(p_limit integer DEFAULT 200) RETURNS TABLE(installment_id uuid, cpf text, kind text, due_on date, amount_cents bigint, store_name text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
  update public.push_due_reminders r set status = 'unknown', completed_at = now(), last_error = 'claim_timeout'
  where r.status = 'sending' and r.claimed_at < now() - interval '1 hour';
  return query
    with due as (
      select i.id as installment_id, c.cpf,
        case when i.due_on = v_today then 'due_today' else 'due_' || coalesce(pref.days_before, 3)::text end as kind,
        i.due_on, i.amount_cents, st.name as store_name
      from public.installments i
      join public.sales s on s.id = i.sale_id
      join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id
      join public.stores st on st.id = i.store_id
      left join public.customer_push_preferences pref on pref.cpf = c.cpf
      left join public.push_due_reminders r on r.installment_id = i.id
        and r.kind = case when i.due_on = v_today then 'due_today' else 'due_' || coalesce(pref.days_before, 3)::text end
      where i.due_on in (v_today, v_today + 1, v_today + 3, v_today + 7)
        and i.due_on = v_today + case when i.due_on = v_today then 0 else coalesce(pref.days_before, 3) end
        and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null
        and exists (select 1 from public.push_subscriptions p where p.area = 'customer' and p.customer_cpf = c.cpf)
        and not exists (select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel = 'all')
        and (r.installment_id is null or (r.status = 'retry' and r.next_attempt_at <= now() and r.attempt_count < 3))
        and (i.due_on = v_today or not exists (select 1 from public.push_due_reminders old
          where old.installment_id = i.id and old.kind <> 'due_today' and old.kind <> ('due_' || coalesce(pref.days_before, 3)::text)))
      order by i.due_on, i.id
      limit greatest(1, least(coalesce(p_limit, 200), 1000))
    ), claimed as (
      insert into public.push_due_reminders (installment_id, kind, status, attempt_count, claimed_at)
      select due.installment_id, due.kind, 'sending', 1, now() from due
      on conflict (installment_id, kind) do update set status = 'sending',
        attempt_count = public.push_due_reminders.attempt_count + 1, claimed_at = now(), completed_at = null,
        next_attempt_at = null, last_error = null
      where public.push_due_reminders.status = 'retry' and public.push_due_reminders.next_attempt_at <= now()
        and public.push_due_reminders.attempt_count < 3
      returning installment_id, push_due_reminders.kind
    )
    select due.installment_id, due.cpf, due.kind, due.due_on, due.amount_cents, due.store_name
    from due join claimed using (installment_id, kind);
end; $$;
