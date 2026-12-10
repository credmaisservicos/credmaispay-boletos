# Auditoria de arquitetura

## Estrutura e fronteiras

| Área | Responsabilidade | Dependências e controles |
| --- | --- | --- |
| `src/app` | Next.js 16.4.6 e React 19.3. Layouts, páginas, APIs, ações, preview | Proxy separa hosts. Páginas e actions validam papéis e contexto. Sessão do app do cliente é distinta |
| `src/components`, `src/styles` | Shell, formulários, componentes de operação e temas | Manrope, tokens CSS e kits por perfil. Navegação loja reaproveitada no diretório e na busca |
| `src/lib` | Acesso, unidade, consultas, regras, contratos, mensageria e integrações | Cliente sessão, service role isolada no servidor, cache por requisição e conexões limitadas pelos serviços |
| `supabase/migrations` | Modelo relacional, RLS, RPCs, Storage e retentativas | 528 migrations versionadas neste checkout. A ordem aplicada e os grants efetivos dependem do ambiente |
| `services/vision` | Python, OCR e comparação facial como evidência auxiliar | Worker isolado, autenticação interna, limites de fila, tamanho e tempo. Recebe documentos dentro do fluxo de identidade/IA |
| `tests`, `.github/workflows`, `deploy` | Testes Node, E2E CDP, SQL, CI/CD e configuração do projeto | SQL CI usa Postgres isolado via psql com serviços excluídos, incluindo PostgREST. Testes HTTP e políticas de objetos pelo Storage pedem ambiente próprio |

[Manifesto](../../package.json) · [Separação de hosts](../../src/proxy.ts) · [CI SQL](../../.github/workflows/sql-tests.yml) · [Runbook de visão](../operacao-visao.md).

Propostas ligam cliente e unidade e versionam análise e decisão. Venda liga proposta, parcelas, contrato, entrada, entrega e antecipação. Cobrança associa tentativas, pagamento, acordos e eventos de provedor. Catálogo e estoque são de unidade. Lojas associadas por grupo e repasse centralizado conservam a fronteira de dados na unidade. O turno da equipe de rua gera ficha para a loja parceira. Configurações de plataforma e auditoria permanecem do operador.

## Integrações

| Serviço | Uso | Prova atual |
| --- | --- | --- |
| Supabase Auth, Postgres, Realtime, Storage | Sessões, permissão, regras, documentos e refresh de painéis | Fonte e testes Node. SQL, PostgREST, sessão real e Storage sem verificação atual |
| Asaas | Entrada, boletos, Pix, Pix Automático, cartão conforme configuração, baixa e transferências | Implementação e testes com substitutos. Sandbox ponta a ponta pendente |
| CredPro/ecredpro | Bureau, finalidade, orçamento e reconciliação | Guarda de finalidade e custos em código. Serviço real sem verificação |
| Anthropic/OpenAI configurado | Parecer e transcrição auxiliar | Regras e mocks. Sem chamadas externas nesta execução |
| Worker de visão | Texto/OCR de extratos e comparação facial auxiliar | Fonte e testes Node de integração por substitutos. Capacidade real e câmera sem verificação |
| Evolution/WhatsApp, Resend/e-mail, Web Push | Avisos, links e fatores de telefone/e-mail conforme configuração | Código e testes locais. Entrega e estados dos provedores sem verificação |
| GitHub Actions, GHCR, Easypanel/Traefik e Cloudflare | Build, artefato e execução | Configuração e relato de release anterior. Infra atual fora da coleta |

## Decisões técnicas

- O monólito Next.js com transações no Postgres atende à separação atual. Priorizar contratos de filtros, estados financeiros e testes de autorização nos pontos reais de entrada.
- Congelar candidato de release em checkout isolado, com inventário de migrations, CI e imagem do mesmo SHA. Rollback referencia a imagem anterior e seu contrato de schema. O conjunto de trabalho local inclui 52 migrations e 132 itens de teste no status padrão. A prévia confirma esse conjunto local.
- As listas usam helpers comuns de consulta, mas retêm filtros e métricas fora do banco. Mover somente contratos de lista e agregações que precisem da população completa. Reaproveitar a fila paginada existente como referência.
- A-12 permanece parcial. `contents: read` foi adotado e o fallback de release removido, mas a escrita no registro é concedida a todo o workflow e seu login precede a geração do artefato. Separar a permissão pelo job que publica, preservando release e contingência.
- CSS sobreposto e metadados espalhados merecem correções incrementais nos fluxos afetados. A presença de kits por painel e de imports diferentes é insuficiente para justificar unificação.

## Inventário de rotas

Inventário mecânico de páginas, handlers e actions atuais no diretório de trabalho. Rotas dinâmicas representam um padrão de URL. A existência de uma entrada indica implementação no sistema de arquivos. A execução amostrada está descrita no parecer.


