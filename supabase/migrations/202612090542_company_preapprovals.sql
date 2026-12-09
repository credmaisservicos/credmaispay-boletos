-- Pre-approved offer for a company contact (CNPJ) of a store, shown on the store screen next to the CPF offers.
-- Information only, like the CPF offers: every sale still goes to the human analysis. Additive and compatible.
alter table public.store_company_contacts
  add column preapproval_cents bigint check (preapproval_cents between 100 and 100000000),
  add column preapproval_valid_until date,
  add constraint store_company_contacts_preapproval_pair check ((preapproval_cents is null) = (preapproval_valid_until is null));

create function public.store_company_preapproval_list()
returns table (id uuid, name text, cnpj text, phone text, amount_cents bigint, valid_until date)
language plpgsql stable security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not coalesce((select private.store_can('clientes_ler')), false) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  return query
  select c.id, c.name, c.cnpj, c.phone, c.preapproval_cents, c.preapproval_valid_until
  from public.store_company_contacts c
  where c.store_id = v_store and c.preapproval_cents is not null
    and c.preapproval_valid_until >= (now() at time zone 'America/Sao_Paulo')::date
    and ((select private.store_sees_all()) or c.created_by = (select auth.uid()))
  order by c.preapproval_cents desc, c.name, c.id
  limit 500;
end;
$$;
revoke all on function public.store_company_preapproval_list() from public, anon;
grant execute on function public.store_company_preapproval_list() to authenticated;
