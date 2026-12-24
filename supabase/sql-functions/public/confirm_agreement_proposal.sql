CREATE OR REPLACE FUNCTION public.confirm_agreement_proposal(p_id uuid, p_reservation_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_proposal public.agreement_proposals;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_proposal from public.agreement_proposals where id = p_id and status = 'accepted' for update;
  if not found then raise exception 'proposal not accepted' using errcode = '22023'; end if;
  perform public.create_agreement(v_proposal.sale_id, v_proposal.installment_ids, v_proposal.discount_bps, v_proposal.entry_cents,
    v_proposal.installment_count, greatest(v_proposal.first_due_on, (now() at time zone 'America/Sao_Paulo')::date),
    coalesce(v_proposal.note, 'Acordo aceito pelo cliente no app'), (v_proposal.created_at at time zone 'America/Sao_Paulo')::date,p_reservation_id);
  update public.agreement_proposals set status = 'done' where id = p_id;
end;
$$;
