# Saúde e foco da plataforma

## Prévia Orbyn em revisão — 28/12/2026

- Os painéis administrador, loja e cliente receberam a composição do template OrbynAdmin MIT: navegação, cabeçalhos, cartões e páginas iniciais. As telas de domínio mantêm loaders, permissões e ações existentes. Detalhes em [Orbyn no sandbox](design/orbyn/README.md).
- A branch `sandbox/orbyn-three-panels-20261228` está isolada no sandbox. Não houve integração em main, migration ou alteração de produção; a aprovação visual continua pendente.
- Foram capturadas 13 rotas em 30 imagens, com desktop de 1920 px, celular de 390 px e cliente também em 360 px. O smoke test adicional validou busca, foco/Escape, recolhimento do menu, navegação móvel, favoritos, tema e ocultação de valores; 11 estados sem extrapolar a largura da tela e sem exceções JavaScript.
- Validação final no servidor: lint, TypeScript e build passaram; 2.030/2.030 testes Node, sem falhas, cancelamentos ou testes ignorados. O build gerou 334/334 rotas. A prévia foi reaberta após as verificações.
- Dados de demonstração e gravações bloqueadas. Essa validação não homologa operações financeiras nem provedores externos.

## Revisão de 24/12/2026 em ambiente de testes

A branch `melhoria/fluxo-credito-2412` reúne as correções de ficha, análise, acompanhamento do aceite e recebimentos. O [roteiro de verificação](REVISAO-FLUXO-CREDITO-2412.md) descreve os cenários e as diferenças entre os relatórios.

- Fichas sem preço aguardam a loja. Propostas online com condições estimadas exigem análise humana.
- As quatro migrações de 0561 a 0564 passaram juntas nos testes específicos em PostgreSQL descartável. O ambiente permanente não recebeu essas migrações.
- A homologação da câmera real e dos provedores externos permanece separada. Os dados publicados e o histórico de fichas anteriores não foram reprocessados.

## Revisão de 28/12/2026 — conciliação financeira e fallback

- Pagamentos acima do valor de entrada, mensalidade ou recarga ficam na fila de conciliação, sem baixa automática nem opção de reprocessamento. O operador registra o tratamento externo com motivo e evidência. Excedentes de parcelas mantêm a regra existente de encargos.
- Resumos financeiros, recebimentos, insights da loja e estado de identidade voltam à implementação Next em falha de rede/5xx do Go; as leituras Go têm timeout de 5 segundos. Escritas ambíguas não são repetidas e as rotas de documentos auditados preservam seu fluxo atual.
- No sandbox: sincronização de funções SQL, lint e typecheck passaram; testes Node 2.017/2.017 e SQL 307/307 passaram. O build de produção do commit `e1be6c0dcb220f4bd7f292c9e39982671c7531f7` gerou 334/334 rotas.
- O release `release-e1be6c0dcb22` foi ativado em produção às 04:02:46 UTC; a migration de conciliação foi aplicada depois do backup. Evidências e rollback estão no [registro do release](release/registro/release-e1be6c0dcb22.md).
- A observação de 30 minutos concluiu sem falhas reais: 22 rodadas corrigidas passaram 11/11, e a verificação final confirmou prontidão 3/3, container saudável e cron ativo. O falso positivo do monitor para as classes extras do portal foi corrigido e integrado no PR #265; a suíte focada passou 6/6.
- A migração global do CSS para `@layer` continua como dívida de manutenção. O trabalho precisa ser dividido por blocos e comparado visualmente; mover os skins inteiros já alterou 46 telas entre 5% e 22% dos pixels.

## Atualização de 28/12/2026 — aviso de virada

- `/recesso` agora celebra a virada de 2027 com fogos em SVG/CSS, layout responsivo e movimento reduzido. O bloqueio global de recesso encerrou às 03:00 UTC; a rota direta responde HTTP 200 sem reabrir manutenção nos demais hosts.
- O release `release-3268f7624258` foi ativado às 05:04:23 UTC. Build, candidato isolado e rota `/recesso` passaram; `credcompras.com`, `loja.credcompras.com` e `admin.credcompras.com` ficaram saudáveis. Evidências, backup e rollback estão no [registro do release](release/registro/release-3268f7624258.md).

## Manutenção temporária de fim de ano — 28/12/2026 a 02/01/2027

- A tela `/recesso` informa manutenção e retomada em 02/01/2027 às 00h de Brasília, com a transição visual de 2026 para 2027 e fogos que respeitam movimento reduzido.
- O gate de aplicação bloqueia painéis, rotas de usuário e API de parceiros até o horário de retomada. Só a associação ativa `operator/admin` mantém acesso ao painel operador; a decisão é repetida no servidor antes de ler dados ou executar ações.
- Webhooks, cron e `/api/ready` continuam disponíveis. Sessões Supabase já emitidas continuam sujeitas às RLS existentes; este gate não revoga tokens nem altera políticas do banco.
- O release `release-d6137fb510d8` foi ativado em produção às 17:58:41 UTC. O container ficou saudável; `/api/ready` e `/recesso` responderam HTTP 200, e a OpenAPI de parceiros respondeu HTTP 503 com `system_maintenance`. Evidências, backup e rollback estão no [registro do release](release/registro/release-d6137fb510d8.md).
- A observação de 30 minutos concluiu com 31/31 amostras saudáveis. Cron ativo, sem linhas de erro nos logs do app desde a ativação. A janela termina automaticamente em `2027-01-02T03:00:00Z` (meia-noite de Brasília).

## Snapshot histórico de 22/12/2026

- Este retrato registra a referência usada em 22/12/2026; o SHA aqui não identifica a versão atual.
- Para o estado publicado, use o registro do release mais recente em [`docs/release/registro/`](release/registro/). Ele contém commit, imagem, backup, rollback e conferência de saúde.
- Produção e prévia de QA são ambientes distintos. Não conclua saúde atual apenas pela data deste snapshot.
- Produto: crediário para lojas venderem parcelado no boleto/Pix; a CredMaisPay analisa o cliente, cobra as parcelas e antecipa à loja o valor elegível.
- Stack: Next.js 16.4.6, React 19.3.0, TypeScript, pnpm 12.14.0 e Supabase auto-hospedado.

## Migração incremental do backend Go — 27/12/2026

- `POST /api/cliente/anexo` ganhou implementação Go condicional, reaproveitando a RPC existente de sessão, propriedade, limites e registro e o bucket privado atual. O Next encaminha o multipart apenas quando `GO_BACKEND_INTERNAL_URL` está configurado; sem essa configuração, o helper Next segue atendendo. Nenhuma migration, grant, dado ou configuração de produção mudou.
- A rota mantém limite de corpo de 10 MiB + 64 KiB, limite de arquivo de 10 MiB, validação pelo conteúdo real, substituição versionada e redirect da jornada. Resposta de transporte ambígua não repete a gravação automaticamente pelo Next.
- Validação no sandbox isolado: `go test -race ./...`, `go vet ./...`, `go build ./...`; lint, typecheck, build Next e 1.971/1.971 testes Node. O fixture `customer-attachment-preflight.sql` passou em PostgreSQL descartável (1/1).
- Essa fatia não conclui a migração do backend e não ativou tráfego Go em produção.

## Migração incremental do backend Go — 27/12/2026 (continuação)

- `GET /api/cliente/aceite/identidade` encaminha ao Go quando `GO_BACKEND_INTERNAL_URL` está configurado, mantendo o RPC existente e expondo somente o estado; sem essa configuração, o GET Next continua como fallback. O POST multipart e a captura permanecem no Next.
- A fatia passou em `go test -race ./...`, `go vet ./...`, `go build ./...`, lint, typecheck, 1.980 testes Node e build Next de 334 rotas, tudo no sandbox isolado. Nenhuma migration ou ativação de produção foi feita.
- `GET /api/operador/lojas/poderes/[id]` agora pode ser encaminhado ao Go após o gate de administrador do Next; o banco revalida `operator_can('admin')` e registra a auditoria antes da assinatura de 60 segundos. O bucket segue limitado a assinatura e a opção de download continua ativa.
- A fatia passou em `go test -race ./...`, `go vet ./...`, `go build ./...`, lint, typecheck, 1.983 testes Node e build Next de 334 rotas no sandbox. Não houve migration, alteração de dados ou ativação em produção.

