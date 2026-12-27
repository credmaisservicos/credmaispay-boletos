# Backend Go

Serviço Go incremental ao lado do Next.js. Ele oferece liveness/readiness e uma leitura de negócio protegida que ainda não recebe tráfego do frontend.

## Executar

Requer Go 1.27 e `DATABASE_URL` apontando para PostgreSQL de desenvolvimento. A string de conexão é lida somente do ambiente.

```sh
cd backend
go run ./cmd/api
```

`LISTEN_ADDR` é opcional e usa `:8080` por padrão. `GET /healthz` verifica que o processo responde; `GET /readyz` verifica uma conexão PostgreSQL com timeout de um segundo. As respostas não incluem detalhes da conexão.

## Verificar

```sh
go test ./...
go vet ./...
```

`internal/storeapi` also has an adapter integration test that runs only when `GO_STORE_API_TEST_ADMIN_URL` points to a disposable PostgreSQL cluster. It creates and removes a temporary role and function; never point it at a persistent or production database.

## Container Go

The production image uses a static Go build and a non-root distroless runtime. Build it from the repository root:

```sh
docker build -f backend/Dockerfile -t credmais-go-backend:dev backend
```

The image listens on `:8080`. Supply `DATABASE_URL` and any route-specific credentials through the target environment's private configuration; never bake them into the image. The image build does not deploy or enable Go traffic.

Next.js continua atendendo o frontend. A rota de anexo pode encaminhar a sessão verificada ao Go quando `GO_BACKEND_INTERNAL_URL` estiver configurada; sem essa variável, o handler Next mantém o comportamento atual. A implantação Go e a ativação dessa configuração continuam pendentes.


## Identidade e escopo RLS (base em andamento)

`internal/auth` valida Bearer tokens Supabase antes de qualquer uso: assinatura, `iss`, `aud`, `exp`, `role=authenticated` e `sub` UUID. Preserva todas as claims verificadas, inclusive AAL/MFA, para as funções SQL existentes. A construção do verificador aceita JWKS HTTPS e possui compatibilidade HS256 para instalações legadas; a chave HS256 precisa vir de variável de ambiente privada, nunca de log ou resposta.

`internal/database.BeginAuthenticated` abre uma transação, executa `SET LOCAL ROLE authenticated` e instala claims, `sub` e `x-active-store` com `set_config(..., true)`. O banco continua decidindo membership, permissões, MFA e acesso à unidade. Um `x-active-store` malformado ou duplicado é rejeitado; unidade selecionada por header ainda precisa passar por `private.active_unit()` e RLS.

## Primeira rota de leitura Go

