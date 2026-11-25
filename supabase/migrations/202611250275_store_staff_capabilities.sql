-- Keep legacy profile defaults and make each operational action configurable for the active unit.
create function private.valid_staff_permissions(p_permissions jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p_permissions) = 'object'
    and p_permissions - array[
      'vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos',
      'propostas_ler', 'propostas_unidade', 'propostas_criar', 'propostas_complementar',
      'propostas_atribuir', 'propostas_aceite', 'propostas_exportar', 'vendas_concluir', 'vendas_cancelar',
      'clientes_ler', 'documentos_ler', 'clientes_editar', 'clientes_importar', 'clientes_exportar',
      'caixa_ler', 'caixa_lancar', 'repasses_ler', 'mensalidade_ler', 'mensalidade_pagar',
      'financeiro_ler', 'financeiro_exportar', 'produtos_ler', 'produtos_editar',
      'estoque_ler', 'estoque_movimentar', 'etiquetas_gerar', 'agenda_ler', 'agenda_editar', 'pos_venda_ler',
      'pos_venda_editar', 'suporte_ler', 'suporte_editar', 'consultas_ler', 'consultas_fazer', 'consultas_recarregar'
    ] = '{}'::jsonb
    and not jsonb_path_exists(p_permissions, '$.* ? (@.type() != "boolean")'), false)
$$;
revoke all on function private.valid_staff_permissions(jsonb) from public, anon;
grant execute on function private.valid_staff_permissions(jsonb) to authenticated, service_role;

-- Payout operations keep their stored destinations. The store panel reads a masked value only.
create function public.store_payout_account(p_store_id uuid)
returns table (payout_method text, payout_destination text, payout_pix_key_type text)
language sql stable security definer set search_path = '' as $$
  select s.payout_method,
    case when access.operator_access then s.payout_destination
      when nullif(s.payout_destination, '') is not null then '••••' || case when length(s.payout_destination) > 4 then right(s.payout_destination, 4) else '' end
    end,
    case when access.operator_access then s.payout_pix_key_type end
  from public.stores s cross join (select private.is_operator() as operator_access) access
  where s.id = p_store_id and (access.operator_access
    or (s.id = (select private.current_store_id()) and (select private.store_can('repasses_ler'))))
$$;
revoke all on function public.store_payout_account(uuid) from public, anon;
grant execute on function public.store_payout_account(uuid) to authenticated;

revoke select on public.stores from authenticated;
do $$declare v_columns text; begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_columns
  from pg_catalog.pg_attribute where attrelid = 'public.stores'::regclass and attnum > 0 and not attisdropped
    and attname not in ('payout_destination', 'payout_pix_key_type');
  execute 'grant select (' || v_columns || ') on public.stores to authenticated';
end$$;

alter table public.user_memberships drop constraint user_memberships_staff_permissions_valid,
  add constraint user_memberships_staff_permissions_valid check (private.valid_staff_permissions(staff_permissions));
alter table public.store_branch_access drop constraint store_branch_access_staff_permissions_valid,
  add constraint store_branch_access_staff_permissions_valid check (private.valid_staff_permissions(staff_permissions));

create function private.staff_can(p_role text, p_profile text, p_permissions jsonb, p_own_only boolean, p_capability text)
returns boolean language sql immutable set search_path = '' as $$
  select case p_role when 'store_admin' then true when 'store_staff' then coalesce(
    (p_permissions ->> p_capability)::boolean,
    case p_capability
      when 'vender' then d.sell when 'financeiro' then d.finance when 'vendas_sensiveis' then d.sensitive
      when 'clientes' then d.customers when 'consultas' then d.bureau when 'produtos' then d.products
      when 'propostas_ler' then d.sell when 'propostas_criar' then d.sell when 'propostas_complementar' then d.sell
      when 'propostas_aceite' then d.sell when 'propostas_exportar' then d.sell when 'documentos_ler' then d.sell
      when 'propostas_unidade' then not p_own_only
      when 'agenda_ler' then d.sell when 'agenda_editar' then d.sell
      when 'pos_venda_ler' then d.sell when 'pos_venda_editar' then d.sell
      when 'vendas_concluir' then d.sell and d.sensitive when 'vendas_cancelar' then d.sensitive
      when 'clientes_editar' then d.sell and d.customers when 'clientes_importar' then d.sell and d.customers
      when 'clientes_exportar' then d.sell and d.customers and d.finance
      when 'caixa_ler' then d.finance when 'caixa_lancar' then d.sell when 'repasses_ler' then d.finance
      when 'mensalidade_ler' then d.finance when 'mensalidade_pagar' then d.finance
      when 'financeiro_ler' then d.finance when 'financeiro_exportar' then d.finance
      when 'estoque_ler' then d.sell and d.products when 'estoque_movimentar' then d.sell and d.products
      when 'etiquetas_gerar' then d.products
      when 'consultas_ler' then d.sell or d.finance when 'consultas_fazer' then d.sell and d.bureau
      when 'consultas_recarregar' then d.finance and d.bureau
      when 'clientes_ler' then true when 'produtos_ler' then true
      when 'suporte_ler' then true when 'suporte_editar' then true
      else false end, false) else false end
  from (select coalesce(p_profile, 'gerente') as profile) p
  cross join lateral (select
    coalesce((p_permissions ->> 'vender')::boolean, p.profile in ('gerente', 'vendedor')) as sell,
    coalesce((p_permissions ->> 'financeiro')::boolean, p.profile in ('gerente', 'caixa')) as finance,
    coalesce((p_permissions ->> 'vendas_sensiveis')::boolean, p.profile in ('gerente', 'vendedor', 'caixa')) as sensitive,
    coalesce((p_permissions ->> 'clientes')::boolean, p.profile in ('gerente', 'vendedor', 'caixa')) as customers,
    coalesce((p_permissions ->> 'consultas')::boolean, p.profile in ('gerente', 'vendedor', 'caixa')) as bureau,
    coalesce((p_permissions ->> 'produtos')::boolean, p.profile in ('gerente', 'vendedor', 'caixa')) as products
  ) d
$$;
revoke all on function private.staff_can(text, text, jsonb, boolean, text) from public, anon, authenticated;

create or replace function private.store_can(p_capability text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.staff_can(u.role, u.staff_profile, u.staff_permissions, s.staff_sees_own_only, p_capability)
    from private.active_unit() u join public.stores s on s.id = u.store_id), false)
$$;

create or replace function private.unit_can(p_store text, p_capability text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.staff_can(u.role, u.staff_profile, u.staff_permissions, s.staff_sees_own_only, p_capability)
    from public.stores s cross join lateral private.account_store_units(s.id) u
    where s.active and s.id = case when p_store ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then p_store::uuid end), false)
$$;

create or replace function private.store_sees_all()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.store_can('propostas_unidade')
$$;

alter table public.pre_applications add column assigned_staff_id uuid references auth.users(id) on delete set null;
create index pre_applications_assigned_store_idx on public.pre_applications (store_id, assigned_staff_id) where assigned_staff_id is not null;

create function public.assign_store_pre_application(p_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_previous uuid;
begin
  if p_user_id is null or v_store is null or not (select private.store_can('propostas_ler'))
    or not (select private.store_can('propostas_unidade')) or not (select private.store_can('propostas_atribuir')) then
    raise exception 'assignment permission required' using errcode = '42501';
  end if;
  select assigned_staff_id into v_previous from public.pre_applications
    where id = p_id and store_id = v_store and status in ('new', 'opened') for update;
  if not found then raise exception 'form not found' using errcode = 'P0002'; end if;
  if not exists (
    select 1 from public.user_memberships m join public.stores s on s.id = v_store
    left join public.store_branch_access l on l.user_id = m.user_id and l.store_id = s.id
    where m.user_id = p_user_id and m.active and m.role in ('store_admin', 'store_staff')
      and case when m.store_id = s.id then private.staff_can(m.role, m.staff_profile, m.staff_permissions, s.staff_sees_own_only, 'propostas_ler')
        else private.staff_can(l.role, l.staff_profile, l.staff_permissions, s.staff_sees_own_only, 'propostas_ler') end
  ) then raise exception 'assignee has no access to the unit' using errcode = '22023'; end if;
  if v_previous is distinct from p_user_id then
    update public.pre_applications set assigned_staff_id = p_user_id where id = p_id;
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_store, (select auth.uid()), 'pre_application.assigned',
      jsonb_build_object('pre_application_id', p_id, 'previous_user_id', v_previous, 'user_id', p_user_id));
  end if;
end;
$$;
revoke all on function public.assign_store_pre_application(uuid, uuid) from public, anon;
grant execute on function public.assign_store_pre_application(uuid, uuid) to authenticated;

create function public.store_pre_application_assignees()
returns table (user_id uuid, display_name text) language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(nullif(m.display_name, ''), nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email::text)
  from private.active_unit() a join public.stores s on s.id = a.store_id
  join public.user_memberships m on m.active and m.role in ('store_admin', 'store_staff')
  join auth.users u on u.id = m.user_id
  left join public.store_branch_access l on l.user_id = m.user_id and l.store_id = s.id
  where (select private.store_can('propostas_ler')) and (select private.store_can('propostas_atribuir'))
    and (select private.store_can('propostas_unidade'))
    and case when m.store_id = s.id then private.staff_can(m.role, m.staff_profile, m.staff_permissions, s.staff_sees_own_only, 'propostas_ler')
      else private.staff_can(l.role, l.staff_profile, l.staff_permissions, s.staff_sees_own_only, 'propostas_ler') end
  order by 2, m.user_id
$$;
revoke all on function public.store_pre_application_assignees() from public, anon;
grant execute on function public.store_pre_application_assignees() to authenticated;

alter policy pre_applications_read on public.pre_applications using (
  (select private.is_operator()) or (store_id = (select private.current_store_id())
    and (select private.store_can('propostas_ler'))
    and ((select private.store_sees_all()) or assigned_staff_id = (select auth.uid())))
);
alter policy applications_read on public.applications using (
  (select private.is_operator()) or (store_id = (select private.current_store_id())
    and (select private.store_can('propostas_ler'))
    and ((select private.store_sees_all()) or created_by = (select auth.uid())))
);
alter policy applications_insert on public.applications with check (store_id = (select private.current_store_id())
  and created_by = (select auth.uid()) and status = 'draft' and (select private.store_can('propostas_criar')));
alter policy applications_update on public.applications using (store_id = (select private.current_store_id())
  and ((select private.store_can('propostas_complementar')) or (status = 'draft' and created_by = (select auth.uid()) and (select private.store_can('propostas_criar'))))
  and status in ('draft', 'needs_information') and ((select private.store_sees_all()) or created_by = (select auth.uid())))
with check (store_id = (select private.current_store_id())
  and ((select private.store_can('propostas_complementar')) or (status = 'draft' and created_by = (select auth.uid()) and (select private.store_can('propostas_criar'))))
  and status in ('draft', 'needs_information') and ((select private.store_sees_all()) or created_by = (select auth.uid())));
alter policy application_documents_read on public.application_documents using (
  (select private.is_operator()) or (store_id = (select private.current_store_id())
    and (select private.store_can('documentos_ler')) and (select private.can_see_application(application_id)))
);
alter policy application_decisions_read on public.application_decisions using (
  (select private.is_operator()) or (store_id = (select private.current_store_id())
    and (select private.store_can('propostas_ler')) and (select private.can_see_application(application_id)))
);
alter policy application_messages_read on public.application_messages using (
  (select private.is_operator()) or (store_id = (select private.current_store_id())
    and (select private.store_can('propostas_ler')) and (select private.can_see_application(application_id)))
);
alter policy application_message_attachments_read on public.application_message_attachments using (
  (select private.is_operator()) or (store_id = (select private.current_store_id())
    and (select private.store_can('documentos_ler')) and (select private.can_see_application(application_id)))
);

alter policy customers_read on public.customers using (
  (select private.is_operator()) or (store_id = (select private.current_store_id())
    and (select private.store_can('clientes_ler')) and ((select private.store_sees_all()) or created_by = (select auth.uid())
      or exists (select 1 from public.applications a where a.customer_id = customers.id and a.created_by = (select auth.uid()))))
);
alter policy customers_update on public.customers using (store_id = (select private.current_store_id())
  and ((select private.is_operator()) or (select private.store_can('clientes_editar'))))
with check (store_id = (select private.current_store_id()) and ((select private.is_operator()) or (select private.store_can('clientes_editar'))));
alter policy customers_insert on public.customers with check (store_id = (select private.current_store_id())
  and created_by = (select auth.uid()) and ((select private.is_operator()) or (select private.store_can('clientes_editar'))
    or (select private.store_can('clientes_importar')) or (select private.store_can('propostas_criar'))));

alter policy sale_contracts_read on public.sale_contracts using (
  (select private.is_operator()) or (store_id = (select private.current_store_id())
    and (select private.store_can('documentos_ler')) and (select private.can_see_sale(sale_id)))
);

create or replace function private.unit_application_open(p_store text, p_application text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.applications a
    where a.id = case when p_application ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then p_application::uuid end and a.store_id::text = p_store and a.status in ('draft', 'needs_information')
      and (select private.unit_role(p_store)) is not null
      and ((select private.unit_can(p_store, 'propostas_unidade')) or a.created_by = (select auth.uid())))
$$;

create function private.unit_can_upload_application(p_store text, p_application text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select private.unit_application_open(p_store, p_application))
    and ((select private.unit_can(p_store, 'propostas_complementar')) or (
      (select private.unit_can(p_store, 'propostas_criar')) and exists (select 1 from public.applications a
        where a.id::text = p_application and a.store_id::text = p_store and a.status = 'draft' and a.created_by = (select auth.uid()))))
$$;
revoke all on function private.unit_can_upload_application(text, text) from public, anon;
grant execute on function private.unit_can_upload_application(text, text) to authenticated;

alter policy application_documents_storage_read on storage.objects using (
  bucket_id = 'application-documents'
  and (select private.unit_can(split_part(name, '/', 1), 'documentos_ler'))
  and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
  and not (select private.application_document_registered(name))
);
alter policy application_documents_storage_insert on storage.objects with check (
  bucket_id = 'application-documents'
  and (select private.unit_can_upload_application(split_part(name, '/', 1), split_part(name, '/', 2)))
);
alter policy application_documents_storage_delete on storage.objects using (
  bucket_id = 'application-documents'
  and (select private.unit_can_upload_application(split_part(name, '/', 1), split_part(name, '/', 2)))
  and not (select private.application_document_registered(name))
);

alter policy sale_signatures_read on public.sale_signatures using (
  (select private.is_operator()) or ((select private.store_can('documentos_ler')) and (select private.can_see_sale(sale_id)))
);
alter policy sale_signatures_insert on public.sale_signatures with check (
  store_id = (select private.current_store_id()) and created_by = (select auth.uid())
  and (select private.store_can('propostas_aceite')) and object_path = store_id::text || '/' || sale_id::text || '.png'
  and exists (select 1 from public.sales s where s.id = sale_signatures.sale_id
    and s.store_id = sale_signatures.store_id and s.status <> 'cancelled' and (select private.can_see_sale(s.id)))
  and exists (select 1 from storage.objects o where o.bucket_id = 'counter-signatures' and o.name = sale_signatures.object_path)
);

-- File permissions are resolved using the unit in the object key. Storage calls may omit the header.
create or replace function private.unit_sale_signature_visible(p_store text, p_sale text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sales s
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    where s.id = case when p_sale ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_sale::uuid end
      and s.store_id::text = p_store and s.status <> 'cancelled' and (select private.unit_role(p_store)) is not null
      and ((select private.unit_can(p_store, 'propostas_unidade')) or a.created_by = (select auth.uid())))
$$;

create policy counter_signatures_staff_document_scope on storage.objects as restrictive for select to authenticated using (
  bucket_id <> 'counter-signatures' or (select private.is_operator())
  or (select private.unit_can(split_part(name, '/', 1), 'documentos_ler'))
);
create policy product_photos_staff_catalog_scope on storage.objects as restrictive for select to authenticated using (
  bucket_id <> 'product-photos' or (select private.is_operator())
  or (select private.unit_can(split_part(name, '/', 1), 'produtos_ler'))
);

create policy stock_movements_staff_capability on public.stock_movements as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('estoque_ler')));
create policy store_products_staff_capability on public.store_products as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('produtos_ler')));
create policy product_variants_staff_capability on public.product_variants as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('produtos_ler')));
alter policy store_products_insert on public.store_products with check (store_id = (select private.current_store_id())
  and (select private.store_can('produtos_editar')) and created_by = (select auth.uid()));
alter policy store_products_update on public.store_products using (store_id = (select private.current_store_id())
  and (select private.store_can('produtos_editar'))) with check (store_id = (select private.current_store_id())
  and (select private.store_can('produtos_editar')));
alter policy store_products_delete on public.store_products using (store_id = (select private.current_store_id())
  and (select private.store_can('produtos_editar')));
alter policy product_variants_insert on public.product_variants with check (store_id = (select private.current_store_id())
  and (select private.store_can('produtos_editar')));
alter policy product_variants_update on public.product_variants using (store_id = (select private.current_store_id())
  and (select private.store_can('produtos_editar'))) with check (store_id = (select private.current_store_id())
  and (select private.store_can('produtos_editar')));
alter policy product_photos_insert on storage.objects with check (bucket_id = 'product-photos'
  and (select private.unit_can((storage.foldername(name))[1], 'produtos_editar')));
alter policy product_photos_update on storage.objects using (bucket_id = 'product-photos'
  and (select private.unit_can((storage.foldername(name))[1], 'produtos_editar'))) with check (bucket_id = 'product-photos'
  and (select private.unit_can((storage.foldername(name))[1], 'produtos_editar')));
alter policy product_photos_delete on storage.objects using (bucket_id = 'product-photos'
  and (select private.unit_can((storage.foldername(name))[1], 'produtos_editar')));
create policy store_fees_staff_capability on public.store_fees as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('mensalidade_ler')));
create policy bureau_consultations_staff_capability on public.bureau_consultations as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('consultas_ler')));
create policy store_credit_ledger_staff_capability on public.store_credit_ledger as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('consultas_ler')));
create policy store_credit_balances_staff_capability on public.store_credit_balances as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('consultas_ler')) or (select private.store_can('consultas_fazer'))
    or (select private.store_can('consultas_recarregar')));

alter policy store_payouts_read on public.store_payouts using ((select private.is_operator())
  or (store_id = (select private.current_store_id()) and (select private.store_can('repasses_ler'))));

create policy customer_references_staff_read on public.customer_references as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('clientes_ler')));
create policy customer_references_staff_write on public.customer_references as restrictive for insert to authenticated
  with check ((select private.is_operator()) or (select private.store_can('clientes_editar')));
create policy customer_references_staff_delete on public.customer_references as restrictive for delete to authenticated
  using ((select private.is_operator()) or (select private.store_can('clientes_editar')));
