# Inventário de migrations

O merge `234547c` integrou a versão publicada em `35b74bf`. A versão `202611250264` pertence à Central de Suporte. As três migrations que eram da auditoria receberam as versões `202611250267`, `202611250268` e `202611250269` antes da publicação. Mantenha os arquivos aplicados intactos.

O último registro de publicação desta sessão é o release `c0418e097838`, de 26/11/2026. A ativação registrou a aplicação de `202611260292_customer_request_notification_links.sql` e `202611260293_store_note_completion_undo.sql` com backup prévio e checagem das definições. A execução local passou por todo o histórico de migrations no Postgres descartável.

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

`=>` indica versões só no repositório. `<=` indica versões só no inventário do banco. Antes de aplicar uma diferença, confira também o checksum de qualquer arquivo compartilhado entre releases. O inventário integral do banco de produção ainda depende da exportação do responsável.
