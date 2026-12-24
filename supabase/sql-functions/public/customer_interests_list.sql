CREATE OR REPLACE FUNCTION public.customer_interests_list(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (select i.id,i.store_id,s.name as store_name,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at from public.customer_purchase_interests i join public.stores s on s.id=i.store_id where i.cpf=v_cpf order by i.created_at desc limit 200) x),'[]'::jsonb);
end; $$;
