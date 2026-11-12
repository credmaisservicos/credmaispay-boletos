-- Sales and customers module: the operator can mark a group of similar customer records as "different people".
-- The group stops showing in operator_similar_customers() and can be put back. The app shows an error on the
-- new buttons while this migration is not applied; the list keeps working as before.
create table if not exists public.similar_customer_dismissals (
  reason text not null check (reason in ('telefone', 'nome')),
  match_key text not null check (char_length(match_key) between 1 and 300),
  dismissed_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (reason, match_key)
);

alter table public.similar_customer_dismissals enable row level security;
revoke all on public.similar_customer_dismissals from anon, authenticated;
grant select on public.similar_customer_dismissals to authenticated;
drop policy if exists similar_customer_dismissals_read on public.similar_customer_dismissals;
create policy similar_customer_dismissals_read on public.similar_customer_dismissals
  for select to authenticated using ((select private.is_operator()));

create or replace function public.dismiss_similar_customers(p_reason text, p_match_key text, p_undo boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_reason not in ('telefone', 'nome') or char_length(coalesce(p_match_key, '')) not between 1 and 300 then
    raise exception 'invalid group' using errcode = '22023';
  end if;
  if p_undo then
    delete from public.similar_customer_dismissals where reason = p_reason and match_key = p_match_key;
  else
    insert into public.similar_customer_dismissals (reason, match_key, dismissed_by)
    values (p_reason, p_match_key, (select auth.uid()))
    on conflict do nothing;
  end if;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), case when p_undo then 'customers.similar_restored' else 'customers.similar_dismissed' end,
    jsonb_build_object('reason', p_reason));
end;
$$;

revoke all on function public.dismiss_similar_customers(text, text, boolean) from public, anon;
grant execute on function public.dismiss_similar_customers(text, text, boolean) to authenticated;

-- Same list as before, without the groups the team marked as different people.
create or replace function public.operator_similar_customers()
returns table (reason text, match_key text, customers jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with base as (
    select c.id, c.cpf, c.full_name, c.birth_date, regexp_replace(c.phone, '\D', '', 'g') as phone_digits, s.name as store_name
    from public.customers c join public.stores s on s.id = c.store_id where s.slug not like 'loja-teste-qa-%'
  ), groups as (
    select 'telefone'::text as reason, b.phone_digits as match_key, b.* from base b
    where length(b.phone_digits) >= 10 and b.phone_digits in (select phone_digits from base group by phone_digits having count(distinct cpf) > 1)
    union all
    select 'nome', lower(b.full_name) || ' · ' || b.birth_date::text, b.* from base b
    where b.birth_date is not null and (lower(b.full_name), b.birth_date) in (select lower(full_name), birth_date from base where birth_date is not null group by 1, 2 having count(distinct cpf) > 1)
  )
  select g.reason, g.match_key, jsonb_agg(jsonb_build_object('id', g.id, 'cpf', g.cpf, 'full_name', g.full_name, 'store_name', g.store_name) order by g.cpf)
  from groups g
  where not exists (select 1 from public.similar_customer_dismissals d where d.reason = g.reason and d.match_key = g.match_key)
  group by g.reason, g.match_key order by g.reason, g.match_key limit 300;
end; $$;
revoke all on function public.operator_similar_customers() from public, anon;
grant execute on function public.operator_similar_customers() to authenticated;

notify pgrst, 'reload schema';
