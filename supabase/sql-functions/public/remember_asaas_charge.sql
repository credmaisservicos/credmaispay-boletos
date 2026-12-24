CREATE OR REPLACE FUNCTION public.remember_asaas_charge(p_operation uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.asaas_operations;v_kind text;v_id uuid;v_store uuid;begin
 if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501';end if;
 select * into v from public.asaas_operations where id=p_operation and kind='charge';
 if not found or v.remote_id is null or v.customer_id is null then raise exception 'charge not recorded' using errcode='22023';end if;
 v_kind:=split_part(v.target_reference,':',1);v_id:=split_part(v.target_reference,':',2)::uuid;
 -- Aggregate charges receive their real aggregate ID when the existing attach RPC runs.
 if v_kind in ('payoff','bundle') then return;end if;
 if v_kind='fee_batch' then perform private.remember_store_fee_batch_charge(v_id,v);return;end if;
 if v_kind='installment' then select store_id into v_store from public.installments where id=v_id;
 elsif v_kind='agreement_installment' then select store_id into v_store from public.agreement_installments where id=v_id;
 elsif v_kind='entry' then select store_id into v_store from public.sales where id=v_id;
 elsif v_kind='fee' then select store_id into v_store from public.store_fees where id=v_id;
 elsif v_kind='topup' then select store_id into v_store from public.store_credit_topups where id=v_id;
 end if;
 if v_store is distinct from v.store_id then raise exception 'charge store mismatch' using errcode='22023';end if;
 perform private.remember_bank_charge('asaas:'||v.environment||':'||v.remote_id,v_kind,v_id,v_store,v.amount_cents,now()+interval '3 days');
end$$;
