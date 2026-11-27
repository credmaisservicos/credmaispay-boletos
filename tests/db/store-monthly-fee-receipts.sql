do $$
declare
  v_owner uuid:=gen_random_uuid();
  v_other_owner uuid:=gen_random_uuid();
  v_staff uuid:=gen_random_uuid();
  v_store uuid:=gen_random_uuid();
  v_other_store uuid:=gen_random_uuid();
  v_paid_fee uuid:=gen_random_uuid();
  v_open_fee uuid:=gen_random_uuid();
  v_paid_setup uuid:=gen_random_uuid();
  v_missing_date uuid:=gen_random_uuid();
  v_read jsonb;
begin
  if has_function_privilege('anon','public.store_monthly_fee_receipt(uuid)','execute') then raise exception 'public access to the monthly receipt'; end if;
  insert into auth.users(id,email) select u,u::text||'@example.invalid' from unnest(array[v_owner,v_other_owner,v_staff]) u;
  insert into public.stores(id,name,slug) values(v_store,'Mensalidade QA','fee-receipt-'||v_store),
    (v_other_store,'Outra loja QA','fee-receipt-'||v_other_store);
  insert into public.user_memberships(user_id,store_id,role) values(v_owner,v_store,'store_admin'),(v_other_owner,v_other_store,'store_admin');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
  values(v_staff,v_store,'store_staff','vendedor','{"mensalidade_ler":false}');
  insert into public.store_fees(id,store_id,kind,reference_month,amount_cents,due_on,status,paid_at,paid_method,charge_id,note)
  values(v_paid_fee,v_store,'monthly','2025-06-01',1209,'2025-06-06','paid','2025-06-06 00:30:00+00','manual','synthetic-fee-private','internal QA note'),
    (v_open_fee,v_store,'monthly','2025-07-01',1800,'2025-07-06','open',null,null,null,null),
    (v_paid_setup,v_store,'setup','2025-05-01',2600,'2025-05-06','paid','2025-05-05 18:00:00+00','bank',null,null),
    (v_missing_date,v_store,'monthly','2025-08-01',2000,'2025-08-06','paid',null,null,null,null);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_read:=public.store_monthly_fee_receipt(v_paid_fee);
  if v_read->>'fee_id' is distinct from v_paid_fee::text or v_read->>'amount_cents' is distinct from '1209'
    or v_read->>'reference_month' is distinct from '2025-06-01' or v_read->>'due_on' is distinct from '2025-06-06'
    or v_read->>'paid_method' is distinct from 'manual' or v_read->>'paid_on' is distinct from '2025-06-05'
    or v_read ?| array['note','charge_id','pix_copy_paste'] then
    raise exception 'receipt lost historical amounts, competence or local date, or exposed private charge data: %',v_read;
  end if;
  if public.store_monthly_fee_receipt(v_open_fee) is not null or public.store_monthly_fee_receipt(v_paid_setup) is not null
    or public.store_monthly_fee_receipt(v_missing_date) is not null then
    raise exception 'open, undated or enrollment fee was issued as a monthly receipt';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_other_owner,'aal','aal2')::text,true);
  if public.store_monthly_fee_receipt(v_paid_fee) is not null then raise exception 'another store accessed the payment history'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_staff,'aal','aal2')::text,true);
  begin
    perform public.store_monthly_fee_receipt(v_paid_fee);
    raise exception 'without monthly fee permission, the receipt was accessible';
  exception when insufficient_privilege then null; end;
  reset role;
  if (select count(*) from public.audit_events where store_id=v_store and actor_id=v_owner and event_type='fee.receipt_accessed'
    and details->>'fee_id'=v_paid_fee::text)<>1 then raise exception 'receipt access audit was incomplete'; end if;
end;
$$;