create policy store_customer_notes_staff_read on public.store_customer_notes as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('clientes_ler')));
create policy store_customer_notes_staff_insert on public.store_customer_notes as restrictive for insert to authenticated
  with check ((select private.is_operator()) or (select private.store_can('clientes_editar')));
create policy store_customer_notes_staff_update on public.store_customer_notes as restrictive for update to authenticated
  using ((select private.is_operator()) or (select private.store_can('clientes_editar')));
create policy store_customer_notes_staff_delete on public.store_customer_notes as restrictive for delete to authenticated
  using ((select private.is_operator()) or (select private.store_can('clientes_editar')));
create policy store_customer_tags_staff_read on public.store_customer_tags as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('clientes_ler')));

create policy document_reviews_staff_capability on public.document_reviews as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('documentos_ler')));
create policy document_ai_prechecks_staff_capability on public.document_ai_prechecks as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('documentos_ler')));
create policy upload_sessions_staff_capability on public.upload_sessions as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.unit_can(store_id::text, 'documentos_ler')));
create policy upload_session_files_staff_capability on public.upload_session_files as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.unit_can(store_id::text, 'documentos_ler')));

alter policy sale_deliveries_read on public.sale_deliveries using ((select private.is_operator())
  or (store_id = (select private.current_store_id()) and (select private.store_can('pos_venda_ler')) and (select private.can_see_sale(sale_id))));
alter policy sale_deliveries_write on public.sale_deliveries with check (store_id = (select private.current_store_id())
  and updated_by = (select auth.uid()) and (select private.store_can('pos_venda_editar')) and (select private.can_see_sale(sale_id)));
alter policy sale_deliveries_update on public.sale_deliveries using (store_id = (select private.current_store_id())
  and (select private.store_can('pos_venda_editar')) and (select private.can_see_sale(sale_id)))
with check (store_id = (select private.current_store_id()) and updated_by = (select auth.uid())
  and (select private.store_can('pos_venda_editar')) and (select private.can_see_sale(sale_id)));

create policy support_tickets_staff_capability on public.support_tickets as restrictive for select to authenticated
  using ((select private.is_operator()) or ((select private.store_can('suporte_ler'))
    and (application_id is null or ((select private.store_can('propostas_ler')) and (select private.can_see_application(application_id))))
    and (payout_id is null or (select private.store_can('repasses_ler')))
    and (fee_id is null or (select private.store_can('mensalidade_ler')))));
create policy support_messages_staff_capability on public.support_messages as restrictive for select to authenticated
  using ((select private.is_operator()) or exists (select 1 from public.support_tickets t where t.id = ticket_id));
create policy support_attachments_staff_capability on public.support_attachments as restrictive for select to authenticated
  using ((select private.is_operator()) or exists (select 1 from public.support_tickets t where t.id = ticket_id));
create policy support_ticket_events_staff_capability on public.support_ticket_events as restrictive for select to authenticated
  using ((select private.is_operator()) or exists (select 1 from public.support_tickets t where t.id = ticket_id));

alter policy sales_read on public.sales using (case when (select private.is_operator()) then true
  else store_id = (select private.current_store_id()) and (select private.store_can('propostas_ler'))
    and (case when (select private.store_sees_all()) then true else private.can_see_application(application_id) end) end);
alter policy installments_read on public.installments using (case when (select private.is_operator()) then true
  else store_id = (select private.current_store_id()) and ((select private.store_can('propostas_ler')) or (select private.store_can('financeiro_ler')))
    and (case when (select private.store_sees_all()) then true else private.can_see_sale(sale_id) end) end);

create policy sale_cancellation_requests_staff_capability on public.sale_cancellation_requests as restrictive for select to authenticated
  using ((select private.is_operator()) or ((select private.store_can('propostas_ler')) and (select private.can_see_sale(sale_id))));
alter policy customer_portal_links_read on public.customer_portal_links using (
  case when (select private.is_operator()) then true else store_id = (select private.current_store_id())
    and (select private.store_can('propostas_aceite')) and (case when (select private.store_sees_all()) then true else private.can_see_sale(sale_id) end) end
);
alter policy customer_verifications_read on public.customer_verifications using (
  case when (select private.is_operator()) then true else store_id = (select private.current_store_id())
    and (select private.store_can('propostas_ler')) and (case when (select private.store_sees_all()) then true else private.can_see_application(application_id) end) end
);
alter policy pix_automatic_read on public.pix_automatic_authorizations using (
  case when (select private.is_operator()) then true else store_id = (select private.current_store_id())
    and (select private.store_can('propostas_ler')) and (case when (select private.store_sees_all()) then true else private.can_see_sale(sale_id) end) end
);
create policy store_payout_batches_staff_capability on public.store_payout_batches as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('repasses_ler')));
create policy agreements_staff_capability on public.agreements as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('financeiro_ler')) or (select private.store_can('propostas_ler')));
create policy agreement_items_staff_capability on public.agreement_items as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('financeiro_ler')) or (select private.store_can('propostas_ler')));
create policy agreement_installments_staff_capability on public.agreement_installments as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('financeiro_ler')) or (select private.store_can('propostas_ler')));
create policy store_aftersale_staff_capability on public.store_aftersale_events as restrictive for select to authenticated
  using ((select private.is_operator()) or ((select private.store_can('pos_venda_ler')) and (select private.can_see_sale(sale_id))));
create policy purchase_interests_staff_capability on public.customer_purchase_interests as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('agenda_ler')));
create policy store_quotations_staff_capability on public.store_quotations as restrictive for select to authenticated
  using ((select private.is_operator()) or (select private.store_can('agenda_ler')));

alter policy store_retail_sales_read on public.store_retail_sales using (store_id = (select private.current_store_id())
  and (((select private.store_can('propostas_ler')) and ((select private.store_sees_all()) or sold_by = (select auth.uid())))
    or ((select private.store_can('caixa_lancar')) and sold_by = (select auth.uid()))));
alter policy store_retail_sale_items_read on public.store_retail_sale_items using (store_id = (select private.current_store_id())
  and exists (select 1 from public.store_retail_sales s where s.id = store_retail_sale_items.sale_id and s.store_id = store_retail_sale_items.store_id));

create function private.store_data_event_visible(p_store uuid, p_application uuid, p_event text, p_href text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select private.is_operator()) or (p_store is not null and p_store = (select private.current_store_id())
    and case
      when p_event like 'document.%' or p_event like 'upload.%' then
        (select private.store_can('documentos_ler')) and (p_application is null or (select private.can_see_application(p_application)))
      when p_event like 'support.%' or p_href like '/loja/suporte%' then (select private.store_can('suporte_ler'))
      when p_event like 'fee.%' or p_href like '/loja/mensalidade%' then (select private.store_can('mensalidade_ler'))
      when p_event like 'payout.%' or p_href like '/loja/repasses%' then (select private.store_can('repasses_ler'))
      when p_event like 'consultation.%' or p_event like 'bureau.%' or p_href like '/loja/consultas%' then (select private.store_can('consultas_ler'))
      when p_event like 'customer.%' or p_href like '/loja/clientes%' then (select private.store_can('clientes_ler'))
      when p_event like 'stock.%' or p_href like '/loja/produtos%' then (select private.store_can('produtos_ler'))
      when p_application is not null then (select private.store_can('propostas_ler')) and (select private.can_see_application(p_application))
      when p_event like 'pre_application.%' or p_href like '/loja/fichas%' then
        (select private.store_can('propostas_ler')) and (select private.store_sees_all())
      when p_event like 'application.%' or p_event like 'sale.%' or p_event like 'contract.%' then
        (select private.store_can('propostas_ler')) and (select private.store_sees_all())
      else true
    end)
$$;
revoke all on function private.store_data_event_visible(uuid, uuid, text, text) from public, anon;
grant execute on function private.store_data_event_visible(uuid, uuid, text, text) to authenticated;
create policy user_notifications_staff_capability on public.user_notifications as restrictive for select to authenticated
  using (case when (select private.is_operator()) then true else private.store_data_event_visible(store_id, application_id, event_type, href) end);
create policy audit_events_staff_capability on public.audit_events as restrictive for select to authenticated
  using (case when (select private.is_operator()) then true else private.store_data_event_visible(store_id, application_id, event_type, null) end);

-- Existing module operations keep their validation, audit, and billing checks.
create function private.store_module_access(p_capability text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.store_can(p_capability)) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  return v_store;
end;
$$;
revoke all on function private.store_module_access(text) from public, anon, authenticated;

create function private.pre_application_visible(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pre_applications f
    where f.id = p_id and f.store_id = (select private.current_store_id())
      and (select private.store_can('propostas_ler'))
      and ((select private.store_sees_all()) or f.assigned_staff_id = (select auth.uid())))
$$;
revoke all on function private.pre_application_visible(uuid) from public, anon, authenticated;

create function private.store_support_ticket_visible(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.support_tickets t
    where t.id = p_id and t.store_id = (select private.current_store_id())
      and (select private.store_can('suporte_ler'))
      and (t.application_id is null or ((select private.store_can('propostas_ler')) and (select private.can_see_application(t.application_id))))
      and (t.payout_id is null or (select private.store_can('repasses_ler')))
      and (t.fee_id is null or (select private.store_can('mensalidade_ler'))))
$$;
revoke all on function private.store_support_ticket_visible(uuid) from public, anon, authenticated;

create or replace function public.submit_application(p_application_id uuid, p_documents jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) and not (
    (select private.unit_can_upload_application((select private.current_store_id())::text, p_application_id::text))
    or ((select private.store_can('propostas_complementar')) and (select private.can_see_application(p_application_id)))
    or ((select private.store_can('propostas_criar')) and exists (select 1 from public.applications a
      where a.id = p_application_id and a.store_id = (select private.current_store_id())
        and a.created_by = (select auth.uid()) and a.status = 'submitted'))
  ) then
    raise exception 'application not editable' using errcode = '42501';
  end if;
  perform private.submit_application_impl(p_application_id, p_documents);
end;
$$;

create or replace function public.complete_sale(p_application_id uuid, p_first_due_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('vendas_concluir')) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  if not (select private.can_see_application(p_application_id)) then
    raise exception 'application not found' using errcode = 'P0002';
  end if;
  return private.complete_sale(p_application_id, p_first_due_on);
end; $$;