- `GET /api/operador/identidade/[id]/[artifact]` agora pode ser encaminhado ao Go depois do gate `credit`; o RPC existente revalida a permissão e audita antes de assinar por 60 segundos no bucket privado `contract-identity`. O fallback Next preserva redirect 302, download forçado e `no-store`.
- Esta fatia passou em `go test -race ./...`, `go vet ./...`, `go build ./...`, lint, typecheck, 1.986 testes Node e build Next de 334 rotas no sandbox. Nenhuma migration, alteração de dados ou ativação de produção foi feita.

- `GET /api/documentos/[id]` agora pode ser encaminhado ao Go após o gate de operador de crédito ou loja; a transação autenticada mantém RLS, registra `audit_document_access` antes da assinatura curta e preserva 404/410 para documento oculto ou removido. O Next continua como fallback.
- A fatia passou em `go test -race ./...`, `go vet ./...`, `go build ./...`, lint, typecheck, 1.989 testes Node e build Next de 334 rotas. `operator-credit-file-boundary.sql` passou em PostgreSQL descartável (1/1); nenhuma migration ou ativação de produção ocorreu.

- `POST /api/actions/customer/session-list` encaminha a lista de aparelhos da página `/cliente/seguranca` ao Go quando configurado. A RPC token-scoped existente preserva a validação da sessão e o isolamento por CPF; o Next mantém fallback. `go test -race ./...`, `go vet ./...`, `go build ./cmd/api`, lint, typecheck, 2.008 testes Node e build Next de 334 rotas passaram no sandbox; `customer-sessions-list.sql` passou em PostgreSQL descartável (1/1). Sem migration, mudança de dados ou ativação em produção.

## Critério de saúde

Antes de novas features, o ciclo abaixo precisa continuar funcionando para uma loja de qualquer segmento:

1. entrar e selecionar a unidade correta;
2. cadastrar ou localizar o cliente;
3. cadastrar o produto/serviço, preço e estoque quando aplicável;
4. simular as parcelas e enviar a proposta com os documentos necessários;
5. o operador analisar e decidir humanamente;
6. a loja concluir a venda aprovada;
7. o cliente aceitar o contrato;
8. emitir, acompanhar e baixar as cobranças;
9. liberar a antecipação conforme aceite, entrada, saldo e aprovação financeira;
10. tratar cancelamento, atraso, renegociação, suporte e auditoria.

Falha de leitura, configuração ausente ou integração indisponível deve aparecer como indisponibilidade. Nunca deve virar sucesso simulado nem dado vazio apresentado como zero.

## Manter no núcleo da loja

- Início/Balcão, clientes, catálogo, estoque e nova solicitação.
- Fila e acompanhamento das propostas, venda aprovada e contrato.
- Financeiro da unidade, antecipações, cobranças em atraso, mensalidade e conta de recebimento.
- Notificações, suporte, equipe/permissões, contratos da loja e segurança.
- Importações e exportações somente quando reduzirem trabalho repetitivo do cadastro ou da operação financeira.

## Manter como apoio, sem competir com o núcleo

Simulador, fichas online, link/cartaz, agenda, orçamentos, recompra, pós-venda, relatórios, consultas de bureau, pré-aprovados, tela do balcão e módulos por segmento. Eles devem ficar acessíveis, mas fora da primeira decisão diária da loja e sempre respeitar as permissões existentes.

## Fora do caminho principal até haver demanda comprovada

Mural, avaliações, metas/ranking, materiais promocionais, funil comercial, equipe de rua, integrações de parceiros e funções experimentais. Não são para apagar: possuem rotas, testes ou dependências próprias. Devem permanecer secundários, desligados por capacidade/permissão quando necessário, sem aumentar a complexidade do atendimento.

## Regras de universalidade

- O fluxo de crédito é comum a todos os segmentos.
- O segmento muda apenas catálogo, campos, limites e regras realmente necessárias.
- Nichos não devem criar cópias do fluxo de proposta, contrato, cobrança ou repasse.
- Recursos específicos, como IMEI em celulares, devem ser opcionais por produto e protegidos no banco.
- Cada unidade continua isolada por `private.current_store_id()` e RLS; a loja nunca escolhe o `store_id` de outra unidade pelo navegador.

## Evidência local do baseline

- `pnpm.cmd lint`: passou.
- `pnpm.cmd typecheck`: passou.
- `pnpm.cmd build`: passou; etapa de geração concluída em 327/327.
- `pnpm.cmd test`: executado sem falhas observáveis na rodada de 10/12/2026.
- Testes SQL no Windows: não executados por ausência de `PG_BIN`/`PG_MODULES`. A configuração do sandbox remoto abaixo resolve essa limitação sem WSL/Docker local.
- Working tree: limpo antes desta atualização documental.

## Estado operacional em 10/12/2026

- Produção ativa no commit `73a833008b8faa80eefc739bdfef8050e6c4d821`. O nicho de celulares e o controle opcional de IMEI foram publicados; a migration `202612100544_cellular_imei_reservations.sql` consta no ledger do banco. Consulte o [registro do release](release/registro/release-73a833008b8f.md).
- Saúde de produção após a ativação: container saudável; login de operador e loja HTTP 200; API responde HTTP 401 sem chave. O domínio de produção não foi alterado.
- Sandbox ativo em `https://credcompras.com` (loja), `https://admin.credcompras.com` (operador) e `https://api.credcompras.com` (Supabase); os três responderam HTTP 200 com TLS válido.
- No sandbox, Caddy atende 80/443. Next de desenvolvimento (3100), prévia pública (3200), API (54321), PostgreSQL (54322) e Mailpit (54324) escutam apenas em loopback. O UFW permite SSH, 80 e 443.
- Build da prévia gerou 327 páginas e passou no TypeScript. As migrations e o teste SQL de celulares passaram no PostgreSQL 16 descartável. O baseline Node/lint anterior segue registrado acima.

## Sandbox remoto — 10/12/2026

VPS exclusiva `srv2261658` (`179.197.233.78`), usuário `sandbox`, 2 vCPU, 8 GB RAM e 2 GB swap. O código e as ferramentas ficam em `/opt/credmais-sandbox`; os serviços são acessíveis pelo túnel SSH. Consulte [`deploy/sandbox/README.md`](../deploy/sandbox/README.md).

Nesta entrega, lint, tipos, testes Node e build passaram no Linux. Todas as 529 migrations foram aplicadas em uma instalação nova do Supabase. Os 285 arquivos SQL passaram no PostgreSQL descartável com o shim do projeto. No navegador, os painéis do operador e da loja abriram após login e MFA nativo com códigos capturados pelo hook privado de teste. A receita SSH do Orca passou no doctor com provisionamento; `destroy: none` é intencional para preservar a VPS persistente.

Na rodada adicional sobre os serviços reais do Supabase, 284 arquivos passaram inicialmente. `monthly-report-batches.sql` contou a loja demonstrativa que ainda não usava o prefixo de QA; a identificação foi corrigida no seed, e o reteste transacional desse arquivo passou. Nenhuma regra de relatório foi alterada. A distinção entre essa rodada e os 285/285 do banco descartável deve ser mantida nos relatos de validação.

A aplicação principal pode ser usada com o Codex já autenticado no Orca local, executando comandos via SSH. Executar o próprio agente na VPS requer autenticação separada naquele host. Serviços financeiros reais, bureau, envio externo de mensagens e IA paga continuam sem configuração no sandbox. Esses serviços não estão homologados por esta instalação.

## Redesign Chronicle no sandbox — 10/12/2026