### Loja

**Páginas (58)**

- `/loja/agenda` · `/loja/ajuda` · `/loja/avaliacoes` · `/loja/busca` · `/loja/caixa` · `/loja/clientes/[id]/editar`
- `/loja/clientes/[id]` · `/loja/clientes/importar` · `/loja/clientes/novo` · `/loja/clientes` · `/loja/cobrancas` · `/loja/comunicados`
- `/loja/consulta` · `/loja/consultas/[id]` · `/loja/consultas/historico` · `/loja/consultas` · `/loja/consultas/precos` · `/loja/consultas/recarga`
- `/loja/conta` · `/loja/desempenho` · `/loja/divulgacao` · `/loja/equipe` · `/loja/etiquetas` · `/loja/fichas`
- `/loja/funil-comercial` · `/loja/historico` · `/loja/materiais` · `/loja/mensalidade` · `/loja/modulos` · `/loja/mural`
- `/loja/notificacoes` · `/loja/novidades` · `/loja/orcamentos` · `/loja` · `/loja/perfil` · `/loja/pos-venda`
- `/loja/produtos/[id]` · `/loja/produtos/estoque` · `/loja/produtos/novo` · `/loja/produtos` · `/loja/recebiveis` · `/loja/recompra`
- `/loja/relatorios` · `/loja/repasses` · `/loja/simulador` · `/loja/solicitacoes/[id]` · `/loja/solicitacoes/[id]/resumo` · `/loja/solicitacoes/[id]/venda`
- `/loja/solicitacoes/nova` · `/loja/solicitacoes` · `/loja/suporte/[id]` · `/loja/suporte` · `/loja/treinamento` · `/loja/tutorial/[slug]`
- `/loja/tutorial` · `/loja/tv` · `/loja/vendas-pagas/[id]` · `/loja/vendas-pagas`

**Handlers (9)**

- `/loja/caixa/exportar` · `/loja/certificado` · `/loja/clientes/exportar` · `/loja/exportar-modulos` · `/loja/recebiveis/exportar` · `/loja/repasses/exportar`
- `/loja/repasses/ofx` · `/loja/solicitacoes/exportar` · `/loja/vendas-pagas/exportar`

### Operador

**Páginas (94)**

- `/operador/ajuda` · `/operador/analise` · `/operador/atendimentos` · `/operador/auditoria` · `/operador/avaliacoes` · `/operador/avisos-clientes`
- `/operador/busca` · `/operador/cadastros-parecidos` · `/operador/caixa` · `/operador/cancelamentos` · `/operador/clientes/[id]/contatos` · `/operador/clientes/[id]/editar`
- `/operador/clientes` · `/operador/cobranca-hoje` · `/operador/cobrancas/lembretes` · `/operador/cobrancas/lote` · `/operador/cobrancas` · `/operador/comunicados`
- `/operador/conciliacao` · `/operador/configuracoes/aprovacao-automatica` · `/operador/configuracoes/atendimento` · `/operador/configuracoes/avisos` · `/operador/configuracoes/cobranca` · `/operador/configuracoes/consultas`
- `/operador/configuracoes/contato` · `/operador/configuracoes/contrato` · `/operador/configuracoes/descontos` · `/operador/configuracoes/documentos` · `/operador/configuracoes/feriados` · `/operador/configuracoes/gestao`
- `/operador/configuracoes/historico` · `/operador/configuracoes/indicacoes` · `/operador/configuracoes/integracoes` · `/operador/configuracoes/ofertas` · `/operador/configuracoes` · `/operador/configuracoes/parcelamento`
- `/operador/configuracoes/repasses` · `/operador/configuracoes/tarifas` · `/operador/configuracoes/taxas` · `/operador/configuracoes/validade` · `/operador/consultas/[id]` · `/operador/consultas`
- `/operador/conta` · `/operador/contatos-invalidos` · `/operador/contratos` · `/operador/cpf/r/[ref]` · `/operador/custos` · `/operador/demonstracao`
- `/operador/entregas` · `/operador/equipe` · `/operador/fechamento` · `/operador/feriados` · `/operador/fila` · `/operador/funil-comercial`
- `/operador/indicacoes` · `/operador/indicadores` · `/operador/lgpd` · `/operador/lojas/[id]/cadastro` · `/operador/lojas/[id]` · `/operador/lojas/cadastros/[id]`
- `/operador/lojas/cadastros` · `/operador/lojas/nova` · `/operador/lojas` · `/operador/materiais` · `/operador/mensagens` · `/operador/mensalidades`
- `/operador/notificacoes` · `/operador/painel` · `/operador/pendencias` · `/operador/pos-venda` · `/operador/pre-aprovados` · `/operador/prospeccao`
- `/operador/relatorios/atendimentos` · `/operador/relatorios/montar` · `/operador/relatorios` · `/operador/renegociacoes/[id]` · `/operador/repasses` · `/operador/respostas`
- `/operador/restricoes` · `/operador/rua` · `/operador/safra` · `/operador/saude` · `/operador/saude-lojas` · `/operador/seguranca`
- `/operador/solicitacoes/[id]` · `/operador/solicitacoes` · `/operador/suporte/[id]` · `/operador/suporte` · `/operador/tarefas` · `/operador/tesouraria`
- `/operador/tv` · `/operador/vencidas` · `/operador/vendas` · `/operador/whatsapp`