create or replace function public.cancel_application(p_application_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and not ((select private.store_can('vendas_cancelar')) and (select private.store_can('propostas_ler'))) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  if not (select private.can_see_application(p_application_id)) then
    raise exception 'application not found' using errcode = 'P0002';
  end if;
  perform private.cancel_application(p_application_id, p_reason);
end; $$;

create or replace function public.request_sale_cancellation(p_sale_id uuid, p_kind text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.can_see_sale(p_sale_id)) then raise exception 'access denied' using errcode = '42501'; end if;
  if not (select private.store_can('vendas_cancelar')) then raise exception 'store permission required' using errcode = '42501'; end if;
  perform private.request_sale_cancellation(p_sale_id, p_kind, p_reason);
end; $$;

create or replace function public.withdraw_sale_cancellation_request(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_request public.sale_cancellation_requests;
  v_application uuid;
begin
  if not (select private.store_can('vendas_cancelar')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_request from public.sale_cancellation_requests where id = p_id and store_id = v_store for update;
  if not found or v_request.status <> 'pending' then raise exception 'request not pending' using errcode = '22023'; end if;
  if v_request.requested_by <> (select auth.uid()) and not (select private.is_store_admin()) then
    raise exception 'request not available' using errcode = '42501';
  end if;
  update public.sale_cancellation_requests
  set status = 'withdrawn', decided_by = (select auth.uid()), decided_at = now()
  where id = p_id;
  select application_id into v_application from public.sales where id = v_request.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_application, (select auth.uid()), 'sale.cancellation_withdrawn', jsonb_build_object('sale_id', v_request.sale_id, 'request_id', p_id, 'kind', v_request.kind));
end; $$;

create or replace function public.set_pre_application_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if not (select private.pre_application_visible(p_id)) or not ((select private.store_can('propostas_complementar')) or (p_status in ('opened', 'converted') and (select private.store_can('propostas_criar')))) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if p_status not in ('new', 'opened', 'converted', 'discarded') then raise exception 'invalid status' using errcode = '22023'; end if;
  if p_status = 'new' then
    update public.pre_applications
    set status = 'new', handled_by = (select auth.uid()), handled_at = now()
    where id = p_id and store_id = v_store and status = 'discarded';
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    return;
  end if;
  update public.pre_applications
  set status = case when p_status = 'opened' and status <> 'new' then status else p_status end,
      handled_by = (select auth.uid()), handled_at = now()
  where id = p_id and store_id = v_store;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
end; $$;

create or replace function public.set_pre_application_extras(p_id uuid, p_source text, p_visit text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.pre_application_visible(p_id)) or not (select private.store_can('propostas_complementar')) then raise exception 'access denied' using errcode = '42501'; end if;
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.pre_applications set source = nullif(substring(lower(coalesce(p_source, '')) from '^[a-z0-9_-]{0,40}'), ''), preferred_visit = nullif(left(trim(coalesce(p_visit, '')), 60), '')
  where id = p_id;
end; $$;

create or replace function public.post_application_message(p_application_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_side text;
  v_body text := trim(coalesce(p_body, ''));
begin
  if length(v_body) not between 1 and 2000 then raise exception 'invalid message' using errcode = '22023'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if (select private.is_operator()) then
    v_side := 'operator';
  elsif v_app.store_id = (select private.current_store_id())
    and (select private.store_can('propostas_complementar'))
    and (select private.can_see_application(v_app.id)) then
    v_side := 'store';
  else
    raise exception 'access denied' using errcode = '42501';
  end if;
  if (select count(*) from public.application_messages where author_id = (select auth.uid()) and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many messages' using errcode = '54000';
  end if;
  insert into public.application_messages (application_id, store_id, author_id, author_side, body)
  values (v_app.id, v_app.store_id, (select auth.uid()), v_side, v_body);
  if v_side = 'operator' then
    perform private.notify_store(v_app.store_id, 'application.message', '/loja/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  else
    perform private.notify_operators(v_app.store_id, 'application.message', '/operador/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  end if;
end; $$;

create or replace function public.post_application_attachment(p_application_id uuid, p_object_path text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_side text;
  v_body constant text := 'Arquivo anexado.';
  v_message uuid;
  v_id uuid;
begin
  select * into v_app from public.applications where id = p_application_id;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if (select private.is_operator()) then
    v_side := 'operator';
  elsif v_app.store_id = (select private.current_store_id())
    and (select private.store_can('propostas_complementar'))
    and (select private.can_see_application(v_app.id)) then
    v_side := 'store';
  else
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_object_path is null or left(p_object_path, 74) <> v_app.store_id::text || '/' || v_app.id::text || '/' then
    raise exception 'invalid path' using errcode = '22023';
  end if;
  if (select count(*) from public.application_messages where author_id = (select auth.uid()) and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many messages' using errcode = '54000';
  end if;
  if (select count(*) from public.application_message_attachments where application_id = v_app.id) >= 50 then
    raise exception 'too many attachments' using errcode = '22023';
  end if;
  insert into public.application_messages (application_id, store_id, author_id, author_side, body)
  values (v_app.id, v_app.store_id, (select auth.uid()), v_side, v_body) returning id into v_message;
  insert into public.application_message_attachments (message_id, application_id, store_id, object_path, mime_type, file_size_bytes, uploaded_by)
  values (v_message, v_app.id, v_app.store_id, p_object_path, p_mime, p_size, (select auth.uid())) returning id into v_id;
  if v_side = 'operator' then
    perform private.notify_store(v_app.store_id, 'application.message', '/loja/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  else
    perform private.notify_operators(v_app.store_id, 'application.message', '/operador/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  end if;
  return v_id;
end; $$;

create or replace function public.audit_sale_contract_access(p_sale_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales;
begin
  if (select auth.uid()) is null then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;
  if not (select private.is_operator()) and not coalesce((select private.store_can('documentos_ler')), false) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if not coalesce((select private.can_see_sale(p_sale_id)), false) then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found or not exists(select 1 from public.sale_contracts c where c.sale_id = p_sale_id) then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'contract.accessed', jsonb_build_object('sale_id', v_sale.id));
end; $$;

create or replace function public.create_portal_link(p_sale_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_token text; v_last_due date;
begin
  if not (select private.is_operator()) and not coalesce((select private.store_can('propostas_aceite')), false) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if not coalesce((select private.can_see_sale(p_sale_id)), false) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if not (select private.is_operator()) and private.store_is_blocked(v_sale.store_id) then
    raise exception 'store blocked' using errcode = '42501';
  end if;
  if v_sale.status = 'cancelled' then raise exception 'sale cancelled' using errcode = '22023'; end if;
  if exists(select 1 from public.customer_portal_links l where l.sale_id = v_sale.id and l.revoked_at is null
    and l.expires_at > now() and l.created_at > now() - interval '1 minute') then
    raise exception 'portal_link_recently_created' using errcode = '55P03';
  end if;

  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  select max(due_on) into v_last_due from public.installments where sale_id = v_sale.id;
  update public.customer_portal_links set revoked_at = now() where sale_id = v_sale.id and revoked_at is null;
  insert into public.customer_portal_links (store_id, sale_id, token_hash, created_by, expires_at)
  values (v_sale.store_id, v_sale.id, encode(extensions.digest(v_token, 'sha256'), 'hex'), (select auth.uid()),
    greatest(coalesce(v_last_due, current_date)::timestamptz + interval '120 days', now() + interval '30 days'));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'portal.link_created', jsonb_build_object('sale_id', v_sale.id));
  return v_token;
end; $$;

create or replace function public.store_counter_accept_contract(p_sale_id uuid, p_full_name text, p_sha256 text, p_accepted boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_sale public.sales;
  v_contract public.sale_contracts;
  v_customer text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}');
  v_ip text;
begin
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.store_can('propostas_aceite')) then raise exception 'sales capability required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return 'not_found'; end if;
  if not (select private.store_sees_all()) and not exists (select 1 from public.applications a where a.id = v_sale.application_id and a.created_by = (select auth.uid())) then
    return 'not_found';
  end if;
  if not exists (select 1 from public.customer_verifications v where v.application_id = v_sale.application_id and v.verified_at > now() - interval '24 hours') then
    return 'not_verified';
  end if;
  select * into v_contract from public.sale_contracts where sale_id = p_sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_customer from public.applications a join public.customers c on c.id = a.customer_id where a.id = v_sale.application_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then
    return 'name_mismatch';
  end if;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1), v_headers ->> 'x-real-ip');
  update public.sale_contracts
  set status = 'accepted', accepted_at = now(), accepted_name = left(trim(p_full_name), 180),
      accepted_ip = left(trim(v_ip), 100), accepted_user_agent = left('balcao da loja · ' || coalesce(v_headers ->> 'user-agent', ''), 400), accepted_sha256 = v_contract.body_sha256
  where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_sale.application_id, (select auth.uid()), 'contract.accepted',
    jsonb_build_object('sale_id', p_sale_id, 'version', v_contract.template_version, 'sha256', v_contract.body_sha256, 'ip', left(trim(v_ip), 100), 'channel', 'balcao'));
  return 'accepted';
end; $$;

create or replace function public.store_counter_accept_contract_with_evidence(
  p_sale_id uuid, p_full_name text, p_sha256 text, p_accepted boolean, p_accepted_at timestamptz,
  p_pdf_sha256 text, p_pdf_path text, p_ip text, p_user_agent text
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_sale public.sales; v_contract public.sale_contracts; v_customer text;
begin
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[0-9a-f]{64}$' or p_pdf_path is null or p_pdf_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' or split_part(p_pdf_path, '/', 1) <> p_sale_id::text or p_accepted_at is null or p_accepted_at not between now() - interval '5 minutes' and now() + interval '10 seconds' then return 'invalid_evidence'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'sale-contracts' and name = p_pdf_path and user_metadata->>'sha256' = p_pdf_sha256) then return 'invalid_evidence'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.store_can('propostas_aceite')) then raise exception 'sales capability required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return 'not_found'; end if;
  if not (select private.store_sees_all()) and not exists (
    select 1 from public.applications a where a.id = v_sale.application_id and a.created_by = (select auth.uid())
  ) then return 'not_found'; end if;
  if not exists (select 1 from public.customer_verifications v where v.application_id = v_sale.application_id and v.verified_at > now() - interval '24 hours') then return 'not_verified'; end if;
  select * into v_contract from public.sale_contracts where sale_id = p_sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select coalesce(v_sale.buyer_company->>'representative_name', c.full_name) into v_customer from public.applications a join public.customers c on c.id = a.customer_id where a.id = v_sale.application_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) is distinct from lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = p_accepted_at,
    accepted_name = left(trim(p_full_name), 180), accepted_ip = left(trim(coalesce(p_ip, '')), 100),
    accepted_user_agent = left('balcao da loja · ' || coalesce(p_user_agent, ''), 400),
    accepted_sha256 = v_contract.body_sha256, accepted_pdf_sha256 = p_pdf_sha256, accepted_pdf_path = p_pdf_path, accepted_channel = 'counter_verified'
    where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_store, v_sale.application_id, (select auth.uid()), 'contract.accepted',
      jsonb_build_object('sale_id', p_sale_id, 'version', v_contract.template_version,
        'sha256', v_contract.body_sha256, 'pdf_sha256', p_pdf_sha256, 'ip', left(trim(coalesce(p_ip, '')), 100), 'channel', 'counter_verified'));
  return 'accepted';
end;
$$;

create or replace function public.revoke_portal_links(p_sale_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_count integer;
begin
  if not (select private.is_operator()) and not (select private.store_can('propostas_aceite')) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if not (select private.can_see_sale(p_sale_id)) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  update public.customer_portal_links set revoked_at = now() where sale_id = v_sale.id and revoked_at is null;
  get diagnostics v_count = row_count;
  if v_count > 0 then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'portal.link_revoked', jsonb_build_object('sale_id', v_sale.id));
  end if;
  return v_count;
end;
$$;

create or replace function public.audit_document_access(p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_document public.application_documents;
begin
  if not (select private.is_operator()) and not (select private.store_can('documentos_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into v_document
  from public.application_documents
  where id = p_document_id;
  if not found then raise exception 'document not found' using errcode = 'P0002'; end if;
  if not (select private.is_operator())
    and v_document.store_id is distinct from (select private.current_store_id()) then
    raise exception 'document access denied' using errcode = '42501';
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (
    v_document.store_id, v_document.application_id, (select auth.uid()),
    'document.accessed', jsonb_build_object('document_id', v_document.id, 'document_type', v_document.document_type)
  );
end;
$$;

create or replace function public.application_request_list(
  p_page integer default 1,
  p_operator boolean default false,
  p_store_id uuid default null,
  p_query text default '',
  p_statuses text[] default null,
  p_management text default 'active',
  p_from date default null,
  p_to date default null,
  p_min bigint default null,
  p_max bigint default null,
  p_author uuid default null,
  p_waiting boolean default false,
  p_order text default 'recentes',
  p_pending_contract boolean default false,
  p_export boolean default false,
  p_ids uuid[] default null
)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_store uuid;
  v_query text := lower(trim(coalesce(p_query, '')));
  v_digits text := regexp_replace(v_query, '[^0-9]', '', 'g');
  v_now timestamptz := now();
  v_today date := (v_now at time zone 'America/Sao_Paulo')::date;
  v_recent timestamptz := v_now - interval '720 hours';
  v_previous timestamptz := v_now - interval '1440 hours';
  v_result jsonb;
begin
  if p_operator is null or p_export is null or p_waiting is null or p_pending_contract is null
    or p_management is null or p_management not in ('active', 'archived', 'discarded')
    or p_order is null or p_order not in ('recentes', 'antigas', 'cliente', 'valor')
    or length(v_query) > 100 or cardinality(p_ids) > 200 then
    raise exception 'invalid request list filters' using errcode = '22023';
  end if;

  if p_operator then
    if not (select private.is_operator()) or (p_export and not (select private.operator_can('credit'))) then
      raise exception 'operator access required' using errcode = '42501';
    end if;
    v_store := p_store_id;
  else
    v_store := (select private.current_store_id());
    if v_store is null or (p_store_id is not null and p_store_id <> v_store)
      or (p_export and not coalesce((select private.store_can('propostas_exportar')), false)) then
      raise exception 'store access required' using errcode = '42501';
    end if;
  end if;

  with matched as materialized (
    select a.id, a.protocol, a.status, a.store_id, a.customer_id, a.proposed_sale_amount_cents,
      a.proposed_installment_count, a.proposed_installment_cents, a.proposed_payment_frequency,
      a.customer_waiting, a.archived_at, a.discarded_at, a.submitted_at, a.created_at,
      c.full_name as customer_name, c.cpf, st.name as store_name, d.valid_until,
      case when not p_operator and a.status = 'approved' and d.valid_until < v_today
        then 'expired' else a.status end as display_status,
      a.customer_waiting and a.status in ('submitted', 'in_review') as waiting
    from public.applications a
    left join public.customers c on c.id = a.customer_id and c.store_id = a.store_id
    left join public.stores st on st.id = a.store_id
    left join lateral (
      select decision.valid_until
      from public.application_decisions decision
      where not p_operator and a.status = 'approved'
        and decision.application_id = a.id and decision.action = 'approved'
      order by decision.created_at desc, decision.id desc
      limit 1
    ) d on true
    where (v_store is null or a.store_id = v_store)
      and (p_operator or case p_management
        when 'archived' then a.archived_at is not null
        when 'discarded' then a.discarded_at is not null
        else a.archived_at is null and a.discarded_at is null end)
      and (p_author is null or a.created_by = p_author)
      and (p_from is null or a.created_at >= (p_from::timestamp at time zone 'America/Sao_Paulo'))
      and (p_to is null or a.created_at < ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo'))
      and (p_min is null or a.proposed_sale_amount_cents >= p_min)
      and (p_max is null or a.proposed_sale_amount_cents <= p_max)
      and (p_ids is null or a.id = any(p_ids))
      and (v_query = '' or strpos(lower(c.full_name), v_query) > 0 or strpos(lower(a.protocol), v_query) > 0
        or (p_operator and strpos(lower(st.name), v_query) > 0)
        or (length(v_digits) >= 3 and strpos(c.cpf, v_digits) > 0)
        or (not p_operator and length(v_digits) >= 8 and strpos(c.phone, right(v_digits, 8)) > 0))
  ), base as materialized (
    select * from matched where not p_waiting or waiting
  ), filtered as materialized (
    select b.* from base b
    where (p_statuses is null or b.display_status = any(p_statuses))
      and (not p_pending_contract or (b.status = 'sale_completed' and exists (
        select 1
        from public.sales sale
        join public.sale_contracts contract on contract.sale_id = sale.id
        where sale.application_id = b.id and contract.status = 'pending'
      )))
  ), totals as (
    select count(*) as n, greatest(1, (count(*) + 49) / 50) as pages from filtered
  ), bounds as (
    select n, case when p_export then 1 else greatest(1, least(coalesce(p_page, 1), pages)) end as page from totals
  ), chosen as (
    select f.* from filtered f
    order by case when p_order = 'valor' then f.proposed_sale_amount_cents end desc,
      case when p_order = 'cliente' then coalesce(f.customer_name, '') collate pg_catalog."pt-BR-x-icu" end,
      case when p_order = 'antigas' then f.created_at end,
      f.created_at desc, f.id
    limit case when p_export then 5000 else 50 end
    offset (select (page - 1) * 50 from bounds)
  ), items as (
    select c.*,
      case when not p_export and not p_operator then a.sale_description end as sale_description,
      sale.status as sale_status, sale.entry_cents, sale.entry_status, sale.entry_charge_method, contract.status as contract_status,
      assignment.user_id as assigned_to,
      case when analyst.user_id is not null then coalesce(analyst.display_name, 'Operador') end as analyst_name
    from chosen c
    left join public.applications a on not p_export and not p_operator and a.id = c.id
    left join public.sales sale on not p_export and not p_operator
      and c.status = 'sale_completed' and sale.application_id = c.id
    left join public.sale_contracts contract on contract.sale_id = sale.id
    left join public.application_assignments assignment on p_operator and assignment.application_id = c.id
    left join public.user_memberships analyst on analyst.user_id = assignment.user_id
  ), status_counts as (
    select display_status, count(*) as n from base where not p_export group by display_status
  ), sent as materialized (
    select id, store_id, store_name, status, submitted_at,
      (submitted_at at time zone 'America/Sao_Paulo')::date as submitted_day
    from matched
    where p_operator and not p_export and status <> 'draft'
      and submitted_at >= ((v_today - 89)::timestamp at time zone 'America/Sao_Paulo')
      and submitted_at <= v_now
  ), cohorts as (
    select s.*, s.submitted_at >= v_recent as recent, exists (
      select 1
      from public.sales sale
      join public.sale_contracts contract on contract.sale_id = sale.id
      where sale.application_id = s.id and contract.status = 'accepted'
    ) as accepted
    from sent s where s.submitted_at >= v_previous
  ), funnel as (
    select recent, jsonb_build_array(count(*), count(*) filter (where status in ('approved', 'sale_completed')),
      count(*) filter (where accepted), count(*) filter (where status = 'sale_completed')) as stages
    from cohorts group by recent
  ), daily as (
    select submitted_day, count(*) as n from sent group by submitted_day
  ), stores as (
    select store_id as id, coalesce(store_name, 'Loja') as name, count(*) as sent,
      count(*) filter (where status in ('approved', 'sale_completed')) as approved
    from sent where submitted_at >= v_recent
    group by store_id, store_name order by sent desc, store_id limit 10
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'waiting' order by
      case when p_order = 'valor' then i.proposed_sale_amount_cents end desc,
      case when p_order = 'cliente' then coalesce(i.customer_name, '') collate pg_catalog."pt-BR-x-icu" end,
      case when p_order = 'antigas' then i.created_at end,
      i.created_at desc, i.id) from items i), '[]'::jsonb),
    'count', bounds.n, 'page', bounds.page,
    'status_counts', coalesce((select jsonb_object_agg(display_status, n) from status_counts), '{}'::jsonb),
    'waiting_count', (select count(*) from matched where not p_export and waiting),
    'first_open_id', (select id from filtered where p_operator and not p_export
      and status in ('submitted', 'in_review', 'needs_information') order by created_at desc, id limit 1),
    'store_name', (select name from public.stores where p_operator and not p_export and id = v_store),
    'current_funnel', coalesce((select stages from funnel where recent), '[0,0,0,0]'::jsonb),
    'previous_funnel', coalesce((select stages from funnel where not recent), '[0,0,0,0]'::jsonb),
    'daily', coalesce((select jsonb_object_agg(submitted_day::text, n) from daily), '{}'::jsonb),
    'store_rates', coalesce((select jsonb_agg(to_jsonb(s) order by s.sent desc, s.id) from stores s), '[]'::jsonb)
  ) into v_result
  from bounds;

  return v_result;
end;
$$;

create or replace function public.manage_application_record(p_id uuid, p_action text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.applications; v_id uuid := p_id;
begin
  select * into v from public.applications where id = p_id and private.crm_can_application(id) for update;
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'application access denied' using errcode = '42501'; end if;
  if p_action in ('archive','restore') then
    if v.status not in ('rejected','cancelled','sale_completed') then raise exception 'only closed applications can be archived' using errcode = '55000'; end if;
    update public.applications set archived_at = case when p_action = 'archive' then coalesce(archived_at,now()) else null end where id = p_id;
  elsif p_action in ('discard','recover') then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('propostas_complementar')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    if v.status <> 'draft' or v.submitted_at is not null or exists (select 1 from public.application_decisions where application_id = p_id)
      or exists (select 1 from public.application_documents where application_id = p_id) or exists (select 1 from public.sales where application_id = p_id) then
      raise exception 'draft has submitted history' using errcode = '55000'; end if;
    if p_action = 'discard' and v.discarded_at is not null then return p_id; end if;
    update public.applications set discarded_at = case when p_action = 'discard' then now() else null end where id = p_id;
  elsif p_action = 'duplicate' then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('propostas_complementar')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    perform 1 from public.customers where id = v.customer_id and archived_at is null and private.crm_can_customer(id) for key share;
    if not found then raise exception 'restore customer first' using errcode = '55000'; end if;
    insert into public.applications (store_id, customer_id, request_key, proposed_sale_amount_cents, proposed_entry_cents,
      proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, created_by, consent_at, customer_waiting, buyer_company)
    values (v.store_id, v.customer_id, gen_random_uuid(), v.proposed_sale_amount_cents, v.proposed_entry_cents, v.proposed_installment_count,
      v.proposed_installment_cents, v.proposed_payment_frequency, greatest(v.proposed_first_due_on,(now() at time zone 'America/Sao_Paulo')::date),
      v.sale_description, (select auth.uid()), null, false, v.buyer_company) returning id into v_id;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, application_id, event_type, details)
    values (v.store_id, (select auth.uid()), p_id, 'application.' || p_action, jsonb_build_object('new_application_id',v_id));
  return v_id;
end; $$;

create or replace function public.start_store_consultation(
  p_request_nonce uuid, p_document text, p_items text[], p_cep text, p_consent boolean, p_fresh boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_existing uuid;
begin
  if not (select private.store_can('consultas_fazer')) then raise exception 'store access required' using errcode = '42501'; end if;
  v_existing := private.claim_bureau_consultation_request(p_request_nonce, 'store', jsonb_build_object(
    'store_id', (select private.current_store_id()), 'document', p_document, 'items', p_items, 'cep', p_cep, 'consent', p_consent, 'fresh', p_fresh
  ));
  if v_existing is not null then return v_existing; end if;
  v_id := public.start_store_consultation(p_document, p_items, p_cep, p_consent, p_fresh);
  perform private.finish_bureau_consultation_request(p_request_nonce, v_id);
  return v_id;
end; $$;

create or replace function public.create_store_credit_topup(p_amount_cents bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('consultas_recarregar')) then raise exception 'store access required' using errcode = '42501'; end if;
  return private.create_store_credit_topup(p_amount_cents);
end; $$;

create or replace function public.save_customer_registration(p_id uuid, p_store_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_editar')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  return private.save_customer_registration(p_id, p_store_id, p_data);
end; $$;

create or replace function public.manage_customer_registration(p_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_editar')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  perform private.manage_customer_registration(p_id, p_action);
end; $$;

create or replace function public.update_customer_reference(p_id uuid, p_customer_id uuid, p_name text, p_phone text, p_relation text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_editar')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  perform private.update_customer_reference(p_id, p_customer_id, p_name, p_phone, p_relation);
end; $$;

create or replace function public.adjust_stock(p_product_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('estoque_movimentar')) then raise exception 'store access required' using errcode = '42501'; end if;
  return private.adjust_stock(p_product_id, p_variant_id, p_delta, p_reason, p_note);
end; $$;

create or replace function public.reverse_stock_movement(p_id uuid, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('estoque_movimentar')) then raise exception 'store selling access required' using errcode = '42501'; end if;
  return private.reverse_stock_movement(p_id, p_reason);
end; $$;

create or replace function public.reserve_store_fee_charge(p_id uuid, p_expected_amount bigint, p_previous_charge text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_fee public.store_fees;
begin
  if not ((select private.operator_can('finance')) or (select private.store_can('mensalidade_pagar'))) then raise exception 'finance required' using errcode = '42501'; end if;
  select * into v_fee from public.store_fees where id = p_id
    and ((select private.operator_can('finance')) or store_id = (select private.current_store_id())) for update;
  if not found then raise exception 'fee not found' using errcode = 'P0002'; end if;
  if not ((select private.operator_can('finance')) or (v_fee.store_id = (select private.current_store_id()) and (select private.store_can('mensalidade_pagar')))) then raise exception 'finance required' using errcode = '42501'; end if;
  if v_fee.status <> 'open' or v_fee.amount_cents is distinct from p_expected_amount
    or v_fee.charge_id is distinct from p_previous_charge
    or (v_fee.charge_id is not null and v_fee.charge_expires_at > now()) then raise exception 'fee changed or charge active' using errcode = '22023'; end if;
  update public.store_fees set charge_requested_at = coalesce(charge_requested_at, now()) where id = p_id;
  if v_fee.charge_requested_at is null then
    insert into public.audit_events(store_id, actor_id, event_type, details)
    values(v_fee.store_id, (select auth.uid()), 'fee.charge_requested', jsonb_build_object('fee_id', p_id, 'amount_cents', v_fee.amount_cents));
  end if;
end $$;

create or replace function public.open_support_ticket(p_subject text, p_body text, p_application_id uuid default null, p_store_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operator boolean := (select private.is_operator());
  v_store uuid;
  v_ticket uuid;
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar'))
    or (p_application_id is not null and not ((select private.store_can('propostas_ler')) and (select private.can_see_application(p_application_id))))) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_operator then
    v_store := coalesce(p_store_id, (select store_id from public.applications where id = p_application_id));
    if v_store is null or not exists (select 1 from public.stores where id = v_store) then raise exception 'store required' using errcode = '22023'; end if;
  else
    v_store := (select private.current_store_id());
    if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
    if p_store_id is not null and p_store_id <> v_store then raise exception 'store access required' using errcode = '42501'; end if;
  end if;
  if p_application_id is not null and not exists (select 1 from public.applications where id = p_application_id and store_id = v_store) then
    raise exception 'application not found' using errcode = '22023';
  end if;
  if p_subject is null or length(trim(p_subject)) not between 3 and 140 then raise exception 'invalid subject' using errcode = '22023'; end if;
  if p_body is null or length(trim(p_body)) not between 1 and 4000 then raise exception 'invalid message' using errcode = '22023'; end if;
  if (select count(*) from public.support_tickets where store_id = v_store and status <> 'closed') >= 30 then
    raise exception 'too many open tickets' using errcode = '54000';
  end if;
  insert into public.support_tickets (store_id, application_id, subject, status, opened_by_operator, created_by)
  values (v_store, p_application_id, trim(p_subject), case when v_operator then 'answered' else 'open' end, v_operator, (select auth.uid()))
  returning id into v_ticket;
  insert into public.support_messages (ticket_id, store_id, author_id, from_operator, body)
  values (v_ticket, v_store, (select auth.uid()), v_operator, trim(p_body));
  if v_operator then
    perform private.notify_store(v_store, 'support.message', '/loja/suporte/' || v_ticket, p_application_id, jsonb_build_object('subject', trim(p_subject), 'opened', true));
  else
    perform private.notify_operators(v_store, 'support.message', '/operador/suporte/' || v_ticket, p_application_id, jsonb_build_object('subject', trim(p_subject), 'opened', true));
  end if;
  return v_ticket;
end;
$$;

create or replace function public.close_support_ticket(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operator boolean := (select private.is_operator());
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_ticket_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  update public.support_tickets set status = 'closed', closed_at = now()
  where id = p_ticket_id and status <> 'closed'
    and (v_operator or store_id = (select private.current_store_id()));
  if not found then raise exception 'ticket not found' using errcode = '42501'; end if;
end;
$$;

create or replace function public.reply_support_ticket(p_ticket_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operator boolean := (select private.is_operator());
  v_ticket public.support_tickets;
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_ticket_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found or (not v_operator and v_ticket.store_id is distinct from (select private.current_store_id())) then
    raise exception 'ticket not found' using errcode = '42501';
  end if;
  if p_body is null or length(trim(p_body)) not between 1 and 4000 then raise exception 'invalid message' using errcode = '22023'; end if;
  insert into public.support_messages (ticket_id, store_id, author_id, from_operator, body)
  values (v_ticket.id, v_ticket.store_id, (select auth.uid()), v_operator, trim(p_body));
  update public.support_tickets set status = case when v_operator then 'answered' else 'open' end, last_message_at = now(), closed_at = null
  where id = v_ticket.id;
  if v_operator then
    perform private.notify_store(v_ticket.store_id, 'support.message', '/loja/suporte/' || v_ticket.id, v_ticket.application_id, jsonb_build_object('subject', v_ticket.subject));
  else
    perform private.notify_operators(v_ticket.store_id, 'support.message', '/operador/suporte/' || v_ticket.id, v_ticket.application_id, jsonb_build_object('subject', v_ticket.subject));
  end if;
end;
$$;

create or replace function public.reopen_support_ticket(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  select store_id into v_store from public.support_tickets where id = p_id and status = 'closed';
  if v_store is null then raise exception 'ticket not found or not closed' using errcode = 'P0002'; end if;
  if not ((select private.is_operator()) or coalesce(v_store = (select private.current_store_id()), false)) then raise exception 'access denied' using errcode = '42501'; end if;
  update public.support_tickets set status = case when (select private.is_operator()) then 'answered' else 'open' end, closed_at = null, last_message_at = now() where id = p_id;
end$$;

create or replace function public.register_support_attachment(p_ticket_id uuid, p_object_path text, p_file_name text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_operator boolean := (select private.is_operator()); v_id uuid;
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_ticket_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  select store_id into v_store from public.support_tickets where id = p_ticket_id and status <> 'closed';
  if v_store is null then raise exception 'ticket not found or closed' using errcode = 'P0002'; end if;
  if not (v_operator or coalesce(v_store = (select private.current_store_id()), false)) then raise exception 'access denied' using errcode = '42501'; end if;
  if (select count(*) from public.support_attachments where ticket_id = p_ticket_id) >= 20 then raise exception 'too many attachments' using errcode = '22023'; end if;
  insert into public.support_attachments (ticket_id, store_id, from_operator, uploaded_by, object_path, file_name, mime_type, file_size_bytes)
  values (p_ticket_id, v_store, v_operator, (select auth.uid()), p_object_path, left(trim(p_file_name), 120), p_mime, p_size)
  returning id into v_id;
  update public.support_tickets set last_message_at = now(), status = case when v_operator then 'answered' else 'open' end where id = p_ticket_id;
  return v_id;
end$$;

create or replace function public.manage_support_case(p_id uuid, p_operation text, p_rating integer, p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  if p_operation = 'avaliar' then
    if p_rating is null or p_rating not between 1 and 5 or length(coalesce(p_comment, '')) > 500 then
      raise exception 'invalid rating' using errcode = '22023';
    end if;
    update public.support_tickets set rating = p_rating, rating_comment = nullif(trim(p_comment), '')
    where id = p_id and store_id = (select private.current_store_id()) and status = 'closed' and rating is null;
  else
    if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
    if p_operation = 'escalonar' then
      update public.support_tickets set priority = 'alta', paused_until = null
      where id = p_id and status <> 'closed';
    elsif p_operation in ('pausar_1h', 'pausar_24h', 'retomar') then
      update public.support_tickets set paused_until = case p_operation when 'pausar_1h' then now() + interval '1 hour'
        when 'pausar_24h' then now() + interval '24 hours' else null end
      where id = p_id and status <> 'closed';
    else
      raise exception 'unknown support operation' using errcode = '22023';
    end if;
  end if;
  if not found then raise exception 'ticket or operation unavailable' using errcode = '42501'; end if;
end$$;

create or replace function public.open_support_case(
  p_subject text, p_body text, p_category text, p_application_id uuid,
  p_store_id uuid, p_payout_id uuid, p_fee_id uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_operator boolean := (select private.is_operator());
  v_store uuid;
  v_id uuid;
begin
  if num_nonnulls(p_application_id, p_payout_id, p_fee_id) > 1 then
    raise exception 'choose one reference' using errcode = '22023';
  end if;
  v_store := case when v_operator then coalesce(p_store_id, (select store_id from public.applications where id = p_application_id))
    else (select private.current_store_id()) end;
  if v_store is not null then
    perform pg_advisory_xact_lock(hashtextextended('support-open:' || v_store::text, 0));
  end if;
  if p_payout_id is not null or p_fee_id is not null then
    if v_store is null or not (v_operator or ((p_payout_id is not null and (select private.store_can('repasses_ler'))) or (p_fee_id is not null and (select private.store_can('mensalidade_ler'))))) then
      raise exception 'finance scope required' using errcode = '42501';
    end if;
    if (p_payout_id is not null and not exists (select 1 from public.store_payouts where id = p_payout_id and store_id = v_store))
      or (p_fee_id is not null and not exists (select 1 from public.store_fees where id = p_fee_id and store_id = v_store)) then
      raise exception 'reference not found' using errcode = '42501';
    end if;
  end if;
  v_id := public.open_support_ticket(p_subject, p_body, p_application_id, p_store_id);
  update public.support_tickets
  set category = coalesce(p_category, 'outro'), payout_id = p_payout_id, fee_id = p_fee_id
  where id = v_id;
  return v_id;
end$$;

create or replace function public.reserve_support_assistant()
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_day date := (now() at time zone 'UTC')::date;
  v_user_key text := 'user:' || v_user::text;
begin
  if not (select private.is_operator()) and not (select private.store_can('suporte_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_user is null or (select private.current_store_id()) is null then return false; end if;
  insert into private.support_assistant_usage (bucket, usage_day, calls)
  values (v_user_key, v_day, 1)
  on conflict (bucket, usage_day) do update set calls = support_assistant_usage.calls + 1
    where support_assistant_usage.calls < 25;
  if not found then return false; end if;
  insert into private.support_assistant_usage (bucket, usage_day, calls)
  values ('daily', v_day, 1)
  on conflict (bucket, usage_day) do update set calls = support_assistant_usage.calls + 1
    where support_assistant_usage.calls < 600;
  return found;
end$$;

create or replace function public.payout_summary(p_store_id uuid default null::uuid)
returns table(status text, payout_count bigint, amount_cents bigint)
language plpgsql
stable security definer
set search_path to ''
as $function$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
begin
  if not (select private.is_operator()) and not (select private.store_can('repasses_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query
  select labels.s, count(p.id), coalesce(sum(p.amount_cents), 0)::bigint
  from (values ('awaiting_approval'), ('pending'), ('processing'), ('completed'), ('failed')) as labels(s)
  left join public.store_payouts p on p.status = labels.s
    and ((v_scope is null and (select private.is_operator())) or p.store_id = v_scope)
  group by labels.s;
end;
$function$;

create or replace function public.store_money_summary(p_store_id uuid)
returns table (sale_count bigint, sold_cents bigint, open_count bigint, open_cents bigint, overdue_cents bigint, paid_out_cents bigint, to_pay_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_read_payouts boolean := (select private.is_operator()) or (select private.store_can('repasses_ler'));
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_scope is null then raise exception 'store required' using errcode = '22023'; end if;
  return query select
    s.sale_count, s.sold_cents, i.open_count, i.open_cents, i.overdue_cents,
    case when v_read_payouts then p.paid_out_cents end, case when v_read_payouts then p.to_pay_cents end
  from (select count(*)::bigint as sale_count, coalesce(sum(x.sale_amount_cents), 0)::bigint as sold_cents
          from public.sales x where x.store_id = v_scope and x.status <> 'cancelled') s,
       (select count(*)::bigint as open_count, coalesce(sum(x.amount_cents), 0)::bigint as open_cents,
               coalesce(sum(x.amount_cents) filter (where x.due_on < v_today), 0)::bigint as overdue_cents
          from public.installments x where x.store_id = v_scope and x.status not in ('paid', 'cancelled')) i,
       (select coalesce(sum(x.amount_cents) filter (where x.status = 'completed'), 0)::bigint as paid_out_cents,
               coalesce(sum(x.amount_cents) filter (where x.status not in ('completed', 'cancelled')), 0)::bigint as to_pay_cents
          from public.store_payouts x where v_read_payouts and x.store_id = v_scope) p;
end;
$$;

create or replace function public.sales_since_summary(p_since timestamptz, p_store_id uuid default null)
returns table (sale_count bigint, amount_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_all boolean := (select private.is_operator()) or (select private.store_sees_all());
begin
  if not (select private.is_operator()) and not (select private.store_can('propostas_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query select count(*)::bigint, coalesce(sum(s.sale_amount_cents), 0)::bigint
    from public.sales s
    where s.created_at >= p_since and s.status <> 'cancelled' and (v_scope is null or s.store_id = v_scope)
      and (case when v_all then true else private.can_see_application(s.application_id) end);
end;
$$;

create or replace function public.store_daily_cash(p_store_id uuid,p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_scope uuid:=private.summary_store_scope(p_store_id);
  v_from timestamptz:=p_day::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(p_day+1)::timestamp at time zone 'America/Sao_Paulo';
  v_result jsonb;
begin
  if v_scope is null or p_day is null then raise exception 'store and day required' using errcode='22023'; end if;
  if not (select private.is_operator()) and not (select private.store_can('caixa_ler')) then raise exception 'access denied' using errcode='42501'; end if;
  select jsonb_build_object(
    'day',p_day,
    'sales',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(s.sale_amount_cents),0),'entry_cents',coalesce(sum(s.entry_cents),0))
      from public.sales s where s.store_id=v_scope and s.status<>'cancelled' and s.created_at>=v_from and s.created_at<v_to),
    'entries',(select coalesce(jsonb_agg(jsonb_build_object('method',x.method,'count',x.n,'amount_cents',x.cents)),'[]'::jsonb)
      from (select coalesce(s.entry_paid_method,'other') method,count(*) n,sum(s.entry_cents) cents from public.sales s
        where s.store_id=v_scope and s.entry_status='paid' and s.entry_paid_at>=v_from and s.entry_paid_at<v_to group by 1) x),
    'installments',(select coalesce(jsonb_agg(jsonb_build_object('method',x.method,'count',x.n,'amount_cents',x.cents)),'[]'::jsonb)
      from (select coalesce(i.paid_method,'other') method,count(*) n,sum(coalesce(i.paid_amount_cents,i.amount_cents)) cents from public.installments i
        where i.store_id=v_scope and i.status='paid' and i.paid_at>=v_from and i.paid_at<v_to group by 1) x),
    'agreement_installments',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(coalesce(a.paid_amount_cents,a.amount_cents)),0))
      from public.agreement_installments a where a.store_id=v_scope and a.status='paid' and a.paid_at>=v_from and a.paid_at<v_to),
    'retail_sales',(select jsonb_build_object(
      'count',count(*),'amount_cents',coalesce(sum(r.total_cents),0),
      'methods',(select coalesce(jsonb_agg(jsonb_build_object('method',m.payment_method,'count',m.n,'amount_cents',m.cents) order by m.payment_method),'[]'::jsonb)
        from (select payment_method,count(*) n,sum(total_cents) cents from public.store_retail_sales
          where store_id=v_scope and paid_at>=v_from and paid_at<v_to group by payment_method) m)
      ) from public.store_retail_sales r where r.store_id=v_scope and r.paid_at>=v_from and r.paid_at<v_to),
    'cancellations',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(s.sale_amount_cents),0)) from public.sales s
      where s.store_id=v_scope and s.status='cancelled' and exists(select 1 from public.audit_events e where e.store_id=v_scope
        and e.event_type='sale.cancelled' and e.created_at>=v_from and e.created_at<v_to and e.details->>'sale_id'=s.id::text)),
    'payouts_created',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(p.amount_cents),0)) from public.store_payouts p
      where p.store_id=v_scope and p.status<>'cancelled' and p.created_at>=v_from and p.created_at<v_to),
    'payouts_completed',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(p.amount_cents),0)) from public.store_payouts p
      where p.store_id=v_scope and p.status='completed' and p.completed_at>=v_from and p.completed_at<v_to),
    'sellers',(select coalesce(jsonb_agg(jsonb_build_object('name',x.name,'count',x.n,'amount_cents',x.cents) order by x.cents desc),'[]'::jsonb)
      from (select coalesce(m.display_name,u.email::text,'Sem vendedor') name,count(*) n,sum(s.sale_amount_cents) cents
        from public.sales s join public.applications ap on ap.id=s.application_id
        left join public.user_memberships m on m.user_id=ap.created_by and m.store_id=v_scope left join auth.users u on u.id=ap.created_by
        where s.store_id=v_scope and s.status<>'cancelled' and s.created_at>=v_from and s.created_at<v_to group by ap.created_by,1) x)
  ) into v_result;
  if not ((select private.is_operator()) or (select private.store_can('repasses_ler'))) then
    v_result := v_result - 'payouts_created' - 'payouts_completed';
  end if;
  return v_result;
end; $$;

create or replace function public.store_save_quotation(p_id uuid,p_request_key uuid,p_customer_id uuid,p_description text,p_amount_cents bigint,p_entry_cents bigint,p_installment_count integer,p_payment_frequency text,p_valid_until date,p_next_contact_on date,p_stage text,p_interest_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('agenda_editar'); v_id uuid; v_quote public.store_quotations; v_cpf text; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_stage is null or p_stage not in ('open','sent','closed') or p_request_key is null then raise exception 'invalid quotation' using errcode='22023'; end if;
  if p_stage <> 'closed' and (p_valid_until is null or p_valid_until<v_today or not isfinite(p_valid_until) or (p_next_contact_on is not null and (p_next_contact_on<v_today or not isfinite(p_next_contact_on)))) then raise exception 'invalid quotation date' using errcode='22023'; end if;
  if p_installment_count is null or p_installment_count>private.store_max_installments(v_store) then raise exception 'installment limit exceeded' using errcode='22023'; end if;
  select cpf into v_cpf from public.customers where id=p_customer_id and store_id=v_store and archived_at is null and private.crm_can_customer(id);
  if not found then raise exception 'customer access denied' using errcode='42501'; end if;
  if p_id is not null then
    select * into v_quote from public.store_quotations where id=p_id and store_id=v_store and (private.store_sees_all() or created_by=(select auth.uid())) for update;
    if not found then raise exception 'quotation access denied' using errcode='42501'; end if;
  end if;
  if p_interest_id is not null then
    perform 1 from public.customer_purchase_interests where id=p_interest_id and store_id=v_store and cpf=v_cpf and stage in ('saved','contacted','quoted') for update;
    if not found then raise exception 'interest access denied' using errcode='42501'; end if;
  end if;
  if p_id is not null then
    if v_quote.interest_id is distinct from p_interest_id then raise exception 'quotation interest is immutable' using errcode='22023'; end if;
    if v_quote.stage='converted' then raise exception 'quotation already converted' using errcode='55000'; end if;
    update public.store_quotations set customer_id=p_customer_id,description=trim(p_description),amount_cents=p_amount_cents,entry_cents=p_entry_cents,
      installment_count=p_installment_count,payment_frequency=p_payment_frequency,valid_until=p_valid_until,next_contact_on=p_next_contact_on,stage=p_stage,updated_at=now() where id=p_id;
    v_id:=p_id;
  else
    insert into public.store_quotations(store_id,customer_id,interest_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,next_contact_on,stage,created_by)
    values(v_store,p_customer_id,p_interest_id,p_request_key,trim(p_description),p_amount_cents,p_entry_cents,p_installment_count,p_payment_frequency,p_valid_until,p_next_contact_on,p_stage,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_id;
    if v_id is null then select id into v_id from public.store_quotations where store_id=v_store and request_key=p_request_key and (private.store_sees_all() or created_by=(select auth.uid())); end if;
    if v_id is null then raise exception 'request key unavailable' using errcode='42501'; end if;
  end if;
  if p_interest_id is not null then update public.customer_purchase_interests set stage='quoted',updated_at=now() where id=p_interest_id; end if;
  return v_id;
end; $$;

create or replace function public.store_convert_quotation(p_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('agenda_editar'); q public.store_quotations; v_id uuid; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.store_can('propostas_criar')) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into q from public.store_quotations where id=p_id and store_id=v_store and (private.store_sees_all() or created_by=(select auth.uid())) for update;
  if not found then raise exception 'quotation access denied' using errcode='42501'; end if;
  if q.application_id is not null then return q.application_id; end if;
  if q.interest_id is not null then
    perform 1 from public.customer_purchase_interests where id=q.interest_id for update;
    if exists(select 1 from public.customer_purchase_interests where id=q.interest_id and stage='cancelled') then raise exception 'customer cancelled interest; reconfirm first' using errcode='55000'; end if;
  end if;
  if q.stage not in ('open','sent') or q.valid_until<v_today then raise exception 'quotation closed or expired' using errcode='55000'; end if;
  perform 1 from public.customers where id=q.customer_id and store_id=v_store and archived_at is null and private.crm_can_customer(id) for key share;
  if not found then raise exception 'restore customer first' using errcode='55000'; end if;
  -- Principal only: the native form recomputes the current rate before any submission.
  insert into public.applications(store_id,customer_id,request_key,status,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_payment_frequency,proposed_first_due_on,sale_description,store_notes,created_by,consent_at,customer_waiting)
  values(v_store,q.customer_id,gen_random_uuid(),'draft',q.amount_cents,q.entry_cents,q.installment_count,
    (q.amount_cents-q.entry_cents+q.installment_count-1)/q.installment_count,q.payment_frequency,
    v_today+case q.payment_frequency when 'weekly' then 7 when 'fortnightly' then 15 else 30 end,q.description,
    'Origem: orçamento. Rever cadastro, taxas atuais e condições antes de enviar.',(select auth.uid()),null,false) returning id into v_id;
  update public.store_quotations set application_id=v_id,stage='converted',updated_at=now() where id=q.id;
  insert into public.audit_events(store_id,actor_id,application_id,event_type,details) values(v_store,(select auth.uid()),v_id,'quotation.converted',jsonb_build_object('quotation_id',q.id));
  return v_id;
end; $$;

create or replace function public.store_close_quotation(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('agenda_editar');
begin
  update public.store_quotations set stage='closed',updated_at=now() where id=p_id and store_id=v_store and stage in ('open','sent','closed') and (private.store_sees_all() or created_by=(select auth.uid()));
  if not found then raise exception 'quotation access denied' using errcode='42501'; end if;
end; $$;

create or replace function public.store_add_aftersale_event(p_sale_id uuid,p_request_key uuid,p_kind text,p_scheduled_on date,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=private.store_module_access('pos_venda_editar');
  v_id uuid;
  v_latest text;
begin
  select id into v_id from public.store_aftersale_events
    where store_id=v_store and sale_id=p_sale_id and request_key=p_request_key;
  if v_id is not null then return v_id; end if;

  perform 1 from public.sales where id=p_sale_id and store_id=v_store and private.crm_can_application(application_id) for update;
  if not found then raise exception 'sale access denied' using errcode='42501'; end if;
  if p_scheduled_on is not null and (not isfinite(p_scheduled_on) or p_scheduled_on<(now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'invalid scheduled date' using errcode='22023';
  end if;
  if p_kind in ('sent_to_lab','ready_for_pickup','picked_up') then
    select kind into v_latest from public.store_aftersale_events where store_id=v_store and sale_id=p_sale_id order by created_at desc,id desc limit 1;
    if (p_kind='ready_for_pickup' and v_latest is distinct from 'sent_to_lab')
      or (p_kind='picked_up' and v_latest is distinct from 'ready_for_pickup')
      or (p_kind='sent_to_lab' and v_latest in ('ready_for_pickup','picked_up')) then
      raise exception 'invalid optical order transition' using errcode='22023';
    end if;
  end if;
  insert into public.store_aftersale_events(store_id,sale_id,request_key,kind,scheduled_on,notes,created_by)
    values(v_store,p_sale_id,p_request_key,p_kind,p_scheduled_on,trim(p_notes),(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.store_aftersale_events where store_id=v_store and request_key=p_request_key and sale_id=p_sale_id;
  end if;
  if v_id is null then raise exception 'request key already used' using errcode='22023'; end if;
  return v_id;
end; $$;

create or replace function public.store_interests_list()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('agenda_ler');
begin
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select i.id,i.store_id,i.contact_name,i.contact_phone,i.contact_shared_at,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at,
      c.id as customer_id,coalesce(c.full_name,'Cliente ainda sem cadastro nesta loja') as customer_name
    from public.customer_purchase_interests i left join public.customers c on c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null where i.store_id=v_store and (private.store_sees_all() or (c.id is not null and private.crm_can_customer(c.id))) order by i.created_at desc limit 200
  ) x),'[]'::jsonb);
end; $$;

create or replace function public.store_update_interest(p_id uuid,p_stage text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('agenda_editar');
begin
  if p_stage is null or p_stage not in ('contacted','closed') then raise exception 'invalid interest stage' using errcode='22023'; end if;
  update public.customer_purchase_interests set stage=p_stage,updated_at=now() where id=p_id and store_id=v_store and stage in ('saved','contacted','quoted') and (private.store_sees_all() or exists(select 1 from public.customers c where c.store_id=v_store and c.cpf=customer_purchase_interests.cpf and private.crm_can_customer(c.id)));
  return found;
end; $$;

create or replace function public.store_commercial_alerts() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('agenda_ler'); v_today date:=(now() at time zone 'America/Sao_Paulo')::date; v_result jsonb;
begin
 with quotes as materialized (
  select q.* from public.store_quotations q where q.store_id=v_store and q.stage in('open','sent') and (private.store_sees_all() or q.created_by=(select auth.uid())) and private.crm_can_customer(q.customer_id)
 ), leads as materialized (
  select i.* from public.customer_purchase_interests i where i.store_id=v_store and i.stage='saved' and (private.store_sees_all() or exists(select 1 from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null and private.crm_can_customer(c.id)))
 ), items as (
  select 'quotation' kind,q.id,q.description label,'/loja/orcamentos?editar='||q.id href,least(q.valid_until,q.next_contact_on) due_date from quotes q where q.valid_until<=v_today+3 or q.next_contact_on<=v_today
  union all select 'interest',i.id,i.description,'/loja/orcamentos?interesse='||i.id,i.created_at::date from leads i
 ) select jsonb_build_object('expired_quotes',(select count(*) from quotes where valid_until<v_today),'expiring_quotes',(select count(*) from quotes where valid_until between v_today and v_today+3),
 'overdue_contacts',(select count(*) from quotes where next_contact_on<v_today),'today_contacts',(select count(*) from quotes where next_contact_on=v_today),'new_leads',(select count(*) from leads),'total',(select count(*) from items),
 'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.due_date,i.kind,i.id) from(select * from items order by due_date,kind,id limit 8)i),'[]'::jsonb)) into v_result;
 return v_result;
end $$;

create or replace function public.store_agenda_contact(p_kind text,p_id uuid,p_version text,p_request_key uuid,p_result text,p_next_on date)
returns uuid language plpgsql security definer set search_path='' as $$
declare v jsonb;v_store uuid:=private.store_module_access('agenda_editar');v_saved public.store_agenda_contacts;v_id uuid;v_event public.store_aftersale_events;
begin
 if p_request_key is null or p_result is null or length(trim(p_result)) not between 3 and 500
 or (p_next_on is not null and (not isfinite(p_next_on) or p_next_on<(now() at time zone 'America/Sao_Paulo')::date or p_next_on>'2099-12-31'))
 then raise exception 'invalid contact' using errcode='22023';end if;
 -- Serialize native source changes before comparing the rendered version.
 if p_kind in('quotation_contact','quotation_expiry') then perform 1 from public.store_quotations where id=p_id and store_id=v_store for update;
 elsif p_kind='interest' then perform 1 from public.customer_purchase_interests where id=p_id and store_id=v_store for update;
 elsif p_kind='aftersale' then
  perform 1 from public.sales s join public.store_aftersale_events e on e.sale_id=s.id where e.id=p_id and s.store_id=v_store for update of s;
  -- The operator's follow-up RPC locks this event; serialize its resolution too.
  perform 1 from public.store_aftersale_events where id=p_id and store_id=v_store for update;
 end if;
 v:=private.store_agenda_context(p_kind,p_id);
 select * into v_saved from public.store_agenda_contacts where store_id=v_store and request_key=p_request_key;
 if found then
  if v_saved.source_kind<>p_kind or v_saved.source_id<>p_id or v_saved.actor_id<>(select auth.uid()) or v_saved.result<>trim(p_result) or v_saved.next_on is distinct from p_next_on then raise exception 'request reused' using errcode='22023';end if;
  return v_saved.id;
 end if;
 if not (v->>'open')::boolean then raise exception 'source closed' using errcode='55000';end if;
 if p_version is null or p_version is distinct from v->>'version' then raise exception 'source changed' using errcode='40001';end if;
 if p_kind='quotation_expiry' and p_next_on is null then raise exception 'validity required' using errcode='22023';end if;
 if p_kind='quotation_contact' then update public.store_quotations set next_contact_on=p_next_on,updated_at=clock_timestamp() where id=p_id;
 elsif p_kind='quotation_expiry' then update public.store_quotations set valid_until=p_next_on,updated_at=clock_timestamp() where id=p_id;
 elsif p_kind='interest' then update public.customer_purchase_interests set next_contact_on=p_next_on,stage='contacted',updated_at=clock_timestamp() where id=p_id;
 else
  select * into v_event from public.store_aftersale_events where id=p_id;
  perform public.store_add_aftersale_event(v_event.sale_id,p_request_key,
   case when v_event.kind='delivery_scheduled' and p_next_on is not null then 'delivery_scheduled' else 'in_review' end,p_next_on,trim(p_result));
 end if;
 insert into public.store_agenda_contacts(store_id,source_kind,source_id,sale_id,actor_id,request_key,result,previous_on,next_on)
 values(v_store,p_kind,p_id,(v->>'sale_id')::uuid,(select auth.uid()),p_request_key,trim(p_result),(v->>'due_on')::date,p_next_on) returning id into v_id;
 return v_id;
end$$;

create or replace function private.store_agenda_context(p_kind text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('agenda_ler');v jsonb;
begin
 if p_kind in('quotation_contact','quotation_expiry') then
  select jsonb_build_object('store_id',q.store_id,'due_on',case when p_kind='quotation_expiry' then q.valid_until else q.next_contact_on end,
   'version',md5(to_jsonb(q)::text),'open',q.stage in('open','sent')) into v
  from public.store_quotations q where q.id=p_id and q.store_id=v_store
   and (private.store_sees_all() or q.created_by=(select auth.uid())) and private.crm_can_customer(q.customer_id);
 elsif p_kind='interest' then
  select jsonb_build_object('store_id',i.store_id,'due_on',i.next_contact_on,'version',md5(to_jsonb(i)::text),'open',i.stage in('saved','contacted')) into v
  from public.customer_purchase_interests i where i.id=p_id and i.store_id=v_store
   and (private.store_sees_all() or exists(select 1 from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null and private.crm_can_customer(c.id)));
 elsif p_kind='aftersale' then
  select jsonb_build_object('store_id',e.store_id,'due_on',e.scheduled_on,'sale_id',e.sale_id,
   'version',md5(to_jsonb(e)::text||coalesce(u.id::text,'')),
   'open',coalesce(u.status,e.kind) in('delivery_scheduled','exchange_requested','return_requested','in_review')
     and not exists(select 1 from public.store_aftersale_events newer where newer.sale_id=e.sale_id and (newer.created_at,newer.id)>(e.created_at,e.id))) into v
  from public.store_aftersale_events e join public.sales s on s.id=e.sale_id and s.store_id=v_store
  left join lateral(select f.id,f.status from public.case_followup_updates f where f.event_id=e.id order by f.created_at desc,f.id desc limit 1)u on true
  where e.id=p_id and e.store_id=v_store and private.crm_can_application(s.application_id);
 end if;
 if v is null then raise exception 'agenda source unavailable' using errcode='42501';end if;
 return v;
end$$;

create or replace function private.store_agenda_data(p_page integer default 1,p_query text default '',p_kind text default '',p_period text default 'open',p_page_size integer default 25)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_store uuid:=private.store_module_access('agenda_ler');
 v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
 v_all boolean:=(select private.store_sees_all());
 v_actor uuid:=(select auth.uid());
 v_result jsonb;
begin
 if p_page is null or p_page not between 1 and 1000000 or p_query is null or length(p_query)>80
 or p_kind is null or p_kind not in('','quotation_contact','quotation_expiry','interest','aftersale')
 or p_period is null or p_period not in('open','overdue','today','upcoming','undated') then
  raise exception 'invalid agenda filters' using errcode='22023';
 end if;
 with quotes as materialized (
  select q.*,c.full_name customer_name,c.phone customer_phone from public.store_quotations q
  join public.customers c on c.id=q.customer_id and c.store_id=v_store
  where q.store_id=v_store and q.stage in('open','sent')
  and (v_all or q.created_by=v_actor) and private.crm_can_customer(q.customer_id)
 ), latest_aftersales as materialized (
  -- A sale has one operational timeline; later native events supersede earlier events.
  select distinct on(e.sale_id) e.*,c.full_name customer_name,a.sale_description,c.phone customer_phone
  from public.store_aftersale_events e
  join public.sales s on s.id=e.sale_id and s.store_id=v_store
  join public.applications a on a.id=s.application_id and a.store_id=v_store
  join public.customers c on c.id=a.customer_id and c.store_id=v_store
  where e.store_id=v_store and private.crm_can_application(a.id)
  order by e.sale_id,e.created_at desc,e.id desc
 ), items as (
  select 'quotation_contact:'||q.id id,'quotation_contact' kind,q.id source_id,q.customer_name,
   q.description title,q.next_contact_on due_on,q.stage status,null::uuid sale_id,q.customer_id,q.customer_phone phone
  from quotes q where q.next_contact_on is not null
  union all
  select 'quotation_expiry:'||q.id,'quotation_expiry',q.id,q.customer_name,q.description,q.valid_until,q.stage,null::uuid,q.customer_id,q.customer_phone from quotes q
  union all
  select 'interest:'||i.id,'interest',i.id,coalesce(c.full_name,i.contact_name),i.description,i.next_contact_on,i.stage,null::uuid,c.id,coalesce(nullif(c.phone,''),i.contact_phone)
  from public.customer_purchase_interests i
  left join lateral (
   select c.id,c.full_name,c.phone from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null
   and private.crm_can_customer(c.id) order by c.id limit 1
  )c on true
  where i.store_id=v_store and i.stage in('saved','contacted') and (v_all or c.full_name is not null)
  union all
  select 'aftersale:'||e.id,'aftersale',e.id,e.customer_name,coalesce(e.sale_description,'Pós-venda'),e.scheduled_on,coalesce(u.status,e.kind),e.sale_id,null::uuid,e.customer_phone
  from latest_aftersales e
  -- Follow-up completion is native too; expose only its current status, never operator notes.
  left join lateral (
   select f.status from public.case_followup_updates f where f.event_id=e.id
   order by f.created_at desc,f.id desc limit 1
  )u on true
  where coalesce(u.status,e.kind) in('delivery_scheduled','exchange_requested','return_requested','in_review')
 ), filtered as materialized (
  select * from items i where (p_kind='' or i.kind=p_kind)
  and (p_query='' or position(lower(p_query) in lower(i.customer_name||' '||i.title))>0)
  and case p_period when 'open' then true when 'overdue' then i.due_on<v_today
   when 'today' then i.due_on=v_today when 'upcoming' then i.due_on>v_today when 'undated' then i.due_on is null else false end
 ), page as (
  select * from filtered order by due_on nulls last,kind,id limit p_page_size offset (p_page-1)*p_page_size
 ) select jsonb_build_object('count',(select count(*) from filtered),'today',v_today,
  'items',coalesce((select jsonb_agg((to_jsonb(p)||case when p_page_size=25 then jsonb_build_object('version',private.store_agenda_context(p.kind,p.source_id)->>'version','last_contact',(select to_jsonb(c) from (select a.result,a.created_at,coalesce(m.display_name,'Usuário da loja') responsible_name from public.store_agenda_contacts a left join public.user_memberships m on m.user_id=a.actor_id where a.store_id=v_store and ((p.kind='aftersale' and a.sale_id=p.sale_id) or (p.kind<>'aftersale' and a.source_kind=p.kind and a.source_id=p.source_id)) order by a.created_at desc,a.id desc limit 1)c)) else '{}'::jsonb end) order by p.due_on nulls last,p.kind,p.id) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end $$;

create or replace function public.store_create_retail_aftersale_case(p_sale_id uuid,p_sale_item_id uuid,p_request_key uuid,p_kind text,p_summary text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('pos_venda_editar'); v_case_id uuid; v_summary text:=trim(coalesce(p_summary,''));
  v_fingerprint text; v_existing_fingerprint text;
begin
  if p_request_key is null or p_kind is null or p_kind not in ('warranty','exchange','return','repair') or length(v_summary) not between 3 and 1000 then
    raise exception 'invalid aftersale case' using errcode='22023';
  end if;
  v_fingerprint:=encode(extensions.digest(convert_to(jsonb_build_object('sale_id',p_sale_id,'sale_item_id',p_sale_item_id,
    'kind',p_kind,'summary',v_summary)::text,'UTF8'),'sha256'),'hex');
  select id,request_fingerprint into v_case_id,v_existing_fingerprint from public.store_retail_aftersale_cases where store_id=v_store and request_key=p_request_key;
  if v_case_id is not null then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale request payload changed' using errcode='P2001'; end if;
    return v_case_id;
  end if;
  if not exists(select 1 from public.store_retail_sales where id=p_sale_id and store_id=v_store)
    or not exists(select 1 from public.store_retail_sale_items where id=p_sale_item_id and sale_id=p_sale_id and store_id=v_store) then
    raise exception 'sale item unavailable' using errcode='42501';
  end if;
  insert into public.store_retail_aftersale_cases(store_id,sale_id,sale_item_id,request_key,request_fingerprint,kind,summary,created_by)
    values(v_store,p_sale_id,p_sale_item_id,p_request_key,v_fingerprint,p_kind,v_summary,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_case_id;
  if v_case_id is null then
    select id,request_fingerprint into v_case_id,v_existing_fingerprint from public.store_retail_aftersale_cases where store_id=v_store and request_key=p_request_key;
    if not found then raise exception 'aftersale retry could not be reconciled' using errcode='40001'; end if;
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale request payload changed' using errcode='P2001'; end if;
    return v_case_id;
  end if;
  insert into public.store_retail_aftersale_events(store_id,case_id,request_key,request_fingerprint,event_type,status,notes,created_by)
    values(v_store,v_case_id,p_request_key,v_fingerprint,'opened','open',v_summary,(select auth.uid()));
  return v_case_id;
end; $$;

create or replace function public.store_update_retail_aftersale_case(p_case_id uuid,p_request_key uuid,p_status text,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('pos_venda_editar'); v_event_id uuid; v_current text; v_notes text:=trim(coalesce(p_notes,''));
  v_fingerprint text; v_existing_fingerprint text;
begin
  if p_request_key is null or p_status is null or p_status not in ('open','reviewing','awaiting_customer','in_progress','resolved','rejected','cancelled')
    or length(v_notes) not between 3 and 1000 then raise exception 'invalid aftersale update' using errcode='22023'; end if;
  v_fingerprint:=encode(extensions.digest(convert_to(jsonb_build_object('case_id',p_case_id,'status',p_status,'notes',v_notes)::text,'UTF8'),'sha256'),'hex');
  select id,request_fingerprint into v_event_id,v_existing_fingerprint from public.store_retail_aftersale_events where store_id=v_store and request_key=p_request_key;
  if v_event_id is not null then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale update payload changed' using errcode='P2001'; end if;
    return v_event_id;
  end if;
  select status into v_current from public.store_retail_aftersale_cases where id=p_case_id and store_id=v_store for update;
  if not found then raise exception 'aftersale case unavailable' using errcode='42501'; end if;
  select id,request_fingerprint into v_event_id,v_existing_fingerprint from public.store_retail_aftersale_events where store_id=v_store and request_key=p_request_key;
  if v_event_id is not null then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale update payload changed' using errcode='P2001'; end if;
    return v_event_id;
  end if;
  if not (
    (v_current='open' and p_status in ('reviewing','in_progress','cancelled'))
    or (v_current='reviewing' and p_status in ('awaiting_customer','in_progress','resolved','rejected','cancelled'))
    or (v_current='awaiting_customer' and p_status in ('reviewing','in_progress','cancelled'))
    or (v_current='in_progress' and p_status in ('awaiting_customer','resolved','rejected'))
  ) then raise exception 'invalid aftersale transition' using errcode='22023'; end if;
  update public.store_retail_aftersale_cases set status=p_status,updated_at=now() where id=p_case_id and store_id=v_store;
  insert into public.store_retail_aftersale_events(store_id,case_id,request_key,request_fingerprint,event_type,status,notes,created_by)
    values(v_store,p_case_id,p_request_key,v_fingerprint,'status_changed',p_status,v_notes,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_event_id;
  if v_event_id is null then
    select id,request_fingerprint into v_event_id,v_existing_fingerprint from public.store_retail_aftersale_events where store_id=v_store and request_key=p_request_key;
    if not found then raise exception 'aftersale update retry could not be reconciled' using errcode='40001'; end if;
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale update payload changed' using errcode='P2001'; end if;
  end if;
  return v_event_id;
end; $$;

create or replace function public.store_create_retail_sale(p_request_key uuid,p_payment_method text,p_customer_name text,p_customer_phone text,p_items jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_sale_id uuid;
  v_item jsonb;
  v_product public.store_products%rowtype;
  v_variant public.product_variants%rowtype;
  v_product_id uuid;
  v_variant_id uuid;
  v_quantity integer;
  v_price bigint;
  v_total bigint:=0;
  v_name text:=nullif(trim(coalesce(p_customer_name,'')),'');
  v_phone text:=nullif(regexp_replace(coalesce(p_customer_phone,''),'[^0-9]','','g'),'');
  v_fingerprint text;
  v_existing_fingerprint text;
  v_stock integer;
begin
  if v_store is null or not ((select private.store_can('vendas_concluir')) or (select private.store_can('caixa_lancar'))) then raise exception 'access denied' using errcode = '42501'; end if;
  if coalesce(public.store_billing_block(v_store),true) then
    raise exception 'store selling access required' using errcode='42501';
  end if;
  if p_request_key is null or p_payment_method is null or p_payment_method not in ('cash','pix','debit_card','credit_card') then
    raise exception 'invalid retail sale' using errcode='22023';
  end if;
  if v_name is not null and length(v_name) not between 2 and 120 then raise exception 'invalid customer name' using errcode='22023'; end if;
  if v_phone is not null and v_phone !~ '^[0-9]{8,20}$' then raise exception 'invalid customer phone' using errcode='22023'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' then
    raise exception 'invalid retail sale items' using errcode='22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'invalid retail sale items' using errcode='22023';
  end if;
  if exists(
    select 1 from jsonb_array_elements(p_items) as item(value)
    where jsonb_typeof(item.value)<>'object'
      or coalesce(item.value->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or (item.value->>'variant_id' is not null and item.value->>'variant_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      or coalesce(item.value->>'quantity','') !~ '^[1-9][0-9]{0,5}$'
      or case when coalesce(item.value->>'quantity','') ~ '^[1-9][0-9]{0,5}$' then (item.value->>'quantity')::integer>100000 else false end
  ) then raise exception 'invalid retail sale items' using errcode='22023'; end if;
  if exists(
    select 1 from (
      select (item.value->>'product_id')::uuid product_id,nullif(item.value->>'variant_id','')::uuid variant_id
      from jsonb_array_elements(p_items) as item(value) group by 1,2 having count(*)>1
    ) duplicate_items
  ) then raise exception 'duplicate retail sale item' using errcode='22023'; end if;

  select encode(extensions.digest(convert_to(jsonb_build_object(
    'payment_method',p_payment_method,'customer_name',v_name,'customer_phone',v_phone,
    'items',(select jsonb_agg(jsonb_build_object('product_id',(item.value->>'product_id')::uuid,
      'variant_id',nullif(item.value->>'variant_id','')::uuid,'quantity',(item.value->>'quantity')::integer)
      order by (item.value->>'product_id')::uuid,nullif(item.value->>'variant_id','')::uuid nulls first)
      from jsonb_array_elements(p_items) as item(value))
  )::text,'UTF8'),'sha256'),'hex') into v_fingerprint;

  -- The unique request key is claimed before touching inventory; retries return without a second decrement.
  insert into public.store_retail_sales(store_id,request_key,request_fingerprint,payment_method,customer_name,customer_phone,total_cents,sold_by)
    values(v_store,p_request_key,v_fingerprint,p_payment_method,v_name,v_phone,0,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_sale_id;
  if v_sale_id is null then
    select id,request_fingerprint into v_sale_id,v_existing_fingerprint from public.store_retail_sales where store_id=v_store and request_key=p_request_key;
    if not found then raise exception 'retail sale retry could not be reconciled' using errcode='40001'; end if;
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'retail sale request payload changed' using errcode='P2001'; end if;
    return v_sale_id;
  end if;

  for v_item in select item.value from jsonb_array_elements(p_items) as item(value)
    order by (item.value->>'product_id')::uuid,(item.value->>'variant_id')::uuid nulls first loop
    v_variant:=null;
    v_product_id:=(v_item->>'product_id')::uuid;
    v_variant_id:=nullif(v_item->>'variant_id','')::uuid;
    v_quantity:=(v_item->>'quantity')::integer;
    select * into v_product from public.store_products p
      where p.id=v_product_id and p.store_id=v_store and p.active for update;
    if not found then raise exception 'product unavailable' using errcode='P0002'; end if;
    if v_variant_id is null then
      if exists(select 1 from public.product_variants pv where pv.product_id=v_product_id and pv.store_id=v_store and pv.active) then
        raise exception 'select an active product variant' using errcode='22023';
      end if;
      v_price:=v_product.price_cents;
    else
      select * into v_variant from public.product_variants pv
        where pv.id=v_variant_id and pv.product_id=v_product_id and pv.store_id=v_store and pv.active for update;
      if not found then raise exception 'variant unavailable' using errcode='P0002'; end if;
      v_price:=coalesce(v_variant.price_cents,v_product.price_cents);
    end if;
    if v_product.track_stock then
      if v_variant_id is null then
        update public.store_products set stock_qty=stock_qty-v_quantity,updated_at=now()
          where id=v_product_id and store_id=v_store and stock_qty>=v_quantity returning stock_qty into v_stock;
      else
        update public.product_variants set stock_qty=stock_qty-v_quantity
          where id=v_variant_id and product_id=v_product_id and store_id=v_store and active and stock_qty>=v_quantity returning stock_qty into v_stock;
      end if;
      if not found then raise exception 'insufficient stock' using errcode='23514'; end if;
      insert into public.stock_movements(store_id,product_id,variant_id,delta,reason,note,retail_sale_id,created_by)
        values(v_store,v_product_id,v_variant_id,-v_quantity,'venda_direta','Venda paga pela loja',v_sale_id,(select auth.uid()));
    end if;
    insert into public.store_retail_sale_items(store_id,sale_id,product_id,variant_id,product_name,variant_attributes,quantity,unit_price_cents,total_cents)
      values(v_store,v_sale_id,v_product_id,v_variant_id,v_product.name,coalesce(v_variant.attributes,'{}'::jsonb),v_quantity,v_price,v_price*v_quantity);
    v_total:=v_total+v_price*v_quantity;
  end loop;
  update public.store_retail_sales set total_cents=v_total where id=v_sale_id and store_id=v_store;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,(select auth.uid()),'retail_sale.created',jsonb_build_object('sale_id',v_sale_id,'total_cents',v_total,'payment_method',p_payment_method));
  return v_sale_id;
end; $$;

create or replace function public.store_aftersales_page(
 p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,
 p_until date default null,p_id uuid default null,p_page_size integer default 20
)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_store uuid:=private.current_store_id();v_result jsonb;
begin
 if auth.uid() is null or v_store is null or not coalesce(private.store_can('pos_venda_ler'),false)
 or not exists(select 1 from public.stores where id=v_store and active) or public.store_billing_block(v_store) then
  raise exception 'store selling access required' using errcode='42501';
 end if;
 if p_page is null or p_page not between 1 and 1000000 or p_page_size is null or p_page_size not between 1 and 5001
 or p_query is null or length(p_query)>80 or p_stage is null or p_stage not in('','active','paid','cancelled')
 or (p_from is not null and not isfinite(p_from)) or (p_until is not null and not isfinite(p_until))
 or (p_from is not null and p_until is not null and p_until<p_from) then
  raise exception 'invalid aftersales filters' using errcode='22023';
 end if;
 with visible as not materialized (
  select s.id,s.application_id,s.sale_amount_cents::text sale_amount_cents,s.status,s.created_at,
   a.protocol,a.sale_description description,a.customer_id,c.full_name customer_name,e.kind aftersale_kind,e.scheduled_on
  from public.sales s join public.applications a on a.id=s.application_id and a.store_id=v_store
  join public.customers c on c.id=a.customer_id and c.store_id=v_store
  left join lateral(select kind,scheduled_on from public.store_aftersale_events where store_id=v_store and sale_id=s.id order by created_at desc,id desc limit 1)e on true
  where s.store_id=v_store
 ), filtered as materialized (
  select * from visible v where (p_query='' or v.description ilike '%'||p_query||'%' or v.protocol ilike '%'||p_query||'%' or v.customer_name ilike '%'||p_query||'%')
  and (p_stage='' or v.status=p_stage)
  and (p_from is null or v.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
  and (p_until is null or v.created_at<(p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 ), page as (
  select * from filtered order by created_at desc,id desc limit p_page_size offset (p_page::bigint-1)*p_page_size
 ) select jsonb_build_object('total',(select count(*) from filtered),
  'items',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id desc) from page p),'[]'::jsonb),
  'focused',(select to_jsonb(v) from visible v where v.id=p_id)) into v_result;
 return v_result;
end $$;

CREATE OR REPLACE FUNCTION private.payout_search_data(p_operator boolean, p_page integer, p_query text, p_statuses text[], p_source text, p_store_id uuid, p_from date, p_to date, p_export boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
 v_store uuid;v_result jsonb;v_count bigint;v_size integer;
 v_limit integer:=case when p_operator then 20000 else 10000 end;
 v_oldest boolean:=p_operator and not p_export and p_statuses=array['pending']::text[];
 v_digits text:=regexp_replace(coalesce(p_query,''),'[^0-9]','','g');
begin
 if not p_operator and p_export and not (select private.store_can('financeiro_exportar')) then raise exception 'export permission required' using errcode='42501';end if;
 if auth.uid() is null then raise exception 'session required' using errcode='42501';end if;
 if p_operator then
  if not coalesce(private.is_operator(),false) then raise exception 'operator access required' using errcode='42501';end if;
  v_store:=p_store_id;
 else
  v_store:=private.current_store_id();
  if v_store is null or not coalesce(private.store_can('repasses_ler'),false)
   or not exists(select 1 from public.stores where id=v_store and active)
   or coalesce(public.store_billing_block(v_store),true)
   or (p_store_id is not null and p_store_id<>v_store) then
   raise exception 'store financial access required' using errcode='42501';
  end if;
 end if;
 if p_operator is null or p_export is null or p_page is null or p_page not between 1 and 1000000
 or p_query is null or length(p_query)>100
 or (p_statuses is not null and (not (p_statuses<@array['awaiting_approval','pending','processing','failed','completed','cancelled']::text[]) or array_position(p_statuses,null) is not null))
 or (p_source is not null and p_source not in('entry','installment','agreement','advance'))
 or (p_from is not null and not isfinite(p_from)) or (p_to is not null and not isfinite(p_to))
 or (p_from is not null and p_to is not null and p_to<p_from) then
  raise exception 'invalid payout filters' using errcode='22023';
 end if;
 v_size:=case when p_export then v_limit when p_operator then 100 else 50 end;
 with filtered as materialized (
  select p.id,p.store_id,p.sale_id,p.source,p.installment_id,p.amount_cents,p.gross_cents,p.commission_cents,
   p.status,p.created_at,p.completed_at,p.attempts,p.last_error_code,p.provider_transfer_id,p.processing_started_at,
   a.id application_id,a.customer_id,a.protocol,c.full_name customer_name,i.installment_number,
   st.name store_name,st.payout_method
  from public.store_payouts p
  left join public.sales s on s.id=p.sale_id and s.store_id=p.store_id
  left join public.applications a on a.id=s.application_id and a.store_id=p.store_id
  left join public.customers c on c.id=a.customer_id and c.store_id=p.store_id
  left join public.installments i on i.id=p.installment_id and i.store_id=p.store_id
  left join public.stores st on st.id=p.store_id
  where (v_store is null or p.store_id=v_store)
   and (p_statuses is null or p.status=any(p_statuses)) and (p_source is null or p.source=p_source)
   and (p_from is null or p.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
   and (p_to is null or p.created_at<(p_to+1)::timestamp at time zone 'America/Sao_Paulo')
   and (p_query='' or position(lower(p_query) in lower(coalesce(c.full_name,'')))>0
    or position(lower(p_query) in lower(coalesce(a.protocol,'')))>0
    or (not p_operator and length(v_digits)>=3 and position(v_digits in coalesce(c.cpf,''))>0))
 ), totals as (
  select count(*) n,coalesce(sum(amount_cents),0) cents from filtered
 ), current_page as (
  select case when p_export then 1 else least(p_page,greatest(1,(n+v_size-1)/v_size)) end n from totals
 ), page as (
  select * from filtered order by case when v_oldest then created_at end asc,
   case when not coalesce(v_oldest,false) then created_at end desc,
   case when p_operator then id end asc,case when not p_operator then id end desc
  limit v_size offset ((select n from current_page)-1)*v_size
 ), per_customer as (
  select customer_id,coalesce(max(customer_name),'Cliente') customer_name,
   (array_agg(application_id order by application_id))[1] application_id,
   sum(amount_cents) amount_cents,count(*) payout_count
  from filtered where not p_operator group by customer_id
 ), customer_page as (
  select * from per_customer order by amount_cents desc,customer_id nulls last limit 10
 ) select jsonb_build_object('count',t.n,'amount_cents',t.cents,'page',(select n from current_page),
  'rows',coalesce((select jsonb_agg(case when p_operator then to_jsonb(p)-'customer_id'
   else to_jsonb(p)-array['customer_id','attempts','last_error_code','provider_transfer_id','processing_started_at','store_name','payout_method'] end
   order by case when v_oldest then p.created_at end asc,case when not coalesce(v_oldest,false) then p.created_at end desc,
   case when p_operator then p.id end asc,case when not p_operator then p.id end desc) from page p),'[]'::jsonb),
  'by_customer',coalesce((select jsonb_agg(to_jsonb(c)-'customer_id' order by c.amount_cents desc,c.customer_id nulls last) from customer_page c),'[]'::jsonb))
 into v_result from totals t;
 v_count:=(v_result->>'count')::bigint;
 if p_export and v_count>v_limit then raise exception 'payout export exceeds % rows; narrow filters',v_limit using errcode='54000';end if;
 return v_result;
end $function$;

create or replace function public.manage_catalog_product(p_id uuid, p_action text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.store_products; v_id uuid := p_id;
begin
  if not (select private.store_can('produtos_editar')) then raise exception 'store admin required' using errcode = '42501'; end if;
  select * into v from public.store_products where id = p_id and store_id = (select private.current_store_id()) for update;
  if not found then raise exception 'product access denied' using errcode = '42501'; end if;
  if p_action = 'delete' then
    if v.stock_qty <> 0 or exists(select 1 from public.applications where product_id = p_id)
      or exists(select 1 from public.stock_movements where product_id = p_id)
      or exists(select 1 from public.product_variants where product_id = p_id and stock_qty <> 0) then
      raise exception 'product has history; deactivate instead' using errcode = '55000'; end if;
    delete from public.product_variants where product_id = p_id;
    delete from public.store_products where id = p_id;
  elsif p_action = 'duplicate' then
    insert into public.store_products (store_id, name, price_cents, entry_cents, installment_count, payment_frequency, active, created_by,
      kind, niche, category, brand, description, cost_cents, unit, attributes, track_stock, min_stock)
    values (v.store_id, left(v.name,110) || ' (cópia)', v.price_cents, v.entry_cents, v.installment_count, v.payment_frequency, false, (select auth.uid()),
      v.kind, v.niche, v.category, v.brand, v.description, v.cost_cents, v.unit, v.attributes, v.track_stock, v.min_stock) returning id into v_id;
    insert into public.product_variants(store_id, product_id, attributes, price_cents, active)
      select store_id, v_id, attributes, price_cents, true from public.product_variants where product_id = p_id and active;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
    values (v.store_id, (select auth.uid()), 'product.' || p_action, jsonb_build_object('product_id',p_id,'new_product_id',v_id));
  return v_id;
end; $$;

create or replace function public.save_store_product(p_product_id uuid, p_values jsonb, p_variants jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_id uuid;
  v_existing uuid[];
  v jsonb;
  v_new uuid;
  v_created jsonb := '[]'::jsonb;
  v_index integer := 0;
begin
  if not (select private.is_operator()) and not (select private.store_can('produtos_editar')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if jsonb_typeof(p_values) is distinct from 'object' or jsonb_typeof(coalesce(p_variants, '[]'::jsonb)) is distinct from 'array' then
    raise exception 'invalid product' using errcode = '22023';
  end if;
  if p_product_id is null then
    insert into public.store_products (store_id, created_by, kind, niche, category, name, brand, sku, barcode, unit, description,
      price_cents, cost_cents, entry_cents, installment_count, payment_frequency, attributes, track_stock, min_stock, photo_paths)
    values (v_store, (select auth.uid()), p_values->>'kind', p_values->>'niche', p_values->>'category', p_values->>'name', p_values->>'brand',
      p_values->>'sku', p_values->>'barcode', p_values->>'unit', p_values->>'description', (p_values->>'price_cents')::bigint,
      (p_values->>'cost_cents')::bigint, (p_values->>'entry_cents')::bigint, (p_values->>'installment_count')::integer,
      p_values->>'payment_frequency', p_values->'attributes', (p_values->>'track_stock')::boolean, (p_values->>'min_stock')::integer,
      array(select jsonb_array_elements_text(coalesce(p_values->'photo_paths', '[]'::jsonb))))
    returning id into v_id;
  else
    update public.store_products set kind = p_values->>'kind', niche = p_values->>'niche', category = p_values->>'category',
      name = p_values->>'name', brand = p_values->>'brand', sku = p_values->>'sku', barcode = p_values->>'barcode', unit = p_values->>'unit',
      description = p_values->>'description', price_cents = (p_values->>'price_cents')::bigint, cost_cents = (p_values->>'cost_cents')::bigint,
      entry_cents = (p_values->>'entry_cents')::bigint, installment_count = (p_values->>'installment_count')::integer,
      payment_frequency = p_values->>'payment_frequency', attributes = p_values->'attributes', track_stock = (p_values->>'track_stock')::boolean,
      min_stock = (p_values->>'min_stock')::integer, photo_paths = array(select jsonb_array_elements_text(coalesce(p_values->'photo_paths', '[]'::jsonb))),
      updated_at = now()
    where id = p_product_id and store_id = v_store
    returning id into v_id;
    if v_id is null then raise exception 'product not found' using errcode = 'P0002'; end if;
  end if;

  select coalesce(array_agg(id), '{}') into v_existing from public.product_variants where product_id = v_id;
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    if v->>'id' is not null and not ((v->>'id')::uuid = any (v_existing)) then
      raise exception 'variant does not belong to product' using errcode = '22023';
    end if;
  end loop;
  update public.product_variants set active = false
  where product_id = v_id and active and id <> all (coalesce(array(select (x->>'id')::uuid from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) x where x->>'id' is not null), '{}'));
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    if v->>'id' is not null then
      update public.product_variants set attributes = v->'attributes', sku = v->>'sku', price_cents = (v->>'price_cents')::bigint, active = true
      where id = (v->>'id')::uuid and product_id = v_id;
    else
      insert into public.product_variants (store_id, product_id, attributes, sku, price_cents, active)
      values (v_store, v_id, v->'attributes', v->>'sku', (v->>'price_cents')::bigint, true) returning id into v_new;
      v_created := v_created || jsonb_build_object('index', v_index, 'id', v_new);
    end if;
    v_index := v_index + 1;
  end loop;
  return jsonb_build_object('id', v_id, 'created_variants', v_created);
end $$;

create or replace function public.store_cpf_lookup(p_cpf text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if not (select private.is_operator()) and not ((select private.store_can('clientes_ler')) and (select private.store_can('propostas_criar'))) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not private.valid_cpf(v_cpf) then return jsonb_build_object('error', 'invalid_cpf'); end if;
  if (select count(*) from public.audit_events where actor_id = (select auth.uid()) and event_type = 'cpf.lookup' and created_at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('error', 'too_many');
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'cpf.lookup', jsonb_build_object('cpf_end', right(v_cpf, 4)));

  with cust as (select c.id, c.store_id from public.customers c where c.cpf = v_cpf),
  sale_rows as (
    select s.* from public.sales s join public.applications a on a.id = s.application_id
    where a.customer_id in (select id from cust)
  ),
  open_items as (
    select i.* from public.installments i
    where i.sale_id in (select id from sale_rows where status = 'active') and i.status not in ('paid', 'cancelled') and i.agreement_id is null
  )
  select jsonb_build_object(
    'cpf', v_cpf,
    'known', exists (select 1 from cust),
    'customer_id', (select id from cust where store_id = v_store limit 1),
    'name', (select c.full_name from public.customers c where c.cpf = v_cpf and c.store_id = v_store limit 1),
    'active_purchases', (select count(*) from sale_rows where status = 'active'),
    'finished_purchases', (select count(*) from sale_rows s where s.status <> 'active' and s.status <> 'cancelled'),
    'open_cents', coalesce((select sum(amount_cents) from open_items), 0),
    'late_installments', (select count(*) from open_items where due_on < v_today),
    'max_days_late', coalesce((select max(v_today - due_on) from open_items where due_on < v_today), 0),
    'paid_installments', (select count(*) from public.installments i where i.sale_id in (select id from sale_rows) and i.status = 'paid'),
    'pending_applications', (select count(*) from public.applications a where a.customer_id in (select id from cust) and a.status in ('submitted', 'in_review', 'needs_information')),
    'restricted', exists (select 1 from public.cpf_restrictions r where r.cpf = v_cpf and r.removed_at is null),
    'limit_cents', (select l.limit_cents from public.cpf_credit_limits l where l.cpf = v_cpf)
  ) into v_result;
  return v_result;
end; $$;

create or replace function public.store_repurchase_candidates()
returns table (customer_id uuid, full_name text, phone text, purchases bigint, paid bigint, total bigint, open_cents bigint, last_sale_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := (select private.current_store_id());
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_all boolean := (select private.store_sees_all());
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  return query
  with per_customer as (
    select c.id, c.full_name, c.phone, c.cpf,
      count(distinct s.id) as purchases,
      count(i.id) filter (where i.status = 'paid') as paid,
      count(i.id) filter (where i.status <> 'cancelled') as total,
      coalesce(sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')), 0) as open_cents,
      count(i.id) filter (where i.status not in ('paid', 'cancelled') and i.due_on < v_today) as late,
      max(s.created_at) as last_sale_at
    from public.customers c
    join public.applications a on a.customer_id = c.id
    join public.sales s on s.application_id = a.id and s.status <> 'cancelled'
    left join public.installments i on i.sale_id = s.id
    where c.store_id = v_store and (v_all or a.created_by = (select auth.uid()))
    group by c.id
  )
  select p.id, p.full_name, p.phone, p.purchases, p.paid, p.total, p.open_cents::bigint, p.last_sale_at
  from per_customer p
  where p.late = 0 and p.total > 0 and p.paid::numeric / p.total >= 0.5
    and not exists (select 1 from public.cpf_restrictions r where r.cpf = p.cpf and r.removed_at is null)
  order by (p.paid::numeric / p.total) desc, p.last_sale_at desc
  limit 300;
end; $$;

create or replace function public.store_cpf_preapproval(p_cpf text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not private.valid_cpf(v_cpf) then return null; end if;
  if (select count(*) from public.audit_events where actor_id = (select auth.uid()) and event_type = 'cpf.preapproval_lookup' and created_at > now() - interval '1 hour') >= 120 then
    return null;
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'cpf.preapproval_lookup', jsonb_build_object('cpf_end', right(v_cpf, 4)));
  return (select jsonb_build_object('amount_cents', p.amount_cents, 'max_installments', p.max_installments, 'valid_until', p.valid_until)
    from public.cpf_preapprovals p where p.cpf = v_cpf and p.revoked_at is null and p.valid_until >= v_today);
end; $$;

create or replace function public.store_customer_preapprovals(p_customer_ids uuid[])
returns table (customer_id uuid, amount_cents bigint, max_installments smallint, valid_until date)
language plpgsql stable security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if coalesce(cardinality(p_customer_ids), 0) > 500 then raise exception 'too many customers' using errcode = '22023'; end if;
  return query
    select c.id, p.amount_cents, p.max_installments, p.valid_until
    from public.customers c
    join public.cpf_preapprovals p on p.cpf = c.cpf and p.revoked_at is null and p.valid_until >= (now() at time zone 'America/Sao_Paulo')::date
    where c.store_id = v_store and c.id = any (p_customer_ids);
end; $$;

create or replace function public.create_upload_session()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_token text; v_id uuid;
begin
  if not (select private.is_operator()) and not ((select private.store_can('propostas_criar')) or (select private.store_can('propostas_complementar'))) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if (select count(*) from public.upload_sessions where store_id = v_store and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many sessions' using errcode = '54000';
  end if;
  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.upload_sessions (store_id, token_hash, created_by) values (v_store, encode(extensions.digest(v_token, 'sha256'), 'hex'), (select auth.uid())) returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token);
end; $$;

create or replace function public.store_portfolio_health(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_open bigint; v_overdue bigint; v_late_customers bigint;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select coalesce(sum(i.amount_cents), 0), coalesce(sum(i.amount_cents) filter (where i.due_on < v_today), 0),
    count(distinct a.customer_id) filter (where i.due_on < v_today)
  into v_open, v_overdue, v_late_customers
  from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
  where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null;

  return jsonb_build_object('days', v_days, 'open_cents', v_open, 'overdue_cents', v_overdue, 'late_customers', v_late_customers,
    'periods', (select jsonb_agg(p order by p ->> 'offset') from (
      select jsonb_build_object(
        'offset', k,
        'submitted', count(*) filter (where a.submitted_at is not null),
        'approved', count(*) filter (where a.status in ('approved', 'sale_completed')),
        'rejected', count(*) filter (where a.status = 'rejected'),
        'sales', (select count(*) from public.sales s where s.store_id = v_store and s.status <> 'cancelled'
          and s.created_at >= now() - make_interval(days => v_days * (k + 1)) and s.created_at < now() - make_interval(days => v_days * k)),
        'sales_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled'
          and s.created_at >= now() - make_interval(days => v_days * (k + 1)) and s.created_at < now() - make_interval(days => v_days * k)),
        'avg_minutes', (select round(avg(extract(epoch from (d.first_at - a2.submitted_at)) / 60)) from public.applications a2
          cross join lateral (select min(dd.created_at) as first_at from public.application_decisions dd where dd.application_id = a2.id) d
          where a2.store_id = v_store and d.first_at >= a2.submitted_at
            and a2.submitted_at >= now() - make_interval(days => v_days * (k + 1)) and a2.submitted_at < now() - make_interval(days => v_days * k))
      ) as p
      from generate_series(0, 1) as k
      left join public.applications a on a.store_id = v_store
        and a.submitted_at >= now() - make_interval(days => v_days * (k + 1)) and a.submitted_at < now() - make_interval(days => v_days * k)
      group by k
    ) q));
end; $$;

create or replace function public.receivables_aging()
returns table (store_id uuid, store_name text, current_cents bigint, d1_30_cents bigint, d31_60_cents bigint, d61_90_cents bigint, d90_plus_cents bigint, overdue_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select st.id, st.name,
    coalesce(sum(i.amount_cents) filter (where i.due_on >= v_today), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 1 and 30), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 31 and 60), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 61 and 90), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on > 90), 0)::bigint,
    count(i.id) filter (where i.due_on < v_today)
  from public.stores st
  left join (
    select i.id, i.store_id, i.due_on, i.amount_cents from public.installments i
    where i.status not in ('paid', 'cancelled') and exists (select 1 from public.sales s where s.id = i.sale_id and s.status = 'active')
    union all
    select ai.id, ai.store_id, ai.due_on, ai.amount_cents from public.agreement_installments ai
    join public.agreements a on a.id = ai.agreement_id and a.status = 'active'
    where ai.status = 'open'
  ) i on i.store_id = st.id
  group by st.id, st.name
  order by st.name;
end;
$$;

create or replace function public.store_receivables_calendar()
returns table (month date, late boolean, cents bigint, items bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := (select private.current_store_id());
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  return query
  with items as (
    select i.due_on, private.net_payout_cents(i.sale_id, s.entry_cents + r.before_cents, s.entry_cents + r.upto_cents) as cents
    from public.installments i
    join public.sales s on s.id = i.sale_id
    cross join lateral private.installment_principal_range(i.id) r
    where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null
    union all
    select (s.created_at at time zone 'America/Sao_Paulo')::date, private.net_payout_cents(s.id, 0, s.entry_cents)
    from public.sales s where s.store_id = v_store and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
    union all
    select ai.due_on, (greatest(a.store_share_cents - coalesce((select sum(p.amount_cents) from public.store_payouts p
        join public.agreement_installments x on x.id = p.agreement_installment_id where x.agreement_id = a.id), 0), 0)
      / greatest((select count(*) from public.agreement_installments y where y.agreement_id = a.id and y.status = 'open'), 1))::bigint
    from public.agreements a join public.agreement_installments ai on ai.agreement_id = a.id
    where a.store_id = v_store and a.status = 'active' and ai.status = 'open'
  )
  select date_trunc('month', due_on)::date, due_on < v_today, sum(cents)::bigint, count(*)::bigint
  from items group by 1, 2 order by 1, 2;
end; $$;

-- Close aggregate, export and document-audit entry points as well as table reads.
create or replace function public.application_document_access(p_application_id uuid)
returns table (accessed_at timestamptz, document_type text, actor text, actor_kind text)
language plpgsql stable security definer set search_path = '' as $$
declare v_operator boolean := (select private.is_operator());
begin
  if not (select private.is_operator()) and not (select private.store_can('documentos_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.applications a where a.id = p_application_id
      and (v_operator or (a.store_id = (select private.current_store_id()) and ((select private.store_sees_all()) or a.created_by = (select auth.uid()))))
  ) then raise exception 'access denied' using errcode = '42501'; end if;
  return query
  select e.created_at, e.details ->> 'document_type',
    case when m.role = 'operator' and not v_operator then 'CredMaisPay' else coalesce(u.email::text, 'Usuário removido') end,
    case when m.role = 'operator' then 'operator' else 'store' end
  from public.audit_events e
  left join auth.users u on u.id = e.actor_id
  left join lateral (select um.role from public.user_memberships um where um.user_id = e.actor_id limit 1) m on true
  where e.application_id = p_application_id and e.event_type = 'document.accessed'
  order by e.created_at desc limit 200;
end $$;

create or replace function public.store_expected_payout(p_store_id uuid default null)
returns table (expected_cents bigint, open_installments bigint, next_due_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_store uuid := coalesce(p_store_id, (select private.current_store_id()));
begin
  if not (select private.is_operator()) and not (select private.store_can('repasses_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.is_operator()) and v_store is distinct from (select private.current_store_id()) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  return query
  with open_items as (
    select i.sale_id, i.due_on, r.before_cents, r.upto_cents, s.entry_cents
    from public.installments i
    join public.sales s on s.id = i.sale_id
    cross join lateral private.installment_principal_range(i.id) r
    where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled')
  ), installment_share as (
    select coalesce(sum(private.net_payout_cents(o.sale_id, o.entry_cents + o.before_cents, o.entry_cents + o.upto_cents)), 0) as cents,
      count(*) as items, min(o.due_on) as next_due
    from open_items o
  ), entry_share as (
    select coalesce(sum(private.net_payout_cents(s.id, 0, s.entry_cents)), 0) as cents
    from public.sales s
    where s.store_id = v_store and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
  ), agreement_share as (
    select coalesce(sum(a.store_share_cents - coalesce((
      select sum(p.amount_cents) from public.store_payouts p
      join public.agreement_installments ai on ai.id = p.agreement_installment_id
      where ai.agreement_id = a.id), 0)), 0) as cents,
      (select count(*) from public.agreement_installments ai join public.agreements a2 on a2.id = ai.agreement_id
        where a2.store_id = v_store and a2.status = 'active' and ai.status = 'open') as items,
      (select min(ai.due_on) from public.agreement_installments ai join public.agreements a2 on a2.id = ai.agreement_id
        where a2.store_id = v_store and a2.status = 'active' and ai.status = 'open') as next_due
    from public.agreements a
    where a.store_id = v_store and a.status = 'active'
  )
  select (i.cents + e.cents + ag.cents)::bigint, (i.items + ag.items)::bigint, least(i.next_due, ag.next_due)
  from installment_share i cross join entry_share e cross join agreement_share ag;
end;
$$;

create or replace function public.billing_summary(p_store_id uuid default null)
returns table (bucket text, installment_count bigint, amount_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query
  with scoped as (
    select i.status, i.due_on, i.amount_cents, i.boleto_url
    from public.installments i
    where (v_scope is null and (select private.is_operator())) or i.store_id = v_scope
  ), buckets as (
    select 'open'::text as b, s.amount_cents from scoped s where s.status not in ('paid', 'cancelled')
    union all select 'overdue', s.amount_cents from scoped s where s.status not in ('paid', 'cancelled') and s.due_on < v_today
    union all select 'week', s.amount_cents from scoped s where s.status not in ('paid', 'cancelled') and s.due_on between v_today and v_today + 7
    union all select 'no_boleto', s.amount_cents from scoped s where s.status = 'scheduled' and s.boleto_url is null
    union all select 'paid', s.amount_cents from scoped s where s.status = 'paid'
    union all select 'all', s.amount_cents from scoped s
  )
  select labels.b, count(buckets.amount_cents), coalesce(sum(buckets.amount_cents), 0)::bigint
  from (values ('open'), ('overdue'), ('week'), ('no_boleto'), ('paid'), ('all')) as labels(b)
  left join buckets on buckets.b = labels.b
  group by labels.b;
end;
$$;

create or replace function public.audit_bureau_consultation_access(p_consultation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_consultation public.bureau_consultations;
begin
  if (select auth.uid()) is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select * into v_consultation from public.bureau_consultations where id = p_consultation_id;
  if not found then raise exception 'consultation not found' using errcode = 'P0002'; end if;
  if not (select private.is_operator()) and (
    v_consultation.store_id is distinct from (select private.current_store_id())
    or not (select private.store_can('consultas_ler'))
  ) then raise exception 'consultation access denied' using errcode = '42501'; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_consultation.store_id, v_consultation.application_id, (select auth.uid()), 'bureau.result_accessed',
    jsonb_build_object('consultation_id', v_consultation.id, 'source', v_consultation.source));
end; $$;

create or replace function public.audit_bureau_consultation_access_v2(p_consultation_id uuid, p_access_type text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_consultation public.bureau_consultations;
begin
  if (select auth.uid()) is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_access_type not in ('view', 'pdf_download') then raise exception 'invalid access type' using errcode = '22023'; end if;
  select * into v_consultation from public.bureau_consultations where id = p_consultation_id;
  if not found then raise exception 'consultation not found' using errcode = 'P0002'; end if;
  if not (select private.is_operator()) and (
    v_consultation.store_id is distinct from (select private.current_store_id())
    or not (select private.store_can('consultas_ler'))
  ) then raise exception 'consultation access denied' using errcode = '42501'; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (
    v_consultation.store_id, v_consultation.application_id, (select auth.uid()),
    case when p_access_type = 'pdf_download' then 'bureau.pdf_downloaded' else 'bureau.result_accessed' end,
    jsonb_build_object('consultation_id', v_consultation.id, 'source', v_consultation.source, 'access_type', p_access_type)
  );
end;
$$;

create or replace function public.record_sale_links_sent(p_sale_id uuid, p_channels text[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_sale public.sales;
begin
  if not (select private.can_see_sale(p_sale_id)) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found or v_sale.store_id is distinct from (select private.current_store_id()) or not (select private.store_can('propostas_aceite')) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if v_sale.status <> 'active' then raise exception 'sale is not active' using errcode = '22023'; end if;
  if (select count(*) from public.audit_events e where e.application_id = v_sale.application_id and e.event_type = 'sale.links_sent'
      and e.created_at > now() - interval '10 minutes') >= 3 then
    raise exception 'limite_envio' using errcode = 'P0001';
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'sale.links_sent',
    jsonb_build_object('sale_id', v_sale.id, 'channels', coalesce(to_jsonb(p_channels), '[]'::jsonb)));
end;
$$;

create or replace function private.store_quotations_data(p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,p_until date default null,p_page_size integer default 20)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('agenda_ler');v_result jsonb;
begin
 with filtered as materialized (
 select q.*,c.full_name customer_name,coalesce(i.stage='cancelled',false) cancelled_interest
 from public.store_quotations q join public.customers c on c.id=q.customer_id and c.store_id=q.store_id
 left join public.customer_purchase_interests i on i.id=q.interest_id
 where q.store_id=v_store and (private.store_sees_all() or q.created_by=(select auth.uid()))
 and (coalesce(p_stage,'')='' or q.stage=p_stage)
 and (p_from is null or q.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or q.created_at<(p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or q.description ilike '%'||left(p_query,80)||'%' or c.full_name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*p_page_size limit p_page_size)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;

create or replace function private.store_interests_data(p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,p_until date default null,p_id uuid default null,p_page_size integer default 20)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_module_access('agenda_ler'); v_result jsonb;
begin
 with filtered as materialized (
 select i.id,i.store_id,i.contact_name,i.contact_phone,i.contact_shared_at,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at,
 c.id customer_id,coalesce(c.full_name,'Cliente ainda sem cadastro nesta loja') customer_name
 from public.customer_purchase_interests i
 left join lateral (select c.id,c.full_name from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null and (private.store_sees_all() or private.crm_can_customer(c.id)) order by c.id limit 1)c on true
 where i.store_id=v_store and (private.store_sees_all() or c.id is not null)
 and (p_id is null or i.id=p_id) and (coalesce(p_stage,'')='' or i.stage=p_stage)
 and (p_from is null or i.created_at >= p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or i.created_at < (p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or i.description ilike '%'||left(p_query,80)||'%' or i.contact_name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*p_page_size limit p_page_size)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;

create or replace function public.store_quotations_export(p_query text default '',p_stage text default '',p_from date default null,p_until date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.store_can('propostas_exportar')) then raise exception 'export permission required' using errcode = '42501'; end if;
  return private.store_quotations_data(1,p_query,p_stage,p_from,p_until,5001);
end;
$$;

create or replace function public.store_interests_export(p_query text default '',p_stage text default '',p_from date default null,p_until date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.store_can('propostas_exportar')) then raise exception 'export permission required' using errcode = '42501'; end if;
  return private.store_interests_data(1,p_query,p_stage,p_from,p_until,null,5001);
end;
$$;

create or replace function public.store_agenda_export(p_query text default '',p_kind text default '',p_period text default 'open')
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.store_can('propostas_exportar')) then raise exception 'export permission required' using errcode = '42501'; end if;
  return private.store_agenda_data(1,p_query,p_kind,p_period,5001);
end;
$$;

create or replace function public.module_export(p_module text,p_filters jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 f jsonb:=coalesce(p_filters,'{}'::jsonb);v_store uuid;v_month date;v_from date;v_until date;
 v_query text;v_stage text;v_result jsonb;v_page jsonb;v_rows jsonb:='[]'::jsonb;v_count integer;v_key text;v_funnel jsonb;
begin
 if jsonb_typeof(f)<>'object' or p_module is null or p_module not in ('operador_custos','operador_prospeccao','operador_funil','loja_orcamentos','loja_interesses','loja_pos-venda','loja_agenda','loja_funil','rua_oportunidades','rua_metas') then raise exception 'invalid export module' using errcode='22023';end if;
 if auth.uid() is null then raise exception 'session required' using errcode='42501';end if;
 if p_module like 'operador_%' then
  if not coalesce(private.operator_can(case when p_module='operador_prospeccao' then 'admin' else 'finance' end),false) then raise exception 'operator permission required' using errcode='42501';end if;
 elsif p_module like 'loja_%' then
  v_store:=private.current_store_id();
  if v_store is null or not ((select private.store_can('propostas_exportar')) and (select private.store_can(case when p_module = 'loja_pos-venda' then 'pos_venda_ler' else 'agenda_ler' end))) or not exists(select 1 from public.stores where id=v_store and active) or public.store_billing_block(v_store) then raise exception 'store selling access required' using errcode='42501';end if;
 else
  if private.current_field_agent() is null then raise exception 'field access required' using errcode='42501';end if;
 end if;
 v_month:=coalesce(nullif(f->>'month','')::date,date_trunc('month',now() at time zone 'America/Sao_Paulo')::date);
 v_from:=nullif(f->>'from','')::date;v_until:=nullif(f->>'until','')::date;
 if not isfinite(v_month) or extract(day from v_month)<>1 or (v_from is not null and not isfinite(v_from)) or (v_until is not null and not isfinite(v_until)) or (v_from is not null and v_until is not null and v_until<v_from) then raise exception 'invalid export period' using errcode='22023';end if;
 v_query:=coalesce(f->>'query','');v_stage:=coalesce(f->>'stage','');
 if p_module='operador_custos' then
  with filtered as materialized (
   select e.id,e.competence,e.category,e.description,e.amount_cents::text amount_cents,e.status,e.created_at from public.operator_expenses e
   where e.competence=v_month and (v_query='' or e.description ilike '%'||left(v_query,80)||'%') and (v_stage='' or e.status=v_stage) and (coalesce(f->>'category','')='' or e.category=f->>'category')
  ) select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(q) order by created_at desc,id desc) from(select * from filtered order by created_at desc,id desc limit 5001)q),'[]'::jsonb)) into v_result;
 elsif p_module='operador_prospeccao' then
  with filtered as materialized (
   select p.id,p.name,p.contact,p.owner_id,p.stage,p.next_contact_on,p.created_at from public.operator_prospects p
   where (v_query='' or p.name ilike '%'||left(v_query,80)||'%') and (v_stage='' or p.stage=v_stage)
    and (v_stage<>'' or coalesce(f->>'closed','')='' or (f->>'closed'='closed' and p.stage in('closed','lost')) or (f->>'closed'='open' and p.stage not in('closed','lost')))
    and (nullif(f->>'owner','') is null or p.owner_id=(f->>'owner')::uuid) and (v_from is null or p.next_contact_on>=v_from) and (v_until is null or p.next_contact_on<=v_until)
  ) select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(q) order by next_contact_on nulls last,created_at desc,id desc) from(select * from filtered order by next_contact_on nulls last,created_at desc,id desc limit 5001)q),'[]'::jsonb)) into v_result;
 elsif p_module='loja_pos-venda' then
  v_page:=public.store_aftersales_page(1,v_query,v_stage,v_from,v_until,null,5001);
  v_result:=jsonb_build_object('count',(v_page->>'total')::bigint,'rows',v_page->'items');
 elsif p_module in('operador_funil','loja_funil') then
  if p_module='loja_funil' and nullif(f->>'store','') is not null and (f->>'store')::uuid<>v_store then raise exception 'foreign store filter' using errcode='42501';end if;
  v_funnel:=public.commercial_funnel(v_from,v_until,case when p_module='loja_funil' then v_store else nullif(f->>'store','')::uuid end,nullif(f->>'seller','')::uuid);
  foreach v_key in array array['interests','quotes','proposals','approved','sales'] loop
   v_rows:=v_rows||jsonb_build_array(jsonb_build_object('section','Atividade no período (entidades distintas)','metric',v_key,'value',v_funnel->>v_key,'base',null,'sales_cents',case when v_key='sales' then v_funnel->>'sales_cents' else null end,'from',v_from,'until',v_until));
   v_rows:=v_rows||jsonb_build_array(jsonb_build_object('section','Evolução dos interesses criados no período','metric',v_key,'value',v_funnel->'cohort'->>v_key,'base',v_funnel->'cohort'->>'interests','sales_cents',null,'from',v_from,'until',v_until));
  end loop;
  return jsonb_build_object('rows',v_rows,'count',jsonb_array_length(v_rows));
 elsif p_module='rua_metas' then
  v_page:=public.field_goal_results(v_month);
  select coalesce(jsonb_agg(x||jsonb_build_object('month',v_month,'sales_cents',x->>'sales_cents')),'[]'::jsonb) into v_rows from jsonb_array_elements(v_page->'items')x;
  v_result:=jsonb_build_object('rows',v_rows,'count',jsonb_array_length(v_rows));
 else
  case p_module
   when 'loja_orcamentos' then v_page:=public.store_quotations_export(v_query,v_stage,v_from,v_until);
   when 'loja_interesses' then v_page:=public.store_interests_export(v_query,v_stage,v_from,v_until);
   when 'loja_agenda' then v_page:=public.store_agenda_export(v_query,coalesce(f->>'kind',''),coalesce(f->>'period','open'));
   when 'rua_oportunidades' then v_page:=public.field_commercial_export(v_month,v_query,v_stage,coalesce(f->>'owner',''),coalesce(f->>'notice',''),v_until);
   else raise exception 'invalid module' using errcode='22023';
  end case;
  v_count:=coalesce((v_page->>'total')::integer,(v_page->>'count')::integer);
  if v_count is null then raise exception 'export source unavailable' using errcode='22023';end if;
  if v_count>5000 then raise exception 'export exceeds 5000 rows' using errcode='54000';end if;
  if p_module='loja_interesses' then
   select jsonb_set(v_page,'{items}',coalesce(jsonb_agg(case when x->>'contact_shared_at' is null then x||jsonb_build_object('contact_name',null,'contact_phone',null) else x end),'[]'::jsonb)) into v_page from jsonb_array_elements(v_page->'items')x;
  end if;
  v_rows:=coalesce(case when p_module='rua_oportunidades' then v_page->'opportunities' else v_page->'items' end,'[]'::jsonb);
  if jsonb_array_length(v_rows)<>v_count then raise exception 'incomplete export' using errcode='22023';end if;
  v_result:=jsonb_build_object('rows',v_rows,'count',v_count);
 end if;
 if (v_result->>'count')::bigint>5000 then raise exception 'export exceeds 5000 rows' using errcode='54000';end if;
 return v_result;
end$$;

create or replace function public.commercial_funnel(p_from date,p_until date,p_store uuid default null,p_seller uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid; v_operator boolean:=coalesce(private.operator_can('finance'),false); v_all boolean; v_result jsonb;
begin
 if p_from is null or p_until is null or not isfinite(p_from) or not isfinite(p_until) or p_until<p_from or p_until-p_from>3660 then raise exception 'invalid reporting period' using errcode='22023'; end if;
 if v_operator then v_store:=p_store; v_all:=true;
 else
  v_store:=private.store_module_access('agenda_ler');
   if not (select private.store_can('propostas_ler')) then raise exception 'proposal access required' using errcode = '42501'; end if;v_all:=private.store_can('financeiro') and private.store_sees_all();
  if p_store is not null and p_store<>v_store then raise exception 'store access denied' using errcode='42501';end if;
  if not v_all and p_seller is not null and p_seller<>(select auth.uid()) then raise exception 'seller access denied' using errcode='42501';end if;
 end if;
 with interests as materialized (
 select i.* from public.customer_purchase_interests i where (v_store is null or i.store_id=v_store)
 and (v_operator or v_all or exists(select 1 from public.customers c where c.store_id=i.store_id and c.cpf=i.cpf and private.crm_can_customer(c.id) and (c.created_by=(select auth.uid()) or exists(select 1 from public.applications own_app where own_app.customer_id=c.id and own_app.created_by=(select auth.uid())))))
 -- Interests have no seller attribution: a seller filter includes only explicit quotation links.
 and (p_seller is null or exists(select 1 from public.store_quotations q where q.interest_id=i.id and q.created_by=p_seller))
 ), quotes as materialized (
 select q.* from public.store_quotations q where (v_store is null or q.store_id=v_store) and (v_operator or v_all or q.created_by=(select auth.uid())) and (p_seller is null or q.created_by=p_seller)
 ), apps as materialized (
 select a.* from public.applications a where (v_store is null or a.store_id=v_store) and (v_operator or (private.crm_can_application(a.id) and (v_all or a.created_by=(select auth.uid())))) and (p_seller is null or a.created_by=p_seller)
 ), approvals as materialized (
 select d.application_id,min(d.created_at) approved_at from public.application_decisions d where d.action='approved' and exists(select 1 from apps a where a.id=d.application_id) group by d.application_id
 ), sales as materialized (
 select s.* from public.sales s where s.status<>'cancelled' and exists(select 1 from apps a where a.id=s.application_id)
 ), cohort as materialized (
 select i.id,
 exists(select 1 from quotes q where q.interest_id=i.id) quoted,
 exists(select 1 from quotes q join apps a on a.id=q.application_id where q.interest_id=i.id) proposed,
 exists(select 1 from quotes q join approvals a on a.application_id=q.application_id where q.interest_id=i.id) approved,
 exists(select 1 from quotes q join sales s on s.application_id=q.application_id where q.interest_id=i.id) sold
 from interests i where (i.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until
 )
 select jsonb_build_object(
 'interests',(select count(*) from interests where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'quotes',(select count(*) from quotes where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'proposals',(select count(*) from apps where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'approved',(select count(*) from approvals where (approved_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'sales',(select count(*) from sales where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'sales_cents',(select coalesce(sum(sale_amount_cents),0) from sales where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'cohort',jsonb_build_object('interests',(select count(*) from cohort),'quotes',(select count(*) from cohort where quoted),'proposals',(select count(*) from cohort where proposed),'approved',(select count(*) from cohort where approved),'sales',(select count(*) from cohort where sold))
 ) into v_result;
 return v_result;
end;$$;

create or replace function public.save_declared_expenses(p_application_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_item jsonb;
begin
  if v_store is null or not ((select private.store_can('propostas_criar')) or (select private.store_can('propostas_complementar'))) then raise exception 'store access required' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 12 then raise exception 'invalid expenses' using errcode = '22023'; end if;
  perform 1 from public.applications a where a.id = p_application_id and a.store_id = v_store
    and a.status in ('draft', 'needs_information')
    and ((select private.store_sees_all()) or a.created_by = (select auth.uid()))
    and ((select private.store_can('propostas_complementar'))
      or (a.status = 'draft' and a.created_by = (select auth.uid()) and (select private.store_can('propostas_criar'))))
    for update;
  if not found then raise exception 'application not editable' using errcode = 'P0002'; end if;
  delete from public.application_declared_expenses where application_id = p_application_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item -> 'monthly_cents') is distinct from 'number' or (v_item ->> 'monthly_cents') !~ '^[0-9]{1,9}$' then
      raise exception 'invalid expense value' using errcode = '22023';
    end if;
    insert into public.application_declared_expenses (application_id, store_id, category, monthly_cents)
    values (p_application_id, v_store, v_item ->> 'category', (v_item ->> 'monthly_cents')::bigint);
  end loop;
end; $$;

create or replace function private.start_store_consultation(p_document text, p_items text[], p_cep text, p_consent boolean, p_fresh boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_settings public.platform_settings;
  v_doc text := upper(regexp_replace(coalesce(p_document, ''), '[^0-9A-Za-z]', '', 'g'));
  v_type text;
  v_cep text := nullif(regexp_replace(coalesce(p_cep, ''), '\D', '', 'g'), '');
  v_prices jsonb;
  v_total bigint;
  v_provider bigint;
  v_id uuid := gen_random_uuid();
  v_source public.bureau_consultations;
begin
  if v_store is null or not (select private.store_can('consultas_fazer')) then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_settings from public.platform_settings where singleton;
  if not v_settings.bureau_store_enabled then raise exception 'consulta_desligada' using errcode = '22023'; end if;
  if p_consent is not true then raise exception 'consentimento_obrigatorio' using errcode = '22023'; end if;
  if v_doc ~ '^[0-9]{11}$' and private.valid_cpf(v_doc) then v_type := 'cpf';
  elsif v_doc ~ '^[0-9A-Z]{12}[0-9]{2}$' and private.valid_cnpj(v_doc) then v_type := 'cnpj';
  else raise exception 'documento_invalido' using errcode = '22023'; end if;
  if v_cep is not null and v_cep !~ '^[0-9]{8}$' then raise exception 'cep_invalido' using errcode = '22023'; end if;

  v_prices := private.bureau_price_items(p_items, v_type, v_cep, v_settings.bureau_markup_bps);
  select sum((value ->> 'store')::bigint), sum((value ->> 'provider')::bigint) into v_total, v_provider from jsonb_each(v_prices);

  insert into public.bureau_consultations (id, store_id, requested_by, source, document_type, document, cep, items, item_prices,
    provider_cost_cents, charged_cents, consent_at)
  values (v_id, v_store, (select auth.uid()), 'store', v_type, v_doc, v_cep, p_items, v_prices, v_provider, v_total, now());
  if v_total > 0 then
    perform private.store_credit_move(v_store, 'consulta', -v_total, v_id, null, null, (select auth.uid()));
  end if;
  if not coalesce(p_fresh, false) and v_cep is null then
    v_source := private.bureau_reuse_source(v_doc, p_items, v_settings.bureau_reuse_days);
    if v_source.id is not null then perform private.bureau_apply_reuse(v_id, v_source, p_items); end if;
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'bureau.consulted', jsonb_build_object('consultation_id', v_id, 'document_type', v_type,
    'items', p_items, 'charged_cents', v_total, 'consent', true, 'reused_from', v_source.id));
  return v_id;
end; $$;

create or replace function private.create_store_credit_topup(p_amount_cents bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_id uuid;
begin
  if v_store is null or not (select private.store_can('consultas_recarregar')) then raise exception 'store access required' using errcode = '42501'; end if;
  if p_amount_cents is null or p_amount_cents not between 5000 and 1000000 then raise exception 'valor_invalido' using errcode = '22023'; end if;
  insert into public.store_credit_topups (store_id, amount_cents, created_by) values (v_store, p_amount_cents, (select auth.uid()))
  returning id into v_id;
  return v_id;
end; $$;

create or replace function private.adjust_stock(p_product_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_track boolean;
  v_qty integer;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_store is null or not (select private.store_can('estoque_movimentar')) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('entrada', 'ajuste', 'perda', 'devolucao') then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000
    or (p_reason in ('entrada', 'devolucao') and p_delta < 0) or (p_reason = 'perda' and p_delta > 0) then
    raise exception 'invalid quantity' using errcode = '22023';
  end if;
  if length(coalesce(v_note, '')) > 280 then raise exception 'note too long' using errcode = '22023'; end if;

  select p.track_stock into v_track from public.store_products p
  where p.id = p_product_id and p.store_id = v_store for update;
  if not found then raise exception 'product not found' using errcode = 'P0002'; end if;
  if not v_track then raise exception 'stock not tracked' using errcode = '22023'; end if;

  if p_variant_id is null then
    if exists (select 1 from public.product_variants v where v.product_id = p_product_id and v.active) then
      raise exception 'variant required' using errcode = '22023';
    end if;
    update public.store_products set stock_qty = stock_qty + p_delta, updated_at = now()
    where id = p_product_id returning stock_qty into v_qty;
  else
    update public.product_variants set stock_qty = stock_qty + p_delta
    where id = p_variant_id and product_id = p_product_id and store_id = v_store returning stock_qty into v_qty;
    if not found then raise exception 'variant not found' using errcode = 'P0002'; end if;
  end if;

  insert into public.stock_movements (store_id, product_id, variant_id, delta, reason, note, created_by)
  values (v_store, p_product_id, p_variant_id, p_delta, p_reason, v_note, (select auth.uid()));
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'stock.adjusted', jsonb_build_object('product_id', p_product_id, 'variant_id', p_variant_id,
    'delta', p_delta, 'reason', p_reason, 'stock_qty', v_qty));
  return v_qty;
end; $$;
