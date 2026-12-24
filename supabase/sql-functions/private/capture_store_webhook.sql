CREATE OR REPLACE FUNCTION private.capture_store_webhook() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  case tg_table_name
    when 'applications' then perform private.enqueue_store_webhook(new.store_id,
      case new.status when 'approved' then 'solicitacao.aprovada' else 'solicitacao.recusada' end,
      jsonb_build_object('application_id',new.id,'protocol',new.protocol));
    when 'sale_contracts' then perform private.enqueue_store_webhook(new.store_id,'contrato.aceito',jsonb_build_object('sale_id',new.sale_id));
    when 'installments' then perform private.enqueue_store_webhook(new.store_id,
      case tg_argv[0] when 'boleto' then 'boleto.emitido' else 'parcela.paga' end,
      jsonb_build_object('sale_id',new.sale_id,'installment_id',new.id));
    when 'store_payouts' then perform private.enqueue_store_webhook(new.store_id,'antecipacao.enviada',jsonb_build_object('sale_id',new.sale_id,'advance_id',new.id));
  end case;
  return null;
end;
$$;
