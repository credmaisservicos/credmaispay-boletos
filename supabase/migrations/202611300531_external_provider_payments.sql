-- A Pix sent straight to the Asaas account key (or a charge made by hand in the Asaas panel) was listed in the
-- reconciliation as an unknown charge and raised a health alert, although it never came from the app. The webhook
-- now marks such payments (no app reference, no local operation, nothing settled) as external_payment: the event stays
-- logged for audit and leaves the reconciliation queue.
create function public.mark_external_provider_payment(p_provider text,p_event_id text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  update public.provider_webhook_events set outcome='external_payment'
  where provider=p_provider and event_id=p_event_id and outcome='unknown_charge';
  return found;
end;
$$;
revoke all on function public.mark_external_provider_payment(text,text) from public,anon,authenticated;
grant execute on function public.mark_external_provider_payment(text,text) to service_role;

-- The Pix of 30/11/2026 (R$ 372,00, no reference) confirmed in the Asaas panel as not coming from the app.
update public.provider_webhook_events set outcome='external_payment'
where provider='asaas' and charge_id='asaas:production:pay_0_emlnco26t1d701' and outcome='unknown_charge';
notify pgrst,'reload schema';
