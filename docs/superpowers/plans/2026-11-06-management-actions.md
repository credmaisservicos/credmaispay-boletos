# Ações de gestão completas — plano de implementação

> **For agentic workers:** Use as skills de execução e revisão. Tarefas independentes usam arquivos e migrations separados; integração e publicação ficam com o coordenador.

**Goal:** Implementar as ações aprovadas no levantamento, com interface consistente, autorização no servidor/banco e histórico preservado.

**Architecture:** Reutilizar páginas, formulários, RPCs e confirmações existentes. Novos estados e correções financeiras entram em migrations aditivas. O menu compartilhado agrupa comandos secundários sem alterar navegação ou esconder a ação principal.

**Tech Stack:** Next.js 16.4.3, React 19, TypeScript, Tailwind 4, Supabase/Postgres com RLS.

**Spec:** docs/reviews/2026-11-06-acoes-por-modulo.md

## Regras globais

- Preservar tema claro, cores, autenticação nativa e separação de loja/operador/cliente.
- Validar papel e capacidade em página, ação e RPC. Não confiar em IDs ou menu do navegador.
- Valores monetários em centavos. Pagamento, assinatura e auditoria não recebem exclusão livre.
- Arquivar/restaurar é persistente e reversível; não simular com filtros.
- Duplicação cria registro novo e não copia aprovação, assinatura, consentimento ou estoque.
- Exclusão somente sem vínculos; cancelamento/estorno com motivo, auditoria e trava transacional.
- Não modificar dados de produção durante implementação. Publicação automática já autorizada, com backup, artefato do commit, rollback e saúde.
- Não atualizar dependências nem acrescentar testes sem pedido do usuário. Validações existentes, lint/tipos/build e revisão das permissões serão coordenadas no fim.

## Revisão prioritária

1. Usuário de uma loja tentando ação sobre outra loja deve receber negação no banco.
2. Estorno repetido ou concorrente não duplica saldos; dinheiro já enviado ao banco impede reversão local.
3. Arquivamento não oculta dívida ou altera resultado financeiro; exclusão exige ausência de vínculos.
4. Correção de dados de autenticação exige sessão válida e verificação do contato novo.
5. Anexo/arquivo removido mantém comportamento honesto em falha de Storage e não vaza arquivo privado.

## Tarefa 1 — cadastro, propostas, produtos e estoque

**Ownership:** páginas/componentes CRM e loja relacionadas; actions novas customer-management.ts, catalog-management.ts, application-management.ts; migration 202611060119_crm_management_actions.sql. Não editar ações legadas compartilhadas sem necessidade; envolver/reutilizar.

- [x] Cadastro de cliente avulso e edição independente, CPF imutável na edição, referência editável.
- [x] Arquivar/restaurar cliente e proposta encerrada; excluir cliente nunca utilizado; descartar rascunho sem histórico enviado; duplicar proposta como rascunho novo sem consentimento/aprovação/documentos aceitos.
- [x] Fichas descartadas com filtro e paginação que alcancem todas as fichas.
- [x] Duplicar/excluir produto nunca utilizado; estorno de estoque vinculado ao original, com motivo e proteção contra repetição/saldo inválido.
- [x] Integrar ActionMenu nas listas/detalhes de responsabilidade da tarefa. Interface: import { ActionMenu } from '@/components/action-menu'; props { children: ReactNode; label?: string; title?: string }.
- [x] Revisar permissões, consultas, estados vazios e desempenho. Registrar arquivos e verificações no relatório da tarefa.

## Tarefa 2 — correções financeiras

**Ownership:** cobranças, lembretes automáticos, acordo, conciliação, mensalidades, comissões e operador/rua. Actions novas financial-management.ts; migration 202611060120_financial_management_actions.sql.

- [x] Corrigir boleto em aberto, preservando link/linha anteriores e motivo; não afirmar cancelamento bancário.
- [x] Estornar baixa manual de acordo e marcação manual de comissão; impedir repetição e correções de liquidação bancária/repasse executado.
- [x] Editar/reabrir promessa e reagendar/cancelar lembrete programado. Envio incerto não recebe reenvio cego.
- [x] Conciliação: histórico de conferidos e reabertura com histórico.
- [x] Corrigir fatura aberta sem cobrança bancária ativa ou exigir procedimento de substituição quando aplicável.
- [x] Transferir vendedor entre coordenadores pela UI existente, com autorização e integridade das comissões históricas.
- [x] Integrar ActionMenu e confirmar ações sensíveis. Registrar revisão transacional e limitações externas.

## Tarefa 3 — administração e conteúdo

**Ownership:** materiais, comunicados, avisos, cadastro recebido de loja, equipe/conta, feriados, contrato e LGPD. Actions novas admin-management.ts; migration 202611060121_admin_management_actions.sql.

- [x] Cadastro recebido: devolver para correção e nova versão vinculada; permitir reanálise da recusa mantendo motivo/histórico.
- [x] Troca de e-mail de acesso via fluxo nativo verificado, sem alteração administrativa silenciosa. Convite pendente deve poder ser cancelado explicitamente via desativação existente.
- [x] Material: editar todos os campos, substituir arquivo e excluir com tratamento de Storage/registro, confirmação e auditoria.
- [x] Comunicado: público editável antes da publicação; aviso: tipo/tom editável; duplicação cria publicação nova sem destinatários históricos.
- [x] Contrato: histórico, prévia preenchida e reutilização como versão nova; nunca reescrever aceitos.
- [x] Editar feriado; pedido LGPD corrigir/reabrir preservando original, resposta e prazo inicial.
- [x] Integrar ActionMenu nas páginas da tarefa. Registrar interfaces novas e validações no relatório.

## Tarefa 4 — ações compartilhadas, atendimento, notificações, anexos e relatórios

**Ownership:** coordenador. src/components/action-menu.tsx, estilos/layout; atendimento do cliente e operador; notificações; anexos; modelos de relatório; migration 202611060122_customer_organization_actions.sql.

- [x] Menu de ações acessível/responsivo com botões existentes e ação principal preservada.
- [x] Notificações: marcar lida/não lida sem abrir, arquivo/restauração por usuário e seleção em lote.
- [x] Atendimento com histórico de respostas/complementos; operador encerrar/reabrir; cliente cancelar não atendido e complementar.
- [x] Cliente listar/abrir/baixar próprios anexos e substituir/complementar sem apagar versões de evidência.
- [x] Modelos de relatório pessoais: salvar/reaplicar/renomear/duplicar/excluir, sem alterar dados de origem.
- [x] Integração geral dos menus em módulos já completos, evitando recriação de comandos existentes.

## Tarefa 5 — revisão, integração e publicação

- [x] Revisar o diff completo e conciliar ownership/contratos de componentes, tipos e funções SQL.
- [x] Corrigir problemas encontrados e rodar lint, typecheck e build. Não ocultar falhas preexistentes.
- [x] Conferir UI desktop/mobile e estados realistas com prévia isolada, sem enviar mensagens ou movimentar dinheiro real.
- [x] Validar migrations em cópia isolada do banco do projeto antes da aplicação definitiva, com rollback dos dados de verificação.
- [ ] Sincronizar origin/main; commit exato; CI gera imagem; backup pg_dumpall; aplicar migrations com ON_ERROR_STOP e transação.
- [ ] Manter rollback e implantar artefato do mesmo commit com compose sem build no VPS; conferir saúde e permissões essenciais.
- [ ] Registrar recibo, cobertura e limitações verificadas. Não declarar integrações externas prontas sem homologação.