- Branch `feat/redesign-store-dashboard`, commit `f07f75c9`; prévia ativa em `https://credcompras.com`, exclusivamente sandbox. Produção não foi alterada.
- A cópia de referência Chronicle v3.0.0 permanece em `/opt/credmais-sandbox/references/chronicle-v3`, com licença MIT registrada.
- Lint e typecheck passaram; o build passou e gerou 327/327 rotas. A prévia pública foi reconstruída.
- A primeira execução encontrou 14 falhas. Os fluxos quebrados foram corrigidos e as expectativas obsoletas foram alinhadas aos módulos atuais; a suíte Node passou com 1.842/1.842 testes.
- Lint e typecheck passaram na sandbox. O build compilou e gerou as 327 rotas. Nenhuma mudança foi aplicada à VPS de produção.
- Solicitações recebeu acabamento Chronicle e foi conferida no navegador Orca em desktop: filtros, estado vazio e ação principal estão visíveis.
- O navegador autenticado mostrou Início e Produtos em desktop e Produtos em 390 px. A largura do documento ficou dentro da viewport; revisão visual da migração completa ainda está pendente.
- O Chronicle já fornece a primeira camada de shell e componentes compartilhados. A migração visual das demais telas da loja ainda não terminou.
- Referências Chronicle confirmadas para Clientes (lista de usuários com painel lateral), Suporte (conversas em duas colunas) e Configurações (perfil e preferências). Nesta etapa, Clientes ganhou painel lateral com CPF/telefone mascarados; Suporte recebeu apenas o ajuste visual inicial. Configurações permanece pendente.
- A nova suíte Node passou com 1.843/1.843; lint, typecheck e build passaram (327 rotas). No navegador da sandbox, a lista de Clientes carregou após atualização completa e exibiu o estado vazio esperado da loja QA; sem registros de teste, não foi possível abrir o painel com um cliente real.
- A prévia pública foi reconstruída. `/api/ready` respondeu `{"ready":true}`. Nenhuma mudança foi aplicada à produção.

## Chronicle no sandbox — 11/12/2026

- Prévia ativa em `https://credcompras.com`, worktree `sandbox/chronicle-carteira`, build de `5c841908`. O Início foi publicado e validado primeiro; a Carteira de Clientes foi ativada em seguida.
- `/loja` usa o cabeçalho, os widgets, o grid e a tipografia do Chronicle Overview. As consultas e os cálculos CredMais alimentam os indicadores, pendências e atividade recente da unidade.
- `/loja/clientes` segue a composição de Users, com visões da carteira, busca, filtros, tabela com rolagem própria e prévia de cadastro. Busca, filtros e painel foram conferidos no domínio com cadastro de QA e dados mascarados.
- Lint aprovado, suíte Node 1.843/1.843, TypeScript e build de 327 rotas aprovados. Playwright autenticado em 1440 px e 390 px, captura antes/depois em quatro combinações de rota e largura e `/api/ready` confirmado. A primeira versão da Carteira mostrou filtros cortados no celular. A correção foi validada em candidato isolado antes de reativar a rota.
- A navegação compartilhada e as demais rotas ainda têm partes da implementação anterior. A migração segue por tela, dentro do sandbox.

## Configurações da loja no Chronicle — 11/12/2026

- Prévia ativa em `https://credcompras.com`, worktree `sandbox/chronicle-configuracoes`, build de `0e1bcf3b`.
- As sete rotas existentes de Configurações foram migradas. A navegação usa seções agrupadas no desktop e seletor no celular. Conta de recebimento respeita a restrição já aplicada no servidor. As demais rotas e os limites do trabalho estão no [registro da adoção](arquitetura/chronicle-adoption.md).
- O build compilou em TypeScript e gerou 327 rotas. Navegador autenticado conferiu as sete telas em desktop e celular, com 14 comparações antes/depois. O fluxo de preferência de aviso persistiu e foi restaurado na conta de QA. Início e Clientes também passaram pela verificação de navegação e layout. `/api/ready` respondeu pronto no domínio.

- Lint e suíte Node aprovados, com 1.844 testes passando.

## Organização de Configurações no sandbox — 11/12/2026

- Prévia ativa no worktree `sandbox/chronicle-configuracoes-organizacao`. O código da aplicação foi construído em `8bc74ee9`.
- Dados da loja concentra marca, logo e credenciamento. O responsável mantém acesso em leitura ao credenciamento durante restrições de mensalidade. Os atalhos de Divulgação, Início e conclusão de venda apontam para os novos destinos.
- Minha conta concentra o acesso pessoal. Notificações reúne preferências e push do aparelho. Conta de recebimento mostra o destino mascarado quando há uma conta própria, e Antecipações mantém um resumo operacional. Uso da API, histórico de webhooks e solicitação de encerramento ficam recolhíveis em suas respectivas seções.
- Lint, TypeScript, build de 327 rotas e 1.845 testes Node aprovados. As sete telas passaram no navegador autenticado em 1440 px e 390 px, com verificação dos novos atalhos e da rejeição de um arquivo de logo inválido. `/api/ready` foi confirmado no domínio de teste.

## Ações de Configurações no sandbox — 11/12/2026

- Build `e727a98b` ativo em `https://credcompras.com`, no worktree `sandbox/chronicle-acoes-configuracoes`.
- Link da ficha, guia de verificação, histórico de recebimentos e documentação de API ficam nos cartões correspondentes. O acesso à caixa de avisos continua pelo sino. Convite da equipe e ações contratuais mantêm seus destinos.
- Validação autenticada das sete telas em 1440 px e 390 px. A navegação para Divulgação e Recebimentos foi executada, e 14 imagens foram comparadas antes/depois. O status da conta Pix continua separado do pedido de troca.

- Lint, TypeScript, build de 327 rotas e 1.845 testes Node aprovados. O domínio retornou `ready: true`.

## Acabamento de Configurações no sandbox — 11/12/2026

- Build `de296fa2` publicado em `https://credcompras.com`, no worktree `sandbox/chronicle-acabamento-configuracoes`.
- A navegação lateral depende da largura do conteúdo. O celular usa o seletor com as mesmas seções autorizadas e um cabeçalho compacto.
- Em Equipe, busca e botão têm a mesma altura e o avatar fica ao lado dos dados. Em Notificações, títulos e controles se alinham no início do cartão. Os espaçamentos de formulários, detalhes recolhíveis e fichas da unidade seguem a mesma estrutura visual.
- O navegador autenticado conferiu sete rotas em 320, 390, 768, 1024, 1440 e 1920 px. Os testes cobriram rolagem horizontal, navegação pelo seletor, histórico do navegador, diálogo de convite e Notificações nos temas escuro e alto contraste.

- Lint, TypeScript, build de 327 rotas e 1.845 testes Node aprovados. O domínio respondeu `ready: true`.

## Solicitações no sandbox — 11/12/2026

- Build `1a9142a4` ativo em `https://credcompras.com/loja/solicitacoes`, no worktree `sandbox/chronicle-solicitacoes`. O domínio respondeu `ready: true`.
- Fila, prévia lateral, ficha, formulário de nova solicitação, venda e resumo seguem o Chronicle. As abas da fila incluem Rascunhos e Aceite pendente. Busca, ordenação e filtros têm controles de mesma altura. Exportar CSV fica no cabeçalho, e as ações em lote aparecem ao selecionar registros.
- O navegador autenticado conferiu 320, 390, 768, 1024 e 1440 px com um rascunho na unidade de QA. Foram verificados filtros, prévia com retorno de foco, abertura do formulário, seleção e CSV com apenas o registro selecionado. Dez capturas foram comparadas antes e depois.
- Venda aprovada, resumo e impressão foram conferidos em prévia local somente leitura. A verificação da unidade de QA cobriu o redirecionamento de um rascunho ao tentar abrir venda ou resumo.
- Lint, TypeScript, 1.845 testes Node e build de 327 rotas aprovados.

