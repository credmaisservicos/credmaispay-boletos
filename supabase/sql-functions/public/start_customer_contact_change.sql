CREATE OR REPLACE FUNCTION public.start_customer_contact_change(p_id uuid, p_token text, p_actor uuid, p_channel text, p_value text, p_code_hash text, p_old_code_hash text, p_recovery_token_hash text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_cpf text; v public.customers; v_change public.customer_contact_changes; v_old jsonb; v_session text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_channel not in ('phone','email') or p_channel is null or coalesce(p_code_hash,'') !~ '^[0-9a-f]{64}$'
    or (p_channel = 'phone' and coalesce(p_value,'') !~ '^[0-9]{10,11}$')
    or (p_channel = 'email' and (length(coalesce(p_value,'')) not between 3 and 254 or private.usable_customer_email(p_value) is distinct from p_value)) then return jsonb_build_object('status','invalid'); end if;
  if p_actor is not null then
    if coalesce(p_recovery_token_hash,'') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','invalid'); end if;
    select * into v_change from public.customer_contact_changes where id = p_id and actor_id = p_actor and status = 'authorized' and expires_at > now();
    if not found or not exists(select 1 from public.user_memberships where user_id = p_actor and active and role = 'operator' and operator_role = 'admin') then return jsonb_build_object('status','denied'); end if;
    v_cpf := v_change.cpf;
  else
    if coalesce(p_token,'') !~ '^[A-Za-z0-9_-]{43}$' or coalesce(p_old_code_hash,'') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','denied'); end if;
    v_session := encode(extensions.digest(p_token,'sha256'),'hex');
    select cpf into v_cpf from public.customer_sessions where token_hash = v_session and revoked_at is null and expires_at > now();
    if v_cpf is null then return jsonb_build_object('status','denied'); end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  if p_actor is null and private.customer_session_cpf(p_token) is distinct from v_cpf then return jsonb_build_object('status','denied'); end if;
  if p_actor is not null then
    perform 1 from public.customer_contact_changes where id = p_id and actor_id = p_actor and status = 'authorized' and expires_at > now() for update;
    if not found then return jsonb_build_object('status','denied'); end if;
  end if;
  select * into v from public.customers where cpf = v_cpf order by created_at desc, id limit 1;
  if not found then return jsonb_build_object('status','denied'); end if;
  if exists(select 1 from public.customer_contact_changes where cpf = v_cpf and prepared_at > now() - interval '1 minute') then return jsonb_build_object('status','cooldown'); end if;
  -- A provider timeout may have delivered a code. Cancellation never resets its resend hold.
  if exists(select 1 from public.customer_contact_changes where cpf = v_cpf and prepared_at is not null and delivery <> 'accepted' and expires_at > now()) then return jsonb_build_object('status','unresolved'); end if;
  if (select count(*) from public.customer_contact_changes where cpf = v_cpf and prepared_at > now() - interval '1 hour') >= 3 then return jsonb_build_object('status','too_many'); end if;
  select coalesce(jsonb_agg(x.item), '[]'::jsonb) into v_old from (
    select distinct jsonb_build_object('phone',regexp_replace(c.phone,'\D','','g'),'email',lower(private.usable_customer_email(c.email))) item from public.customers c where c.cpf = v_cpf
  ) x;
  if not exists(select 1 from public.customers c where c.cpf = v_cpf and case when p_channel = 'phone' then regexp_replace(c.phone,'\D','','g') else lower(trim(c.email)) end is distinct from p_value) then return jsonb_build_object('status','unchanged'); end if;
  if p_actor is null and not exists(select 1 from public.customers c where c.cpf = v_cpf and
    case when p_channel = 'phone' then regexp_replace(c.phone,'\D','','g') ~ '^[0-9]{10,11}$' else private.usable_customer_email(c.email) is not null end) then return jsonb_build_object('status','recovery_required'); end if;
  update public.customer_contact_changes set status = 'cancelled', finished_at = now() where cpf = v_cpf and status = 'active';
  if p_actor is null then
    insert into public.customer_contact_changes(id,cpf,customer_id,session_hash,channel,new_value,code_hash,old_code_hash,old_contacts,status,prepared_at,expires_at)
      values(p_id,v_cpf,v.id,v_session,p_channel,p_value,p_code_hash,p_old_code_hash,v_old,'active',now(),now() + interval '10 minutes');
  else
    update public.customer_contact_changes set channel = p_channel,new_value = p_value,code_hash = p_code_hash,recovery_token_hash = p_recovery_token_hash,old_contacts = v_old,status = 'active',prepared_at = now(),expires_at = now() + interval '10 minutes'
      where id = p_id and actor_id = p_actor and status = 'authorized' and expires_at > now();
    if not found then return jsonb_build_object('status','denied'); end if;
  end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v.store_id,p_actor,'customer.contact_change_started',jsonb_build_object('change_id',p_id,'customer_id',v.id,'channel',p_channel,'session_id',
      (select id from public.customer_sessions where token_hash = v_session)));
  return jsonb_build_object('status','ok','id',p_id,'channel',p_channel,'new_value',p_value,'old_contacts',v_old,'expires_at',now() + interval '10 minutes','requires_old',p_actor is null);
end; $_$;
