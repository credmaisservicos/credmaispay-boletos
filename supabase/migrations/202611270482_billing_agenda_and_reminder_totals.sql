create function public.operator_billing_agenda(p_from date, p_store_id uuid default null)
returns table (due_on date, installment_count bigint, amount_cents bigint)
language plpgsql stable security invoker
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;

  return query
  select i.due_on, count(*), sum(i.amount_cents)::bigint
  from public.installments i
  where i.due_on between p_from and p_from + 34
    and i.status not in ('paid', 'cancelled')
    and (p_store_id is null or i.store_id = p_store_id)
  group by i.due_on;
end;
$$;

create function public.operator_billing_reminder_totals()
returns table (metric text, dimension text, total bigint)
language plpgsql stable security invoker
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;

  return query
  select 'scheduled'::text, j.reminder_kind::text, count(*)
  from public.notification_jobs j
  where j.status = 'scheduled'
  group by j.reminder_kind
  union all
  select j.status::text, j.channel::text, count(*)
  from public.notification_jobs j
  where j.status in ('sent', 'failed') and j.updated_at >= now() - interval '168 hours'
  group by j.status, j.channel;
end;
$$;

revoke all on function public.operator_billing_agenda(date, uuid), public.operator_billing_reminder_totals() from public, anon;
grant execute on function public.operator_billing_agenda(date, uuid), public.operator_billing_reminder_totals() to authenticated;
