-- Growth and results module: operators answer customer ratings and read or set monthly goals of the
-- field sellers. Writes go through operator-checked functions; reads follow RLS.

-- A reply from the CredMaisPay team to a customer's rating.
alter table public.customer_ratings
  add column reply text check (reply is null or length(trim(reply)) between 2 and 1000),
  add column replied_by uuid references auth.users(id) on delete set null,
  add column replied_at timestamptz;

create function public.reply_customer_rating(p_id uuid, p_reply text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reply, ''))) not between 2 and 1000 then raise exception 'invalid reply' using errcode = '22023'; end if;
  update public.customer_ratings set reply = trim(p_reply), replied_by = (select auth.uid()), replied_at = now() where id = p_id;
  if not found then raise exception 'rating not found' using errcode = 'P0002'; end if;
end$$;

-- Operators see every field seller's goals (coordinators keep their own policy).
create policy field_goals_operator_read on public.field_monthly_goals for select to authenticated using ((select private.is_operator()));

create function public.operator_set_field_goal(p_team uuid, p_seller uuid, p_month date, p_visits integer, p_opportunities integer, p_conversions integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'month must be the first day' using errcode = '22023'; end if;
  if least(coalesce(p_visits, -1), coalesce(p_opportunities, -1), coalesce(p_conversions, -1)) < 0
     or greatest(p_visits, p_opportunities, p_conversions) > 100000 then
    raise exception 'invalid goal' using errcode = '22023';
  end if;
  if not exists (select 1 from public.field_agents where user_id = p_seller and coalesce(coordinator_id, user_id) = p_team) then
    raise exception 'seller not in team' using errcode = '22023';
  end if;
  insert into public.field_monthly_goals (team_id, seller_id, month, visits, opportunities, conversions)
  values (p_team, p_seller, p_month, p_visits, p_opportunities, p_conversions)
  on conflict (team_id, seller_id, month) do update set visits = excluded.visits, opportunities = excluded.opportunities,
    conversions = excluded.conversions, updated_at = now();
end$$;

revoke all on function public.reply_customer_rating(uuid, text), public.operator_set_field_goal(uuid, uuid, date, integer, integer, integer) from public, anon;
grant execute on function public.reply_customer_rating(uuid, text), public.operator_set_field_goal(uuid, uuid, date, integer, integer, integer) to authenticated;

notify pgrst, 'reload schema';
