# Conectar e completar os módulos — Implementation Plan

> **For agentic workers:** Use dispatching-parallel-agents for the three independent domains. Read global constraints and your task before editing; no shared-file edits outside ownership.

**Goal:** Implementar as seis melhorias aprovadas: análise de renegociação, alertas da loja, pós-venda do cliente/operador, avisos da rua, funil comercial e paginação das novas listas.

**Architecture:** Server Components/Actions, RPCs autenticadas por sessão/token e RLS. Reutilizar propostas, atendimento, cancelamento e notificações internas existentes. Migrations aditivas 132–134; não alterar regras de cobrança ou Asaas.

**Tech Stack:** Next.js16.4, React19, TypeScript, Supabase/PostgreSQL; dependências existentes.

**Spec:** A lista de seis próximas melhorias apresentada ao usuário imediatamente antes de “faça”. Escopo verificável abaixo.

## Global Constraints

- Sem WSL, Docker Desktop, VM, emulador, dependências novas ou builds locais. Build somente CI; containers somente projeto crediario na VPS.
- Preservar PRODUCT.md e docs/QA/graphify anteriores. Não tocar em chaves, modelos, cliente nativo ou autenticação.
- Asaas único provedor, desativado sem conta/chave/homologação; nenhuma transferência/cobrança automática nova.
- Dinheiro inteiro em centavos, nenhum desconto, juros novos, recusa de crédito automática ou aceite em nome do cliente.
- Revalidar papel, capacidade e propriedade em cada página, action e RPC; novas tabelas com RLS e grants mínimos; cliente via token nativo.
- Alertas desta rodada são internos aos painéis, sem mensagens externas nem cron de envio novo. Sem alertar duas vezes pela mesma linha apenas por recarregar.
- Paginação se refere às listas dos nove módulos novos (custos/prospecção/orçamentos/interesses/pós-venda/rua). Não reimplementar a paginação já existente em suporte e outras páginas.
- Publicar automaticamente após revisão/checks: Git fetch/sincronizar, CI artefato exato, backup antes de SQL, rollback e saúde.

## Referências e direção visual

Manter produto existente como referência: ListPagination, FilterChips, ErrorNote, PendingSubmit, form-field, panel-header e capp-*. Novo formulário deve ter campos visíveis/padding e rótulos associados. Refero retornou NO_SUBSCRIPTION na rodada anterior; usar referências existentes e bundled craft-details/copywriting, sem redesenho. Conferir screenshots no navegador antes de encerrar e fechar abas de QA.

## Review Focus

1. Nova equipe não herda carteira ou aviso de vendedor transferido; todos os vínculos temporais usam snapshot persistido.
2. Total proposto, saldo atual e decisão humana são distintos; clique repetido não formaliza acordo nem altera dívida.
3. Cliente lê somente eventos próprios, sem notas internas ou dados de outros clientes/lojas.
4. Filtros/páginas não escondem acesso a itens antigos e preservam chaves/ordenadores estáveis; histórico é paginado no banco.
5. Funil não multiplica contagens por joins nem vende projeção como caixa realizado; períodos e denominações explicam a base.

## Task 1 — Renegociação analisável e pós-venda conectado

**Ownership:** migration `202611090132_case_followup.sql`; novas pages/components/actions/helpers/tests prefixo `case-followup`; pode editar `src/app/operador/atendimentos/page.tsx`, cliente compras/[saleId]/page.tsx e atendimento/page.tsx para links/cartões próprios. Menus globais ficam com integrador. Não editar listas de loja/rua.

- [x] Tests primeiro e fixture `tests/db/case-followup.sql` com JWT/token nativos, sempre rollback pelo integrador.
- [x] Página operador de análise de renegociação (`/operador/renegociacoes/[id]`): proposta estruturada em reais, entrada, parcelas, total consultado no pedido, saldo atual do servidor e divergência explícita. Finance/admin registra decisão humana e motivo, com histórico e proteção contra repetição. Não criar acordo/dívida/pagamento automaticamente. Encaminhar à formalização existente na compra, sem afirmar que acordo existe só pela decisão. Analista não recebe capacidade financeira nova.
- [x] Cliente acompanha decisão e protocolo no atendimento, com texto claro de que formalização/aceite seguem fluxo normal. Sem dados internos desnecessários.
- [x] Pós-venda (`/cliente/pos-venda` e `/operador/pos-venda`): cliente vê entregas/trocas/devoluções de suas compras com protocolo/data/status seguro. Operador vê pedidos de troca/devolução e liga ao atendimento/cancelamento nativo; pode registrar acompanhamento seguro/auditado sem movimentar dinheiro. Notas comerciais livres da loja são internas por padrão; exibir ao cliente somente status seguro ou mensagem explicitamente pública. Datas/eventos não alteram dívida nem estoque. Avisos internos derivam do evento e não duplicam a cada leitura.
- [x] Leituras/histórico novos paginados, ordenação created_at+id e contagens reais. UI com estado vazio/falha, privilégios verificados e links nativos.
- [x] Report `.superpowers/followups-20261109/case-report.md` com arquivos/evidências/limites; não publicar nem executar SQL remoto.

## Task 2 — Alertas internos e rua sem truncamento

