# Migração incremental do backend para Go

## Objetivo e limites

Migrar o backend da aplicação para Go com Chi e acesso direto ao PostgreSQL via pgx/sqlc, preservando o frontend Next.js. Supabase Auth e MFA permanecem no primeiro estágio; o serviço Go valida as sessões existentes. Armazenamento, integrações financeiras, mensagens, bureau, IA e contratos públicos continuam com o comportamento atual durante a transição.

Este plano não autoriza remoção de serviços, alteração destrutiva de dados, troca de contratos externos nem ativação em produção. A branch Astro existente fica separada e não é incorporada a esta trilha.

## Estado observado

- A arquitetura documentada ainda concentra frontend e backend em Next.js e usa Supabase Postgres/RLS/RPCs: `docs/arquitetura/backend-e-deploy.md` §§1.1–1.4.
- O produto registra Next.js 16 e Supabase auto-hospedado em `PRODUCT.md` §“Decisões técnicas”.
- No `origin/main` atualizado, o checkout contém 125 Route Handlers, sendo 66 em `src/app/api`, e 106 módulos em `src/app/actions`.
- O `go.mod` e o serviço inicial descritos abaixo são o primeiro código Go desta trilha; ainda não há `sqlc.yaml` nem especificação OpenAPI raiz.
- Leituras de páginas ainda usam cliente Supabase com a sessão e RLS; escritas passam por Server Actions e RPCs. Exemplos: `src/lib/supabase/server.ts`, `src/lib/auth/access.ts` e `src/app/actions/applications.ts`.
- O banco guarda invariantes importantes em funções SQL. O documento de backend exige que autorização, unidade ativa e regras financeiras continuem verificadas no banco.
- O serviço Go expõe liveness/readiness e a primeira leitura protegida do painel da loja. O consumidor Next segue ativo; a branch Astro contém trabalho local separado e foi preservada.
- A base usa Go 1.27, Chi 5.5 e pgx 5.14. `GET /healthz` e `GET /readyz` estão implementados em `credmais-backend/internal/health/routes.go`; a readiness faz ping com limite de um segundo.
- Na VPS de sandbox, `go test -race ./...`, `go vet ./...` e `go build` passaram no contêiner Go 1.27.5. O serviço também respondeu `ready` contra um PostgreSQL 17 descartável em rede Docker isolada; containers e rede do teste foram removidos.

## Limites a preservar

1. Next.js continua responsável pelas telas, navegação e renderização. Chamadas de tela podem ser adaptadas para o serviço Go quando uma fatia migrar.
2. Supabase Auth/MFA continuam como autoridade de identidade inicialmente. Cookies, claims, MFA recente, convite e recuperação de sessão precisam manter a compatibilidade.
3. Go usa conexões diretas ao PostgreSQL. Cada requisição autenticada deve carregar identidade e unidade ativa em uma transação, com contexto de sessão restrito à transação para impedir vazamento entre conexões do pool.
4. RLS e funções SQL existentes permanecem ativas durante a migração. Não duplicar invariantes financeiras no Go nem conceder ao serviço privilégios amplos para contornar políticas.
5. Preservar paths, métodos, payloads, códigos de resposta e autenticação dos endpoints públicos, API v1, webhooks e cron. Mudança de contrato requer versão e transição próprias.
6. Efeitos externos mantêm reserva, idempotência, registro e conciliação; Asaas continua sendo o único provedor financeiro.
7. Nenhuma migration destrutiva ou retirada do Supabase acontece no mesmo estágio que introduz o Go.

## Plano por fases

