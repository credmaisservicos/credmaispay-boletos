-- Fixes from the 27/11 review that were still open, rewritten on top of the current definitions.

-- 1. Unit copies of notifications: a NULL application_id never matched "=", so people who already received the
--    original row got a second copy. A notice addressed to an administrator of the unit is not copied to staff.
create or replace function private.copy_notifications_to_unit_links()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Copies are made with this flag set, so they do not fire the trigger again (trigger depth cannot be used: the
  -- original rows are often inserted by other triggers).
  if coalesce(current_setting('app.unit_copy', true), '') = '1' then return null; end if;
  perform set_config('app.unit_copy', '1', true);
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  select distinct on (l.user_id, n.store_id, n.application_id, n.event_type)
    l.user_id, n.store_id, n.application_id, n.event_type, n.href, n.details
  from new_rows n
  join public.user_memberships mn on mn.user_id = n.user_id and mn.role in ('store_admin', 'store_staff')
  join public.store_branch_access l on l.store_id = n.store_id
  join public.user_memberships ml on ml.user_id = l.user_id and ml.active and ml.role in ('store_admin', 'store_staff')
    and ml.store_id is distinct from n.store_id
  where not (l.role = 'store_staff' and coalesce(case when mn.store_id = n.store_id then mn.role end,
      (select b.role from public.store_branch_access b where b.user_id = n.user_id and b.store_id = n.store_id)) = 'store_admin')
    and not exists (
    select 1 from new_rows x
    where x.user_id = l.user_id and x.store_id = n.store_id and x.application_id is not distinct from n.application_id
      and x.event_type = n.event_type)
  order by l.user_id, n.store_id, n.application_id, n.event_type;
  perform set_config('app.unit_copy', '', true);
  return null;
end; $$;

-- People of a unit with one of the roles: direct members plus active accounts linked to it.
create function private.unit_people(p_store uuid, p_roles text[])
returns table (user_id uuid) language sql stable security definer set search_path = '' as $$
  select m.user_id from public.user_memberships m
  where m.store_id = p_store and m.active and m.role = any(p_roles)
  union
  select b.user_id from public.store_branch_access b
  join public.user_memberships m on m.user_id = b.user_id and m.active and m.role in ('store_admin', 'store_staff')
  where b.store_id = p_store and b.role = any(p_roles)
$$;
revoke all on function private.unit_people(uuid, text[]) from public, anon, authenticated, service_role;