A correção `0ce99a39` deu chaves distintas à barra de filtros, à seleção e à tabela na navegação de Solicitações. No domínio do sandbox, seis trocas de aba, voltar e avançar do navegador e o envio de filtros passaram em 1920 e 390 px. Lint do arquivo alterado, TypeScript, build e 1.846 testes Node passaram.

## Fichas Online no sandbox — 11/12/2026

- Build `051a623e` ativo em `https://credcompras.com/loja/fichas`. A fila usa a tabela Chronicle, filtros reordenados e ações em lote conforme a seleção. A situação tem coluna própria e as ações secundárias ficam no menu da ficha.
- O navegador autenticado conferiu 320, 390, 768 e 1440 px. Na unidade de QA, uma ficha foi descartada em lote, restaurada e aberta como nova solicitação com os dados preenchidos. Foram comparadas quatro capturas de desktop e celular.
- A barra de Solicitações foi revalidada em 1920 e 390 px após compartilhar os estilos da fila. Lint das rotas alteradas, TypeScript, build de 327 rotas e 98 testes de regressão passaram.

## Produtos no sandbox — 11/12/2026

- Build `73f07355` ativo em `https://credcompras.com/loja/produtos`. Catálogo, cadastro, edição, estoque, IMEIs, preços em lote, importação por planilha, NF-e e etiquetas adotam a apresentação Chronicle.
- Os diálogos de ações, confirmação e leitura de código foram conferidos com sessão autenticada. As nove telas abriram em 320, 390, 768 e 1440 px, com 18 capturas antes/depois. O seletor da unidade e o acesso à conta também foram conferidos no celular com duas unidades de QA.
- Em QA, um preço foi alterado e restaurado. Uma entrada de estoque foi registrada e estornada. CSV e XML de teste geraram prévias de importação. Etiquetas foram verificadas em modo de impressão e os IMEIs em uma unidade de teste do segmento de celulares.
- Lint das rotas alteradas, TypeScript, 1.846 testes Node e build de 327 rotas aprovados.

## Clientes no sandbox — 11/12/2026

- Build `f6a2c576` ativo em `https://credcompras.com/loja/clientes`. A carteira mostra cartões no celular. Ficha, abas de resumo, compras, contatos e histórico, formulários de cadastro e edição, empresas, cadastros incompletos, cadastros pelo link, importação, revisão de duplicados e consulta interna de CPF receberam a apresentação Chronicle.
- O navegador conferiu 320, 390, 768 e 1440 px. A busca manteve o foco durante a digitação. A prévia lateral e os diálogos de anotações e de completar cadastro foram conferidos. Uma nota de QA foi criada, editada e removida. A consulta interna localizou o cadastro de QA com o CPF fora da URL.
- Lint das rotas alteradas, TypeScript, build de 327 rotas e os testes direcionados passaram. Foram comparadas 26 capturas antes e depois.

## Financeiro no sandbox — 11/12/2026

- Build `120b182d` publicado em `https://credcompras.com/loja/financeiro`. Visão geral, antecipações, caixa, mensalidade, relatórios, atrasos, projeção e metas seguem o Chronicle. A conta Pix de recebimento foi conferida com o layout de Configurações.
- Navegador autenticado em 320, 390, 768 e 1440 px. Passaram filtros de período e situação, modal de exportação, impressão da conferência e operações do caixa na unidade de QA. Foram comparadas 20 capturas de desktop e celular. Abertura, suprimento e fechamento foram executados com valores de teste.
- Lint direcionado, TypeScript e build de 327 rotas passaram. A rodada Node aprovou 1.845 de 1.846 testes. A asserção do link de retorno anterior foi atualizada ao componente Chronicle, e os 20 testes do arquivo de navegação passaram na repetição.

## Crédito pré-aprovado e Recompra no sandbox — 11/12/2026

- Build `645493e8` publicado em `https://credcompras.com/loja/pre-aprovados` e `https://credcompras.com/loja/recompra`. Resumos, tabelas responsivas, filtros ativos e menu de ações seguem o Chronicle.
- O navegador autenticado conferiu 320, 390, 768 e 1440 px com registros sintéticos. Busca sem acentos, filtros de recompra, diálogo, registro de contato e CSV filtrado foram validados. A conversa individual quando o convite está indisponível manteve o WhatsApp sem texto pronto.
- Lint, TypeScript e build de 327 rotas passaram. A verificação de acessibilidade das tabelas identificou a necessidade de região rolável com foco. Os 12 testes direcionados passaram após o ajuste. O cenário sintético foi retirado das listas operacionais de crédito e recompra.

## Orçamentos e Agenda no sandbox — 11/12/2026

- Build `9ccf6491` publicado em `https://credcompras.com/loja/orcamentos` e `https://credcompras.com/loja/agenda`. Editor de orçamento, listas de orçamentos e interesses, filtros, ações, agenda por prazo e histórico de contatos usam o Chronicle.
- Navegador autenticado em 320, 390, 768 e 1440 px. Na unidade de QA, a interface criou e editou os orçamentos de teste, entregou o PDF, registrou um contato e exibiu o histórico. Os dois orçamentos foram encerrados pela interface e saíram da agenda. Foram comparadas 12 capturas.
- Lint direcionado, TypeScript, 1.846 testes Node e build de 327 rotas aprovados.

## Simulador e Funil comercial no sandbox — 11/12/2026

- Build `0e28dd45` publicado em `https://credcompras.com/loja/simulador` e `https://credcompras.com/loja/funil-comercial`. Simulação, escolha de parcelas, comparações de entrada, comissão, margem e recebimento e relatório de conversão adotaram o Chronicle.
- O navegador autenticado conferiu 320, 390, 768 e 1440 px. A simulação rejeitou entrada maior que a venda, preservou os valores e calculou o total líquido do Pix manual. A solicitação abriu preenchida com as condições da simulação. O funil aplicou o período rápido. Foram comparadas oito capturas.
- Lint direcionado, TypeScript, testes Node e build de 327 rotas aprovados. A suíte executou 1.846 testes no candidato anterior ao ajuste final de alinhamento por CSS.

## Vendas pagas e Pós-venda no sandbox — 11/12/2026

- Build `30aed2bc` publicado em `https://credcompras.com/loja/vendas-pagas` e `https://credcompras.com/loja/pos-venda`. Histórico, formulário com catálogo, detalhe e comprovante de balcão, atendimento por item, filtros e evolução do pós-venda receberam a apresentação Chronicle.
- Navegador autenticado em 320, 390, 768 e 1440 px. Na unidade de QA, a validação registrou uma venda sintética, conferiu a impressão e acompanhou uma garantia da abertura até a resolução. O histórico da compra a prazo também recebeu um evento sintético. O item temporário saiu do catálogo após os testes.
- Lint direcionado, TypeScript, build de 327 rotas e 1.846 testes Node aprovados. Foram comparadas 14 capturas antes e depois.

## Consulta de crédito no sandbox — 11/12/2026

- Build `a002ae49` publicado em `https://credcompras.com/loja/consultas`. Formulário, alerta de saldo, histórico, extrato, preços, recarga e laudo usam a apresentação Chronicle.
- O navegador autenticado conferiu 320, 390, 768 e 1440 px. No domínio, o documento informado no filtro ficou selado, a abertura do laudo sintético foi auditada e o alerta foi alterado e restaurado. Foram comparadas 14 capturas.
- A seleção de itens, CEP, revisão e autorização foram conferidas em uma prévia local só de leitura com dados fictícios. O birô e a geração de Pix reais estão indisponíveis no sandbox. Não houve chamada a provedor nem movimentação de saldo.
- Lint direcionado, TypeScript, 21 testes específicos, 1.846 testes Node e build de 327 rotas passaram. A suíte completa rodou antes do ajuste final de largura e da atualização do diálogo após salvar.

## Divulgação, Materiais, Avaliações e revisão de importação no sandbox — 11/12/2026