| Fase | Escopo | Limite | Prova para avançar |
| --- | --- | --- | --- |
| 0. Inventário de contratos | Agrupar rotas, Server Actions, leituras de páginas, RPCs, autorização, integrações e cron por domínio; identificar consumidores e semântica atual | Somente leitura e documentação; sem alterar runtime ou banco | Matriz com método/path, entrada, papel/escopo, RPC/tabelas, efeito externo e verificação existente para cada contrato migrável |
| 1. Base Go | Chi, configuração, logs, shutdown, `/healthz` e `/readyz`, conexão pgx | Sem tráfego de negócio; sem dependência nova no Next | **Concluída:** testes unitários, ping em PostgreSQL 17 isolado, `go vet` e build reproduzível passaram |
| 2. Identidade e contexto | Validar sessão Supabase/MFA, origem, papel, permissões e unidade ativa; estabelecer contexto RLS dentro da transação | Não alterar Auth, cookies nem política RLS | Casos de token inválido/expirado, papel insuficiente, MFA vencido e tentativa entre unidades negados; conexão reutilizada sem contexto residual |
| 3. Leituras de baixo risco | Migrar um domínio de leitura por vez; Next encaminha as chamadas ao Go preservando a resposta | Sem gravação nem mudança de tela além do adaptador necessário | Comparação de payload e permissões, paginação, filtros e isolamento em PostgreSQL descartável |
| 4. Escritas por domínio | Migrar Server Actions para operações Go, mantendo SQL/RPC que ainda seja a fonte da regra | Uma fatia por vez; manter caminho anterior disponível até comprovar equivalência | Testes de contrato, autorização, idempotência e regressão; diferença de resposta zero nos cenários cobertos |
| 5. Públicos, jobs e integrações | Links por token, uploads/arquivos, webhooks, cron, filas e integrações externas | Migrar separadamente por risco; nenhuma chamada real em QA | Assinatura/autenticação, replay/deduplicação, reserva, retry e conciliação verificados com fakes ou ambiente isolado |
| 6. Operação e retirada gradual | Docker/Coolify, métricas, alertas, limites, runbooks, tráfego por domínio e remoção posterior de handlers antigos | Retirar somente quando não houver consumidor e rollback estiver provado | Candidata isolada saudável, métricas e alarmes operacionais, rollback testado; produção exige fluxo de release e autorização já documentados |

## Ordem inicial sugerida

Após concluir a fase 0, escolher um fluxo de leitura sem dados sensíveis como primeira fatia. Evitar iniciar por pagamentos, decisão de crédito, documentos privados, Auth/MFA ou rotinas financeiras. A ordem final deve refletir os contratos e dependências encontrados no inventário, não apenas a estrutura de pastas.

## Riscos e verificações obrigatórias

- **Contexto RLS em pool:** executar cada operação com identidade e unidade vinculadas à transação; testar reuso da mesma conexão entre usuários/unidades.
- **Privilégio de banco:** inventariar os papéis efetivos e ACLs antes de escolher o usuário do serviço Go. Não usar credencial de administrador como atalho.
- **Auth/MFA:** confirmar método de validação e claims realmente emitidos pela instalação atual antes de codificar middleware.
- **Server Components:** parte das leituras atuais não atravessa Route Handler. Migração exige adaptadores server-to-server ou uma camada de consulta compatível sem expor segredos ao navegador.
- **RPCs:** a contagem e os consumidores precisam ser mapeados. Não reimplementar regra SQL em Go até que cada invariável tenha teste de equivalência.
- **Dinheiro e integrações:** pagamentos, boletos e repasses não entram em modo sombra que gere efeitos duplicados; QA usa dublês e dados sintéticos.
- **Estado Git:** esta trilha usa branch própria baseada no `origin/main` atualizado. A branch Astro com alterações não publicadas permanece intacta. A branch Go ainda precisa de validação, revisão e integração pelo fluxo documentado.

## Critério de conclusão da migração

Todos os contratos previstos no inventário têm implementação Go e consumidores migrados; as verificações de autorização, isolamento multiunidade, dados, integrações, jobs e contratos passam; o serviço tem release e rollback documentados; e a retirada do backend anterior ocorre apenas depois da prova de ausência de consumidores. Até lá, a migração é parcial e o Supabase permanece operacional.


## Situacao em 26/12/2026

