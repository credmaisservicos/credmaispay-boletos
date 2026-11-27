alter table public.asaas_operations add column pix_end_to_end_id text,
  add constraint asaas_transfer_end_to_end_shape check(pix_end_to_end_id is null
    or (kind='transfer' and remote_id is not null and pix_end_to_end_id ~ '^E[0-9A-Za-z]{31}$'));

create function private.preserve_asaas_transfer_end_to_end()
returns trigger language plpgsql set search_path='' as $$
begin
  if old.pix_end_to_end_id is not null and
    (new.pix_end_to_end_id,new.kind,new.environment,new.remote_id) is distinct from
    (old.pix_end_to_end_id,old.kind,old.environment,old.remote_id) then
    raise exception 'confirmed transfer identifier is immutable' using errcode='22023';
  end if;
  return new;
end;
$$;
create trigger preserve_asaas_transfer_end_to_end before update of pix_end_to_end_id,kind,environment,remote_id
  on public.asaas_operations for each row execute function private.preserve_asaas_transfer_end_to_end();

create function public.reconcile_stuck_asaas_payout_with_receipt(p_payout_id uuid,p_operation uuid,p_creator uuid,p_started_at timestamptz,
  p_environment text,p_remote_id text,p_outcome text,p_actor uuid,p_note text,p_pix_end_to_end_id text)
returns text language plpgsql security definer set search_path='' as $$
declare v_status text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_outcome is distinct from 'completed' or coalesce(p_pix_end_to_end_id,'') !~ '^E[0-9A-Za-z]{31}$' then
    raise exception 'confirmed Pix transfer identifier required' using errcode='22023';
  end if;
  v_status:=public.reconcile_stuck_asaas_payout(p_payout_id,p_operation,p_creator,p_started_at,p_environment,p_remote_id,p_outcome,p_actor,p_note);
  if v_status='completed' then
    update public.asaas_operations set pix_end_to_end_id=p_pix_end_to_end_id
    where id=p_operation and creator=p_creator and environment=p_environment and remote_id=p_remote_id and kind='transfer' and state='created';
    if not found then raise exception 'confirmed transfer changed' using errcode='22023'; end if;
  end if;
  return v_status;
end;
$$;

create function private.store_payout_receipts(p_store uuid,p_ids uuid[])
returns table(payout_id uuid,amount_cents bigint,confirmed_at timestamptz,store_name text,protocol text,
  transfer_id text,environment text,pix_end_to_end_id text,batch_amount_cents bigint)
language sql stable set search_path='' as $$
  select p.id,p.amount_cents,p.completed_at,s.name,a.protocol,o.remote_id,o.environment,o.pix_end_to_end_id,b.amount_cents
  from public.store_payouts p
  join public.stores s on s.id=p.store_id
  join public.sales v on v.id=p.sale_id and v.store_id=p.store_id
  join public.applications a on a.id=v.application_id and a.store_id=p.store_id
  left join public.store_payout_batches b on b.id=p.batch_id and b.store_id=p.store_id and b.status='completed' and b.completed_at is not null
  join public.asaas_operations o on o.store_id=p.store_id and o.kind='transfer' and o.state='created'
    and o.remote_id ~ '^[A-Za-z0-9_-]{1,120}$'
    and 'asaas:'||o.environment||':'||o.remote_id=case when p.batch_id is null then p.provider_transfer_id else b.provider_transfer_id end
    and o.amount_cents=coalesce(b.amount_cents,p.amount_cents)
    and o.target_reference=case when p.batch_id is null then 'repasse-'||p.id else 'repasse-lote-'||b.id end
      ||case when coalesce(b.key_generation,p.key_generation)>0 then '-r'||coalesce(b.key_generation,p.key_generation) else '' end
  where p.store_id=p_store and p.id=any(p_ids) and p.status='completed' and p.completed_at is not null
    and (p.batch_id is null or (b.id is not null and b.amount_cents>=p.amount_cents));
$$;

create function public.store_payout_receipt_ids(p_ids uuid[])
returns table(payout_id uuid) language sql stable security definer set search_path='' as $$
  select r.payout_id from private.store_payout_receipts((select private.current_store_id()),p_ids) r
  where cardinality(p_ids)<=50 and (select private.store_can('repasses_ler'));
$$;

create function public.store_payout_receipt(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_receipt jsonb;
begin
  if v_store is null or v_actor is null or not (select private.store_can('repasses_ler')) then
    raise exception 'payout receipt access denied' using errcode='42501';
  end if;
  select to_jsonb(r) into v_receipt from private.store_payout_receipts(v_store,array[p_id]) r;
  if v_receipt is null then return null; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'payout.receipt_accessed',jsonb_build_object('payout_id',p_id));
  return v_receipt;
end;
$$;

revoke all on function private.preserve_asaas_transfer_end_to_end(),private.store_payout_receipts(uuid,uuid[]),
  public.store_payout_receipt_ids(uuid[]),public.store_payout_receipt(uuid),
  public.reconcile_stuck_asaas_payout_with_receipt(uuid,uuid,uuid,timestamptz,text,text,text,uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.store_payout_receipt_ids(uuid[]),public.store_payout_receipt(uuid) to authenticated;
grant execute on function public.reconcile_stuck_asaas_payout_with_receipt(uuid,uuid,uuid,timestamptz,text,text,text,uuid,text,text) to service_role;
notify pgrst,'reload schema';
