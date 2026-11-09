# Novos módulos dos painéis — Implementation Plan

> **For agentic workers:** Use dispatching-parallel-agents for the three independent domains below. Keep file ownership separate; integrate and review the whole change before publication.

**Goal:** Entregar os nove módulos aprovados, com persistência, autorização e fluxos completos, sem depender de uma conta Asaas ativa.

**Architecture:** Next.js Server Components/Actions e RPCs PostgreSQL com RLS. Reutilizar propostas, vendas, pedidos de atendimento, simulação e autenticação existentes. Novas migrations aditivas, sem reescrever histórico financeiro.

**Tech Stack:** Next.js 16.4, React 19, Supabase/PostgreSQL, TypeScript, Zod, pnpm.

**Spec:** Pedido do usuário “faça todos”, sobre a lista de nove módulos desta conversa; escopo concreto abaixo.

## Global Constraints

- Preservar alterações locais anteriores, não iniciar WSL/Docker Desktop/VMs/emuladores e não instalar dependências.
- Dinheiro em centavos inteiros; cada nova tabela com RLS e cada RPC/mutação com autorização própria. Cliente usa token nativo, nunca UUID livre como identidade.
- Crédito e renegociação dependem de decisão humana. Nenhuma simulação gera aprovação, cobrança, repasse ou alteração da dívida.
- Asaas é o único provedor financeiro e permanece desativado sem conta/chave/homologação. Tarifas da CredMaisPay.
- Publicação autorizada continuamente: CI com artefato exato do commit, backup antes de migrations, rollback de imagem e saúde.
- Não criar novas permissões implícitas para analistas, funcionários ou vendedores. Reutilizar capabilities existentes.

## Referências e direção visual

Refero MCP consultado em 2026-11-09; indisponível (NO_SUBSCRIPTION). Fonte dominante: produto existente, não redesenhar.
Referências concretas: `src/app/loja/recompra/page.tsx` (lista/ação), `src/app/operador/tarefas/page.tsx` (retornos), `src/app/operador/fechamento/page.tsx` (financeiro), `src/app/cliente/(app)/atendimento/page.tsx` (formulário e histórico), `src/app/rua/page.tsx` (cartões móveis).
Manter classes `page-content`, `panel`, `data-table`, `capp-*`, PendingSubmit e feedback explícito de falha/vazio. Menus agrupam novas abas, evitando nove novos itens principais. Consultar bundled Refero craft-details e copywriting antes das telas.

## Review Focus

1. UUID de outra loja/equipe/cliente não permite leitura, conversão ou alteração.
2. Repetir conversão, envio de interesse ou proposta não cria dívida ou propostas duplicadas.
3. Datas inválidas, valores negativos e quantidades fora do intervalo são rejeitados no banco e na aplicação.
4. Falha/ausência Asaas nunca vira saldo zero, sucesso fictício ou operação financeira.
5. Métricas distinguem registro operacional, projeção e resultado; despesas/tarifas não são descontadas da loja.

## Task 1 — Operador: custos, tesouraria e prospecção

**Ownership:** migration `202611090129_operator_modules.sql`; `src/app/operador/custos/`, `tesouraria/`, `prospeccao/`; actions/helpers/tests novos com prefixo operator-modules. Sem modificar menus globais ou PRODUCT.md.

- [x] Testes primeiro para dinheiro, intervalo mensal e permissões; testes SQL rollback de RLS e mutações.
- [x] Custos: cadastrar e editar despesa operacional com competência, categoria, descrição, valor e situação (prevista/paga/cancelada). Mostrar soma paga/prevista e resultado após despesas/tarifas registradas, rotulando os limites. Usar fechamento existente, impedir contagem dupla de tarifas Asaas. Não fazer pagamento de conta real.
- [x] Tesouraria: leitura protegida financeiro/admin, cobranças/recebimentos/tarifas/operações pendentes e repasses comprometidos. Consultar saldo Asaas apenas por GET autenticado no servidor e quando configurado; indisponível não é zero. Separar disponível no provedor de obrigações/projeções internas. Nenhuma transferência nova.
- [x] Prospecção: cadastrar possível loja com contato comercial mínimo, responsável operador ativo autorizado, etapa, próximo retorno e notas; atualizar/encerrar/perdido; encaminhar ao cadastro de loja existente sem ativá-la nem enviar convites automaticamente. Apenas admin gere cadastro comercial; evitar coleta de CPF/documentos nessa etapa.
- [x] Entregar evidência de testes e lista de arquivos em `.superpowers/modules-20261109/operator-report.md`.

## Task 2 — Loja e próxima compra: orçamentos, pós-venda e interesses

