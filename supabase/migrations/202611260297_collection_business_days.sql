create function private.collection_effective_due_on(p_due_on date)
returns date language plpgsql stable strict set search_path = '' as $$
declare v_day date:=p_due_on;
begin
  while isfinite(v_day) and (extract(isodow from v_day)>=6 or exists(select 1 from public.holidays h where h.day=v_day)) loop
    v_day:=v_day+1;
  end loop;
  return v_day;
end;
$$;
revoke all on function private.collection_effective_due_on(date) from public,anon,authenticated;

create or replace function private.late_charges_cents(p_amount_cents bigint,p_due_on date,p_on date)
returns bigint language sql stable security definer set search_path = '' as $$
  select case when p_on<=d.effective_day then 0::bigint else
    (round(p_amount_cents::numeric*s.late_fee_bps/10000)
      +round(p_amount_cents::numeric*s.late_interest_monthly_bps/10000*(p_on-d.effective_day)/30))::bigint
  end
  from public.platform_settings s
  cross join lateral (select private.collection_effective_due_on(p_due_on) effective_day offset 0) d
  where s.singleton;
$$;
revoke all on function private.late_charges_cents(bigint,date,date) from public,anon,authenticated;

-- Keep local previews and payment notices on the same holiday calendar as settlement.
create function public.collection_policy_calendar()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('late_fee_bps',s.late_fee_bps,'late_interest_monthly_bps',s.late_interest_monthly_bps,'commission_rate_bps',s.commission_rate_bps,
    'overdue_reminder_days',s.overdue_reminder_days,'holidays',coalesce((select jsonb_agg(h.day order by h.day) from public.holidays h),'[]'::jsonb))
  from public.platform_settings s where s.singleton and (select auth.role()) in ('authenticated','service_role');
$$;
revoke all on function public.collection_policy_calendar() from public,anon;
grant execute on function public.collection_policy_calendar() to authenticated,service_role;
