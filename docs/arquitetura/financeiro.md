# Financeiro do operador

Este documento registra os limites atuais dos fluxos financeiros do operador. A regra de saldo, estado e autorização de gravação continua nas RPCs e funções SQL, conforme [`backend-e-deploy.md`](./backend-e-deploy.md).

## Jornadas e donos

| Jornada | Entrada e leitura | Escrita / integração |
| --- | --- | --- |
| Recebimentos e cobrança | `/operador/financeiro/recebimentos`, `/operador/cobranca-hoje`, `/operador/vencidas` e `/operador/cobrancas` | `actions/payments.ts`, `actions/fees.ts`, `actions/asaas.ts` e `actions/financial-management.ts`; o banco revalida papel e estado. |
| Antecipações às lojas | `/operador/repasses`; fila e histórico em `lib/operator/payouts.ts` | `actions/payments.ts` e `actions/advance-batch.ts`; a transferência externa continua no fluxo Asaas já documentado. |
| Conciliação | `/operador/conciliacao`; resumo e página de exceções vêm de RPCs do banco | `actions/reconciliation.ts` e `actions/reconciliation-resolution.ts`; confirmação e registro seguem os controles do provedor e do banco. |
| Tesouraria e fechamento | `/operador/tesouraria`, `/operador/movimentacoes` e `/operador/fechamento` | Consultas agregadas para os totais; fechamento e reabertura permanecem ações auditadas e exclusivas do Financeiro. |
| Mensalidades e despesas | `/operador/mensalidades` e `/operador/custos` | Cobrança/baixa em `actions/fees.ts`; despesas em `actions/operator-modules.ts`. |
| Equipe de rua | `/operador/rua` | Cadastro, pagamento de comissão e transferência de vendedor ficam em `actions/field.ts`; transferência exige administrador e a RPC registra a alteração. |

O papel Financeiro pode consultar as jornadas financeiras previstas pelo painel e executar mutações financeiras autorizadas. O administrador conserva ações administrativas. Menus são conveniência de navegação: cada página, Server Action e RPC mantém sua própria checagem de acesso.

## Contrato do total mensal de repasses

`operator_completed_payout_totals(p_from, p_to)` agrega no Postgres os valores e comissões de `store_payouts` com status `completed` e `completed_at >= p_from AND completed_at < p_to`. O intervalo é semiaberto; a tela calcula os limites do mês no fuso `America/Sao_Paulo`. A RPC exige capacidade Financeiro, recebe limites válidos e retorna uma linha agregada, inclusive com zero quando não há transferências.

Se a consulta falha ou a RPC não devolve a linha esperada, a tela mantém os totais indisponíveis. Não deve somar páginas por offsets para formar esses dois indicadores, pois mudanças concorrentes de estado podem repetir ou omitir registros entre as páginas.

## Verificações ao mudar esses fluxos

- Preserve centavos inteiros, limites de mês no fuso de Brasília e a diferença entre transferência concluída e antecipação aguardando envio.
- Verifique que usuários sem Financeiro não leem os agregados privilegiados nem executam mutações; confirme a mesma autorização no banco.
- Compare agregados com registros do mesmo intervalo, incluindo período sem dados e mudança de status fora do intervalo.
- Para conciliação, diferencie ausência de divergência de falha de leitura; desfecho externo incerto deve continuar na conciliação, sem repetição cega.