**Ownership:** migration `202611090130_store_modules.sql`; páginas `/loja/orcamentos`, `/loja/pos-venda`, `/cliente/oportunidades` sob `(app)`; actions/helpers/tests prefixo store-modules. Pode integrar prefill da proposta existente e link na simulação cliente; demais menus globais ficam para o integrador.

- [x] Testes primeiro para prazo/valores, conversão idempotente, isolamento e pedido de interesse.
- [x] Orçamento: cliente da própria loja, produto/descrição, valor, entrada, parcelas/frequência, validade, próximo contato e etapa. Salvar/editar/encerrar. Converter atomicamente em rascunho de proposta existente e abrir formulário correspondente; não copiar aprovação/aceite nem emitir dívida. Snapshot de condições sujeito à revisão das taxas atuais.
- [x] Pós-venda: lista de vendas da loja e registro de eventos de entrega agendada/entregue, troca/devolução solicitada/em análise/resolvida. Histórico preservado; não altera dívida, estoque ou dinheiro silenciosamente. Encaminhar cancelamento financeiro pelo fluxo existente.
- [x] Próxima compra cliente: salvar intenção/simulação ligada a loja parceira ativa, produto, valor e condições desejadas; listar/cancelar/acompanhar. Loja recebe oportunidade no seu módulo e pode iniciar orçamento/proposta após conferir identidade/cadastro. Identidade deriva exclusivamente de sessão cliente; não apresentar limite ou aprovação. Cliente vê apenas seus interesses e etapas seguras.
- [x] Entregar evidência de testes e arquivos em `.superpowers/modules-20261109/store-report.md`.

## Task 3 — Cliente/equipe de rua: renegociação, agenda e metas

**Ownership:** migration `202611090131_customer_field_modules.sql`; páginas `/cliente/negociar`, `/rua/agenda`, `/rua/oportunidades`, `/rua/metas`; actions/helpers/tests prefixo customer-field-modules. Pode acrescentar link interno na home rua; não editar layout/menu global ou sessão compartilhada.

- [x] Testes primeiro para cálculo exato da proposta e isolamento cliente/equipe; fixtures SQL rollback.
- [x] Renegociação: escolher compra própria ativa, informar entrada, parcela mensal que cabe e/ou quantidade; exibir distribuição exata em centavos e total da dívida consultada do servidor, sem desconto inventado. Enviar proposta estruturada para atendimento existente com protocolo e acompanhar lá. Sem acordo/dívida automática, sem aceitar condições em nome do operador; duplicidade protegida.
- [x] Agenda vendedor: criar oportunidade com nome/contato mínimo, interesse/loja, etapa, data de retorno e notas; reagendar, concluir contato, registrar resultado e encaminhar à ficha existente. Apenas dono ou coordenador da equipe acessa; sem CPF/documentos novos nesta tabela.
- [x] Coordenador: distribuir/reatribuir oportunidades somente entre vendedores ativos da própria equipe, metas mensais de visitas/oportunidades/conversões, realizado por vendedor e retornos vencidos. Conversão real deve derivar de ficha/venda vinculada e não de rótulo manual. Vendedor vê metas próprias; coordenador vê somente sua equipe. Mudança de equipe não vaza carteira.
- [x] Entregar evidência e arquivos em `.superpowers/modules-20261109/customer-field-report.md`.

## Task 4 — Integração, revisão e publicação

- [x] Integrar menus e atalhos por papel. Documentar módulos e limites em guia operacional sem tocar pendências anteriores de PRODUCT.md.
- [x] Rodar lint, tipos, testes Node e testes SQL em transação revertida após backup, dentro do projeto crediario. Corrigir falhas; revisão independente do diff.
- [ ] Git fetch/sincronizar; commit apenas arquivos desta entrega; CI completo, baixar artefato validado, backup fresco e aplicar migrations aditivas em transação única.
- [ ] Publicar imagem exata com rollback; verificar saúde e rotas permitidas/negadas em cada painel via QA web, sem emulador, sem disparar mensagens/cobranças reais. Fechar abas QA ao terminar.

## Progress ledger

- 2026-11-09: plano e fronteiras definidos; baseline `22bb82c`, produção saudável e Asaas desativado. Alterações anteriores em PRODUCT.md, docs QA e graphify-out preservadas.

- 2026-11-09: nove módulos implementados; 167 testes Node, lint/tipos e3 migrations+fixtures em rollback aprovados. Revisão independente aprovada após corrigir snapshot de toda proposta da equipe e fechar privacidade/contato dos interesses. Publicação e QA navegador pendentes.
