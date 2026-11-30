-- Store API keys were created without a rate plan and no screen or function assigned one, so every authenticated call
-- answered "unavailable". A default plan now applies to new keys and to the keys already issued. The limits can be
-- changed in private.api_rate_plans when the commercial conditions (D19) are set.
insert into private.api_rate_plans (code, per_key_minute, per_origin_minute, per_unit_day)
values ('padrao', 60, 120, 10000)
on conflict (code) do nothing;

alter table private.api_keys alter column plan_code set default 'padrao';
update private.api_keys set plan_code = 'padrao' where plan_code is null;
