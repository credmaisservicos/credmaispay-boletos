CREATE OR REPLACE FUNCTION private.manage_customer_registration(p_id uuid, p_action text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.customers;
begin
  select * into v from public.customers where id = p_id and private.crm_can_customer(id) for update;
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'customer access denied' using errcode = '42501'; end if;
  if p_action = 'delete' then
    if exists (select 1 from public.applications where customer_id = v.id)
      or exists (select 1 from public.store_customer_notes where customer_id = v.id)
      or exists (select 1 from public.store_customer_tags where customer_id = v.id)
      or exists (select 1 from public.customer_references where customer_id = v.id)
      or private.crm_contact_locked(v.cpf) then raise exception 'customer has history; archive instead' using errcode = '55000'; end if;
    delete from public.customers where id = v.id;
  elsif p_action in ('archive','restore') then
    update public.customers set archived_at = case when p_action = 'archive' then coalesce(archived_at,now()) else null end where id = v.id;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
    values (v.store_id, (select auth.uid()), 'customer.' || p_action, jsonb_build_object('customer_id',v.id));
end; $$;
