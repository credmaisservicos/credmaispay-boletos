CREATE OR REPLACE FUNCTION private.repurchase_verified_whatsapp(p_store_id uuid, p_customer_id uuid) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$
  select v.phone from public.customers c
  join public.customer_verified_contacts v on v.cpf=c.cpf and v.phone ~ '^[1-9][0-9]{9,10}$'
    and v.phone=regexp_replace(regexp_replace(c.phone,'\D','','g'),'^55([0-9]{10,11})$','\1')
  join lateral (select e.allowed,e.consent_version from private.customer_repurchase_consent_events e
    where e.customer_id=c.id and e.store_id=c.store_id order by e.revision desc limit 1) latest
    on latest.allowed and latest.consent_version=1
  where c.id=p_customer_id and c.store_id=p_store_id and c.archived_at is null and c.full_name<>'Titular anonimizado'
    and not private.contact_channel_blocked(c.cpf,'all')
    and not exists(select 1 from public.customer_verified_contacts other where other.phone=v.phone and other.cpf<>v.cpf)
$_$;
