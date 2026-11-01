-- Live notices: operators learn when a store completes a sale (boletos to issue); store and operators
-- learn when the customer accepts the contract.
alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type in (
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message', 'store.payout_changed', 'document.flagged', 'collection.promise_broken', 'upload.received',
  'sale.completed', 'contract.accepted'
));

create function private.notify_sale_completed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify_operators(new.store_id, 'sale.completed', '/operador/solicitacoes/' || new.application_id, new.application_id,
    jsonb_build_object('amount_cents', new.sale_amount_cents, 'installments', new.installment_count));
  return new;
end; $$;
revoke all on function private.notify_sale_completed() from public;
create trigger sales_notify_completed after insert on public.sales for each row execute function private.notify_sale_completed();

create function private.notify_contract_accepted()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_application uuid;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    select application_id into v_application from public.sales where id = new.sale_id;
    perform private.notify_store(new.store_id, 'contract.accepted', '/loja/solicitacoes/' || v_application, v_application, '{}'::jsonb);
    perform private.notify_operators(new.store_id, 'contract.accepted', '/operador/solicitacoes/' || v_application, v_application, '{}'::jsonb);
  end if;
  return new;
end; $$;
revoke all on function private.notify_contract_accepted() from public;
create trigger sale_contracts_notify_accepted after update of status on public.sale_contracts for each row execute function private.notify_contract_accepted();
