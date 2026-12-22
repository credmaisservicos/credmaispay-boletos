-- requires: dual-manual-payment-writeoff.sql

do $$
begin
  if not exists (
    select 1 from public.agreement_installments
    where id = current_setting('qa.payments.agreement_item')::uuid
      and status = 'open'
      and paid_method = 'manual'
      and payment_version >= 1
  ) then
    raise exception 'manual agreement payment did not preserve reversal metadata';
  end if;
end;
$$;
