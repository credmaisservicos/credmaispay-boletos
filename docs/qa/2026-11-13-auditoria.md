# Correção da auditoria completa (13/11/2026)

Commit publicado: `6ee063d69abdb3101add8e259f981feb71b07879`. Migration `202611130184_audit_fixes.sql` aplicada com `ON_ERROR_STOP` e transação única após backup `pg_dumpall` verificado (`backups/before-audit184-*.sql.gz`). Rollback da imagem: `crediario-boletos:rollback-audit184-e5a0`. Nenhuma cobrança, repasse, estorno, aceite ou mensagem real foi executado.

## Itens

| # | Resultado |
|---|---|
| 1 | Corrigido. `private.can_see_sale/can_see_application` com coalesce; links do portal, `reopen_support_ticket` e `register_support_attachment` negam conta sem loja. Teste SQL `audit-fixes.sql`. |
| 2 | Corrigido. Desfazer entrada manual cancela antecipação não enviada (inclui `awaiting_approval`) e recusa a já enviada; aprovação revalida a venda. Teste SQL. |
| 3 | Corrigido (varredura). `stale_*` cobrem entrada paga manualmente, quitação/agrupamento de venda cancelada e acordo de qualquer meio. O cancelamento no Asaas só ocorre em cobrança PENDING/OVERDUE. Teste SQL da listagem; cancelamento remoto não executado. |
| 4 | Corrigido. Handler responde 200 `ignored` a evento autenticado fora das famílias; inscrição em produção reduzida de 109 para 10 eventos (lista anterior guardada no servidor). Eventos de Pix Automático: recusados pelo Asaas ("não disponível para sua conta"); inscrever quando habilitado. Logs de entrega do Asaas não consultados. |
| 5 | Corrigido. Evento externo é ignorado e o botão fica desabilitado durante a contagem. Sem teste automatizado (depende do DOM). |
| 6 | Corrigido. Política `sale_contracts_read` segue a visibilidade da venda. Teste SQL. |
| 7 | Corrigido. `complete_sale` e `cancel_application` verificam a autoria dentro da RPC. Teste SQL. |
| 8 | Corrigido. Pix expirado ainda PENDING/OVERDUE é cancelado e a operação fechada; se pago/incerto, não cria outra. Testes Node. |
| 9 | Corrigido. `asaas_receipts.operation_id` passou a aceitar nulo; recibo gravado no caminho da autorização verificada. Só teste de código do desvio; sem teste de integração. |
| 10 | Corrigido. `operator_dashboard` subtrai antecipações concluídas no período. Teste SQL. |
| 11 | Corrigido. Exportação usa o `searchTerm` da página. |
| 12 | Corrigido. `save_store_product` (security invoker) salva produto e variações numa transação. Teste SQL de atomicidade. |
| 13 | Corrigido. Resposta de CEP antiga é descartada e campos digitados não são sobrescritos. Sem teste automatizado (DOM). |
| 14 | Corrigido. Revogar sessão, remover passkey, preferências e sair dos outros aparelhos exigem retorno explícito e mostram erro. |
| 15 | Corrigido. Novo `private.cet_annual_rate` (365 dias, fluxos e datas efetivas) e modelo de contrato versão 9 com `{{cet_anual}}`; a taxa comercial (mês de 30 dias) continua separada. Início = data da venda. Contratos aceitos não foram alterados; pendentes só mudam se regenerados. Não afirma enquadramento jurídico. |
| 16 | **Pendente.** O script suporta cópia externa (`backup.env` com `BACKUP_OFFSITE_DEST`, rsync por SSH), mas não há destino externo autorizado do projeto: os outros aliases SSH são de projetos distintos e não foram usados. Informar um destino para configurar e testar a restauração. |
| 17 | Corrigido. `.github/workflows/sql-tests.yml` sobe um Supabase local isolado, aplica as 184 migrations como em produção e roda os 24 arquivos de `tests/db` (transação revertida); `docker.yml` só constrói a imagem depois. Testes antigos que dependiam de fixtures de outros arquivos ganharam `-- requires:`; dois testes antigos desatualizados foram ajustados (modelo de repasse e fuso). |

## Validações

- Node: 434 testes, lint e tipos sem erro. SQL: 24/24 arquivos no CI (execução do commit publicado, run `43357883544`). Smoke de produção pós-deploy: 38/38; aplicativo saudável, 0 reinícios.
- Não verificado: comportamento real do Asaas para Pix expirado e eventos de Pix Automático; alerta de revisão pode aparecer quando `PAYMENT_DELETED` chega antes de a cobrança local ser trocada na renovação do Pix.
