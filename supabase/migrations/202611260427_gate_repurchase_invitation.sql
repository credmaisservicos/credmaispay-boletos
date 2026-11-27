create index customer_verified_contacts_phone_idx on public.customer_verified_contacts(phone) where phone is not null;

create function private.repurchase_verified_whatsapp(p_store_id uuid,p_customer_id uuid)
returns text language sql stable set search_path='' as $$
  select v.phone from public.customers c
  join public.customer_verified_contacts v on v.cpf=c.cpf and v.phone ~ '^[1-9][0-9]{9,10}$'
    and v.phone=regexp_replace(regexp_replace(c.phone,'\D','','g'),'^55([0-9]{10,11})$','\1')
  join lateral (select e.allowed,e.consent_version from private.customer_repurchase_consent_events e
    where e.customer_id=c.id and e.store_id=c.store_id order by e.revision desc limit 1) latest
    on latest.allowed and latest.consent_version=1
  where c.id=p_customer_id and c.store_id=p_store_id and c.archived_at is null and c.full_name<>'Titular anonimizado'
    and not private.contact_channel_blocked(c.cpf,'all')
    and not exists(select 1 from public.customer_verified_contacts other where other.phone=v.phone and other.cpf<>v.cpf)
$$;
revoke all on function private.repurchase_verified_whatsapp(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.store_repurchase_list()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_repurchase_unit();
begin
  return coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('contacted_at',r.contacted_at,
    'whatsapp_invite_available',private.repurchase_verified_whatsapp(v_store,c.customer_id) is not null)
    order by c.paid::numeric/c.total desc,c.last_sale_at desc,c.customer_id)
    from public.store_repurchase_candidates() c
    join public.customers p on p.id=c.customer_id and p.store_id=v_store and p.archived_at is null
    left join private.store_repurchase_contacts r on r.store_id=v_store and r.customer_id=c.customer_id),'[]'::jsonb);
end $$;

-- Resolve the verified recipient again when the staff member opens the individual invitation.
create function public.store_repurchase_invitation(p_customer_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_repurchase_unit(); v_phone text;
begin
  if public.store_access_terms_required() or not exists(select 1 from public.store_repurchase_candidates() c where c.customer_id=p_customer_id) then
    return null;
  end if;
  v_phone:=private.repurchase_verified_whatsapp(v_store,p_customer_id);
  if v_phone is null then return null; end if;
  return (select jsonb_build_object('phone',v_phone,'store_name',s.name) from public.stores s where s.id=v_store);
end $$;
revoke all on function public.store_repurchase_invitation(uuid) from public,anon,authenticated,service_role;
grant execute on function public.store_repurchase_invitation(uuid) to authenticated;

notify pgrst,'reload schema';