- Build `6b455f7f` publicado em `https://credcompras.com/loja/divulgacao`, `https://credcompras.com/loja/materiais` e `https://credcompras.com/loja/avaliacoes`. A tela de acompanhamento em `/loja/importacoes/[id]` atende aos lotes de clientes e produtos.
- Navegador autenticado em 320, 390, 768 e 1440 px. Foram conferidos link com origem, download do QR, cartaz de uma página A4, PNG de story e post, filtros de avaliações, janela de campos e CSV de rejeições de uma prévia de 501 linhas. As artes da biblioteca foram conferidas em prévia local demonstrativa. O lote permaneceu em revisão durante a validação e foi removido depois.
- Lint direcionado, TypeScript, 1.846 testes Node e build de 327 rotas aprovados. Foram comparadas 12 capturas, além das janelas de detalhes e do PDF de impressão.

## Avisos e equipe no Chronicle — 11/12/2026

- Build `668e1aba` publicado em `https://credcompras.com/loja/notificacoes`. Notificações, Comunicados, Registro de atividades, Mural da equipe, Tela do balcão e Metas e ranking seguem o Chronicle.
- Navegador autenticado em 320, 390, 768 e 1440 px. No sandbox publicado, foram testados seleção, arquivamento, restauração e leitura de avisos, confirmação de comunicado, publicação, fixação, edição e exclusão de recado, além de criação e remoção de meta. Os dados dessas verificações eram sintéticos.
- Lint direcionado, TypeScript, build de 327 rotas e 1.846 testes Node aprovados. Capturas da lista e dos modais foram comparadas com a versão anterior.

## Ajuda e Suporte no Chronicle — 11/12/2026

- Build `01811cb8` publicado em `https://credcompras.com/loja/ajuda` e `https://credcompras.com/loja/suporte`. Central de ajuda, tutorial e seus guias, treinamento, recursos, diretório de módulos, busca e todos os estados do atendimento seguem o Chronicle.
- Navegador autenticado em 320, 390, 768 e 1440 px. O sandbox confirmou resultados de clientes e solicitações, marcação de guia no dispositivo, quiz salvo, abertura do chamado, resposta, anexo privado, encerramento, reabertura e avaliação. Os registros e o arquivo sintéticos foram removidos após a conferência.
- Lint direcionado, TypeScript, build de 327 rotas e 1.846 testes Node passaram. Foram comparadas 24 capturas da versão anterior com a versão publicada, além do formulário, do anexo e do encerramento do chamado.

## Unidades e encerramento da migração Chronicle — 11/12/2026

- Build `fd23a3b7` publicado em `https://credcompras.com/unidades`. O escopo inclui as 15 rotas de unidades e rede, com seleção de loja, comparativo, financeiro, mensalidades, pendências, catálogo, estoque, dados, padrões, equipe, pedidos de unidade, recados e metas. A navegação no celular ocupa uma faixa, e os modais seguem o mesmo padrão do painel.
- Navegador autenticado em 320, 390, 768 e 1440 px. Foram conferidas as abas da equipe, a revisão de permissões, os filtros, as exportações CSV e OFX, a publicação de produto na filial, o envio e cancelamento de transferência, a edição repetida de contatos, a definição e remoção de meta e o envio e arquivamento de recado. A filial e os produtos sintéticos foram desativados após o teste, preservando a auditoria.
- Build de 327 rotas, TypeScript, lint completo e 1.846 testes Node passaram. A conferência autenticada do domínio cobriu 63 endereços do painel, incluindo o redirecionamento de Recebíveis. Solicitações manteve somente um conjunto de filtros após seis trocas de aba em 390 e 1920 px.
- Pix conjunto e a consulta ao bureau ficam limitados aos estados que o ambiente de sandbox disponibiliza. A etapa visual não habilita provedores externos nem credenciais financeiras.

## Revisão de fluxos internos da loja — 11/12/2026

- Build `5c549ae1` publicado no sandbox. Fichas online recebeu janelas de atribuição e descarte; Solicitações recebeu novos painéis para condições, andamento, envio, confirmação de venda, anexos e resumo. O painel ganhou estados Chronicle de carregamento, erro e registro indisponível.
- A revisão de interface passou em 320, 390, 768 e 1440 px com sessão de QA. Descarte e restauração foram exercitados na publicação. A confirmação e a impressão do resumo foram conferidas em prévia local com dados demonstrativos. Build de 327 rotas e 42 testes direcionados passaram.
- O candidato visual exclui a mudança experimental de credenciamento do operador e sua migration. O sandbox já publicado foi preservado para comparação com a revisão.

## Revisão de Configurações e Financeiro — 11/12/2026

- Build `c224997d` publicado no sandbox. A revisão abrange a criação de chaves e webhooks, consulta e comparação de contratos, assinatura e encerramento, detalhes de antecipações, QR da mensalidade e edição de metas.
- Navegador autenticado em 320, 390, 768 e 1440 px. Os detalhes de antecipação e uma cobrança sintética com QR foram conferidos na publicação. A meta de teste foi salva e revertida. A abertura dos formulários de integração foi validada apenas no candidato local, com configuração de teste e sem envio de eventos ou emissão de credenciais.
- A sessão de QA não tinha uma oferta de contrato ativa. A assinatura de credenciamento não foi exercitada contra contatos reais. Build e 33 testes direcionados passaram.

## Revisão de Clientes, Produtos e Etiquetas — 11/12/2026

- Build `4acfb502` publicado em `https://credcompras.com/loja`. Inclui cadastro, edição e remoção de referências, revisão de cadastros duplicados, registro de aparelho por IMEI, alteração rápida de preço, comparação de campos na importação, margem padrão de NF-e e limpeza da folha de etiquetas.
- O navegador autenticado exercitou inclusão, edição e remoção de um contato sintético e confirmou a limpeza da folha. Foram verificadas a escolha do possível duplicado, a comparação entre o preço cadastrado e o proposto e as janelas de preço, IMEI e margem. O lote ficou em prévia.
- A comparação do contrato, a leitura antes do aceite e a janela de encerramento também passaram em teste automatizado com uma oferta sintética.
- O domínio respondeu em 63 endereços autenticados do painel. Solicitações exibiu uma única barra de filtros após seis trocas de aba em 390 e 1920 px.
- A revisão do catálogo passou em 320, 390, 768 e 1440 px e comparou dez pares de capturas. O produto, o lote e o contato de teste foram removidos e o segmento da loja de QA foi restaurado.
- O build final `4dd998d5` passou no lint, TypeScript, build de 327 rotas e nos 1.846 testes Node. A retificação de foco nos dois diálogos de Integrações foi conferida em 390 e 1440 px no candidato local. A checagem dos 63 endereços autenticados foi repetida após a publicação.
- A publicação em produção está autorizada. Continua pendente o acesso de escrita no GitHub e o acesso à VPS pelo computador Windows configurado. O plano local a seco, tomando como base o último release registrado, tem zero migrations.


## Barras de busca no painel da loja — 11/12/2026

- Build `0c7dada2` publicado em `https://credcompras.com/loja`. As buscas com ícone usam um único contorno e indicam o foco no grupo. O campo da página de busca usa a largura disponível no celular. O seletor de aparência segue o mesmo tratamento de borda externa.
- A auditoria percorreu 27 rotas da loja em 390 e 1440 px e repetiu as telas principais em 320, 768 e 1920 px. A versão publicada passou na checagem de 63 endereços autenticados.
- Build de 327 rotas e TypeScript passaram. A suíte Node da revisão passou com 1.846 testes. As verificações direcionadas cobrem busca, acessibilidade e filtros. O candidato final abriu e fechou o atalho por teclado, buscou registros e produtos e conferiu o foco nos temas claro, escuro e alto contraste.
- O build `9e416100` estende a mesma busca à tela independente da administração da rede e corrige o botão de busca de funcionários no celular. Equipe e Catálogo da rede foram exercitados com uma filial sintética em 390 e 1440 px.


## Modos de cor no painel da loja — 11/12/2026

