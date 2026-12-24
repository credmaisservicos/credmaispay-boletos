CREATE OR REPLACE FUNCTION public.customer_answer_agreement_proposal(p_token text, p_id uuid, p_accept boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token); v_proposal public.agreement_proposals; v_app uuid; v_name text;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  select p.* into v_proposal from public.agreement_proposals p join public.sales s on s.id = p.sale_id join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where p.id = p_id and c.cpf = v_cpf for update of p;
  if not found then return 'not_found'; end if;
  if v_proposal.status <> 'pending' or v_proposal.expires_at <= now() then return 'expired'; end if;
  update public.agreement_proposals set status = case when p_accept then 'accepted' else 'rejected' end, answered_at = now() where id = p_id;
  select s.application_id, c.full_name into v_app, v_name from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = v_proposal.sale_id;
  if p_accept then
    perform private.notify_operators(v_proposal.store_id, 'agreement.proposal_accepted', '/operador/solicitacoes/' || v_app, v_app, jsonb_build_object('name', v_name));
  end if;
  return case when p_accept then 'accepted' else 'rejected' end;
end; $$;
