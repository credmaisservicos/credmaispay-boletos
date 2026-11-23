-- requires: customer-payment-proof-partial-cancellation.sql
-- Live Pix Automatic authorization and payment creation claims must serialize with cancellation.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.payments.owner'),'role','service_role')::text,true);
set local role service_role;

do $$
declare
  v_sale uuid := current_setting('qa.proof.sale')::uuid;
  v_authorization uuid := current_setting('qa.proof.authorization')::uuid;
  v_installment uuid := current_setting('qa.proof.installment_open')::uuid;
  v_denied boolean;
begin
  update public.asaas_operations o set state='closed',updated_at=now()
  where o.kind='charge' and o.state in ('creating','created','uncertain')
    and (o.target_reference in ('entry:'||v_sale::text,'payoff:'||v_sale::text,'bundle:'||v_sale::text)
      or exists(select 1 from public.installments i where i.sale_id=v_sale and o.target_reference='installment:'||i.id::text)
      or exists(select 1 from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id
        where a.sale_id=v_sale and o.target_reference='agreement_installment:'||ai.id::text));
  update public.pix_automatic_authorizations set status='active' where id=v_authorization;

  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
  values(v_sale,'installment',v_installment,now()+interval '5 minutes');
  v_denied:=false;
  begin
    perform public.reserve_sale_cancellation(v_sale,null);
  exception when lock_not_available then v_denied:=true;
  end;
  if not v_denied then raise exception 'sale cancellation reserved while payment creation was in flight'; end if;
  delete from public.sale_payment_creations where sale_id=v_sale;

  perform public.reserve_sale_cancellation(v_sale,null);
  v_denied:=false;
  begin
    update public.sales set status='cancelled' where id=v_sale;
  exception when invalid_parameter_value then v_denied:=true;
  end;
  if not v_denied then raise exception 'sale was cancelled while Pix Automatic authorization remained active'; end if;
  if not exists(select 1 from public.sales where id=v_sale and status='active') then
    raise exception 'failed authorization guard changed sale state';
  end if;

  perform public.release_sale_cancellation(v_sale);
  perform public.reserve_sale_cancellation(v_sale,null);
  v_denied:=false;
  begin
    update public.pix_automatic_authorizations set status='active' where id=v_authorization;
  exception when invalid_parameter_value then v_denied:=true;
  end;
  if not v_denied then raise exception 'new Pix Automatic authorization passed during cancellation reservation'; end if;
  if not exists(select 1 from public.pix_automatic_authorizations where id=v_authorization and status='active') then
    raise exception 'failed authorization claim guard changed authorization state';
  end if;
end
$$;

select 'QA_SALE_CANCELLATION_ACTIVE_PIX_AUTHORIZATION_PASS';