- Fase 1 (base Go): concluida, com health/readiness e acesso pgx testados no PostgreSQL isolado.
- Fase 0 (inventario): indice estatico inicial em [`go-backend-route-inventory.md`](go-backend-route-inventory.md), com os 66 Route Handlers de `src/app/api` e 106 modulos de Server Actions. A revisao de contratos, consumidores, autorizacao e efeitos ainda nao terminou.
- Fase 4 (escritas): fatias de notificacao `markAllNotificationsRead` e `manageNotifications` migradas para endpoints Go condicionais, com fallback Next idempotente e gate sobre papel, MFA, termos, unidade e ownership preservado pelo RPC. A configuracao de Go e a ativacao de trafego continuam pendentes.
- Fase 2: middleware JWT e contexto transacional implementados; configuração de produção e login DB dedicado pendentes. Fase 3: leitura de insights com adaptador Next condicional; equivalência de dados ainda pendente. Fase 4: primeiro upload migrado com fallback; demais escritas pendentes. Fases 5 e 6 pendentes; Next.js continua servindo a aplicação.
- Sandboxing: a role `authenticated` consultada no banco de sandbox nao tem `BYPASSRLS`; o JWKS publica atual anuncia ES256. Esses dados nao confirmam a configuracao de producao.


## Atualizacao de fase 4 (27/12/2026)

`saveReportPreset` e `manageReportPreset` agora usam `POST /api/actions/operator/report-presets` quando Go está configurado. A RPC SQL preserva autorização de operador, ownership e limite de registros. O adaptador Next só usa a RPC de fallback quando a chamada ao Go não começou; falha de transporte após enviar `save` ou `duplicate` não é repetida, para não criar duplicatas. Não houve mudança de schema, grants, dados ou configuração de tráfego.

`manageCustomerActivity` agora usa `POST /api/actions/customer/manage-activity` condicionalmente. O token customizado do cliente é validado pela RPC existente sob a role `authenticated`; a ação preserva filtros, redirects e fallback ao Supabase em indisponibilidade. A mudança não adiciona persistência nem grants.

A página `/cliente/avisos` também pode buscar avisos, anúncios e preferências por `POST /api/actions/customer/activity-feed`, que chama as RPCs token-scoped existentes sob a role `authenticated`. O adaptador preserva o fallback às três leituras independentes quando Go falha ou devolve conteúdo incompatível, mantendo os resultados parciais. Nenhuma migration, grant ou configuração de tráfego foi alterada.

`revokeSession` também pode chamar Go por `POST /api/actions/customer/revoke-session`. A RPC existente conserva a autorização por sessão e titularidade; a Server Action mantém validação, limpeza dos cookies da sessão atual, redirects e fallback em indisponibilidade. Nenhuma migration, grant ou configuração de tráfego foi alterada.

## Atualizacao da fase 2 (26/12/2026)

- Criado `credmais-backend/internal/auth`: valida claims de usuario Supabase, algoritmo permitido, issuer, audience e expiracao. A camada suporta JWKS assinados de forma assimetrica e um construtor separado para HS256 legado; o segredo nao e carregado nem provisionado nesta etapa.
- Criado `credmais-backend/internal/database`: instala `SET LOCAL ROLE authenticated`, claims completas verificadas e `x-active-store` em uma transacao. MFA e autorizacao continuam nas funcoes SQL/RLS atuais.
- Teste de integracao em PostgreSQL 17 descartavel confirmou duas identidades isoladas em uma conexao reutilizada e sem vazamento do header de unidade.
- O middleware esta montado somente na rota da fase 3 e apenas quando a configuracao JWT estiver completa. A role/login dedicado do servico, issuer efetivo, algoritmo/secret ativo de producao e adaptadores Next continuam pendentes.


## Implementacao incremental das rotas (26/12/2026)

Fase 3 inclui as leituras descritas abaixo. `GET /api/loja/home-insights` tem adaptador Next que mantém `requireStore()` e encaminha ao Go somente a unidade resolvida no servidor; fallback Next permanece. As listagens públicas de `GET /api/v1/catalogo`, `/vendas`, `/antecipacoes`, `/clientes` e `/parcelas`, a consulta `GET /api/v1/produtos?sku=...` e os lookups `GET /api/v1/clientes/{cpf}` e `/api/v1/solicitacoes/{protocolo}` usam Go/pgx direto por pool separado e wrappers SQL restritos; o login de `DATABASE_URL` continua membro apenas de `authenticated`. `POST /api/v1/produtos` também pode usar Go condicional, mas conserva a validação e a importação idempotente do RPC SQL atual. O adaptador Next compartilhado preserva o fallback. A primeira escrita da fase 4 está documentada em [`go-backend-operator-upload.md`](go-backend-operator-upload.md): `POST /api/operador/atendimentos/anexo` implementada em Go, com fallback Next condicional, RLS, autorização SQL existente, Storage privado e registro/auditoria pela RPC atual. As fatias passaram nos testes Go e SQL em PostgreSQL descartável; nenhuma configuração de produção foi alterada.

