CREATE OR REPLACE FUNCTION public.operator_update_customer_request(p_id uuid, p_assignee uuid, p_kind text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  perform private.assert_active_operator(p_assignee);
  if p_kind is not null and p_kind not in ('renegociacao', 'segunda_via', 'atualizar_dados', 'duvida', 'outro', 'mudar_vencimento', 'cancelamento', 'comprovante', 'golpe', 'nao_reconheco') then
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  update public.customer_requests set assignee_id = p_assignee, kind = coalesce(p_kind, kind) where id = p_id;
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
end$$;
