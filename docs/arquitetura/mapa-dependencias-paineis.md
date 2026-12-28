# Mapa de dependências dos painéis e plano de separação

Data do mapa: 28/12/2026
Commit observado: `dc9b16ae74055e5e3259e0433e77651829664f34`

Revisão arquitetural: `main` em `dc9b16ae74055e5e3259e0433e77651829664f34`. As contagens de arquivos, rotas, código e imports foram refeitas nesta árvore.

## Objetivo

Preparar repositórios separados sem mudar autenticação, RLS, rotas públicas,
integrações financeiras ou o fluxo de release. Este documento é um inventário
de fronteiras; ele não autoriza mover código, trocar DNS ou mudar produção.

## Situação atual

O projeto é um monorepo com uma imagem Next.js. O `src/proxy.ts` já separa os
hosts de operador, loja e cliente por redirecionamento, mas o destino ainda é o
mesmo processo e a mesma imagem:

| Superfície | Rotas principais | Diretórios de código | Host de produção |
| --- | --- | --- | --- |
| Operador | `/operador/**` | `src/app/operador/**` | `admin.credcompras.com` |
| Loja, rede e rua | `/loja/**`, `/unidades/**`, `/rua/**` | `src/app/loja/**`, `src/app/unidades/**`, `src/app/rua/**` | `loja.credcompras.com` |
| Cliente e links privados | `/cliente/**`, `/c/**`, `/pagar/**`, `/identidade/**`, `/enviar/**`, `/recibo/**` | diretórios correspondentes em `src/app/` | `cliente.credcompras.com` |
| Público e entrada | `/`, `/crediario-digital`, `/entrar/**`, `/cadastro-loja/**`, `/termos`, `/privacidade`, `/desenvolvedores` | diretórios correspondentes em `src/app/` | `credcompras.com` |
| API Go | `/api/**` interno e `/api/v1/**` | `credmais-backend/**` + adaptadores em `src/**` | rede interna / `api.credcompras.com` |
| Visão | OCR e comparação facial | `services/vision/**` + cliente em `src/lib/vision/**` | rede interna |
| Banco e operação | migrations, RLS, funções, release e testes SQL | `supabase/**`, `deploy/**`, `tests/db/**` | projeto Crediario |

O app ainda compartilha `package.json`, `pnpm-lock.yaml`, `next.config.ts`,
`Dockerfile`, `src/proxy.ts`, `src/app/layout.tsx`, `public/**` e o conjunto de
Server Actions. Esses arquivos são dependências de plataforma, não de um painel
isolado.

## Tamanho e acoplamento observado

Contagem da árvore versionada do commit observado. `Arquivos` inclui todos os
arquivos rastreados sob as raízes de cada grupo; `Código` conta os arquivos
classificados no manifesto AST do Graphify. `Rotas/layouts` conta arquivos
`page.tsx`, `route.ts` e `layout.tsx`. Importações externas ao grupo usam as
relações `imports`, `imports_from`, `dynamic_import` e `re_exports`: o primeiro
número conta pares únicos de arquivo de origem e arquivo importado; o segundo
conta arquivos locais de destino únicos. Pacotes externos são excluídos.

| Grupo | Arquivos | Rotas/layouts | Código | Pares de import fora do grupo | Destinos locais únicos |
| --- | ---: | ---: | ---: | ---: | ---: |
| Operador | 328 | 140 | 252 | 1.707 | 275 |
| Loja, rede e rua | 249 | 129 | 199 | 1.531 | 283 |
| Cliente e links privados | 108 | 35 | 102 | 345 | 91 |
| Público e entrada | 28 | 17 | 23 | 74 | 33 |

## Rotas e layouts no `main` atual

Contagem da árvore `main` no commit `dc9b16ae74055e5e3259e0433e77651829664f34`. Conta `page.tsx`, `route.ts` e `layout.tsx` sob as raízes indicadas; `src/app/api/**` fica fora das contagens de telas. Em público/entrada, inclui a página raiz `src/app/page.tsx` e o layout global `src/app/layout.tsx`.

