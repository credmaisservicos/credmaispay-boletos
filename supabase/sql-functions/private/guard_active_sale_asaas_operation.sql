CREATE OR REPLACE FUNCTION private.guard_active_sale_asaas_operation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_kind text; v_target uuid; v_sale_id uuid; v_status text; v_cancellation_pending_at timestamptz;
begin
  if new.kind<>'charge' or new.state not in ('creating','created','uncertain') then return new; end if;
  if new.target_reference !~* '^(installment|agreement_installment|entry|payoff|bundle):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return new; end if;
  v_kind:=split_part(new.target_reference,':',1);
  v_target:=split_part(new.target_reference,':',2)::uuid;
  if v_kind='installment' then
    select s.id into v_sale_id from public.installments i join public.sales s on s.id=i.sale_id where i.id=v_target for update of s;
    if new.state='creating' and exists(select 1 from public.installments i where i.id=v_target and i.status='cancelled') then
      raise exception 'installment is cancelled' using errcode='22023';
    end if;
  elsif v_kind='agreement_installment' then
    select s.id into v_sale_id from public.agreement_installments ai
    join public.agreements a on a.id=ai.agreement_id join public.sales s on s.id=a.sale_id
    where ai.id=v_target for update of s;
    if new.state='creating' and not exists(
      select 1 from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id
      where ai.id=v_target and ai.status='open' and a.status='active'
    ) then
      raise exception 'agreement installment is unavailable' using errcode='22023';
    end if;
  else
    v_sale_id:=v_target;
    perform 1 from public.sales where id=v_sale_id for update;
  end if;
  if v_sale_id is null then raise exception 'asaas charge sale target not found' using errcode='22023'; end if;
  select status,cancellation_pending_at into v_status,v_cancellation_pending_at from public.sales where id=v_sale_id;
  if v_status is distinct from 'active' or v_cancellation_pending_at>now()-interval '10 minutes' then
    raise exception 'sale is not accepting new charges' using errcode='22023';
  end if;
  return new;
end;
$_$;
