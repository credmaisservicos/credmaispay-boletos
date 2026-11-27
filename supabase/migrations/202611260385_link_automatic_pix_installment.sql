create function private.link_automatic_pix_installment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_item uuid;
  v_charge text;
begin
  if new.kind<>'charge' or new.billing_type is distinct from 'PIX'
    or new.state not in ('created','closed') or coalesce(new.remote_id,'') !~ '^pay_[A-Za-z0-9_-]+$'
    or new.target_reference !~ '^installment:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or split_part(new.operation_key,':',1)<>'pix-automatico-'||split_part(new.target_reference,':',2) then return new; end if;

  v_item := split_part(new.target_reference,':',2)::uuid;
  v_charge := 'asaas:'||new.environment||':'||new.remote_id;
  if new.state='created' then
    update public.installments i set provider_charge_id=v_charge
    where i.id=v_item and i.store_id=new.store_id and i.status not in ('paid','cancelled')
      and i.agreement_id is null and i.amount_cents=new.amount_cents
      and i.provider_charge_id is null and i.boleto_url is null and i.pix_copy_paste is null;
  else
    update public.installments i set provider_charge_id=null
    where i.id=v_item and i.store_id=new.store_id and i.status not in ('paid','cancelled')
      and i.provider_charge_id=v_charge and i.boleto_url is null and i.pix_copy_paste is null;
  end if;
  return new;
end $$;

revoke all on function private.link_automatic_pix_installment() from public,anon,authenticated;
create trigger link_automatic_pix_installment after insert or update of state,remote_id on public.asaas_operations
  for each row execute function private.link_automatic_pix_installment();

-- Existing credits with more than one active environment remain in reconciliation.
with candidates as (
  select i.id,'asaas:'||o.environment||':'||o.remote_id as charge,
    count(*) over (partition by i.id) as matches
  from public.asaas_operations o join public.installments i
    on o.store_id=i.store_id and o.target_reference='installment:'||i.id
  where o.kind='charge' and o.billing_type='PIX' and o.state='created' and o.remote_id ~ '^pay_[A-Za-z0-9_-]+$'
    and split_part(o.operation_key,':',1)='pix-automatico-'||i.id and o.amount_cents=i.amount_cents
    and i.status not in ('paid','cancelled') and i.agreement_id is null
)
update public.installments i set provider_charge_id=c.charge from candidates c
where i.id=c.id and c.matches=1 and i.provider_charge_id is null and i.boleto_url is null and i.pix_copy_paste is null;

create or replace function public.carnet_installments_to_issue(p_today date,p_limit integer default 24)
returns table(installment_id uuid) language sql stable security definer set search_path = '' as $$
  select i.id from public.installments i
  join public.sales s on s.id=i.sale_id
  join public.sale_contracts c on c.sale_id=s.id and c.status='accepted'
  where s.status='active' and s.entry_status in ('paid','not_required')
    and i.status not in ('paid','cancelled') and i.agreement_id is null
    and i.boleto_url is null and i.provider_charge_id is null
    and not exists (select 1 from public.pix_automatic_authorizations a where a.sale_id=s.id
      and (a.status='active' or (a.status='created' and a.expires_at>now())))
    and not exists (select 1 from public.asaas_operations o where o.kind='charge' and o.target_reference='installment:'||i.id
      and (o.state in ('creating','created','uncertain') or (o.state='rejected' and o.updated_at>now()-interval '6 hours')))
  order by i.due_on,i.installment_number
  limit least(greatest(coalesce(p_limit,24),1),100);
$$;
