CREATE OR REPLACE FUNCTION public.open_payout_dispute(p_payout_id uuid, p_reason text, p_expected_cents bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