- Implementada em Go a leitura equivalente de `GET /api/loja/home-insights`; o consumidor segue pela rota Next, que encaminha ao Go quando configurada.
- Consultas sqlc 1.32.0/pgx v5 chamam `store_benchmarks`, `store_customer_list` e `store_repurchase_candidates`; as permissoes `clientes_ler` e `vender`, o bloqueio por mensalidade e o aceite obrigatorio dos termos sao avaliados por funcoes SQL existentes.
- Cada consulta usa sua propria transacao com claims verificadas, unidade ativa e `SET LOCAL ROLE authenticated`, preservando falhas independentes por bloco de informacao.
- O endpoint retorna 403 sem unidade ativa, com bloqueio de mensalidade ou com aceite pendente dos termos, 503 quando a verificacao das permissoes falha, e `private, no-store` quando autorizado.
- A fatia ainda nao tem equivalencia validada contra o PostgREST com dados de teste do produto. O adaptador preserva `requireStore()` e envia a unidade resolvida no servidor; sem `GO_BACKEND_INTERNAL_URL`, a implementação Next segue como fallback. Nenhuma configuração de ambiente foi alterada.
- Implementada `GET /api/operador/anexo/{id}` com JWT Supabase, membership operador ativa, MFA AAL2, `operator_role` valido, termos aceitos, RLS, leitura privada de metadados, auditoria e Storage Supabase. O Route Handler Next encaminha a sessao validada ao Go apenas quando `GO_BACKEND_INTERNAL_URL` estiver definida; sem a variavel, conserva o fluxo atual. A configuração e a ativação em ambiente seguem pendentes.
- As funções de autorização e leitura do caminho privado ficam em `private`, restringem `object_path` à chamada autenticada e gravam `customer_attachment.accessed`; grants diretos da tabela não foram ampliados. A migration, o teste SQL específico e a integração HTTP passaram em bancos descartáveis PostgreSQL 16/17. A suíte SQL completa teve 259/300 arquivos aprovados; falhas de pagamentos e relatórios também reproduziram no commit base limpo.
- `credmais-backend/internal/storeinsights/schema.sql` e um arquivo de assinaturas para analise sqlc, nao uma migration nem uma fonte de schema para aplicar no banco.

## Imagem de runtime Go (27/12/2026)

- `credmais-backend/Dockerfile` monta um binario Linux estatico com Go 1.27.5 e o executa em `gcr.io/distroless/static-debian12:nonroot`, na porta 8080.
- Build candidato no sandbox passou. A inspeção confirmou usuário 65532, entrypoint `/app/credmais-backend`, porta 8080 e falha explícita sem `DATABASE_URL`.
- A imagem não configura credenciais, não foi publicada e não ativou tráfego. Deploy/Coolify, login restrito, configuração privada, saúde com PostgreSQL e rollback do serviço Go continuam pendentes.

Na migração gradual das escritas da API parceira, `POST /api/v1/clientes` segue o fallback condicional e usa wrappers próprios para preservar `clientes:gravar`, confirmação de base legal, rate limit, isolamento, idempotência e projeção sem dados pessoais. A ativação depende da migration 202612270579 e da configuração do pool/role restrita no ambiente de destino.

## Leitura do resumo financeiro do operador (27/12/2026)

