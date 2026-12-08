-- People from the old system of a store without CPF or CNPJ. They wait here, outside the credit flow, until the store
-- informs the document. New table and function only, compatible with the previous image.
create table public.store_incomplete_customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  name text not null check (length(trim(name)) between 2 and 180),
  phone text check (phone ~ '^[0-9]{10,11}$'),
  email text check (length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index store_incomplete_customers_name_idx on public.store_incomplete_customers(store_id, name, id);

alter table public.store_incomplete_customers enable row level security;
revoke all on public.store_incomplete_customers from public, anon, authenticated;
grant select, delete on public.store_incomplete_customers to authenticated;
create policy store_incomplete_customers_read on public.store_incomplete_customers for select to authenticated
  using (store_id = (select private.current_store_id()) and (select private.store_can('clientes_ler'))
    and ((select private.store_sees_all()) or created_by = (select auth.uid())));
create policy store_incomplete_customers_delete on public.store_incomplete_customers for delete to authenticated
  using (store_id = (select private.current_store_id()) and (select private.store_can('clientes_editar'))
    and ((select private.store_sees_all()) or created_by = (select auth.uid())));

-- A CPF creates the customer and a CNPJ creates the company contact. The waiting row leaves in the same transaction.
create function public.complete_store_incomplete_customer(p_id uuid, p_document text, p_phone text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_actor uuid := (select auth.uid());
  v_document text := upper(regexp_replace(coalesce(p_document, ''), '[^0-9A-Za-z]', '', 'g'));
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
  v_row public.store_incomplete_customers;
  v_kind text;
  v_customer uuid;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_ler')) or not (select private.store_can('clientes_editar')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  select * into v_row from public.store_incomplete_customers
    where id = p_id and store_id = v_store and ((select private.store_sees_all()) or created_by = v_actor) for update;
  if not found then raise exception 'incomplete customer not found' using errcode = 'P0002'; end if;
  if v_phone !~ '^[0-9]{10,11}$' then raise exception 'invalid phone' using errcode = '22023'; end if;
  if length(v_document) = 11 and private.valid_cpf(v_document) then
    if v_phone is null then raise exception 'phone required' using errcode = '22023'; end if;
    insert into public.customers(store_id, created_by, cpf, full_name, phone, email)
      values (v_store, v_actor, v_document, trim(v_row.name), v_phone, v_row.email) returning id into v_customer;
    v_kind := 'customer';
  elsif length(v_document) = 14 and private.valid_cnpj(v_document) then
    insert into public.store_company_contacts(store_id, created_by, updated_by, cnpj, name, phone, email)
      values (v_store, v_actor, v_actor, v_document, trim(v_row.name), v_phone, v_row.email);
    v_kind := 'company';
  else
    raise exception 'invalid document' using errcode = '22023';
  end if;
  delete from public.store_incomplete_customers where id = v_row.id;
  insert into public.audit_events(store_id, actor_id, event_type, details)
    values (v_store, v_actor, 'customer.created', jsonb_build_object('kind', v_kind, 'customer_id', v_customer));
  return v_kind;
end;
$$;
revoke all on function public.complete_store_incomplete_customer(uuid, text, text) from public, anon;
grant execute on function public.complete_store_incomplete_customer(uuid, text, text) to authenticated;
