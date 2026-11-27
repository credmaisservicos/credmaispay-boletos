# Medição dos dados afetados (remediação)

Consultas **somente leitura** para medir, em produção, quantos registros foram gravados com erro antes das correções do plano mestre (`docs/PLANO-MESTRE-CODEX.md`, §15A.7). Nomes de tabelas e colunas conferidos nas migrations até `202611260321`.

Regras:
- Rodar só depois de confirmar que a produção tem as migrations esperadas (F0-02). Uma coluna inexistente indica migration pendente; não adapte a consulta "no olho".
- Rodar dentro de `begin transaction read only; ... rollback;`.
- Não exportar nomes, CPFs ou contatos: as consultas devolvem só contagens e somas.
- O resultado vai ao usuário, que decide a correção (D20). Nenhuma correção roda sem essa decisão, backup e transação única.

## F14-18 / F1-01 — Vendas com quitação ou Pix em lote bloqueados pelo carnê

```sql
select count(distinct i.sale_id) as vendas,
       count(*) filter (where i.provider_charge_id is null) as parcelas_boleto_manual,
       count(*) filter (where i.provider_charge_id is not null) as parcelas_boleto_asaas
from public.installments i
join public.sales s on s.id = i.sale_id
where s.status = 'active'
  and i.status not in ('paid', 'cancelled')
  and (i.boleto_url is not null or i.digitable_line is not null);
```

## F14-19 / F1-02 — Operações Asaas incertas sem `remote_id`

```sql
select kind, environment, count(*) as total,
       count(*) filter (where updated_at < now() - interval '2 hours') as mais_de_2h,
       min(created_at) as mais_antiga
from public.asaas_operations
where state = 'uncertain' and remote_id is null
group by kind, environment
order by total desc;
```

## F14-20 / F1-03 — Antecipações presas em `processing`

```sql
select count(*) as antecipacoes,
       sum(amount_cents) as centavos,
       min(coalesce(processing_started_at, created_at)) as mais_antiga
from public.store_payouts
where status = 'processing'
  and coalesce(processing_started_at, created_at) < now() - interval '2 hours';
```

## F14-21 / F1-04 — Comissões de rua pagas antes da hora

```sql
select count(*) as comissoes,
       sum(fc.amount_cents) as centavos,
       count(*) filter (where c.accepted_at is null or c.accepted_at > fc.paid_at) as antes_do_aceite,
       count(*) filter (where s.entry_status not in ('paid', 'not_required') or s.entry_paid_at > fc.paid_at) as antes_da_entrada,
       count(*) filter (where i1.paid_at is null or i1.paid_at > fc.paid_at) as antes_da_1a_parcela,
       count(*) filter (where s.status = 'cancelled') as venda_cancelada
from public.field_commissions fc
join public.sales s on s.id = fc.sale_id
left join public.sale_contracts c on c.sale_id = s.id and c.status = 'accepted'
left join public.installments i1 on i1.sale_id = s.id and i1.installment_number = 1
where fc.status = 'paid';
```

## F14-22 / F1-06 — Mensalidades de meses em que a loja estava inativa

Mesma lógica de `operator_inactive_monthly_fees` (migration `202611260299`).

```sql
with changes as (
  select e.store_id,
         (e.details->>'active')::boolean as active,
         (e.created_at at time zone 'America/Sao_Paulo')::date as inactive_from,
         (lead(e.created_at) over (partition by e.store_id order by e.created_at, e.id)
            at time zone 'America/Sao_Paulo')::date as inactive_until
  from public.audit_events e
  where e.event_type = 'store.status_changed'
    and jsonb_typeof(e.details->'active') = 'boolean'
)
select f.status, count(*) as mensalidades, sum(f.amount_cents) as centavos, count(distinct f.store_id) as lojas
from changes c
join public.store_fees f
  on f.store_id = c.store_id and f.kind = 'monthly'
 and f.reference_month >= c.inactive_from
 and (c.inactive_until is null or f.reference_month < c.inactive_until)
where not c.active
group by f.status;
```

## F14-23 / F1-05 — Multa cobrada em vencimento de fim de semana ou feriado

Medir pagamentos feitos entre a data original e o primeiro dia útil de vencimentos em fins de semana ou feriados. A consulta usa o calendário cadastrado e a mesma data efetiva do cálculo de acréscimos. O excedente identifica candidatos à revisão do pagamento e do contrato.

```sql
select count(*) as parcelas,
       coalesce(sum(i.paid_amount_cents - i.amount_cents), 0) as excedente_centavos
from public.installments i
cross join lateral (select private.collection_effective_due_on(i.due_on) as dia_util offset 0) d
where i.status = 'paid'
  and d.dia_util > i.due_on
  and i.paid_amount_cents > i.amount_cents
  and (i.paid_at at time zone 'America/Sao_Paulo')::date
      between i.due_on and d.dia_util;
```

## F14-24 / F1-08 — Aprovações vencidas ainda `approved`

