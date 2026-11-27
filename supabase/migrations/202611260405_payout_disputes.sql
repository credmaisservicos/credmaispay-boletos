alter table public.support_tickets
  add column payout_dispute_expected_cents bigint,
  add constraint support_payout_dispute_shape check (payout_dispute_expected_cents is null
    or (payout_dispute_expected_cents between 0 and 99999999999 and payout_id is not null and not opened_by_operator));

create unique index support_payout_dispute_unique on public.support_tickets(payout_id)
  where payout_dispute_expected_cents is not null;

-- Reuse the visible parent of the conversation for messages, files, history and internal notes.
create policy support_payout_dispute_read on public.support_tickets as restrictive for select to authenticated
  using (payout_dispute_expected_cents is null or not (select private.is_operator()) or (select private.operator_can('finance')));
alter policy support_messages_staff_capability on public.support_messages
  using (exists (select 1 from public.support_tickets t where t.id=ticket_id));
alter policy support_attachments_staff_capability on public.support_attachments
  using (exists (select 1 from public.support_tickets t where t.id=ticket_id));
alter policy support_ticket_events_staff_capability on public.support_ticket_events
  using (exists (select 1 from public.support_tickets t where t.id=ticket_id));
create policy operator_internal_notes_visible_ticket on public.operator_internal_notes as restrictive for select to authenticated
  using (entity<>'support_ticket' or exists(select 1 from public.support_tickets t where t.id=entity_id));
create policy operator_internal_notes_writable_ticket on public.operator_internal_notes as restrictive for insert to authenticated
  with check (entity<>'support_ticket' or exists(select 1 from public.support_tickets t where t.id=entity_id));
create policy audit_payout_dispute_read on public.audit_events as restrictive for select to authenticated
  using (event_type<>'payout.disputed' or (select private.operator_can('finance')) or (
    store_id=(select private.current_store_id()) and (select private.store_can('repasses_ler')) and (select private.store_can('suporte_ler'))
  ));

create function private.guard_payout_dispute_workflow()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.payout_dispute_expected_cents is null then return new; end if;
  if (select auth.role())='authenticated' and (select private.is_operator()) and not (select private.operator_can('finance')) then
    raise exception 'finance access required for the dispute' using errcode='42501';
  end if;
  if (new.payout_id,new.payout_dispute_expected_cents) is distinct from (old.payout_id,old.payout_dispute_expected_cents) then
    raise exception 'payout dispute evidence is immutable' using errcode='22023';
  end if;
  if new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null and not exists(
    select 1 from public.user_memberships m where m.user_id=new.assignee_id and m.active and m.role='operator'
      and m.operator_role in ('admin','finance')
  ) then raise exception 'the dispute assignee must have finance access' using errcode='42501'; end if;
  return new;
end;
$$;

create trigger guard_payout_dispute_workflow before update on public.support_tickets
for each row execute function private.guard_payout_dispute_workflow();

create or replace function private.notify_operators(p_store_id uuid,p_event text,p_href text,p_application_id uuid,p_details jsonb)
returns void language sql security definer set search_path='' as $$
  insert into public.user_notifications(user_id,store_id,application_id,event_type,href,details)
  select m.user_id,p_store_id,p_application_id,p_event,p_href,coalesce(p_details,'{}'::jsonb)
  from public.user_memberships m where m.role='operator' and m.active and (
    m.operator_role in ('admin','finance') or not exists(
      select 1 from public.support_tickets t where p_event='support.message' and p_href ~ '^/operador/suporte/[0-9a-f-]{36}$'
        and t.id::text=right(p_href,36) and t.store_id=p_store_id and t.payout_dispute_expected_cents is not null
    )
  );
$$;

create function public.open_payout_dispute(p_payout_id uuid,p_reason text,p_expected_cents bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_actor uuid:=(select auth.uid());
  v_payout public.store_payouts;
  v_ticket uuid;
  v_subject constant text:='Contestação de antecipação';
begin
  if v_store is null or v_actor is null or not (select private.store_can('suporte_ler')) or not (select private.store_can('suporte_editar'))
    or not (select private.store_can('repasses_ler')) then raise exception 'payout dispute access required' using errcode='42501'; end if;
  if p_expected_cents is null or p_expected_cents not between 0 and 99999999999
    or p_reason is null or length(btrim(p_reason)) not between 5 and 4000 then raise exception 'invalid payout dispute' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('support-open:'||v_store::text,0));
  select * into v_payout from public.store_payouts where id=p_payout_id and store_id=v_store;
  if not found then raise exception 'payout unavailable' using errcode='42501'; end if;
  select id into v_ticket from public.support_tickets where payout_id=p_payout_id and store_id=v_store and payout_dispute_expected_cents is not null;
  if found then return jsonb_build_object('id',v_ticket,'created',false); end if;
  if (select count(*) from public.support_tickets where store_id=v_store and status<>'closed')>=30 then
    raise exception 'too many open tickets' using errcode='54000';
  end if;

  insert into public.support_tickets(store_id,payout_id,payout_dispute_expected_cents,subject,status,opened_by_operator,created_by,category)
  values(v_store,v_payout.id,p_expected_cents,v_subject,'open',false,v_actor,'antecipacao') returning id into v_ticket;
  insert into public.support_messages(ticket_id,store_id,author_id,from_operator,body)
  values(v_ticket,v_store,v_actor,false,btrim(p_reason));
  perform private.notify_operators(v_store,'support.message','/operador/suporte/'||v_ticket,null,jsonb_build_object('subject',v_subject,'opened',true));
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'payout.disputed',jsonb_build_object('ticket_id',v_ticket,'payout_id',v_payout.id,
    'registered_cents',v_payout.amount_cents,'expected_cents',p_expected_cents));
  return jsonb_build_object('id',v_ticket,'created',true);
end;
$$;

revoke all on function private.guard_payout_dispute_workflow(),public.open_payout_dispute(uuid,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.open_payout_dispute(uuid,text,bigint) to authenticated;
notify pgrst,'reload schema';
