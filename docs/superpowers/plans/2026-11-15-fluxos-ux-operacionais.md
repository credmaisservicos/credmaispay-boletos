# Fluxos UX operacionais Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tornar explícito o próximo passo nos fluxos de análise, venda, cobrança, consulta de bureau e captura de identidade, reduzindo navegação e ambiguidade sem alterar regras financeiras ou de autorização.

**Architecture:** Reutilizar componentes existentes e adicionar um pequeno resolvedor puro para o próximo passo do operador. O resolvedor alimenta um cartão compartilhado de checklist; os formulários existentes recebem apenas melhorias de estado, acessibilidade e feedback. Nenhuma migration, dependência ou integração externa será alterada.

**Tech Stack:** Next.js 16.4, React 19, TypeScript, Tailwind 4, testes Node nativos com TypeScript transpile-on-the-fly.

**Spec:** `docs/auditoria/2026-11-15-271af39d9bf0b46455bfacdfb5aa9d91730c1a54/06_UI_UX.md` e o diagnóstico de fluxos registrado na conversa.

## Global Constraints

- Preservar isolamento por unidade, RLS, `requireRole()` e decisão de crédito humana.
- Não alterar Asaas, Bureau externo, OCR/antifraude, credenciais, migrations ou comportamento de produção financeira.
- Não afirmar homologação de câmera, antifraude, pagamento ou repasse sem validação externa correspondente.
- Usar links internos do Next e controles com nome acessível, estado atual e foco visível.
- Em PowerShell, usar `pnpm.cmd`; não iniciar WSL, Docker Desktop ou emuladores.

## Review Focus

- Solicitação aprovada sem venda: a tela deve dizer que aguarda a loja, em vez de sugerir uma ação inexistente ao operador.
- Venda com contrato ou entrada pendente: o cartão deve apontar para a aba e âncora corretas.
- Solicitação recusada/cancelada: não deve parecer que há uma próxima ação operacional disponível.
- Consulta Bureau sem seleção, saldo insuficiente ou consentimento ausente: o botão deve explicar o bloqueio sem esconder o custo.
- Câmera negada, link inválido ou rede indisponível: o cliente deve ter um próximo estado compreensível e não ficar com botão preso em “enviando”.

### Task 1: Resolver e testar o próximo passo operacional

**Files:**
- Create: `src/lib/workflow/operator-application.ts`
- Test: `tests/operator-application-workflow.test.mjs`

**Interfaces:**
- Produces `operatorApplicationWorkflow(input)` returning `{ closed: boolean; steps: { key: string; label: string; done: boolean; href: string; hint: string }[] }`.

- [ ] **Step 1: Escrever testes falhando** para análise, aprovação aguardando loja, contrato pendente, entrada pendente, cobrança ativa e caso encerrado.
- [ ] **Step 2: Rodar somente o teste e confirmar falha pela ausência do módulo.**
- [ ] **Step 3: Implementar o resolvedor puro com os estados reais já usados pelo app.**
- [ ] **Step 4: Rodar o teste e confirmar aprovação.**

### Task 2: Exibir o próximo passo no detalhe do operador

**Files:**
- Modify: `src/app/operador/solicitacoes/[id]/page.tsx`
- Modify: `src/components/store/next-step-card.tsx`
- Modify: `src/app/globals.css`
- Test: `tests/operator-application-workflow.test.mjs`

**Interfaces:**
- Consumes o resolvedor da Task 1 e reutiliza `NextStepCard` sem duplicar regra de negócio.

- [ ] **Step 1: Adicionar a composição do cartão** abaixo do status existente, usando os dados já carregados da solicitação, venda, contrato, entrada e parcelas.
- [ ] **Step 2: Ajustar o cartão** para usar `next/link`, indicar `aria-current` e mostrar “encerrado” quando não houver ação.
- [ ] **Step 3: Adicionar apenas estilos responsivos necessários** para o cartão no detalhe do operador.
- [ ] **Step 4: Rodar testes estáticos e o teste de workflow.**

### Task 3: Melhorar estados de Bureau e captura de identidade

**Files:**
- Modify: `src/components/bureau/consult-form.tsx`
- Modify: `src/app/identidade/[token]/capture-form.tsx`
- Test: `tests/ux-audit-regressions.test.mjs`

- [ ] **Step 1: Adicionar regressões** para feedback de seleção/custo/consentimento e estados de câmera enviando/erro.
- [ ] **Step 2: Implementar mensagem de próximo passo e `aria-live` sem mudar payload nem autorização.**
- [ ] **Step 3: Rodar os testes de regressão.**

### Task 4: Verificar tudo e publicar

**Files:**
- No migration or dependency changes.

- [ ] **Step 1: Rodar `pnpm.cmd test`, `pnpm.cmd lint` e `pnpm.cmd typecheck`.**
- [ ] **Step 2: Revisar diff, preservar alterações externas e confirmar que nenhum segredo foi adicionado.**
- [ ] **Step 3: Sincronizar com `origin/main`, commitar e enviar o mesmo commit ao GitHub.**
- [ ] **Step 4: Publicar pelo fluxo autorizado do projeto, mantendo rollback e conferindo health/image digest.**