**Ownership:** migration `202611090133_commercial_alerts.sql`; novas helpers/components/tests prefixo `commercial-alerts`; pode editar rua/{page,agenda,oportunidades,metas}, lib/customer-field-modules-data.ts, nav-counts.ts, loja/page.tsx, operador/caixa/page.tsx. Não editar orcamentos/prospeccao/custos/relatorios. Não mudar layout/menu global.

- [x] Tests primeiro e fixture `tests/db/commercial-alerts.sql` (JWT equipe/loja e transferência, contagem e limites).
- [x] RPC `store_commercial_alerts()` retorna resumo e links seguros: orçamentos abertos vencidos/vencendo em até3dias, próximo contato hoje/atrasado e interesses novos sem contato. Usar capability vender e autoria/CRM existentes. Consumir home da loja e badge de orçamentos via nav-counts. Componente novo `StoreCommercialAlerts` pode ser importado pelo Task3 em orçamentos; documentar caminho/interface ao integrador.
- [x] Operador caixa de entrada inclui retornos de prospecção vencidos/hoje autorizados (admin), sem inventar tarefas duplicadas; expandir tipo/grupo existentes com detalhes mínimos e links diretos. Demais perfis não veem dados comerciais.
- [x] Rua mostra alertas de retorno vencido/hoje e oportunidade aberta sem nenhum contato registrado. Coordenador somente equipe da snapshot; vendedor somente carteira autorizada. Avisos internos derivados e contadores consistentes, sem mensagens externas.
- [x] Paginação/busca/filtros na agenda e oportunidades da rua, incluindo acessar registros além200 e histórico de contatos além do resumo recente. Novo RPC paginado com contagem total e query/etapa/responsável/data; manter metas calculadas no banco sobre toda carteira/período, não só página. Evitar carregar painel antigo de200+histórico completo para depois fatiar em JS. Permitir editar/abrir ficha de item acessível fora da página inicial com verificação própria.
- [x] Report `.superpowers/followups-20261109/alerts-report.md`; não publicar/SQL remoto.

## Task 3 — Funil e paginação dos módulos de operador/loja/cliente

**Ownership:** migration `202611090134_commercial_reporting.sql`; custos/prospeccao/orcamentos/pos-venda loja/interesses cliente, helpers/tests novos prefixo commercial-reporting; pode editar operador/indicadores e loja/relatorios ou criar `/operador/funil-comercial` e `/loja/funil-comercial` com links via integrador. Não editar rua, nav-counts, home loja, operador caixa/atendimentos, actions/helpers de outras tasks.

- [x] Tests primeiro e fixture `tests/db/commercial-reporting.sql` com >200 registros sintéticos e SQL de paginação/contagem/isolamento/joins, rollback.
- [x] Custos/prospecção: busca e filtros por estado/categoria/responsável/competência, range no banco, count real, ListPagination e seleção/edição de registro fora da primeira página. Totais não se limitam à página. Encerrados/pagos/cancelados continuam acessíveis.
- [x] Orçamentos/interesses loja e cliente: busca/etapa/período/paginação independentes com totais reais e estado preservado na URL. Retomar orçamento/lead fora da primeira página via consulta autorizada. Não alterar consentimento, LGPD, idempotência ou conversão existente. Pode importar StoreCommercialAlerts definido na Task2, com fallback de falha explícito, quando interface for informada.
- [x] Pós-venda loja: vendas e histórico com busca/filtros/paginação reais, eventos de venda antiga acessíveis sem teto1000 global; não confundir registro operacional com cancelamento financeiro.
- [x] Funil por período e loja/vendedor autorizado: interesses→orçamentos→propostas→aprovadas→vendas, distinguindo volume de cada etapa no período e conversão da coorte quando houver vínculo. Cada entidade contada uma vez, valores de vendas reais separados de intenção/projeção. Não juntar linhas multiplicando dinheiro; indicar taxas somente com denominador coerente e zeros tratados. Loja só próprios dados/autoria autorizada; operador administrador/financeiro para valores, respeitando papel existente. Não mudar decisão de crédito.
- [x] Report `.superpowers/followups-20261109/reporting-report.md`; não publicar/SQL remoto.

## Task 4 — Integração, validação e publicação

- [x] Integrar atalhos dos novos casos/funil/pós-venda nos menus existentes por papel. Documentar operação e limites.
- [x] Uma rodada local sequencial de lint/tipos/testes; SQL132–134 + fixtures em rollback após backup; revisão independente e corrigir blockers.
- [ ] Git/CI artefato exato, backup fresco, migrations transacionais e deploy com rollback no projeto crediario, sem build VPS.
- [ ] QA navegador com contas sintéticas, papéis positivos/negativos, datas/centavos, histórico fora primeira página e mobile. Não enviar mensagens/cobranças reais; remover QA sem desabilitar proteções, preservar hash da loja real, fechar abas.

## Progress ledger

- Baseline527caab, produção saudável, Asaas desativado; pendências locais anteriores preservadas. Plano autorizado pela resposta “faça”; execução contínua sem nova confirmação.
- 2026-11-09: seis melhorias implementadas;183 testes Node, lint/tipos e migrations132–134+fixtures em rollback passaram. Revisão independente aprovada após corrigir link de retorno ao atendimento; banco e imagem ainda aguardam publicação desta rodada.
