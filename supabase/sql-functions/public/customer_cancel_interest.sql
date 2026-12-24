CREATE OR REPLACE FUNCTION public.customer_cancel_interest(p_token text, p_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return false; end if;
  update public.customer_purchase_interests set stage='cancelled',updated_at=now() where id=p_id and cpf=v_cpf and stage in ('saved','contacted','quoted');
  return found;
end; $$;