-- 2. Setup fee block warnings reach the admins of the unit, including a unit whose admin only has a link.
create or replace function public.claim_store_fee_warnings()
returns table(fee_id uuid, store_id uuid, store_name text, amount_cents bigint, block_on date, days_before integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
  with due as (
    select f.id, f.store_id, f.amount_cents,
           greatest(f.due_on, (f.created_at at time zone 'America/Sao_Paulo')::date) + s.setup_block_days + 1 as block_on
    from public.store_fees f
    cross join public.platform_settings s
    join public.stores st on st.id = f.store_id
    where s.singleton and f.kind = 'setup' and f.status = 'open' and st.active
  ), inserted as (
    insert into public.store_fee_warnings (fee_id, days_before, store_id, block_on)
    select d.id, (d.block_on - v_today)::smallint, d.store_id, d.block_on
    from due d
    where d.block_on - v_today in (1, 5)
      and not exists (select 1 from public.store_controls c where c.store_id = d.store_id and c.unblocked_until >= d.block_on)
    on conflict do nothing
    returning fee_id, days_before, store_id, block_on
  ), notified as (
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
    select p.user_id, i.store_id, 'fee.block_warning', '/loja/mensalidade',
      jsonb_build_object('block_on', i.block_on, 'days', i.days_before, 'amount_cents', f.amount_cents)
    from inserted i
    join public.store_fees f on f.id = i.fee_id
    cross join lateral private.unit_people(i.store_id, array['store_admin']) p
    returning 1
  )
  select i.fee_id, i.store_id, st.name, f.amount_cents, i.block_on, i.days_before::integer
  from inserted i
  join public.store_fees f on f.id = i.fee_id
  join public.stores st on st.id = i.store_id;
end;
$$;

-- 3. Expiring pre-approval reminders reach the team of the unit, links included.
create or replace function public.notify_expiring_preapprovals()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with due as (
    update public.cpf_preapprovals p set reminded_at = now()
    where p.revoked_at is null and p.reminded_at is null
      and p.valid_until between (now() at time zone 'America/Sao_Paulo')::date and (now() at time zone 'America/Sao_Paulo')::date + 7
    returning p.cpf, p.amount_cents, p.valid_until
  ), target as (
    select d.*, (select a.store_id from public.applications a join public.customers c on c.id = a.customer_id
                 where c.cpf = d.cpf order by a.created_at desc limit 1) store_id
    from due d
  ), inserted as (
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
    select p.user_id, t.store_id, 'preapproval.expiring', '/loja/recompra',
           jsonb_build_object('amount_cents', t.amount_cents, 'valid_until', t.valid_until)
    from target t cross join lateral private.unit_people(t.store_id, array['store_admin', 'store_staff']) p
    where t.store_id is not null
    returning 1
  ) select count(*) into v_count from inserted;
  return v_count;
end$$;

-- 4. Team e-mails and transfers of the unit include the people linked to it.
create or replace function public.store_member_emails(p_store_id uuid)
returns table(user_id uuid, email text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not ((select private.is_operator())
    or ((select private.is_store_admin()) and p_store_id = (select private.current_store_id()))) then
    raise exception 'access denied' using errcode = '42501';
  end if;

  return query
  select membership.user_id, users.email::text
  from public.user_memberships as membership
  join auth.users as users on users.id = membership.user_id
  where membership.store_id = p_store_id
    or (membership.active and exists (select 1 from public.store_branch_access b where b.user_id = membership.user_id and b.store_id = p_store_id));
end;
$$;

create or replace function public.store_member_access(p_store_id uuid)
returns table(user_id uuid, email text, invited_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not ((select private.is_operator())
    or ((select private.is_store_admin()) and p_store_id = (select private.current_store_id()))) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  return query
  select m.user_id, u.email::text, u.invited_at, u.last_sign_in_at
  from public.user_memberships as m
  join auth.users as u on u.id = m.user_id
  where m.store_id = p_store_id
    or (m.active and exists (select 1 from public.store_branch_access b where b.user_id = m.user_id and b.store_id = p_store_id));
end;
$$;

create or replace function public.transfer_application(p_application_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_app public.applications;
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id and store_id = v_store for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from private.unit_people(v_store, array['store_admin', 'store_staff']) p where p.user_id = p_user_id) then
    raise exception 'invalid user' using errcode = '22023';
  end if;
  update public.applications set created_by = p_user_id, updated_at = now() where id = v_app.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_app.id, (select auth.uid()), 'application.transferred', jsonb_build_object('from', v_app.created_by, 'to', p_user_id));
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  values (p_user_id, v_store, v_app.id, 'application.transferred', '/loja/solicitacoes/' || v_app.id, jsonb_build_object('protocol', v_app.protocol));
end; $$;

-- 5. The definer helper answers for any sale id; only the definer guards call it (the public invoker version stays).
revoke all on function private.sale_cancel_blocker(uuid) from public, anon, authenticated;

-- 6. Capacity snapshots keep the analysis history: no edits and no direct deletes (removing the application still cascades).
create function private.capacity_snapshots_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'capacity snapshots are append-only' using errcode = '55000';
end; $$;
create trigger capacity_snapshots_immutable before update or delete on public.application_capacity_snapshots
  for each row execute function private.capacity_snapshots_immutable();

-- 7. Renegotiation: an entry received by the store (store_pix) is owed by the store, not by the customer.
CREATE OR REPLACE FUNCTION public.customer_renegotiation(p_token text, p_sale_id uuid, p_entry bigint, p_count integer, p_capacity bigint, p_submit boolean DEFAULT false, p_expected_total bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cpf text:=private.customer_session_cpf(p_token); v_sale public.sales; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
 v_total bigint; v_left bigint; v_count integer; v_values bigint[]; v_request text; v_existing uuid; v_message text;
begin
 if v_cpf is null then return jsonb_build_object('error','invalid_session'); end if;
 select s.* into v_sale from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
 where s.id=p_sale_id and c.cpf=v_cpf and s.status='active' for update of s;
 if not found then return jsonb_build_object('error','invalid'); end if;
 v_total:=case when v_sale.entry_status='pending' and v_sale.entry_charge_method is distinct from 'store_pix' then v_sale.entry_cents else 0 end;
 select v_total+coalesce(sum(i.amount_cents+private.late_charges_cents(v_sale.id, i.amount_cents,i.due_on,v_today)),0) into v_total
 from public.installments i where i.sale_id=v_sale.id and i.status not in('paid','cancelled') and i.agreement_id is null;
 select v_total+coalesce(sum(i.amount_cents+private.late_charges_cents(v_sale.id, i.amount_cents,i.due_on,v_today)),0) into v_total
 from public.agreement_installments i join public.agreements a on a.id=i.agreement_id
 where a.sale_id=v_sale.id and a.status='active' and i.status='open';
 if p_entry is null or p_count is null or p_capacity is null or v_total<1 or p_entry<0 or p_entry>=v_total or p_count<0 or p_count>48 or p_capacity<0 then return jsonb_build_object('error','invalid'); end if;
 v_left:=v_total-p_entry;
 v_count:=case when p_count>0 then p_count when p_capacity>0 then least(49,ceil(v_left::numeric/p_capacity))::integer else 0 end;
 if v_count<1 or v_count>48 or v_count>v_left then return jsonb_build_object('error','invalid');end if;
 select array_agg(v_left/v_count+case when n<=v_left%v_count then 1 else 0 end order by n) into v_values from generate_series(1,v_count) n;
 if p_capacity>0 and v_values[1]>p_capacity then return jsonb_build_object('error','invalid');end if;
 if p_submit then
  if p_expected_total is distinct from v_total then return jsonb_build_object('error','changed');end if;
  select r.id into v_existing from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id
   where q.sale_id=v_sale.id and r.cpf=v_cpf and r.status in('open','answered') order by r.created_at desc limit 1;
  if v_existing is not null then return jsonb_build_object('request_id',v_existing,'duplicate',true);end if;
  v_message:=format('Proposta de renegociação para análise humana. Dívida consultada: %s centavos. Entrada: %s centavos. Parcelas mensais em centavos: %s. Total sem desconto: %s centavos. Simulação sem aceite e sem alteração da dívida.',v_total,p_entry,array_to_string(v_values,', '),v_total);
  v_request:=public.customer_create_request(p_token,'renegociacao',v_sale.id,v_message);
  if v_request !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error',v_request);end if;
  insert into public.customer_renegotiation_requests(request_id,sale_id,total_cents,entry_cents,installment_cents) values(v_request::uuid,v_sale.id,v_total,p_entry,v_values);
  return jsonb_build_object('request_id',v_request);
 end if;
 return jsonb_build_object('total_cents',v_total,'entry_cents',p_entry,'installments',v_values,'as_of',v_today);
end $function$;
