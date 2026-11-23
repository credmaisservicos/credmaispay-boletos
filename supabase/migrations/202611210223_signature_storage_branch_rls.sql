-- Storage requests do not carry x-active-store; authorize the unit encoded in the object path.
create or replace function private.unit_can(p_store text, p_capability text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when x.role = 'store_admin' then true
      when x.role = 'store_staff' then coalesce((x.staff_permissions ->> p_capability)::boolean,
        p_capability in ('vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos')
        and case coalesce(x.staff_profile, 'gerente')
          when 'gerente' then true
          when 'vendedor' then p_capability <> 'financeiro'
          when 'caixa' then p_capability <> 'vender'
          else false end)
      else false
    end
    from (
      select m.role, m.staff_profile, m.staff_permissions from public.user_memberships m
      where m.user_id = (select auth.uid()) and m.active and m.role in ('store_admin', 'store_staff') and m.store_id::text = p_store
      union all
      select l.role, l.staff_profile, l.staff_permissions from public.store_branch_access l
      join public.user_memberships m on m.user_id = l.user_id and m.active and m.role in ('store_admin', 'store_staff')
      where l.user_id = (select auth.uid()) and l.store_id::text = p_store and l.store_id is distinct from m.store_id
    ) x
    where p_capability in ('vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos')
      and (select private.unit_role(p_store)) is not null
    limit 1
  ), false)
$$;
revoke all on function private.unit_can(text, text) from public, anon;
grant execute on function private.unit_can(text, text) to authenticated;

create or replace function private.unit_sale_signature_visible(p_store text, p_sale text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(exists (
    select 1
    from public.sales s
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.stores st on st.id = s.store_id
    where s.id = case
        when p_sale ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_sale::uuid
      end
      and s.store_id::text = p_store
      and s.status <> 'cancelled'
      and (select private.unit_role(p_store)) is not null
      and (
        (select private.unit_role(p_store)) = 'store_admin'
        or not st.staff_sees_own_only
        or a.created_by = (select auth.uid())
      )
  ), false)
$$;
revoke all on function private.unit_sale_signature_visible(text, text) from public, anon;
grant execute on function private.unit_sale_signature_visible(text, text) to authenticated;

drop policy if exists counter_signatures_insert on storage.objects;
create policy counter_signatures_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'counter-signatures'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$'
    and (select private.unit_can(split_part(name, '/', 1), 'vender'))
    and (select private.unit_sale_signature_visible(split_part(name, '/', 1), split_part(name, '/', 2)))
  );

drop policy if exists counter_signatures_read on storage.objects;
create policy counter_signatures_read on storage.objects for select to authenticated
  using (
    bucket_id = 'counter-signatures'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$'
    and (
      (select private.is_operator())
      or (select private.unit_sale_signature_visible(split_part(name, '/', 1), split_part(name, '/', 2)))
    )
  );