- `GET /api/operador/financeiro/resumo` lê as RPCs financeiras e os mesmos conjuntos de tabelas usados por `/operador/financeiro`. O Go usa transações pgx com claims Supabase, `SET LOCAL ROLE authenticated` e uma checagem `private.is_operator()` antes de qualquer leitura direta.
- A página mantém `requireOperator()` e usa o endpoint Go apenas quando `GO_BACKEND_INTERNAL_URL` está configurada; sem essa variável, conserva as consultas Next existentes. A sessão vai ao Go somente por Bearer interno, e a resposta usa `private, no-store`.
- Período de 7 ou 30 dias, calendário `America/Sao_Paulo`, valores inteiros em centavos, falhas parciais, corte das leituras paginadas em 20.000 linhas e visibilidade da fila de antecipações são preservados. O Go chama as RPCs atuais; nenhuma regra financeira SQL ou migration foi alterada.
- Validações no sandbox: Go unitário e integração pgx com PostgreSQL 16 descartável, `go test -race ./...`, `go vet ./...`, `go build ./cmd/api`, lint, typecheck e 1.951 testes Node passaram. A revisão independente não encontrou regressão concreta; a lacuna do fixture de autorização foi corrigida para cobrir membership ativa, MFA AAL2, MFA insuficiente e membership inativa, com o teste pgx retestado em PostgreSQL 16 descartável.
- A rota segue desativada sem a configuração JWT do Go e o consumidor Next continua disponível. Nenhum tráfego ou dado de produção foi alterado.

## Leitura da lista de recebimentos do operador (27/12/2026)

- `GET /api/operador/financeiro/recebimentos` lê a página de parcelas pela RPC `operator_billing_installment_page`, mantendo os filtros, período, busca e paginação de 50 itens existentes.
- O Server Component mantém `requireOperator()` e encaminha o JWT ao Go apenas com `GO_BACKEND_INTERNAL_URL`; sem a variável, usa a RPC diretamente pelo caminho Next. Membership ativa e MFA continuam validados por `private.is_operator()` na transação com role `authenticated`.
- A seleção de lojas e contextos de venda continua no Next. A exportação CSV também permanece no fluxo Next porque lê páginas sucessivas; não foi movida nesta fatia.
- Testes unitários e de integração cobrem normalização de filtros, resposta sem cache, operador autorizado, MFA insuficiente, membership inativa e usuário sem papel de operador. Nenhuma migration ou regra SQL foi alterada; nenhum tráfego de produção foi ativado.

## Calendário do cliente (27/12/2026)

- `GET /api/cliente/calendario` pode gerar o ICS pelo Go. O adaptador Next encaminha o token de sessão do cookie somente em Bearer interno; sem configuração Go, falha de transporte ou serviço indisponível, mantém a implementação Next.
- O Go assume `authenticated` dentro de uma transação e chama a RPC existente `customer_overview`, que valida o token de 43 caracteres contra o hash persistido e atualiza `last_seen_at`. O handler retorna somente o arquivo ICS; não registra o token nem o JSON da visão geral.
- Sessões de cadastro e a prévia fictícia continuam no Next, pois não usam a sessão de cliente. Nome do arquivo, identificadores de evento, valores, lembrete, links e `no-store` são preservados.
- Testes Go cobrem elegibilidade e formato; a integração pgx valida role, sessão válida e sessão desconhecida em PostgreSQL 16 descartável. Testes Node cobrem encaminhamento, fallback e contrato do arquivo. Nenhuma migration, role ou grant foi alterado e produção permanece sem tráfego Go.

## Readiness da aplicação (27/12/2026)

- `GET /api/ready` encaminha a probe ao endpoint Go com timeout curto somente quando `GO_BACKEND_INTERNAL_URL` existe; resposta não pronta/inválida, timeout ou falha de transporte volta à consulta Next em `stores`.
- O Go retorna os mesmos contratos `200 {"ready":true}` e `503 {"ready":false}`, sem cache; `/readyz` mantém seu contrato independente para a infraestrutura Go.
- Testes cobrem estados Go pronto/não pronto, proxy, timeout configurado e fallback. A rota fica sem ativação enquanto a URL Go não for configurada.

## Exportação dos dados do cliente (27/12/2026)

- `GET /api/cliente/meus-dados` encaminha a sessão customizada ao Go por Bearer interno e chama a RPC existente `customer_self_export` sob `SET LOCAL ROLE authenticated`. A RPC continua responsável por validar o token e auditar `lgpd.self_export`.
- Go retorna apenas JSON válido, formatado e anexado com o nome atual, `no-store` e 401 para sessão ausente/inválida; falha de banco, timeout ou conteúdo incompatível volta à RPC Next existente.
- Testes cobrem sessão ausente/duplicada, RPC com role no PostgreSQL descartável, payload sintético, cabeçalhos, fallback e contrato do download. Nenhuma migration ou grant é alterado; não há configuração de tráfego Go.
