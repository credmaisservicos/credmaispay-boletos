-- Two saved WhatsApp senders can swap primary priority without violating the unique order.
select set_config('qa.wa.admin',gen_random_uuid()::text,true);
select set_config('qa.wa.primary','qa-primary-'||replace(gen_random_uuid()::text,'-',''),true);
select set_config('qa.wa.backup','qa-backup-'||replace(gen_random_uuid()::text,'-',''),true);
insert into auth.users(id,email) values(current_setting('qa.wa.admin')::uuid,current_setting('qa.wa.admin')||'@example.invalid');
insert into public.user_memberships(user_id,role,operator_role)
values(current_setting('qa.wa.admin')::uuid,'operator','admin');
insert into public.whatsapp_sender_instances(instance_name,priority,created_by)
values(current_setting('qa.wa.primary'),1,current_setting('qa.wa.admin')::uuid),
      (current_setting('qa.wa.backup'),2,current_setting('qa.wa.admin')::uuid);

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.wa.admin'),'aal','aal2')::text,true);
set local role authenticated;
select public.save_operator_whatsapp_sender(current_setting('qa.wa.backup'),1::smallint);
do $$begin
  if not exists(select 1 from public.whatsapp_sender_instances where instance_name=current_setting('qa.wa.backup') and priority=1)
    or not exists(select 1 from public.whatsapp_sender_instances where instance_name=current_setting('qa.wa.primary') and priority=2) then
    raise exception 'contingency sender did not become primary';
  end if;
end$$;
select public.save_operator_whatsapp_sender(current_setting('qa.wa.primary'),1::smallint);
do $$begin
  if not exists(select 1 from public.whatsapp_sender_instances where instance_name=current_setting('qa.wa.primary') and priority=1)
    or not exists(select 1 from public.whatsapp_sender_instances where instance_name=current_setting('qa.wa.backup') and priority=2) then
    raise exception 'primary sender did not swap back';
  end if;
end$$;
reset role;
select 'QA_WHATSAPP_SENDERS: primary priority swaps both ways';
