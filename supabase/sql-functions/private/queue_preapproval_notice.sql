CREATE OR REPLACE FUNCTION private.queue_preapproval_notice() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.customer_notices (cpf, kind, details)
  values (new.cpf, 'preapproval', jsonb_build_object('amount_cents', new.amount_cents, 'max_installments', new.max_installments, 'valid_until', new.valid_until));
  return new;
end; $$;
