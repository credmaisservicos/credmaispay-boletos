# Vendas pagas e pós-venda de comércio

> Plano de execução inline com validação incremental.

**Goal:** Registrar vendas pagas em dinheiro, Pix ou cartão para uma unidade e acompanhar garantia, troca, devolução e assistência vinculadas à venda.

**Architecture:** Criar um fluxo separado das vendas de crediário. O banco valida preço, unidade, estoque e idempotência; a interface registra o meio informado, sem iniciar cobrança ou reembolso no Asaas. Casos de pós-venda ficam ligados à venda e mantêm histórico auditável.

**Tech Stack:** Next.js 16.4, React 19, TypeScript, Supabase/PostgreSQL, RLS e Server Actions existentes.

**Spec:** Opções 6 e 7 escolhidas pelo usuário; `PRODUCT.md` e `AGENTS.md`.

**Status:** Implementação e checks de código concluídos. A suíte SQL de integração e o deploy continuam pendentes porque não há banco PostgreSQL isolado disponível neste ambiente.

## Global Constraints

- Dinheiro em centavos inteiros; percentuais em basis points.
- Isolamento multi-loja no Postgres via RLS; nova consulta usa `private.current_store_id()`.
- Usar `requireRole()`/permissões de unidade e validar novamente em cada Server Action.
- Asaas é o único provedor financeiro; ausência de integração nunca pode simular pagamento.
- Toda tabela nova precisa de política de acesso; cada venda e caso deve permanecer associado à unidade.

## Review Focus

- Reenvio/double submit não duplica venda nem baixa estoque duas vezes.
- Item ou variação de outra unidade, inativo ou sem saldo é recusado no banco.
- Preço e total vêm do catálogo do servidor, nunca do navegador.
- Caixa diário separa venda paga de recebimento do crediário e repasse.
- Casos de pós-venda não alteram parcelas, cobrança, reembolso ou estoque automaticamente.

### Task 1: Modelo e gravação atômica de venda paga

**Files:**
- Create: migration para vendas pagas, itens, índices, RLS e RPC idempotente.
- Modify: `stock_movements` para ligar movimentações à venda paga; RPC do caixa diário para somá-las separadamente.
- Test: regressões SQL de unidade, preço, estoque, método e idempotência.

- [ ] Escrever primeiro as regressões SQL e observar falha.
- [x] Implementar RPC transacional que calcula preço no banco, valida itens e baixa estoque de forma atômica.
- [ ] Rodar regressões em banco isolado.

### Task 2: Registro e consulta pela loja

**Files:**
- Create: Server Action e telas de lista/registro/detalhe em `/loja/vendas-pagas`.
- Modify: navegação da loja, caixa diário e CSV.
- Test: validação do formulário e do contrato de exibição do caixa.

- [ ] Testar método inválido, quantidade inválida e total calculado a partir do preço cadastrado.
- [x] Implementar checkout multi-item com método dinheiro, Pix, débito ou crédito, cliente opcional sem CPF e link para detalhe.
- [x] Validar lint, tipos e build.

### Task 3: Casos de garantia e pós-venda

**Files:**
- Create: tabelas/RPCs de casos e histórico, com RLS por unidade.
- Modify: detalhe da venda paga com abertura e atualização de caso.
- Test: venda de outra unidade, item fora da venda e mudanças de status inválidas.

- [ ] Escrever regressões SQL e observar falha.
- [x] Implementar casos `garantia`, `troca`, `devolução` e `assistência`, estados auditáveis e histórico.
- [ ] Confirmar que nenhum caso altera estoque, parcelas ou pagamentos automaticamente.
- [ ] Rodar checks do projeto e QA isolado antes do deploy autorizado.
