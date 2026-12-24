CREATE OR REPLACE FUNCTION private.guard_operator_task_protocol() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_changed boolean;v_context record;
begin
 if tg_op='INSERT' then v_changed:=true;
 else v_changed:=new.customer_request_id is distinct from old.customer_request_id or new.aftersale_event_id is distinct from old.aftersale_event_id
  or ((new.customer_request_id is not null or new.aftersale_event_id is not null) and (new.application_id is distinct from old.application_id or new.sale_id is distinct from old.sale_id));end if;
 if not v_changed then return new;end if;
 if new.customer_request_id is not null and new.aftersale_event_id is not null then raise exception 'one protocol per task' using errcode='22023';end if;
 if new.customer_request_id is not null or new.aftersale_event_id is not null then
  select * into v_context from private.operator_protocol_context(case when new.customer_request_id is not null then 'atendimento' else 'pos-venda' end,coalesce(new.customer_request_id,new.aftersale_event_id));
  new.application_id:=v_context.application_id;new.sale_id:=v_context.sale_id;
 elsif tg_op='UPDATE' and (old.customer_request_id is not null or old.aftersale_event_id is not null) then
  -- Removing the case (including native FK cleanup) removes its derived purchase context too.
  new.application_id:=null;new.sale_id:=null;
 end if;
 return new;
end$$;
