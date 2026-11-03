-- A display name for store team members (accounts only had the e-mail). Set by the store admin for
-- people of the same store, or by the person themself. Used on the team page and the seller ranking.
alter table public.user_memberships add column display_name text
  check (display_name is null or length(trim(display_name)) between 2 and 80);

create or replace function public.set_member_display_name(p_user_id uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_name text := nullif(trim(coalesce(p_name, '')), '');
begin
  if v_name is not null and length(v_name) not between 2 and 80 then raise exception 'invalid name' using errcode = '22023'; end if;
  if p_user_id = (select auth.uid()) then
    update public.user_memberships set display_name = v_name where user_id = p_user_id;
    return;
  end if;
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  update public.user_memberships set display_name = v_name
  where user_id = p_user_id and store_id = v_store and role in ('store_admin', 'store_staff');
  if not found then raise exception 'member not found' using errcode = 'P0002'; end if;
end; $$;
revoke all on function public.set_member_display_name(uuid, text) from public, anon;
grant execute on function public.set_member_display_name(uuid, text) to authenticated;

-- Seller ranking shows the name when there is one (same columns as before).
create or replace function public.store_team_performance(p_from date, p_to date)
 returns table(user_id uuid, email text, role text, applications bigint, approved bigint, rejected bigint, sales bigint, sales_cents bigint)
 language plpgsql stable security definer set search_path to ''
as $function$
#variable_conflict use_column
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  return query
  with apps as (
    select a.* from public.applications a
    where a.store_id = v_store and a.status <> 'draft'
      and (a.submitted_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
  )
  select m.user_id, coalesce(m.display_name, u.email::text), m.role,
    (select count(*) from apps a where a.created_by = m.user_id),
    (select count(*) from apps a where a.created_by = m.user_id and a.status in ('approved', 'sale_completed')),
    (select count(*) from apps a where a.created_by = m.user_id and a.status = 'rejected'),
    (select count(*) from public.sales s join public.applications a on a.id = s.application_id
      where s.store_id = v_store and a.created_by = m.user_id and s.status <> 'cancelled'
        and (s.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to),
    coalesce((select sum(s.sale_amount_cents) from public.sales s join public.applications a on a.id = s.application_id
      where s.store_id = v_store and a.created_by = m.user_id and s.status <> 'cancelled'
        and (s.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to), 0)::bigint
  from public.user_memberships m join auth.users u on u.id = m.user_id
  where m.store_id = v_store and m.role in ('store_admin', 'store_staff');
end; $function$;
