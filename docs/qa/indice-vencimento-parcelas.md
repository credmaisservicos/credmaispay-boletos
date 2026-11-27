# Índice de vencimento das parcelas em aberto

O cron de push seleciona parcelas em quatro datas de vencimento, em todas as unidades, antes de cruzar assinaturas do app e estado das vendas. O índice antigo começa por `store_id`. A migration `202611270435` acrescenta um índice parcial começando por `due_on` para o recorte sem unidade. O filtro parcial exclui parcelas pagas, canceladas e parcelas em acordo.

## Medição local

PostgreSQL 17 nativo, descartável, em 27/11/2026 no horário de Brasília. A tabela de teste continha 120 mil parcelas sintéticas, mil unidades, 730 datas, quatro estados e alguns acordos. As duas execuções retornaram as mesmas 156 parcelas, em ordem igual. Este recorte mede a seleção por vencimento antes das junções do cron.

| Plano | Operações principais | Blocos locais consultados | Tempo |
| --- | --- | ---: | ---: |
| Índice por unidade | Varredura sequencial e ordenação | 3.429 | 24,756 ms |
| Índice parcial por vencimento | Bitmap no índice e na tabela, seguido de ordenação | 50 | 0,327 ms |

Para repetir no Postgres descartável, execute o `EXPLAIN` abaixo antes e depois do novo índice. Use `ANALYZE` após carregar as parcelas com distribuição comparável.

```sql
explain (analyze, buffers)
select id, store_id, sale_id, due_on, amount_cents
from installments
where due_on in (date '2026-11-27', date '2026-11-28', date '2026-11-30', date '2026-12-04')
  and status not in ('paid', 'cancelled')
  and agreement_id is null
order by due_on, id
limit 200;
```

O teste SQL confere a presença, a validade e as colunas do índice da migration. A medição representa o conjunto sintético local.
