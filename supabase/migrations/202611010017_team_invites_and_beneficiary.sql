-- 1. Team access with invite status: a member who never signed in still has a pending invite.
-- 2. CredMaisPay contact shown on the carnet (beneficiary of the boletos), set by the operator.

create function public.store_member_access(p_store_id uuid)
returns table (user_id uuid, email text, invited_at timestamptz, last_sign_in_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not ((select private.is_operator())
    or ((select private.is_store_admin()) and p_store_id = (select private.current_store_id()))) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  return query
  select m.user_id, u.email::text, u.invited_at, u.last_sign_in_at
  from public.user_memberships as m
  join auth.users as u on u.id = m.user_id
  where m.store_id = p_store_id;
end;
$$;

revoke all on function public.store_member_access(uuid) from public, anon;
grant execute on function public.store_member_access(uuid) to authenticated;

alter table public.platform_settings
  add column beneficiary_legal_name text not null default '' check (length(beneficiary_legal_name) <= 180),
  add column beneficiary_cnpj text not null default '' check (beneficiary_cnpj ~ '^([0-9]{14})?$'),
  add column support_phone text not null default '' check (length(support_phone) <= 30),
  add column support_email text not null default '' check (length(support_email) <= 254);

-- Public contact data: stores read it to print the carnet.
grant select (beneficiary_legal_name, beneficiary_cnpj, support_phone, support_email) on public.platform_settings to authenticated;

create function public.set_beneficiary_contact(p_legal_name text, p_cnpj text, p_phone text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cnpj text := regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g');
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_cnpj <> '' and length(v_cnpj) <> 14 then raise exception 'invalid cnpj' using errcode = '22023'; end if;
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = '22023'; end if;
  update public.platform_settings
  set beneficiary_legal_name = left(trim(coalesce(p_legal_name, '')), 180),
      beneficiary_cnpj = v_cnpj,
      support_phone = left(trim(coalesce(p_phone, '')), 30),
      support_email = v_email,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;

revoke all on function public.set_beneficiary_contact(text, text, text, text) from public, anon;
grant execute on function public.set_beneficiary_contact(text, text, text, text) to authenticated;
