CREATE OR REPLACE FUNCTION private.customer_repurchase_units(p_cpf text) RETURNS TABLE(customer_id uuid, store_id uuid, store_label text, has_active_relationship boolean, available boolean, allowed boolean, revision integer)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select c.id,s.id,concat_ws(' · ',s.name,nullif(s.neighborhood,''),nullif(concat_ws('/',s.city,s.state),'')),
    sale.has_active_relationship,sale.has_active_relationship and not private.contact_channel_blocked(c.cpf,'all'),
    coalesce(e.allowed,false),coalesce(e.revision,0)
  from public.customers c join public.stores s on s.id=c.store_id
  cross join lateral (select s.active and c.archived_at is null and exists(
    select 1 from public.applications a join public.sales v on v.application_id=a.id and v.store_id=a.store_id
    where a.store_id=c.store_id and a.customer_id=c.id and v.status in ('active','paid')) as has_active_relationship) sale
  left join lateral (select l.revision,l.allowed from private.customer_repurchase_consent_events l
    where l.customer_id=c.id and l.store_id=c.store_id order by l.revision desc limit 1) e on true
  where c.cpf=p_cpf and c.full_name<>'Titular anonimizado'
$$;
