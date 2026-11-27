-- requires: store-delivery-isolation.sql
do $$
declare
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_sale uuid := current_setting('qa.delivery.sale_a')::uuid;
  v_owner uuid := current_setting('qa.delivery.user_a')::uuid;
  v_expired text := repeat('A',43);
  v_active text := repeat('B',43);
  v_revoked text := repeat('C',43);
begin
  update public.stores set whatsapp='11980007000',phone='11980007001' where id=v_store;
  insert into public.customer_portal_links(store_id,sale_id,token_hash,created_by,expires_at,revoked_at)
  select v_store,v_sale,encode(extensions.digest(link.token,'sha256'),'hex'),v_owner,link.expires_at,link.revoked_at
  from (values
    (v_expired,now()-interval '1 day',null),
    (v_active,now()+interval '1 day',null),
    (v_revoked,now()-interval '1 day',now())
  ) link(token,expires_at,revoked_at);
  set local role anon;
  if public.expired_portal_store_contact(v_expired) is distinct from '{"whatsapp":"5511980007000"}'::jsonb
    or public.expired_portal_store_contact(v_active) is not null
    or public.expired_portal_store_contact(v_revoked) is not null
    or public.expired_portal_store_contact(repeat('D',43)) is not null
    or public.expired_portal_store_contact('short') is not null then
    raise exception 'expired link disclosed anything beyond the authorized store contact';
  end if;
  reset role;
  update public.stores set whatsapp=null where id=v_store;
  set local role anon;
  if public.expired_portal_store_contact(v_expired) is distinct from '{"whatsapp":null}'::jsonb then
    raise exception 'missing commercial WhatsApp fell back to another phone';
  end if;
  reset role;
  update public.stores set active=false where id=v_store;
  set local role anon;
  if public.expired_portal_store_contact(v_expired) is not null then
    raise exception 'inactive store contact was exposed';
  end if;
  reset role;
end;
$$;
