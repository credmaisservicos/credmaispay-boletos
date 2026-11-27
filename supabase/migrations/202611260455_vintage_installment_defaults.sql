create function public.vintage_installment_defaults(p_store_id uuid,p_segment text,p_agent_id uuid)
returns table(month date,sales bigint,financed_cents bigint,late30_cents bigint,late60_cents bigint,late90_cents bigint,paid_cents bigint,
  first_observed bigint,first_late bigint,first_unverified bigint,second_observed bigint,second_late bigint,second_unverified bigint)
language plpgsql stable security definer set search_path='' as $$
declare v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_segment is not null and p_segment !~ '^[a-z0-9_-]{1,40}$' then raise exception 'invalid vintage segment' using errcode='22023'; end if;
  return query
  with items as (
    select date_trunc('month',s.created_at at time zone 'America/Sao_Paulo')::date sale_month,s.id sale_id,i.amount_cents,i.status,
      case when i.status='paid' then (i.paid_at at time zone 'America/Sao_Paulo')::date-i.due_on
        when i.status='cancelled' then 0 else v_today-i.due_on end late_days,
      i.installment_number,
      case when i.installment_number not in (1,2) or i.due_on>=v_today or (i.status='cancelled' and i.agreement_id is null) then null
        when i.agreement_id is not null or (i.status='paid')<>(i.paid_at is not null)
          or (i.written_off_at is not null and (i.written_off_at at time zone 'America/Sao_Paulo')::date<=i.due_on)
          or exists(select 1 from private.asaas_installment_refunds r where r.installment_id=i.id) then 'unverified'
        when i.status='paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date<=i.due_on then 'on_time'
        else 'late' end as due_result
    from public.sales s join public.installments i on i.sale_id=s.id and i.store_id=s.store_id
    join public.stores st on st.id=s.store_id join public.applications a on a.id=s.application_id and a.store_id=s.store_id
    where s.status<>'cancelled' and s.created_at>now()-interval '18 months'
      and (p_store_id is null or s.store_id=p_store_id) and (p_segment is null or st.segment=p_segment)
      and (p_agent_id is null or a.field_agent_id=p_agent_id)
  )
  select j.sale_month,count(distinct j.sale_id),sum(j.amount_cents)::bigint,
    coalesce(sum(j.amount_cents) filter(where j.late_days>=30),0)::bigint,coalesce(sum(j.amount_cents) filter(where j.late_days>=60),0)::bigint,
    coalesce(sum(j.amount_cents) filter(where j.late_days>=90),0)::bigint,coalesce(sum(j.amount_cents) filter(where j.status='paid'),0)::bigint,
    count(*) filter(where j.installment_number=1 and j.due_result in ('on_time','late')),
    count(*) filter(where j.installment_number=1 and j.due_result='late'),
    count(*) filter(where j.installment_number=1 and j.due_result='unverified'),
    count(*) filter(where j.installment_number=2 and j.due_result in ('on_time','late')),
    count(*) filter(where j.installment_number=2 and j.due_result='late'),
    count(*) filter(where j.installment_number=2 and j.due_result='unverified')
  from items j group by j.sale_month order by j.sale_month desc;
end;
$$;

revoke all on function public.vintage_installment_defaults(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.vintage_installment_defaults(uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';
