-- Keep manual agreement write-offs reversible after the dual-approval wrapper.
-- The inner legacy function settles the row but predates paid_method/payment_version;
-- stamp those fields only after the authenticated write has completed successfully.
create or replace function public.mark_agreement_installment_paid(
  p_id uuid, p_paid_on date, p_note text default null, p_received_cents bigint default null, p_reservation_id uuid default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.record_manual_payment('agreement_installment', p_id, p_paid_on, p_note, p_received_cents, p_reservation_id);
  update public.agreement_installments
  set paid_method = 'manual', payment_version = payment_version + 1
  where id = p_id and status = 'paid';
end;
$$;

revoke all on function public.mark_agreement_installment_paid(uuid,date,text,bigint,uuid) from public, anon;
grant execute on function public.mark_agreement_installment_paid(uuid,date,text,bigint,uuid) to authenticated;
notify pgrst, 'reload schema';
