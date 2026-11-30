-- Store integrations were not told when a boleto was issued or when an installment fell overdue.
-- boleto.emitido fires when an installment receives its boleto link; parcela.vencida is queued once per installment by
-- the store webhook routine for units with an active destination (only installments due in the last 30 days, so a new
-- destination is not flooded with old arrears).
alter table private.store_webhook_deliveries drop constraint store_webhook_deliveries_event_type_check;
alter table private.store_webhook_deliveries add constraint store_webhook_deliveries_event_type_check check (event_type in
  ('solicitacao.aprovada','solicitacao.recusada','contrato.aceito','parcela.paga','antecipacao.enviada','boleto.emitido','parcela.vencida'));

create or replace function private.capture_store_webhook()
returns trigger language plpgsql security definer set search_path='' as $$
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

create trigger installments_store_webhooks_boleto after update of boleto_url on public.installments
  for each row when (old.boleto_url is null and new.boleto_url is not null) execute function private.capture_store_webhook('boleto');

create table private.store_webhook_overdue_sent (
  installment_id uuid primary key references public.installments(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.store_webhook_overdue_sent enable row level security;
revoke all on private.store_webhook_overdue_sent from public,anon,authenticated,service_role;

create function public.enqueue_overdue_store_webhooks(p_limit integer default 200)
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_item record;
  v_count integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'invalid limit' using errcode='22023'; end if;
  for v_item in
    select i.id,i.store_id,i.sale_id from public.installments i
    where i.due_on<v_today and i.due_on>=v_today-30 and i.status not in ('paid','cancelled')
      and exists (select 1 from private.store_webhook_endpoints e where e.store_id=i.store_id and e.disabled_at is null)
      and not exists (select 1 from private.store_webhook_overdue_sent s where s.installment_id=i.id)
    order by i.due_on,i.id limit p_limit
    for update of i skip locked
  loop
    insert into private.store_webhook_overdue_sent(installment_id) values(v_item.id) on conflict do nothing;
    if found then
      perform private.enqueue_store_webhook(v_item.store_id,'parcela.vencida',
        jsonb_build_object('sale_id',v_item.sale_id,'installment_id',v_item.id));
      v_count:=v_count+1;
    end if;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.enqueue_overdue_store_webhooks(integer) from public,anon,authenticated;
grant execute on function public.enqueue_overdue_store_webhooks(integer) to service_role;
notify pgrst,'reload schema';
