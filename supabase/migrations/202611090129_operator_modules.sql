-- Operational records only: no payment, payout, store activation or invitation is created here.
create table public.operator_expenses (
 id uuid primary key default gen_random_uuid(),
 competence date not null check (competence = date_trunc('month',competence)::date and competence between '0001-01-01'::date and '9999-12-01'::date),
 category text not null check (category in ('administrativo','pessoal','tecnologia','comercial','tributos','outras_tarifas','outros')),
 description text not null check (length(trim(description)) between 3 and 300),
 amount_cents bigint not null check (amount_cents between 1 and 99999999999),
 status text not null check (status in ('planned','paid','cancelled')),
 created_by uuid not null references auth.users(id),
 updated_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index operator_expenses_month_idx on public.operator_expenses(competence,id);
alter table public.operator_expenses enable row level security;
revoke all on public.operator_expenses from public,anon,authenticated;
grant select on public.operator_expenses to authenticated;
create policy operator_expenses_finance on public.operator_expenses for select to authenticated using ((select private.operator_can('finance')));

create table public.operator_prospects (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(trim(name)) between 2 and 120),
 contact text not null check (length(trim(contact)) between 3 and 200),
 owner_id uuid not null references public.user_memberships(user_id),
 stage text not null check (stage in ('new','contacted','negotiating','forwarded','closed','lost')),
 next_contact_on date check (next_contact_on between '0001-01-01'::date and '9999-12-31'::date),
 notes text not null default '' check (length(notes)<=2000),
 created_by uuid not null references auth.users(id), updated_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index operator_prospects_return_idx on public.operator_prospects(next_contact_on,id);
create index operator_prospects_owner_idx on public.operator_prospects(owner_id);
alter table public.operator_prospects enable row level security;
revoke all on public.operator_prospects from public,anon,authenticated;
grant select on public.operator_prospects to authenticated;
create policy operator_prospects_admin on public.operator_prospects for select to authenticated using ((select private.operator_can('admin')));

create function public.save_operator_expense(p_id uuid,p_month date,p_category text,p_description text,p_amount bigint,p_status text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; begin
 if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
 if p_id is null then
  insert into public.operator_expenses(competence,category,description,amount_cents,status,created_by,updated_by)
  values(p_month,p_category,trim(p_description),p_amount,p_status,auth.uid(),auth.uid()) returning id into v_id;
 else
  update public.operator_expenses set competence=p_month,category=p_category,description=trim(p_description),amount_cents=p_amount,status=p_status,updated_by=auth.uid(),updated_at=now()
  where id=p_id returning id into v_id;
  if v_id is null then raise exception 'expense not found' using errcode='22023'; end if;
 end if;
 insert into public.audit_events(store_id,actor_id,event_type,details) values(null,auth.uid(),'operator.expense_saved',jsonb_build_object('expense_id',v_id,'amount_cents',p_amount,'status',p_status));
 return v_id;
end $$;
revoke all on function public.save_operator_expense(uuid,date,text,text,bigint,text) from public,anon;
grant execute on function public.save_operator_expense(uuid,date,text,text,bigint,text) to authenticated;

create function public.save_operator_prospect(p_id uuid,p_name text,p_contact text,p_owner uuid,p_stage text,p_next date,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; begin
 if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
 -- Only administrators hold the commercial capability; assigning a lead cannot expand another role.
 perform 1 from public.user_memberships where user_id=p_owner and active and role='operator' and operator_role='admin' for share;
 if not found then raise exception 'active commercial owner required' using errcode='22023'; end if;
 if p_id is null then
  insert into public.operator_prospects(name,contact,owner_id,stage,next_contact_on,notes,created_by,updated_by)
  values(trim(p_name),trim(p_contact),p_owner,p_stage,p_next,coalesce(trim(p_notes),''),auth.uid(),auth.uid()) returning id into v_id;
 else
  update public.operator_prospects set name=trim(p_name),contact=trim(p_contact),owner_id=p_owner,stage=p_stage,next_contact_on=p_next,notes=coalesce(trim(p_notes),''),updated_by=auth.uid(),updated_at=now()
  where id=p_id returning id into v_id;
  if v_id is null then raise exception 'prospect not found' using errcode='22023'; end if;
 end if;
 insert into public.audit_events(store_id,actor_id,event_type,details) values(null,auth.uid(),'operator.prospect_saved',jsonb_build_object('prospect_id',v_id,'stage',p_stage,'owner_id',p_owner));
 return v_id;
end $$;
revoke all on function public.save_operator_prospect(uuid,text,text,uuid,text,date,text) from public,anon;
grant execute on function public.save_operator_prospect(uuid,text,text,uuid,text,date,text) to authenticated;

-- Freeze the first observed completed transfer fee; webhook replays cannot move its month or duplicate it.
alter table public.asaas_operations
 add column transfer_fee_cents bigint check(transfer_fee_cents between 0 and 99999999999),
 add column transfer_fee_recorded_at timestamptz,
 add constraint asaas_transfer_fee_pair check ((transfer_fee_cents is null)=(transfer_fee_recorded_at is null));
create function private.freeze_asaas_transfer_fee()
returns trigger language plpgsql set search_path='' as $$
begin
 if TG_OP='UPDATE' and old.transfer_fee_recorded_at is not null then
  new.transfer_fee_cents:=old.transfer_fee_cents;
  new.transfer_fee_recorded_at:=old.transfer_fee_recorded_at;
 else
  new.transfer_fee_cents:=null; new.transfer_fee_recorded_at:=null;
  if new.kind='transfer' and new.result->>'remoteStatus'='DONE'
   and coalesce(new.result->>'transferFeeCents','') ~ '^[0-9]{1,11}$' then
   new.transfer_fee_cents:=(new.result->>'transferFeeCents')::bigint;
   new.transfer_fee_recorded_at:=now();
  end if;
 end if;
 return new;
end $$;
revoke all on function private.freeze_asaas_transfer_fee() from public,anon,authenticated;
create trigger asaas_transfer_fee_freeze before insert or update on public.asaas_operations
 for each row execute function private.freeze_asaas_transfer_fee();
update public.asaas_operations set result=result where kind='transfer' and result->>'remoteStatus'='DONE';

create function public.operator_treasury_summary(p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_from timestamptz; v_to timestamptz; begin
 if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date or p_month not between '0001-01-01'::date and '9999-12-01'::date then raise exception 'invalid month' using errcode='22023'; end if;
 v_from:=p_month::timestamp at time zone 'America/Sao_Paulo';
 v_to:=(p_month+interval '1 month')::timestamp at time zone 'America/Sao_Paulo';
 return jsonb_build_object(
  'received_cents',(select coalesce(sum(gross_cents),0) from public.asaas_receipts where environment='production' and received_at>=v_from and received_at<v_to),
  'net_cents',(select coalesce(sum(net_cents),0) from public.asaas_receipts where environment='production' and received_at>=v_from and received_at<v_to),
  'receipt_fees_cents',(select coalesce(sum(fee_cents),0) from public.asaas_receipts where environment='production' and received_at>=v_from and received_at<v_to),
  'transfer_fees_cents',(select coalesce(sum(transfer_fee_cents),0) from public.asaas_operations where environment='production' and transfer_fee_recorded_at>=v_from and transfer_fee_recorded_at<v_to),
  'fees_cents',(select coalesce(sum(fee_cents),0) from public.asaas_receipts where environment='production' and received_at>=v_from and received_at<v_to)
   +(select coalesce(sum(transfer_fee_cents),0) from public.asaas_operations where environment='production' and transfer_fee_recorded_at>=v_from and transfer_fee_recorded_at<v_to),
  'committed_payouts_cents',(select coalesce(sum(amount_cents),0) from public.store_payouts where status in ('pending','processing','failed')),
  'pending_operations',(select count(*) from public.asaas_operations where environment='production' and state in ('creating','uncertain')),
  'pending_transfers',(select count(*) from public.asaas_operations where environment='production' and kind='transfer' and state in ('creating','created','uncertain')),
  'charges_cents',(select coalesce(sum(amount_cents),0) from public.asaas_operations o where environment='production' and kind='charge' and state='created' and not exists(select 1 from public.asaas_receipts r where r.operation_id=o.id)),
  'expenses_paid_cents',(select coalesce(sum(amount_cents),0) from public.operator_expenses where competence=p_month and status='paid'),
  'expenses_planned_cents',(select coalesce(sum(amount_cents),0) from public.operator_expenses where competence=p_month and status='planned')
 );
end $$;
revoke all on function public.operator_treasury_summary(date) from public,anon;
grant execute on function public.operator_treasury_summary(date) to authenticated;
