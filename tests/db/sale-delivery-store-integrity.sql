-- requires: store-delivery-isolation.sql
-- A delivery is immutable to a different sale and only users with the selling
-- capability may create or update it.
select set_config('qa.delivery.app_a2', gen_random_uuid()::text, true);
select set_config('qa.delivery.sale_a2', gen_random_uuid()::text, true);

insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.delivery.app_a2')::uuid,gen_random_uuid(),current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.customer_a')::uuid,10000,0,1,10000,current_date,current_setting('qa.delivery.user_a')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.delivery.sale_a2')::uuid,current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.app_a2')::uuid,10000,0,1,10000,10000,current_setting('qa.delivery.user_a')::uuid);

select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.delivery.user_a'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.delivery.store_a'))::text,true);
set local role authenticated;
update public.sale_deliveries set delivered_on=current_date
where sale_id=current_setting('qa.delivery.sale_a')::uuid;
do $$declare denied boolean:=false; begin
  begin
    update public.sale_deliveries set sale_id=current_setting('qa.delivery.sale_a2')::uuid
    where sale_id=current_setting('qa.delivery.sale_a')::uuid;
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'same-store delivery reassignment was accepted'; end if;
  if not exists(select 1 from public.sale_deliveries where sale_id=current_setting('qa.delivery.sale_a')::uuid and delivered_on=current_date) then
    raise exception 'failed same-store reassignment changed delivery evidence';
  end if;
end$$;
reset role;

-- The identity trigger can reject a cross-store update before the RLS WITH CHECK.
set local role authenticated;
do $$declare denied boolean:=false; begin
  begin
    update public.sale_deliveries
    set sale_id=current_setting('qa.delivery.sale_b')::uuid
    where sale_id=current_setting('qa.delivery.sale_a')::uuid;
  exception when insufficient_privilege then denied:=true;
    when invalid_parameter_value then
      if sqlerrm <> 'delivery identity is immutable' then raise; end if;
      denied:=true;
  end;
  if not denied then raise exception 'store A reassigned a delivery row to a store B sale'; end if;
end$$;
reset role;

-- A completed delivery cannot be cleared, even by a privileged write path.
set local role authenticated;
do $$declare denied boolean:=false; begin
  begin
    update public.sale_deliveries set delivered_on=null
    where sale_id=current_setting('qa.delivery.sale_a')::uuid;
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'completed delivery date was cleared'; end if;
end$$;
reset role;

-- Cashier has no selling capability: RLS must not allow editing delivery evidence.
reset role;
update public.user_memberships set role='store_staff',staff_profile='caixa',staff_permissions='{}'::jsonb
where user_id=current_setting('qa.delivery.user_a')::uuid and store_id=current_setting('qa.delivery.store_a')::uuid;
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.delivery.user_a'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare rows_changed integer; denied boolean:=false; begin
  update public.sale_deliveries set notes='caixa sem permissão'
  where sale_id=current_setting('qa.delivery.sale_a')::uuid;
  get diagnostics rows_changed = row_count;
  if rows_changed <> 0 then raise exception 'cashier updated delivery evidence without selling capability'; end if;
  begin
    insert into public.sale_deliveries(sale_id,store_id,updated_by)
    values(current_setting('qa.delivery.sale_a2')::uuid,current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.user_a')::uuid);
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'cashier inserted delivery evidence without selling capability'; end if;
end$$;
reset role;

-- The database constraint/trigger also rejects cross-store INSERT/UPDATE if RLS is bypassed.
do $$declare insert_denied boolean:=false; update_denied boolean:=false; begin
  begin
    insert into public.sale_deliveries(sale_id,store_id,updated_by)
    values(current_setting('qa.delivery.sale_b')::uuid,current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.user_a')::uuid);
  exception when foreign_key_violation or invalid_parameter_value then insert_denied:=true;
  end;
  if not insert_denied then raise exception 'cross-store sale_deliveries insert passed the composite foreign key'; end if;

  begin
    update public.sale_deliveries
    set sale_id=current_setting('qa.delivery.sale_b')::uuid
    where sale_id=current_setting('qa.delivery.sale_a')::uuid;
  exception when foreign_key_violation or invalid_parameter_value then update_denied:=true;
  end;
  if not update_denied then raise exception 'cross-store sale_deliveries update passed the composite foreign key'; end if;
  if not exists(select 1 from public.sale_deliveries where sale_id=current_setting('qa.delivery.sale_a')::uuid) then
    raise exception 'failed cross-store update changed the delivery row';
  end if;
end$$;