```sql
select count(*) as solicitacoes, min(d.valid_until) as mais_antiga
from public.applications a
cross join lateral (
  select valid_until from public.application_decisions
  where application_id = a.id and action = 'approved'
  order by created_at desc, id desc limit 1
) d
where a.status = 'approved'
  and d.valid_until < (now() at time zone 'America/Sao_Paulo')::date
  and not exists (select 1 from public.sales s where s.application_id = a.id);
```

## F14-25 / F6-05 — E-mails inventados na importação

O importador antigo gravava o CPF da própria ficha no endereço. A contagem abaixo considera apenas essa combinação exata. A migration `202611260440` permite e-mail nulo, e a limpeza dos registros existentes depende da decisão D20.

```sql
select count(*) as clientes, count(distinct store_id) as lojas
from public.customers
where cpf ~ '^[0-9]{11}$'
  and email = 'sem-email+' || cpf || '@cliente.invalid';
```

## F14-26 / F1-07 — Pagamentos de cobranças anteriores após acordo

Considere os eventos `installment_cancelled` do Asaas ainda abertos na conciliação. O vínculo vem do histórico persistido de cobranças. A primeira categoria abrange parcelas originais associadas a um acordo e a segunda abrange boletos de acordos cancelados. Eventos sem vínculo comprovado continuam na fila de conciliação para análise individual.

```sql
with casos as (
  select 'parcela_original' as tipo, e.amount_cents, e.received_at
  from public.provider_webhook_events e
  join public.bank_charge_history h on h.charge_id = e.charge_id and h.target_kind = 'installment'
  join public.installments i on i.id = h.target_id and i.store_id = h.store_id
  join public.agreements a on a.id = i.agreement_id and a.store_id = h.store_id
  where e.provider = 'asaas' and e.outcome = 'installment_cancelled'
    and coalesce(e.provider_paid_at, e.received_at) >= a.created_at
    and not exists (select from public.reconciliation_reviews r
      where r.kind = 'payment' and r.ref = e.id::text and r.reopened_at is null)
  union all
  select 'boleto_de_acordo', e.amount_cents, e.received_at
  from public.provider_webhook_events e
  join public.bank_charge_history h on h.charge_id = e.charge_id and h.target_kind = 'agreement_installment'
  join public.agreement_installments i on i.id = h.target_id and i.store_id = h.store_id
  join public.agreements a on a.id = i.agreement_id and a.store_id = h.store_id
  where e.provider = 'asaas' and e.outcome = 'installment_cancelled'
    and a.status = 'cancelled'
    and not exists (select from public.reconciliation_reviews r
      where r.kind = 'payment' and r.ref = e.id::text and r.reopened_at is null)
)
select tipo, count(*) as pagamentos, count(amount_cents) as pagamentos_com_valor,
       sum(amount_cents) as centavos, min(received_at) as registro_mais_antigo
from casos group by tipo order by tipo;
```

## F15-01 — Parcelas pagas com estorno ou chargeback no Asaas

A parcela continua `paid` depois do estorno. Esta consulta só alcança parcelas com `provider_charge_id`; para Pix Automático, cruzar por `bank_charge_history` (ver F15-04).

```sql
select e.outcome, count(*) as parcelas
from public.provider_webhook_events e
join public.installments i on i.provider_charge_id = e.charge_id and i.status = 'paid'
where e.outcome like 'asaas:PAYMENT_%REFUND%'
   or e.outcome = 'asaas:PAYMENT_CHARGEBACK_REQUESTED'
group by e.outcome;
```

## F15-14 — Lojas ativas com chave Pix que não é CNPJ nem CPF

A coluna é `stores.payout_pix_key_type` (`202610310006_bank_payments_and_payouts.sql:42`). Para chaves CNPJ ou CPF, conferir também se o número é o documento da própria loja (verificar o nome da coluna de documento da loja nas migrations antes de comparar).

```sql
select payout_pix_key_type, count(*) as lojas
from public.stores
where active and payout_pix_key is not null
group by payout_pix_key_type
order by lojas desc;
```

## F15-09 — Vendas aceitas sujeitas a multa e juros diferentes do contrato

Não há coluna na venda com a multa da época (é isso que a correção cria). Medir assim:
1. Listar as mudanças de multa e juros em `security_events`/`audit_events` (`event_type = 'settings.changed'`; verificar o campo `area` usado pela tela de cobrança).
2. Se nunca houve mudança depois do primeiro contrato aceito, nenhuma venda foi afetada.
3. Se houve, contar as vendas ativas com contrato aceito antes de cada mudança:

```sql
-- substituir :data_da_mudanca pela data obtida no passo 1
select count(*) as vendas_ativas_afetadas
from public.sales s
join public.sale_contracts c on c.sale_id = s.id and c.status = 'accepted'
where s.status = 'active'
  and c.accepted_at < :data_da_mudanca;
```

## F14-27 — Contratos aceitos inalterados

Rodar antes e depois de qualquer correção e comparar.

```sql
select count(*) as contratos,
       encode(extensions.digest(coalesce(string_agg(jsonb_build_array(
         sale_id, template_version, body_sha256, accepted_sha256, extract(epoch from accepted_at)
       )::text, ',' order by sale_id), ''), 'sha256'), 'hex') as impressao
from public.sale_contracts
where status = 'accepted';
```