`GET /api/loja/home-insights` reutiliza as RPCs, as permissões SQL, o bloqueio de mensalidade e o aceite obrigatório de termos existentes. Ela só é registrada quando `SUPABASE_JWT_MODE`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_ALGORITHMS` e, conforme o modo, `SUPABASE_JWKS_URL` ou `SUPABASE_JWT_SECRET` estiverem configurados. O adaptador Next preserva `requireStore()` e a unidade ativa; encaminha ao Go quando `GO_BACKEND_INTERNAL_URL` está configurada e mantém a implementação Next como fallback. O ambiente ainda não tem essa configuração.

As consultas são geradas com sqlc 1.32.0 e `pgx/v5`:

```sh
docker run --rm -v "$PWD":/src -w /src sqlc/sqlc:1.32.0 generate
```

`internal/storeinsights/schema.sql` declara somente as assinaturas SQL consumidas pelo pacote e não deve ser aplicado ao banco. As funções e as regras de autorização continuam nas migrations Supabase.

O login do pool deve ser dedicado, `NOINHERIT`, sem `SUPERUSER`/`BYPASSRLS` e membro apenas da role `authenticated` para executar `SET ROLE`. Não use `postgres`, `service_role` nem `authenticator` como credencial da aplicação Go. A role/credencial do serviço e a configuração de produção ainda não foram provisionadas.

O router monta a rota de insights somente se a validação JWT estiver configurada. A tela continua chamando o Route Handler Next, que pode encaminhar ao Go após o gate da unidade. O JWKS público de produção consultado em 26/12/2026 retornou lista vazia; issuer e o modo legado precisam ser confirmados na configuração privada antes de ativar a validação em produção.

## Arquivo de atendimento do operador

Detalhes da rota de upload incremental, seus limites e prova em PostgreSQL descartável: [`docs/arquitetura/go-backend-operator-upload.md`](../docs/arquitetura/go-backend-operator-upload.md).

`GET /api/operador/anexo/{id}` valida token Supabase e, no PostgreSQL, membership operador ativa, MFA AAL2, papel conhecido e aceite de termos. O registro é consultado sob RLS; `object_path` é revelado somente pela função privada auditada. Arquivos legados são transmitidos pelo Go; os demais recebem redirect para URL assinada de 120 segundos. O Route Handler Next valida a sessão e faz o encaminhamento server-to-server quando `GO_BACKEND_INTERNAL_URL` está configurada; sem ela, conserva o fluxo Next atual.

`GET /api/cliente/contrato/{saleId}` valida a sessão customizada do cliente via `customer_contract` sob `authenticated`, grava `contract.accessed` via `audit_customer_contract_access` antes do download, e lê o PDF original somente do bucket privado `sale-contracts`. O checksum SHA-256 permanece obrigatório para PDFs aceitos. O adaptador Next só encaminha ao Go quando `GO_BACKEND_INTERNAL_URL` está configurada e conserva seu fallback. O audit usa `SUPABASE_SECRET_KEY` apenas no servidor; nenhuma migration ou grant novo foi adicionado.

`GET /api/cliente/anexo/{id}` usa `customer_attachment_access` com `service_role` para validar a sessão e relação do cliente, auditar a abertura e obter o caminho autorizado ou a situação de retenção. Só depois gera URL assinada de 60 segundos no bucket privado `customer-attachments`. O Next encaminha a sessão ao Go condicionalmente e mantém o fluxo atual como fallback.

`POST /api/cliente/sair` encaminha ao Go a revogação da sessão customizada do cliente por `customer_logout` sob `authenticated`. O Next continua encerrando sessões de cadastro, limpando todos os cookies e mantendo a RPC atual como fallback. Sem migration ou grant novo.

## Catálogo da API de parceiros

As rotas `GET /api/v1/catalogo`, `/vendas`, `/antecipacoes`, `/clientes` e `/parcelas`, a consulta `GET /api/v1/produtos?sku=...`, os lookups `GET /api/v1/clientes/{cpf}` e `/api/v1/solicitacoes/{protocolo}` e a importação idempotente `POST /api/v1/produtos` têm implementação Go/pgx com adaptador Next condicional. A conexão `DATABASE_URL` permanece dedicada a `authenticated`; essas rotas usam o pool opcional `STORE_API_DATABASE_URL`, cujo login dedicado deve ser `NOINHERIT`, sem `SUPERUSER`/`BYPASSRLS` e membro apenas de `credmais_go_partner_api`. Essa role só recebe `EXECUTE` nos wrappers `public.go_store_api_list`, `public.go_store_api_product`, `public.go_store_api_lookup`, `public.go_store_api_authorize_product_import` e `public.go_store_api_import_products`. A pré-autorização do POST de produtos aplica escopo e rate limit antes de ler o corpo; o wrapper de gravação confere novamente a identidade, ambiente, escopo, unidade e invariantes da importação SQL. Nenhum login ou credencial dessa role foi provisionado em produção. Sem o pool ou `GO_BACKEND_INTERNAL_URL`, o Go responde indisponível e Next mantém o fluxo atual. O adaptador encaminha somente os cabeçalhos da chave/IP e, na importação, o tipo de conteúdo e a chave de idempotência. O `POST /api/v1/clientes` usa Go condicional com fallback Next.

Os parâmetros `desde`, `alterados_desde`, `limite` e `cursor`, o formato de erro e os campos públicos são mantidos. A migration `202612260575_go_store_api_partner_reads.sql` e `tests/db/go-store-api-wrapper.sql` cobrem o limite de privilégios do wrapper em PostgreSQL descartável. A ativação por ambiente segue pendente.

`POST /api/v1/clientes` também tem implementação Go/pgx condicional. A pré-autorização exige `clientes:gravar` e aplica rate limit antes da leitura do corpo; o proxy encaminha `x-legal-basis-confirmed` e o wrapper SQL confere novamente identidade, ambiente e escopo antes de delegar a `import_store_api_customers`. Sem `GO_BACKEND_INTERNAL_URL`, o fallback Next continua ativo. A role restrita precisa de `EXECUTE` em `public.go_store_api_authorize_customer_import` e `public.go_store_api_import_customers` após a migration correspondente ser aplicada no ambiente.
