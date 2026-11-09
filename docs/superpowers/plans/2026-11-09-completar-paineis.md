# Completar os fluxos dos painéis

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Completar agenda, leitura do histórico, evolução mensal, prazos e comissões, sem alterar decisões de crédito ou executar pagamentos.

**Architecture:** Reutilizar RPCs, sessão nativa, permissões e componentes atuais. Migration expansiva para contatos da agenda e consultas protegidas; eventos financeiros permanecem somente leitura.

**Tech Stack:** Next.js 16.4.3, React 19, TypeScript e Postgres/Supabase com RLS.

**Spec:** Pedido “faça tudo” sobre a revisão dos painéis desta conversa: reagendar e registrar contatos na agenda; destacar novidades e próxima ação no histórico; comparar meses e identificar carteiras sem acompanhamento; alertar prazos; detalhar comissões. Revisar paginação da fila e manter a preparação Asaas sem simular homologação.

## Global Constraints

- Sem WSL, Docker Desktop, VM, emulador ou novas dependências.
- Preservar alterações locais alheias e autorização em cada consulta/mutação.
- Dinheiro em centavos, taxas em basis points, nenhuma movimentação financeira nova.
- Asaas real depende de conta/chave/webhook; não habilitar nem simular.
- Referências visuais: agenda e formulários atuais da loja; histórico e avisos atuais do cliente; metas atuais de rua. Refero consultado, indisponível (NO_SUBSCRIPTION). Manter tokens e componentes dessas telas.
- Execução nesta sessão e publicação automática após validação, conforme autorização vigente.

## Review Focus

- Outra loja ou vendedor fora da carteira não acessa contatos nem resultados.
- Reenvio e edição concorrente não duplicam contato nem sobrescrevem reagendamento recente.
- Leitura de um evento não oculta resposta posterior nem expõe notas internas.
- Janeiro, mês sem vendas e troca de equipe não geram percentual infinito ou vazamento.
- Comissão pendente/paga/cancelada reflete o registro original, sem inferir transferência.

## Tarefas

1. Agenda: testar RPC com origem/autoria/versão; criar contatos append-only com RLS, reagendamento da origem e histórico paginado; integrar formulário no painel.
2. Cliente: extrair consulta privada de eventos, manter API anterior, acrescentar leitura por evento e filtro antes da paginação; integrar avisos de resposta e próxima ação.
3. Rua: carregar os dois meses em paralelo com o RPC atual; comparar por vendedor/mesma autorização, mostrar atrasos e histórico de contatos existente.
4. Operador: resumo protegido de prazos próprios/participantes com vencidas e atraso superior a 24h; atalhos para a fila, sem notificação externa nem atribuição automática.
5. Comissões: RPC paginado por mês/situação, vendedor próprio e coordenador só equipe autorizada; exibir base, taxa aplicada, valor, venda e situação.
6. Fila/financeiro: conferir paginação de propostas e gargalo; completar paginação no banco se viável sem mudar contrato. Revisar telas preparadas do Asaas e documentar bloqueio externo.
7. Validar Node, lint, tipos, SQL em BEGIN/ROLLBACK, revisão independente e CI/build; backup, aplicar migration, deploy de artefato do mesmo commit com rollback e conferir saúde/QA nativo. Não criar dados QA persistentes nem apagar fixtures antigas.

Cada tarefa: teste reproduzível antes de implementar, verificação focada depois; ao final registrar evidências em `.superpowers/panel-completion-20261109/` (ignorado).