- Build `93d6e193` publicado em `https://credcompras.com/loja`. O seletor tem um contorno externo e mantém a seleção nativa, o foco por teclado e a preferência armazenada no navegador.
- O navegador conferiu Claro, Escuro e Alto contraste em 222 combinações de página, modo e largura. O Automático seguiu as mudanças de preferência do sistema e preservou a opção após recarregar. Os quatro rótulos cabem no seletor em 320 px, pelo menu móvel.
- A revisão corrigiu o contraste de avisos de sucesso, botões principais e do resumo da venda no Escuro. A impressão do resumo manteve fundo branco e texto escuro. No build final, o aviso de convite pendente ficou com contraste de 5,67:1 em Claro e Alto contraste, e a faixa de progresso em Alto contraste passou a distinguir as partes completa e restante.
- Build de 327 rotas, TypeScript, 19 testes direcionados e 63 endereços autenticados passaram. A suíte completa da revisão passou com 1.846 testes Node.

## Validação da publicação do Chronicle — 11/12/2026

- O build `a98afa1d` está publicado no sandbox. A revisão independente alinhou os atalhos de consulta por CPF e importação de clientes às permissões das páginas e conferiu o isolamento entre lojas nos fluxos alterados.
- Lint, TypeScript, 1.847 testes Node e o build com 327/327 rotas passaram no commit do candidato. Em PostgreSQL 16 descartável, 529 migrations foram aplicadas e os 285 arquivos SQL passaram. O candidato mantém os mesmos arquivos de banco e testes SQL dessa rodada.
- A versão publicada abriu 63 endereços autenticados sem falha. Em 390 e 1920 px, Solicitações manteve uma única barra após seis trocas de aba, navegação pelo histórico e aplicação de filtro.
- O plano local a seco encontrou zero migrations em relação ao último release de produção registrado, `73a833008b8f`. Produção respondeu à prontidão e os dois painéis retornaram HTTP 200 no login. O push ao GitHub foi recusado porque a chave do sandbox é somente leitura, e o computador Windows com os acessos configurados estava offline no Desktop Commander.

## CredCompras no sandbox — 11/12/2026

