CREATE OR REPLACE FUNCTION public.operator_billing_reminder_totals() RETURNS TABLE(metric text, dimension text, total bigint)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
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
