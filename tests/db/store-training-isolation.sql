-- Run only in the isolated SQL test database; the runner rolls this fixture back.
do $$declare k text; begin
  for k in select unnest(array['store_a','store_b','user_a','user_b']) loop
    perform set_config('qa.training.'||k,gen_random_uuid()::text,true);
  end loop;
end$$;

insert into auth.users(id,email) values
  (current_setting('qa.training.user_a')::uuid,current_setting('qa.training.user_a')||'@example.invalid'),
  (current_setting('qa.training.user_b')::uuid,current_setting('qa.training.user_b')||'@example.invalid');
insert into public.stores(id,name,slug) values
  (current_setting('qa.training.store_a')::uuid,'Training A','training-a-'||current_setting('qa.training.store_a')),
  (current_setting('qa.training.store_b')::uuid,'Training B','training-b-'||current_setting('qa.training.store_b'));
insert into public.user_memberships(user_id,store_id,role) values
  (current_setting('qa.training.user_a')::uuid,current_setting('qa.training.store_a')::uuid,'store_admin'),
  (current_setting('qa.training.user_b')::uuid,current_setting('qa.training.store_b')::uuid,'store_admin');
insert into public.store_training(user_id,store_id,module,score)
values(current_setting('qa.training.user_a')::uuid,current_setting('qa.training.store_a')::uuid,'ficha',50);

select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.training.user_a'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.training.store_a'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  begin
    update public.store_training set store_id=current_setting('qa.training.store_b')::uuid
      where user_id=current_setting('qa.training.user_a')::uuid and module='ficha';
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'cross-store training update was allowed'; end if;
  if not exists(select 1 from public.store_training where user_id=current_setting('qa.training.user_a')::uuid
    and store_id=current_setting('qa.training.store_a')::uuid and module='ficha' and score=50) then
    raise exception 'rejected cross-store update changed the source record';
  end if;
  update public.store_training set score=80 where user_id=current_setting('qa.training.user_a')::uuid
    and store_id=current_setting('qa.training.store_a')::uuid and module='ficha';
  if not exists(select 1 from public.store_training where user_id=current_setting('qa.training.user_a')::uuid
    and store_id=current_setting('qa.training.store_a')::uuid and module='ficha' and score=80) then
    raise exception 'valid training update in the active store failed';
  end if;
end$$;
reset role;