| Superfície | Raízes contadas | Rotas e layouts |
| --- | --- | ---: |
| Operador | `src/app/operador/**` | 140 |
| Loja, rede e rua | `src/app/loja/**`, `src/app/unidades/**`, `src/app/rua/**` | 129 |
| Cliente e links privados | `src/app/cliente/**`, `src/app/c/**`, `src/app/pagar/**`, `src/app/identidade/**`, `src/app/enviar/**`, `src/app/recibo/**` | 35 |
| Público e entrada | raízes públicas da tabela anterior, `/recesso` e `src/app/layout.tsx` | 17 |

## Direção arquitetural baseada no System Design Primer

O [System Design Primer](https://github.com/donnemartin/system-design-primer) reúne conceitos e trade-offs; ele não define um blueprint para copiar. Para este produto, a decisão é manter limites simples e adicionar infraestrutura só quando uma necessidade medida justificar o custo.

| Área | Decisão atual | Rever quando |
| --- | --- | --- |
| Borda e roteamento | Manter Cloudflare e Traefik; hosts de loja, operador, cliente e público continuam roteando para a aplicação atual. Host separado não significa processo ou deploy separado. | Houver necessidade de isolamento de segurança ou disponibilidade que o proxy e a aplicação compartilhada não atendam. |
| Aplicação web | Tratar Next.js como monólito modular: separar domínios e permissões por responsabilidade, preservando o shell e contratos compartilhados enquanto houver dependências diretas entre painéis. | Um domínio conseguir compilar, testar, implantar e reverter sem importar ações, autenticação ou componentes de outro. |
| Go e visão | Manter serviços com fronteira HTTP e contratos próprios; preservar os adaptadores Next e o fallback por rota até provar paridade. Não ativar um serviço só porque é possível implantá-lo separadamente. | O contrato, a autorização, a observabilidade e o rollback estiverem validados no sandbox para cada fatia. |
| Dados e consistência | Supabase/Postgres continua como fonte de verdade. RLS e funções SQL aplicam isolamento por unidade; dinheiro e efeitos financeiros continuam transacionais e idempotentes. | Réplicas ou partições só entram se medições mostrarem gargalo após ajustar consultas e índices, com orçamento explícito para dados defasados. |
| Trabalho assíncrono | Reutilizar as filas no banco, cron, deduplicação, `skip locked`, idempotência e heartbeats já existentes. | O atraso e o volume medidos excederem as janelas operacionais e justificarem um broker separado. |
| Cache | Cachear assets e conteúdo público que tolere atualização atrasada. Não compartilhar cache de sessão, dados por loja, pagamentos ou documentos privados. | Uma leitura segura e identificada como gargalo tiver limite de defasagem definido e teste de isolamento. |
| Disponibilidade e escala | Manter candidata isolada, backup, health check e rollback no fluxo da VPS atual. Não adotar active-active, multi-região ou sharding sem metas de recuperação e evidência de capacidade. | Métricas de pico mostrarem saturação persistente ou um requisito de disponibilidade/recuperação exigir outra topologia. |

Antes de aprovar Redis, Kafka, novas réplicas, sharding ou uma aplicação por painel, registrar tráfego de pico, latência p95/p99 por rota, taxa de erro e timeout, CPU/RAM, conexões e consultas lentas do Postgres, idade das filas e heartbeats. Os alvos numéricos de latência e disponibilidade ainda não estão definidos; devem ser decididos com uma linha de base operacional, sem presumir escala de entrevista.

### Ordem de evolução

1. Atualizar o inventário de arquivos, imports, rotas e contratos a partir do `main` atual; manter o monorepo como fonte de verdade enquanto isso.
2. Consolidar a fronteira de Go e visão, com contrato versionado, testes de compatibilidade e fallback Next mantido.
3. Separar site público e portal de cliente; depois loja/rede; operador por último, retirando primeiro os imports e ações cruzados.
4. Para cada corte, produzir artefato e rollback independentes, validar no sandbox e migrar um host de cada vez. Não mudar DNS ou produção durante a etapa de paridade.

Extração sobre o código de `98268d2e03fc8ed4e3b0b55e59c881b2e0825597`, com
Graphify 0.9.92 e o comando `graphify . --code-only --no-cluster --force
--max-workers 2 --out <diretório temporário>`, em uma saída temporária limpa. Os
4.201 arquivos de código detectados geraram um grafo com 10.158 nós e 38.103
ligações em `graphify-out/graph.json` (arquivo ignorado pelo Git). O código desse
SHA é igual ao código no `main` atual
`dc9b16ae74055e5e3259e0433e77651829664f34`; entre eles só mudou este documento.
O escaneamento também encontrou 386 arquivos não código, ignorados nesse modo,
e 213 arquivos sem tipo suportado. Dos arquivos de código, 2.311 `.sql` não
contribuíram porque
`tree_sitter_sql` não está disponível, 77 não produziram símbolos e
`src/styles/tokens.css` foi ignorado pelo filtro de conteúdo sensível. Nenhuma
dependência foi instalada.

O diagnóstico estrutural reportou 87 autoarestas e 686 grupos de arestas com os
mesmos extremos e relações diferentes; uma projeção para grafo direcionado
simples colapsaria 686 arestas. O JSON bruto mantém as 38.103 ligações. Migrations
e funções SQL continuam conferidas separadamente pelos scripts e pela
documentação do projeto.

## Dependências compartilhadas

### Usadas pelos quatro grupos de interface

- `src/components/route-states.tsx`
- `src/components/ui.tsx`
- `src/lib/pdf.ts`
- `src/lib/store/registration.ts`
- `src/lib/ui/labels.ts`
- dependências de `package.json`

### Compartilhadas por operador, loja e cliente

- autenticação e sessão: `src/lib/auth/access.ts`, `src/lib/supabase/*`,
  `src/app/actions/auth.ts`;
- sessão de unidade: `src/lib/store/active-unit.mjs`;
- UI transversal: `modal-action`, `confirm-action`, `pending-submit`,
  `list-pagination`, `copy-button`, `register-service-worker` e componentes ERP;
- negócio financeiro: `src/lib/bank/asaas.ts`, `src/lib/billing/payment-terms.ts`
  e `src/lib/push/send.ts`;
- formatos, datas, dinheiro, máscaras e validação de CNPJ.

### Compartilhadas por operador e loja

Há um segundo grupo grande de ações e domínios, incluindo aplicações, bureau,
cancelamentos, clientes, taxas, busca, ferramentas de operador, lojas,
termos, catálogo, relatórios, CSV e componentes de análise/documentos.

### Ligações entre áreas que impedem um corte por pasta

- `src/app/unidades/equipe/grant-fields.tsx` importa diretamente
  `src/app/loja/equipe/staff-access-fields.tsx`.
- Rotas do operador e da loja usam as mesmas Server Actions em
  `src/app/actions/**`.
- O cliente compartilha ações de contato, organização, solicitações, pagamentos
  e módulos com loja ou operador.
- O shell, `src/proxy.ts`, CSP, cookies, preview e redirecionamentos são globais.

Essas ligações devem virar pacote/contrato compartilhado antes de os diretórios
serem removidos de um repositório.

## Backend Go e serviço de visão

### Go

No `main` atual, 24 arquivos em `src` leem `GO_BACKEND_INTERNAL_URL` (comando:
`rg -l GO_BACKEND_INTERNAL_URL src`). O proxy preserva o fallback Next quando
a variável não está configurada. O binário Go registra
famílias de rotas para:

- readiness e saúde;
- insights da loja e financeiro do operador;
- anexos e documentos do operador;
- notificações e presets de relatório;
- calendário, sessão, atividade, exportação, documentos, contratos e anexos do
  cliente;
- API de parceiros em `/api/v1/**`.

O backend é o candidato mais simples para um repositório próprio porque já tem
`go.mod`, `Dockerfile`, testes, README e fronteira HTTP. A separação não pode
remover os adaptadores Next nem ativar o Go em produção antes de validar JWT,
role PostgreSQL dedicada, RLS, Storage e contratos de resposta.

### Visão

O serviço Python também já possui `Dockerfile`, dependências travadas, testes,
manifesto de modelos e readiness. O app chama somente `src/lib/vision/client.ts`
e `src/lib/vision/readiness.ts`, usando `VISION_URL` e `VISION_TOKEN` privados.
OCR indisponível continua sendo falha explícita; não pode virar resultado
simulado durante a migração.

## Contratos que precisam ser congelados antes do corte

1. Hosts, caminhos, cookies, headers de origem e redirecionamentos de
   `src/proxy.ts`.
2. Sessão Supabase, MFA, `requireRole()`, `requireStore*()`, `operatorCan()` e
   `storeCan()`.
3. Cabeçalho `x-active-store`; a unidade continua sendo resolvida no servidor e
   no banco por `private.current_store_id()`.
4. Server Actions e Route Handlers que ainda falam diretamente com Supabase.
5. Respostas HTTP do Go e da API de parceiros, incluindo erros e idempotência.
6. Cliente Vision: `/v1/ocr`, comparação facial, limites, timeout e vocabulário
   de estados.
7. Migrations, grants, RLS, buckets privados, auditoria e nomes das funções SQL.
8. Contrato de release: commit, manifesto, imagem, rollback e health checks.

## Ordem segura de separação

### Fase 0 — inventário e travas (agora)

- manter o monorepo como fonte de verdade;
- versionar este mapa e criar uma lista de rotas por host;
- adicionar testes de contrato para redirects, cookies, API Go e Vision;
- não mudar DNS, banco, nomes de tabelas, claims ou buckets.

### Fase 1 — repositórios de serviços

Criar `credmais-backend` e `credmais-vision` preservando histórico, Dockerfiles,
testes e contratos. O monorepo continua contendo os adaptadores e pode apontar
para os serviços apenas em sandbox até a validação completa.

### Fase 2 — pacote de contratos e núcleo compartilhado

Publicar de forma privada os tipos/contratos que precisam ser iguais entre
repositórios. Não começar compartilhando toda a pasta `src/lib`: extrair apenas
contratos, validações puras e componentes comprovadamente neutros. Regras de
segurança e dinheiro continuam no banco ou no serviço dono, não em cópias de UI.

### Fase 3 — público e cliente

Separar primeiro o site público e, depois, o portal do cliente com seus links
privados. Manter `/c`, `/pagar`, `/identidade`, `/enviar` e `/recibo` juntos do
portal até validar tokens, no-store, referrer policy, upload e aceite de
contrato.

### Fase 4 — loja e rede

Extrair loja, rua e unidades como um produto de loja inicialmente. Só depois
considerar repositórios distintos para rede/rua se o contrato de sessão e
permissões não depender mais de imports entre `src/app/loja` e `src/app/unidades`.

### Fase 5 — operador

Separar o operador por último: é o maior conjunto de rotas e compartilha ações,
relatórios, documentos, finanças e componentes com a loja. A extração deve ser
feita por domínio/contrato, não por cópia das 140 rotas.

## Estratégia de migração sem quebra

1. Criar o novo repositório a partir de uma divisão com histórico (`git subtree`
   ou ferramenta equivalente), sem apagar o monorepo.
2. Fazer o novo app compilar e testar contra o mesmo sandbox e o mesmo Supabase;
   nenhuma migration nova durante a primeira paridade.
3. Publicar em domínio de QA separado e comparar login, MFA, permissões,
   unidade ativa, uploads, contratos, pagamentos, webhooks e auditoria.
4. Alterar o proxy para encaminhar somente um host por vez ao candidato, mantendo
   o app antigo como rollback.
5. Monitorar health, logs, erros e fluxos reais; só então remover a rota antiga.
6. Repetir por painel, com release e rollback independentes, sem compartilhar
   segredos entre repositórios.

## Critérios de conclusão da preparação

- todos os caminhos públicos têm um dono único;
- nenhuma página de um painel importa arquivo de outro painel;
- ações compartilhadas têm contrato explícito ou foram movidas para o serviço
  dono;
- API Go e Vision têm contratos versionados e testes de compatibilidade;
- migrations, RLS, Storage e auditoria continuam em uma única fonte de verdade;
- cada repositório gera seu próprio artefato, health check e rollback;
- a troca de host pode ser revertida sem migration destrutiva.

## Próximo recorte de implementação

O próximo trabalho seguro é criar apenas os manifests de rotas/contratos e os
testes de fronteira para Go, Vision e `src/proxy.ts`. Depois disso, separar o
repositório Go, validar no sandbox e só então iniciar o corte dos painéis.
