# Migração progressiva para Go e PostgreSQL direto

## Objetivo

Adotar React/TypeScript/Next.js para a experiência web, Flutter/Dart para apps móveis, Go/Chi para backend, PostgreSQL acessado por sqlc + pgx, Redis para cache, River para filas, REST + WebSockets, OpenAPI, Grafana/Prometheus/Sentry e Docker/Coolify. Supabase Auth e MFA permanecem no primeiro corte. A publicação via GitHub Actions substitui a decisão anterior de não usá-las somente quando o novo fluxo de release tiver equivalência provada.

A migração é por fatias. Next.js continua atendendo as rotas não migradas. Cada rota mantém seu contrato até consumidores serem inventariados e a substituição verificada. Cada operação tem um único escritor; não fazer dupla escrita geral.

## Estado inicial observado

- `supabase/migrations/` tem 531 migrations e 382 arquivos referenciam `auth.uid()`, `auth.role()` ou `auth.users`.
- Há chamadas RPC e Storage distribuídas pelo app; as regras financeiras, de permissão e unidade seguem no PostgreSQL.
- O backup sintético de QA foi restaurado com sucesso em banco temporário PostgreSQL 17.11 na distribuição usada pelo sandbox. O dump não restaurou em PostgreSQL oficial vazio sem provisionar roles e extensões Supabase.
- `services/api-go/` inicia a migração: pool pgx e `/health/live` e `/health/ready`. Ainda não recebe tráfego nem contém rotas de negócio.

## Invariantes

1. Preservar UUIDs, dados, contratos HTTP/OpenAPI, regras financeiras e trilhas de auditoria.
2. Supabase Auth/MFA fica ativo inicialmente. Go valida tokens e MFA; nenhum token, `store_id` ou papel enviado pelo cliente é aceito sem validação.
3. RLS continua sendo limite de isolamento. Claims de usuário, papel e unidade devem ser aplicados em contexto transacional local à conexão pgx, sem vazamento entre requisições do pool.
4. Valores monetários continuam em centavos inteiros; percentuais, em basis points.
5. Integrações externas preservam reserva, idempotência, chamada, registro e reconciliação.
6. Arquivos privados não ficam públicos: migração para S3 exige checksum, metadados, controle de acesso e auditoria antes de retirar Storage.
7. Migrações de banco são aditivas quando necessário para compatibilidade e rollback; backup e restauração são gates do corte.

## Fatias de execução e gates

### 1. Plataforma Go

Concluir configuração reproduzível Go, Chi, pgx, sqlc, logs, timeout, shutdown, readiness, Docker e CI. O serviço permanece sem rota pública até conexão isolada, imagem e observabilidade serem verificadas.

**Gate:** teste unitário, análise estática, build reproduzível e readiness real em PostgreSQL de QA.

### 2. Contexto de Auth/RLS

Manter Supabase Auth e o hook MFA atual. Criar middleware Go que valida a sessão com Auth, resolve associação e unidade ativa pelo servidor e inicia transação com claims locais. Nunca reutilizar claims de uma conexão devolvida ao pool.

**Gate:** testes de sessão expirada, MFA ausente, perfil errado, unidade trocada, duas unidades e tentativas de acesso cruzado; todas as políticas RLS aplicadas no PostgreSQL.

### 3. API v1

Migrar endpoints externos em lotes pequenos, começando por leituras. Depois migrar escritas com a mesma validação, idempotência, códigos de erro e OpenAPI. Go chama funções SQL existentes até o domínio ter justificativa e prova para outra interface.

**Gate:** testes de contrato contra rotas atuais, chaves live/teste, escopo, rate limit, idempotência e banco de QA. Roteamento por caminho só após equivalência.

### 4. Painéis Next.js

Migrar consultas e Server Actions por domínio, mantendo Next como frontend e proxy temporário. O navegador não ganha acesso direto ao Postgres. Remover PostgREST somente quando nenhum consumidor direto restar.

**Gate:** jornadas completas de loja e operador, permissões em cada action, unidade ativa por requisição, acessibilidade e comparação de contratos.

### 5. Arquivos e eventos

Migrar Storage a S3 privado com inventário/checksum, URLs assinadas curtas e auditoria. Substituir Realtime gradualmente por WebSockets; mensagens e notificações precisam preservar isolamento por usuário/unidade.

**Gate:** reconciliação integral de objetos, acesso negado entre unidades, expiração de URL, auditoria e comportamento de reconexão.

### 6. Jobs e cache

Mover cron para workers River com reservas/locks e idempotência preservados. Introduzir Redis somente para cache apropriado, com invalidação e fallback explícitos; Postgres continua fonte de verdade.

**Gate:** duplicação, retry, indisponibilidade de Redis, interrupção de worker, jobs pendentes e heartbeats monitorados.

### 7. Banco independente e recuperação

Inventariar extensões, roles, schemas `auth`/`storage`/`realtime`, grants e funções. Manter as dependências necessárias ao Supabase Auth inicial; retirar os demais componentes somente após consumidores migrarem. Preparar backup compatível, restore ensaiado, ledger de migrations e rollback.

**Gate:** restore em instalação limpa do alvo, comparação de objetos/constraints/RLS/dados e ensaio de rollback sem apagar gravações posteriores.

### 8. Flutter e release

Criar apps Flutter para Android/iOS usando API e sessões suportadas, sem duplicar regras de negócio. Adotar GitHub Actions para CI e release após equivalência com o processo atual, mantendo candidato, digest, rollback, smoke e saúde.

**Gate:** jornadas equivalentes, sessões/MFA, armazenamento de documentos, distribuição assinada e recuperação de release.

## Critério de conclusão

A migração termina quando todas as rotas e jobs do inventário tiverem proprietário Go ou destino documentado, não houver tráfego funcional dependendo de PostgREST/Storage/Realtime, os apps Flutter cobrirem o escopo aprovado, backups forem restauráveis no alvo final, e os gates de segurança, contrato, jornada e release passarem. Nenhuma etapa autoriza desligar serviços ou alterar produção antes dessas provas.
