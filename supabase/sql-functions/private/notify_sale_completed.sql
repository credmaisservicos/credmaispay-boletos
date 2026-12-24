CREATE OR REPLACE FUNCTION private.notify_sale_completed() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.notify_operators(new.store_id, 'sale.completed', '/operador/solicitacoes/' || new.application_id, new.application_id,
    jsonb_build_object('amount_cents', new.sale_amount_cents, 'installments', new.installment_count));
  return new;
end; $$;