**Handlers (17)**

- `/operador/auditoria/exportar` · `/operador/clientes/csv` · `/operador/cobranca/carta` · `/operador/cobrancas/lote/modelo` · `/operador/conciliacao/exportar` · `/operador/cpf/[cpf]`
- `/operador/exportar-lojas` · `/operador/exportar-modulos` · `/operador/fechamento/exportar` · `/operador/lgpd/exportar` · `/operador/painel/exportar` · `/operador/relatorios/exportar`
- `/operador/relatorios/montar/csv` · `/operador/repasses/exportar` · `/operador/solicitacoes/exportar` · `/operador/vencidas/exportar` · `/operador/vendas/exportar`

### Cliente

**Páginas (21)**

- `/cliente/ajuda` · `/cliente/atendimento` · `/cliente/avisos` · `/cliente/compras/[saleId]` · `/cliente/compras` · `/cliente/documentos`
- `/cliente/financas` · `/cliente/historico` · `/cliente/indique` · `/cliente/inicio` · `/cliente/lojas` · `/cliente/mais`
- `/cliente/negociar` · `/cliente/oportunidades` · `/cliente/pagamentos` · `/cliente/pos-venda` · `/cliente/seguranca` · `/cliente/simular`
- `/cliente/confirmar-contato` · `/cliente/link` · `/cliente`

**Handlers (2)**

- `/cliente/demonstracao` · `/cliente/manifest.webmanifest`

### Rua

**Páginas (7)**

- `/rua/agenda` · `/rua/comissoes` · `/rua/metas` · `/rua/nova` · `/rua/oportunidades/[id]/ficha` · `/rua/oportunidades`
- `/rua`

**Handlers (1)**

- `/rua/exportar-modulos`

### Unidades

**Páginas (3)**

- `/unidades/nova` · `/unidades` · `/unidades/resumo`

### Público e autenticação

**Páginas (28)**

- `/acesso-negado` · `/auth/confirmar` · `/auth/erro` · `/c/[token]` · `/cadastro-loja/[token]` · `/cadastro-loja/acompanhar/[token]`
- `/cadastro-loja` · `/crediario/carnes/[saleId]` · `/crediario-digital` · `/definir-senha` · `/demo/carne` · `/demo/cobrancas`
- `/demo` · `/entrar` · `/entrar/verificar` · `/enviar/[token]` · `/excluir-conta` · `/ficha/[slug]`
- `/identidade/[token]` · `/inicio` · `/instalar` · `/lojas` · `/pagar/[token]` · `/`
- `/privacidade` · `/recuperar-senha` · `/simular/[slug]` · `/termos`

**Handlers (7)**

- `/.well-known/assetlinks.json` · `/auth/confirm` · `/c/[token]/contrato` · `/c/[token]/pix` · `/pagar/[token]/pix` · `/pagar/[token]/pix-lote`
- `/previa`

### API

**Handlers (42)**

- `/api/cliente/aceite` · `/api/cliente/anexo/[id]` · `/api/cliente/anexo` · `/api/cliente/biometria/registro` · `/api/cliente/biometria` · `/api/cliente/calendario`
- `/api/cliente/codigo` · `/api/cliente/contrato/[saleId]` · `/api/cliente/documento` · `/api/cliente/entrar` · `/api/cliente/link` · `/api/cliente/meus-dados`
- `/api/cliente/pedido` · `/api/cliente/pix` · `/api/cliente/pix-lote` · `/api/cliente/quitacao` · `/api/cliente/sair` · `/api/consultas/[id]/pdf`
- `/api/contratos/[saleId]` · `/api/contratos/aceite` · `/api/cron/analise-ia` · `/api/cron/boletos` · `/api/cron/bureau` · `/api/cron/notificacoes`
- `/api/cron/pix-automatico` · `/api/cron/repasses` · `/api/cron/retencao` · `/api/cron/saude` · `/api/documentos/[id]` · `/api/enviar/[token]`
- `/api/ficha/[slug]` · `/api/identidade/[token]` · `/api/operador/anexo/[id]` · `/api/operador/atendimentos/anexo` · `/api/operador/cadastros/[id]/cartao-cnpj` · `/api/ready`
- `/api/solicitacoes/anexo/[id]` · `/api/solicitacoes/anexo` · `/api/suporte/anexo/[id]` · `/api/suporte/anexo` · `/api/webhooks/asaas` · `/api/webhooks/auth-sms`