- O build `d7c0673c` aplica a marca fornecida no login, no painel da loja e no app do cliente. Inclui ícones de instalação, favicons e as quatro capturas dos manifestos web. O painel do operador preserva a identificação CredMaisPay.
- Passaram lint, TypeScript, build e 1.850 testes Node. A prévia autenticada abriu 63 endereços sem falha. O navegador confirmou a marca, os manifestos e os ícones em 390 e 1440 px, incluindo Claro, Escuro e Alto contraste na navegação da loja.
- O domínio `credcompras.com` segue servindo o sandbox até a transferência coordenada do DNS. O plano de release a seco tem zero migrations sobre o último release registrado. [Migração de domínio](../deploy/release/README.md#domínios-credcompras)

## Relatório de validação final do CredCompras — 11/12/2026

O candidato `82bdbaed` está publicado em [CredCompras sandbox](https://credcompras.com/loja). A revisão cobre o painel Chronicle, os fluxos internos do app, a marca CredCompras e a configuração do novo domínio.

### Correções e verificações de segurança

- A auditoria identificou três avisos na cadeia do ExcelJS e cinco nas ferramentas de desenvolvimento. O lockfile passou a usar `unzipper` 0.12.4, `uuid` 11.1.1, `glob` 14.0.6, `cross-spawn` 7.1.1 e `minimatch` 11.0.12. As auditorias completa e de produção retornaram zero avisos no lockfile final. [unzipper](https://github.com/advisories/GHSA-2756-j7rr-9464) · [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq) · [glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) · [cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [minimatch](https://github.com/advisories/GHSA-c859-jr93-m5j4)
- Durante o build, o Next.js tentou empacotar um adaptador opcional da biblioteca atualizada. O ExcelJS passou a usar a resolução do Node no servidor. O build concluiu e o pacote standalone abriu a planilha sintética com a versão corrigida do `unzipper`. Foi revisado também o pacote de navegador fornecido pelo ExcelJS. A chamada interna usa exclusivamente `uuid.v4`, fora dos métodos descritos no aviso.
- Passaram as nove verificações HTTP de prontidão, sessão, redirecionamento entre os painéis, HSTS, bloqueio de iframe, cache privado e exigência de credencial para clientes e solicitações. A busca em 423 arquivos públicos do build encontrou zero ocorrências dos segredos de QA conferidos. A política de scripts da CSP segue em observação conforme o [registro de borda](security/configuracao-borda.md#acompanhar-a-política-de-conteúdo).
- A suíte automatizada inclui MFA, permissões, isolamento entre unidades e acesso privado a anexos. Em PostgreSQL 16 descartável, 529 migrations foram aplicadas e 285 arquivos SQL passaram. A correção do empacotamento preserva o código de banco e a suíte SQL dessa rodada.

### Aceite funcional e visual

| Verificação | Resultado |
| --- | --- |
| Build e código | Lint, TypeScript, build de 326 páginas estáticas e 1.850 testes Node aprovados. |
| Acesso e navegação | Login com segundo fator de QA e 63 endereços do painel autenticado passaram. |
| Importação | Planilhas de clientes e produtos mapearam colunas em 390 e 1440 px. Foram preservados zeros à esquerda e preços em centavos com a confirmação de base legal exigida no cadastro de clientes. A importação de 20.000 linhas passou na suíte Node. A comparação visual mostrou quatro capturas dentro do limiar de 0,5%. |
| Solicitações e Fichas online | Solicitações manteve uma barra após seis trocas de aba, uso do histórico e aplicação de filtro. Fichas passou na fila, abas, filtros, seleção e menus em 320 a 1440 px. |
| Configurações, busca e temas | Sete rotas de Configurações passaram em seis larguras de 320 a 1920 px. A busca conferiu 27 endereços e 85 campos visíveis. O seletor mostrou os quatro modos de aparência em 320 px. |
| Financeiro | Detalhes de antecipação, QR de mensalidade de teste, metas, integrações e contratos foram conferidos em 390 e 1440 px. Os dois registros financeiros sintéticos criados para o teste foram removidos. |

### App do cliente em celular

- O build `fdbb9c3b` está publicado no sandbox. Corrige o acento do título padrão da compra no app e identifica o arquivo de calendário como CredCompras. Os identificadores dos eventos do calendário e o texto dos contratos são preservados.
- O navegador móvel conferiu compras com e sem entrada. A abertura do termo em 320 px, o consentimento obrigatório e o PDF antes da assinatura passaram. A sessão antiga exigiu novo código, o servidor recusou o código e o nome incorretos, e o aceite foi registrado com nome, data e evidência. A entrega do código foi simulada com dados de QA. A verificação e o aceite usaram as rotas reais do sandbox.
- O PDF assinado correspondeu ao hash do registro e exigiu sessão. O caminho para as parcelas, Pagamentos, Atendimento, Documentos, calendário, funcionamento offline e retorno à sessão passaram em navegador móvel. O estado de provedor indisponível exibiu a entrada pendente. As compras, sessões e PDFs sintéticos foram removidos.
- Lint, TypeScript, build, 1.852 testes Node e 63 endereços autenticados passaram no candidato final. O lockfile e as migrations permanecem iguais aos da validação de segurança. A auditoria final de dependências retornou zero avisos.
- O teste móvel foi executado em navegador. A instalação assinada em aparelho real, a associação Android no domínio de produção e os envios e pagamentos com provedores reais aguardam homologação. [Validação Android](../apps/android/README.md#roteiro-de-homologação-em-aparelho-real)

### Publicação e homologação

- A versão corrigida está ativa no sandbox. As verificações realizadas encerraram sem falhas pendentes no escopo testado.
- A produção respondeu à prontidão e os logins públicos retornaram HTTP 200. A chave do sandbox para o GitHub é somente leitura e o computador com acesso à VPS segue offline. O lockfile atualizado também exige preparar uma imagem Linux compatível antes de promover o candidato.
- A transferência de `credcompras.com`, a distribuição Android assinada e a validação com serviços financeiros e de bureau reais seguem pendentes. [Roteiro de migração](../deploy/release/README.md#domínios-credcompras)

## Plataforma pública CredCompras — 11/12/2026

- O site institucional foi integrado ao app, com portal do cliente, documentação/OpenAPI para parceiros e links para termos, privacidade/LGPD e exclusão de conta existentes. Hosts finais: `credcompras.com`, `admin.credcompras.com`, `loja.credcompras.com`, `cliente.credcompras.com` e `api.credcompras.com`.
- Endereços legados `crediario.sejacredmais.com`, `adminboletos.sejacredmais.com` e `api.sejacredmais.com` permanecem previstos como aliases.
- A zona `credcompras.com` já está delegada à Cloudflare e os registros web `@`, `admin`, `api` e `www` estão proxied, mas ainda levam ao sandbox `179.197.233.78`. `loja` e `cliente` ainda não foram criados. MX, SPF e DMARC existentes foram preservados.
- A VPS de produção está no `200.141.19.239` e o proxy atual ainda só roteia hosts antigos. O candidato precisa incluir os novos routers, inclusive `/api/v1/*` para o app e o restante de `api` para o Kong. Mantenha os endereços do sandbox em `qa.*` antes de mudar as origens de produção.
- O release de produção `d8ed7b469d21` foi publicado a partir da `main` do GitHub; a pasta de origem do site estático não foi alterada.

## Fichas online visíveis ao operador — 15/12/2026

- Publicação ativa às 14:01:43 UTC. Candidato isolado e health check passaram; veja o [registro do release](release/registro/release-d8ed7b469d21.md).

- Diagnóstico agregado da RX12 CELULARES: 21 fichas online pendentes, sendo 7 novas e 14 em atendimento; 11 ainda não tinham uma solicitação de crédito enviada. A ficha pública era gravada em `pre_applications` e notificava somente a equipe da loja.
- O operador agora tem a página `Crédito > Fichas online`, com as fichas novas/em atendimento e contador. A rota exige permissão de crédito e usa a sessão/RLS existente. A loja continua responsável por completar condições da venda e enviar a solicitação formal; nenhuma condição de crédito é inferida.
- A mudança não altera dados nem requer migration. Lint e typecheck passaram no commit `c1a7343c`; build de produção `d8ed7b469d21` gerou 329 rotas e inclui `/operador/fichas`.

## Simplificação da análise de solicitações — 16/12/2026

- O candidato `3603a78f` compacta os lançamentos de capacidade financeira e recolhe evidências, tabelas e ações secundárias. Sinais, laudos do bureau e histórico facial mantêm status/resumo visível e detalhes sob demanda.
- Lint, typecheck e build de 329 rotas passaram no sandbox. A tela de ficha fictícia foi conferida em celular. O modo de demonstração omite a capacidade financeira; por isso a disposição final desse bloco ainda requer validação visual autenticada.
- Nenhuma migration, regra de crédito ou permissão foi alterada. A atualização ainda não está publicada em produção.

> Versão 1.0 registrada em 20/12/2026: escopo fechado e condições de conclusão em [VERSAO-1.0.md](VERSAO-1.0.md).

## Fechamento da rodada de ERP — 20/12/2026

- Produção na versão da `main`, saudável. Rotinas automáticas sem falha desde as trocas de contêiner do dia; backup diário com restauração verificada.
- Entregue entre 17 e 20/12:
  - ERP no computador em todo o app (densidade, cores por intenção, contraste AA, navegação e organização por módulo);
  - Recebimentos no Financeiro do operador (próximos, atrasados e pagos, por loja e período, previsão por mês, CSV);
  - clientes por loja;
  - cobrança preventiva na mesa;
  - visibilidade de eventos da loja calculada por consulta (Histórico de 6 s para 70 ms);
  - imagens de release protegidas da limpeza do Coolify.
- Falhas do servidor: navegação com cabeçalho malformado (robôs) deixa de contar como falha do app; páginas 404 normais respondem 404.
- Retenção de releases: `deploy/release/prune-releases.sh` mantém os 6 últimos releases e as imagens deles, nunca a imagem em uso nem `latest`. Roda em modo de simulação; só remove com `--apply`.

Pendências que dependem do responsável:
1. Cópia de backup fora da VPS (`offsite=not_configured`): escolher o destino e criar a credencial.
2. RX12 CELULARES com 25 fichas online sem atendimento.
3. Ótica Lustosa: três cadastros de loja com o mesmo nome; o cliente da venda de R$ 400 precisa reenviar a identidade (captura vencida em 17/12).
4. `unzipper` (via `exceljs`) com alerta alto: o app não usa o caminho afetado; atualizar exige nova imagem base.
5. Esconder o cabeçalho `x-powered-by` (`poweredByHeader: false`) muda `next.config.ts` e também exige nova imagem base; fazer junto com o item 4.

## Definition of done antes de outra feature

1. O ciclo principal tem uma prova automatizada e uma prova de navegador quando a mudança for visual.
2. O banco tem migration, RLS, permissões e teste SQL quando houver alteração de dados.
3. Lint, tipos, testes Node e build passam no mesmo commit.
4. A documentação de produto e este status refletem o comportamento real.
5. A mudança não inventa integração financeira, não cruza painéis e não amplia o primeiro nível da navegação sem necessidade diária comprovada.

Atualize este arquivo e `docs/prompts-entrega/STATUS.md` quando a fotografia de saúde, o núcleo do produto ou os bloqueios de homologação mudarem.

## Versão final — 22/12/2026

Release `release-d22106e8eeb4` em produção, saudável, com a migration `202612220555_agreement_payment_method.sql` aplicada com backup.

Evidência:

- **Validação:** feita na VPS de testes, no mesmo código:
  - tipos sem erro e lint com 0 erros e 0 avisos;
  - 1875/1875 testes Node;
  - 289/289 arquivos SQL sobre 540 migrations, em banco descartável.
- **Front e banco conectados:** `scripts/check-db-contract.mjs` conferiu 1.944 chamadas do código contra o esquema do sandbox. Sem divergências e sem função STABLE que grave.
- **Ponta a ponta no sandbox (`tests/e2e-sandbox/`):**
  - API de parceiros 39/39;
  - fluxo de venda e dinheiro com os achados corrigidos (relatórios na pasta).
- **Usabilidade:**
  - 27 achados do Operador e 5 da Loja e do Cliente corrigidos;
  - ações de dinheiro e em lote pedem confirmação com valor e destino.
- **Segurança:** auditoria do roteiro 16 do toolkit sem achados confirmados.

Pendências e decisões de produto:

- Alertas não confirmados em `unzipper` (via exceljs) e `semver` (via next): atualizar exige imagem completa. Fica para manutenção separada.
- Asaas, WhatsApp, e-mail e bureau não são exercitados no sandbox. Os testes param na fronteira dessas integrações.
- Servidor de produção: SSH só por chave, fail2ban ativo e kernel atualizado em 22/12/2026 (ver release-327552594d7a).
- Entrega do produto só depois do aceite do contrato: regra ativa desde o release 327552594d7a.

## Recesso de Natal — 24 a 27/12/2026

- Decisão temporária: exibir aviso de recesso nos hosts web institucionais e nos painéis de operador, loja e cliente até 27/12/2026. A liberação automática ocorre em 28/12/2026 às 00:00 no horário de Brasília.
- Durante a janela, escritas iniciadas pelas telas recebem indisponibilidade temporária. API de parceiros, endpoints de webhook, rotinas cron, banco e serviços de integração permanecem ativos.
- O aviso inclui Feliz Natal e animação decorativa do Papai Noel, desativada para quem prefere movimento reduzido.
- Publicado em 24/12/2026 no release `release-7fca7d62c0ca`, commit `7fca7d62c0caebe2b4d8b81432d23855aa03fa68`. Imagem ativa saudável; a liberação automática ocorre em 28/12/2026 às 00:00 (Brasília).
- Verificação pública: site, operador, loja, cliente e aliases responderam HTTP 200 com o aviso. API OpenAPI respondeu 200, PostgREST anônimo 401 e chamada de cron sem autenticação 401. Registro completo: [`release-7fca7d62c0ca.md`](release/registro/release-7fca7d62c0ca.md).
- Lint e tipos passaram; lint manteve um aviso preexistente de `<img>` no WhatsApp do operador. Build gerou 334 rotas. Testes focados do proxy passaram 9/9; a suíte Node completa teve uma falha preexistente no teste de sincronização de funções SQL para a migration `202612240572_finance_notification_retry_guard.sql`.

## Migração incremental do backend para Go — 26/12/2026

- `GET /api/v1/catalogo`, `/vendas`, `/antecipacoes`, `/clientes`, `/parcelas`, `GET /api/v1/produtos?sku=...` e os lookups `/api/v1/clientes/{cpf}` e `/api/v1/solicitacoes/{protocolo}` têm implementação Go e encaminhamento Next condicional. As rotas usam `STORE_API_DATABASE_URL` separado e um papel `NOINHERIT` restrito aos wrappers SQL; `DATABASE_URL` continua dedicado a `authenticated`. Nenhum login/segredo foi provisionado nem configuração de produção alterada.
- Verificações desta fatia: `go test -race ./...` com teste pgx contra PostgreSQL descartável, `go vet ./...`, build Go, typecheck, ESLint dos arquivos alterados, suíte Node completa (1.947/1.947) e 5 arquivos de teste SQL em PostgreSQL 16 descartável passaram.
- A migração geral continua parcial: os outros handlers e Server Actions ainda não migraram, e o serviço Go ainda não tem configuração/ativação em produção.
- `GET /api/v1/clientes/{cpf}` e `GET /api/v1/solicitacoes/{protocolo}` agora usam o wrapper SQL `go_store_api_lookup`, conservam projeções e escopo existentes e fazem fallback ao Next quando o serviço Go não está configurado. Verificações da fatia: Go com race e adaptador pgx em PostgreSQL 17 descartável, `go vet`, build, typecheck, ESLint, suíte Node completa (1.948/1.948) e 6/6 arquivos SQL em PostgreSQL 16 descartável.
- `POST /api/v1/produtos` agora encaminha condicionalmente ao Go, preservando o fallback Next, a autorização `produtos:gravar`, o limite de 256 KiB/500 linhas, modo e idempotência. O wrapper SQL usa a role restrita e delega à importação existente. Verificações da fatia: suíte Go com race, vet e build em sandbox; testes Node focados (12/12); wrapper SQL isolado (1/1). Nenhuma configuração ou tráfego de produção foi alterado.

- `POST /api/v1/clientes` agora encaminha condicionalmente ao Go, preservando fallback Next, `clientes:gravar`, confirmação de base legal, limite de 256 KiB/500 linhas e idempotência. Wrappers SQL restritos delegam à importação existente e mantêm a projeção sem PII. A migration ainda não foi aplicada em produção e não houve alteração de tráfego.
- Validação da importação de clientes para Go: suíte Go com race, `go vet` e build passaram; lint e typecheck passaram; suíte Node completa passou (1.950/1.950); wrapper SQL direcionado passou (1/1). A suíte SQL completa passou 301/301: `tests/db/operator-scale.sql` foi ajustado para respeitar vencimento efetivo em fins de semana e feriados; nenhuma migration ou configuração de produção foi aplicada.

## Documentos do cliente no Go (27/12/2026)

- `GET /api/cliente/documento` pode gerar os PDFs pelo Go, mantendo o encaminhamento Next condicional e seu fallback. O Go valida o token customizado pela RPC existente `customer_overview` sob `authenticated`; migration, grants e dados permanecem sem mudanças.
- Os seis tipos de documento preservam elegibilidade, centavos, fuso de Brasília, nomes de arquivo, WinAnsi e `no-store`. Testes de rota e fallback, teste pgx contra PostgreSQL 16 descartável, `go test -race ./...`, `go vet ./...`, build Go, lint e typecheck passaram; Node completo passou 1.963/1.963.
- A URL Go continua sem configuração de produção. Nenhum tráfego, banco ou serviço de produção foi alterado.

## Contrato PDF do cliente no Go (27/12/2026)

- `GET /api/cliente/contrato/[saleId]` tem implementação Go condicional com fallback Next. A consulta autorizadora existente roda sob `authenticated`; a auditoria existente com `service_role` ocorre antes de baixar o PDF privado `sale-contracts`.
- PDFs aceitos preservam os bytes originais e exigem correspondência SHA-256. Sem PDF imutável, Go gera o contrato com layout, aceite e horário de São Paulo. Mantidos `application/pdf`, nome do anexo, cabeçalho de integridade e `private, no-store`.
- Validação: `go test -race ./...`, `go vet ./...`, `go build ./...`, lint, typecheck, build Next e suíte Node (1.964/1.964) passaram. Os testes SQL `contract-experience` e `contract-pdf-path-privacy` passaram (2/2) em PostgreSQL 16 descartável. O teste pgx da rota só roda quando `GO_CUSTOMER_CONTRACTS_TEST_ADMIN_URL` aponta para banco descartável; não foi executado nesta rodada. Nenhuma migration, grant, dado ou configuração de produção mudou.

## Anexo de atendimento do cliente no Go (27/12/2026)

- `GET /api/cliente/anexo/[id]` agora pode encaminhar ao Go com fallback Next. A RPC auditada existente decide o acesso e retenção antes da assinatura; o bucket permanece privado e a URL assinada expira em 60 segundos.
- O proxy valida que o redirect assinado pertence ao host Supabase configurado. Uma falha de assinatura depois da auditoria não repete o evento via fallback.
- Validação: `go test -race ./...`, `go vet ./...`, `go build ./...`, lint, typecheck, build Next e suíte Node (1.967/1.967) passaram. A suíte SQL completa passou 301/301 em PostgreSQL 16 descartável. Nenhuma migration, grant, dado ou configuração de produção mudou.

## Encerramento de sessão do cliente no Go (27/12/2026)

- `POST /api/cliente/sair` encaminha a revogação do token customizado ao Go; Next segue responsável por finalizar sessão de cadastro e remover cookies. Em indisponibilidade Go, a RPC Next continua como fallback.
- Validação: Go 1.27.5 com race/vet/build, lint, typecheck, suíte Node completa (1.968/1.968) e build Next passaram. Sem migration, grant, alteração de dados ou configuração de produção.

## Cartão CNPJ de cadastro no Go (27/12/2026)

- `GET /api/operador/cadastros/[id]/cartao-cnpj` encaminha condicionalmente ao Go após o gate Next de operador administrador. A RPC existente repete a autorização e grava auditoria antes de fornecer o caminho; Go assina por 60 segundos exclusivamente no bucket privado `store-registration-documents`. Sem configuração Go, Next mantém seu fluxo atual.
- Validação: Go 1.27.5 (`go test -race ./...`, `go vet ./...`, `go build ./...`), lint, typecheck, build Next (334 rotas) e suíte Node completa (1.974/1.974) passaram. Nenhuma migration, grant, dado ou configuração de produção mudou.

## Documento da função de auditoria no Go (27/12/2026)

- `GET /api/operador/auditoria/documento/[id]` encaminha condicionalmente ao Go depois do gate Next da função `auditor`. A RPC existente revalida `credit_document_read`, estado/retenção do documento e grava auditoria antes de retornar o caminho; Go assina por 60 segundos no bucket privado `application-documents`. O fallback Next permanece ativo sem `GO_BACKEND_INTERNAL_URL`.
- Validação: Go 1.27.5 (`go test -race ./...`, `go vet ./...`, `go build ./...`), lint, typecheck, build Next (334 rotas) e suíte Node completa (1.977/1.977) passaram. Revisão independente: sem achados. Nenhuma migration, grant, dado ou configuração de produção mudou.
