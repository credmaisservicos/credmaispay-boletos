# Inventário de migrations

O merge `234547c` integrou a versão publicada em `35b74bf`. A versão `202611250264` pertence à Central de Suporte. As três migrations que eram da auditoria receberam as versões `202611250267`, `202611250268` e `202611250269` antes da publicação. Mantenha os arquivos aplicados intactos.

O release `c0418e097838`, de 26/11/2026, registrou a aplicação de `202611260292_customer_request_notification_links.sql` e `202611260293_store_note_completion_undo.sql` com backup e checagem das definições. O release `ea1d525a5f38` registrou 186 aplicações em ambos os ambientes. Os comprovantes individuais seguintes incluem as migrations 474 a 478. A migration 479 cria `ops.applied_migrations` para registrar cada novo arquivo e checksum na mesma transação da aplicação.

Em 28/11/2026 às 09h25 de Brasília, a exportação somente leitura de homologação e produção retornou 210 pares de versão e SHA-256 por ambiente. Os pares coincidiram entre si e com os blobs do commit `dfb8cfd10136`. A conferência de 28/11 após 11h02 encontrou 211 recibos de cada banco, todos iguais entre si e aos blobs de `6eb139a184e5`. A migration 498 foi registrada nos dois. Às 12h02 de Brasília, os 213 recibos de cada banco coincidiram entre si e com os blobs de `d69946e4dfa1`, incluindo as migrations 499 e 500. O release `9fdeb97d848a` voltou a confirmar os mesmos 213 pares nos dois bancos, sem incluir migrations novas. O commit publicado contém 487 arquivos de migration. Entre os 274 arquivos ainda sem recibo individual no banco, a busca pelos manifestos `db-applied-*` arquivados no diretório de releases não encontrou versões adicionais. Cada ambiente teve 24 versões nesse conjunto de manifestos, todas já presentes no banco. [Registro da publicação](registro/release-dfb8cfd10136.md)

## Conferência por ambiente

Gere a lista do checkout no PowerShell.

```powershell
Get-ChildItem supabase/migrations -Filter '*.sql' -Name |
  ForEach-Object { ($_ -split '_', 2)[0] } |
  Sort-Object | Set-Content -Encoding ascii .git/migrations-repositorio.txt
```

O operador do banco pode exportar apenas as versões, sem ler dados do aplicativo. Primeiro confira se o projeto usa o registro da CLI.

```sql
select to_regclass('supabase_migrations.schema_migrations');
```

Se existir, exporte `select version from supabase_migrations.schema_migrations order by version;` em modo somente leitura. Quando a aplicação foi feita diretamente por `psql`, confronte os manifestos de migrations e os registros de aplicação de cada release com a definição ou o efeito esperado no catálogo. A simples presença de uma migration no Git ou a versão da imagem não comprova sua aplicação.

```powershell
Compare-Object (Get-Content .git/migrations-aplicadas.txt) (Get-Content .git/migrations-repositorio.txt)
```

`=>` indica versões só no repositório. `<=` indica versões só no inventário do banco. Antes de aplicar uma diferença, confira também o checksum de qualquer arquivo compartilhado entre releases. Confira os registros de `ops.applied_migrations` no banco e os comprovantes arquivados no diretório de releases. Nos bancos atuais, a conferência não encontrou o registro histórico da CLI. A reconciliação das versões antigas continua a partir dos comprovantes por ambiente e do catálogo. O aplicador recusa versões anteriores à última registrada quando falta evidência no banco.