### Server Actions (76 arquivos)

- `admin-management.ts` · `agreements.ts` · `application-detail.ts` · `application-management.ts` · `applications.ts` · `asaas.ts` · `auth.ts` · `bureau.ts`
- `cancellations.ts` · `capacity.ts` · `case-followup.ts` · `catalog-management.ts` · `collection-send.ts` · `compliance.ts` · `contracts.ts` · `credit-lists.ts`
- `credit-queue.ts` · `customer-contacts.ts` · `customer-field-modules.ts` · `customer-management.ts` · `customer-requests.ts` · `delivery-recovery.ts` · `demo.ts` · `document-retention.ts`
- `fees.ts` · `field.ts` · `financial-management.ts` · `flow.ts` · `growth.ts` · `identity.ts` · `improvements.ts` · `inbox.ts`
- `materials.ts` · `message-test.ts` · `notifications.ts` · `operations.ts` · `operator-edits.ts` · `operator-modules.ts` · `operator-saved-filters.ts` · `operator-task-queue.ts`
- `operator-team.ts` · `operator-tools.ts` · `panel-completion.ts` · `payment-reversal.ts` · `payments.ts` · `personal-organization.ts` · `portal.ts` · `preapprovals.ts`
- `products.ts` · `push.ts` · `reconciliation-resolution.ts` · `reconciliation.ts` · `referrals.ts` · `request-management.ts` · `retail-sales.ts` · `sales-customers.ts`
- `search.ts` · `settings-installments.ts` · `settings-revert.ts` · `store-announcements.ts` · `store-edits.ts` · `store-modules.ts` · `store-registration.ts` · `store-saved-filters.ts`
- `store-signup.ts` · `store-tools.ts` · `system-module.ts` · `team.ts` · `units.ts` · `ux-payments.ts` · `ux-wave.ts` · `wave2.ts`
- `wave3.ts` · `wave5.ts` · `wave6.ts` · `whatsapp.ts`

A configuração também publica metadados e arquivos estáticos. A página comercial `/crediario-digital` tem rewrite antes do roteamento de arquivos. [Configuração](../../next.config.ts#L42).

## Verificação de produção (2026-12-09)

- VPS `srv2076854`, projeto Crediario no Coolify. A aplicação Next.js e o worker Python de visão estão ativos; Postgres, Auth e Storage do Supabase estão saudáveis. A aplicação e o worker usam redes privadas do projeto. O worker está limitado a 1 CPU e 1 GiB, com filesystem somente leitura, sem capabilities e sem porta pública.
- `https://crediario.sejacredmais.com/entrar` e `https://adminboletos.sejacredmais.com/entrar` retornaram HTTP 200. `/api/ready` retornou `{"ready":true}`. `api.sejacredmais.com` atende pelo proxy Cloudflare. O healthcheck autenticado do worker está saudável e inicializa os modelos antes de aceitar requisições.
- O ledger real do Postgres confirma `202612090543` como migration mais recente, incluindo `identity_evidence_retention`.
- `pnpm install --frozen-lockfile`, `pnpm test` (1.840/1.840), `pnpm check` (lint, tipos e build) passaram neste checkout. A máquina não tem Python 3.12; no Python 3.14, 21 testes do worker passaram e um não carregou porque falta `cv2`. O healthcheck do worker de produção está saudável, mas a validação local Python 3.12 completa continua pendente.
- O host tem 193 GiB de disco, 147 GiB livres e cerca de 7 GiB de memória disponível na coleta. Os backups locais registram `restore=ok` e `storage=ok`; **não há cópia externa configurada** (`offsite=not_configured`).
- **Ação operacional pendente:** `http://200.141.19.239:8000` redireciona para o login do Coolify e entrega cookies de sessão sem TLS. Não use o painel por esse endereço para autenticar. A correção precisa preservar o acesso administrativo e os outros projetos do host compartilhado; configure um domínio HTTPS para o painel e restrinja o acesso à porta 8000 numa mudança de rede avaliada para o servidor inteiro.
- Não foram feitos logins reais nos painéis, pagamentos Asaas, envio de WhatsApp, captura biométrica com documento real nem restauração de backup nesta auditoria. A API e esses fluxos precisam de credenciais e cenários controlados; endpoints públicos ou healthchecks não comprovam homologação funcional ponta a ponta.
