# Relatório E2E Sandbox — Dinheiro e Cobrança (`c76fe912`)

- **Ambiente**: VPS sandbox `srv2261658` (`/opt/credmais-sandbox/app`, commit `c76fe912`, prévia `http://127.0.0.1:3100`, Supabase `http://127.0.0.1:54321`, Postgres `127.0.0.1:54322`).
- **Execução**: Sequencial sob `flock /opt/credmais-sandbox/check.lock`. Limpeza cirúrgica verificada ao final (`REMNANT_CHECK = 0`).
- **Resultado consolidado**: **47/58 PASS**, **11 achados** (4 `BROKEN`, 4 `WRONG DATA`, 2 `MISSING`, 1 `UNCLEAR`) + **3 fronteiras de integração externa** (`BLOCKED` esperados).

## Cobertura aprovada (PASS)
- **Parcelas e Juros/Multa** (`01.01`, `01.02`, `01.12`, `06.01`): soma exata em centavos (`sale=100000`, `entry=20000`, `4x 20000=80000`), `private.late_charges_cents` idêntica à fórmula do frontend (`late-charges.ts`), incluindo prorrogação de fim de semana + feriado (`0c` no 1º dia útil, `2033c` no dia seguinte).
- **Boletos manuais e fronteira Asaas** (`01.05`–`01.11`): recusa URL não-HTTPS, analista e loja; registro (`issued`) e correção com auditoria; `/api/cron/boletos` (401 sem token, 503 sem Asaas), `/api/webhooks/asaas` (503 `not_configured`), `/api/cliente/pix` (401 sem sessão).
- **Baixa manual, perda e estorno** (`02.01`–`02.09`): guarda de boleto externo, baixa manual com encargos exatos em centavos e criação de repasse, recusas de estorno (analista, loja, motivo vazio, repasse com `attempts>=1`, pagamento bancário `paid_method='bank'`), estorno de parcela e entrada restaurando estado e cancelando repasse no `payout_summary`, perda >= 90d + desfazimento, e controle de acesso em `/operador/financeiro/aprovacoes`.
- **Cobrança, promessas, lembretes e acordos** (`03.01`–`03.04`, `03.06`–`03.08`): `collection_queue_today`, ciclo completo de promessa (rejeita >60d, registra, edita, cancela), telas de lembretes, fronteira `/api/cron/notificacoes`, proposta/retirada de acordo, formalização em centavos (`original=60000`, `late=1570`, `discount=785`, `total=60785`, soma das parcelas `= 60785`) e cancelamento de acordo aberto restaurando parcelas originais.
- **Antecipação, repasses e mensalidades (regras de banco/loja)** (`04.01`–`04.06`, `04.08`, `04.09`, `04.12`, `06.02`–`06.04`): destino Pix com MFA fresco, cálculo exato de comissão/líquido na antecipação, aprovação + dupla aprovação (`awaiting_second` → `own_request` → `changed` → `approved`), `retry_store_payout`, fronteira `/api/cron/repasses`, correção/baixa/reabertura/cancelamento de `store_fees` via RPC, bloqueio e desbloqueio por setup vencido (`store_billing_block`), isolamento RLS multi-loja e `/loja/mensalidade` somando corretamente (`R$ 328,00`).
- **Despesas, conciliação e fechamento (regras de banco/CSV)** (`05.01`, `05.02`, `05.04`, `05.06`–`05.09`, `06.05`): ciclo de despesas `planned → paid → cancelled` com delta exato `+123456c` em `operator_treasury_summary`, exceções `unknown_charge` (`4567c`) e `amount_below_installment` (`15000c`), tratamento externo + reabertura + CSV de conciliação, e deltas exatos em `monthly_closing` e `monthly_closing_by_store` (`received - payouts + fees = result`).

---

## Achados

### BROKEN

1. **[03.09] Estorno de baixa manual de parcela de acordo sempre falha (regressão em migration)**
   - **Módulo**: Acordos / Estorno · **Papel**: `operator` (financeiro/admin)
   - **Passos**: Formalizar acordo (`create_agreement`), dar baixa manual na 1ª parcela (`mark_agreement_installment_paid`) e tentar estornar (`reverse_manual_agreement_payment`).
   - **Esperado**: `mark_agreement_installment_paid` grava `paid_method = 'manual'` e incrementa `payment_version >= 1`, permitindo o estorno e restaurando `status = 'open'`.
   - **Obtido**: `paid_method` permanece `null` e `payment_version` permanece `0`; `reverse_manual_agreement_payment` recusa com HTTP 400 `22023: only a manual payment can be reversed` (e a Server Action `reverseAgreementPayment` também bloqueia por exigir `version > 0`). O acordo fica impossibilitado de estornar a parcela ou ser cancelado.
   - **Evidência**: `paid={"status":"paid","paid_amount_cents":10000,"paid_method":null,"payment_version":0}`, `revStatus=400`.
   - **Responsável**: `supabase/migrations/202611260322_sale_contract_late_rates.sql:796` (regressão introduzida a partir de `202611210227_manual_writeoff_hardening.sql` que omitiu `paid_method = 'manual', payment_version = payment_version + 1` presentes em `202611060120_financial_management_actions.sql:320`); `src/app/actions/financial-management.ts:44-47`.

2. **[04.11] Formulários de baixa manual em `/operador/mensalidades` omitem `paid_on` e sempre falham**
   - **Módulo**: Mensalidades · **Papel**: `operator` (financeiro/admin)
   - **Passos**: Abrir `/operador/mensalidades?filtro=todas` com fatura aberta e acionar "Registrar pagamento" ou "Registrar baixa manual".
   - **Esperado**: Formulário envia `paid_on` (data `YYYY-MM-DD`) exigido por `markStoreFeePaid`.
   - **Obtido**: Os dois `<form action={markStoreFeePaid}>` enviam apenas `fee_id`, sem `<input name="paid_on">`; `markStoreFeePaid` rejeita na validação Zod e redireciona sempre para `/operador/mensalidades?erro=baixa`.
   - **Evidência**: HTTP 200 com fatura aberta visível (`R$ 199,00`), `hasPaidOnInput=false`.
   - **Responsável**: `src/app/operador/mensalidades/page.tsx:31,37`; `src/app/actions/fees.ts:62-64`.

3. **[04.10] Aba "Atrasadas" em `/operador/mensalidades` oculta mensalidades atrasadas de meses anteriores**
   - **Módulo**: Mensalidades · **Papel**: `operator` (financeiro/admin)
   - **Passos**: Ter uma mensalidade `open` de mês anterior (`reference_month = 2026-11-01`, `due_on` vencida há 20 dias) e abrir `/operador/mensalidades?filtro=atrasadas&loja=<id>`.
   - **Esperado**: Mensalidade atrasada (`R$ 129,00`) listada na aba "Atrasadas".
   - **Obtido**: Não aparece porque a query restringe `.eq("reference_month", "${month}-01")` (apenas o mês corrente), ocultando toda inadimplência de meses anteriores e cobranças `setup` sem `reference_month` do mês atual.
   - **Evidência**: HTTP 200, `feePrev.reference_month=2026-11-01`, `found=false`.
   - **Responsável**: `src/app/operador/mensalidades/page.tsx:20`.

4. **[05.03] Link "Exportar recorte" em `/operador/custos` retorna HTTP 404**
   - **Módulo**: Despesas · **Papel**: `operator` (financeiro/admin)
   - **Passos**: Abrir `/operador/custos?mes=2026-12` e acessar o link `Exportar recorte` (`/operador/custos/exportar?mes=2026-12`).
   - **Esperado**: HTTP 200 `text/csv` com as despesas filtradas do mês.
   - **Obtido**: HTTP 404 (`text/html; charset=utf-8`); não existe route handler em `src/app/operador/custos/exportar/route.ts`.
   - **Evidência**: `GET /operador/custos/exportar?mes=2026-12` → `status=404`.
   - **Responsável**: `src/app/operador/custos/page.tsx:16`.

### WRONG DATA

5. **[01.03] Drawer de `/operador/vencidas` omite parcelas quando a venda tem 2+ parcelas vencidas**
   - **Módulo**: Parcelas / Cobrança · **Papel**: `operator`
   - **Passos**: Venda com Parcela 1 (`-20d`) e Parcela 2 (`-10d`) vencidas; abrir `/operador/vencidas?abrir=<sale_id>`.
   - **Esperado**: Drawer lista Parcela 1 e Parcela 2 da venda.
   - **Obtido**: `new Map(items.map((item) => [item.sale_id, [item]]))` sobrescreve as parcelas anteriores da mesma `sale_id`, exibindo só a última no drawer.
   - **Evidência**: HTTP 200, `hasP1=false, hasP2=true`.
   - **Responsável**: `src/app/operador/vencidas/page.tsx:49`.

6. **[04.07] Cards de `/operador/repasses` com mês "dezembro" hardcoded e comissão fixa em `—`**
   - **Módulo**: Antecipação / Repasses · **Papel**: `operator`
   - **Passos**: Abrir `/operador/repasses?filtro=todas`.
   - **Esperado**: Mês dinâmico, valor pago referente apenas ao mês selecionado e comissão calculada em centavos.
   - **Obtido**: Rótulos literais `"Pagas em dezembro"` (exibindo `stat("completed").amount` acumulado de todos os meses) e `"Comissão em dezembro"` com valor hardcoded `"—"`.
   - **Evidência**: HTTP 200 contendo `"Pagas em dezembro"` e `"Comissão em dezembro"` = `"—"`.
   - **Responsável**: `src/app/operador/repasses/page.tsx:113`.

7. **[05.05] Card "Divergências" em `/operador/conciliacao` sempre exibe `0` (e "Conciliado em dezembro" fixo em `—`)**
   - **Módulo**: Conciliação · **Papel**: `operator` (financeiro/admin)
   - **Passos**: Criar exceção `amount_below_installment` (15000c pagos em parcela de 25000c) e abrir `/operador/conciliacao`.
   - **Esperado**: Card "Divergências" exibe `>= 1`.
   - **Obtido**: Exibe `0` porque consulta `totals.get("amount_mismatch")`, chave inexistente em `operator_reconciliation_summary` / `RECONCILIATION_KINDS` (divergências ficam sob `payment_problem`). Na mesma barra, `"Conciliado em dezembro"` está hardcoded com valor `"—"`.
   - **Evidência**: HTTP 200, `divCountShown='0'` com `amount_below_installment` aberto em `operator_reconciliation_page`.
   - **Responsável**: `src/app/operador/conciliacao/page.tsx:52`; `src/lib/operator/reconciliation.ts:2-9`.

8. **[05.10] Exportação por loja `/operador/fechamento/exportar?mes=...&loja=<id>` ignora `loja`**
   - **Módulo**: Fechamento do mês · **Papel**: `operator`
   - **Passos**: Baixar `/operador/fechamento/exportar?mes=2026-12` (geral) e `/operador/fechamento/exportar?mes=2026-12&loja=<store_id>` (botão "Baixar demonstrativo" da linha da loja).
   - **Esperado**: CSV filtrado para a loja selecionada.
   - **Obtido**: O handler ignora `loja` e retorna o mesmo demonstrativo geral da rede (`monthly_closing`).
   - **Evidência**: HTTP 200 em ambos, `lenAll=582`, `lenStore=582`, `equal=true`.
   - **Responsável**: `src/app/operador/fechamento/page.tsx:20`; `src/app/operador/fechamento/exportar/route.ts:14-28`.

### MISSING

9. **[05.11] Tela `/operador/fechamento` não popula colunas Asaas, Diferença nem situação por loja**
   - **Módulo**: Fechamento do mês · **Papel**: `operator`
   - **Passos**: Abrir `/operador/fechamento?mes=2026-12`.
   - **Esperado**: Valores de Asaas × Sistema, diferença em centavos e situação calculada por loja.
   - **Obtido**: Cards "Recebido (Asaas)" e "Diferença total" e colunas "Asaas" e "Diferença" renderizam `"—"` hardcoded; todas as lojas mostram badge fixo `"A conferir"`; "Lojas que bateram" mostra `stores.length` (total de lojas).
   - **Evidência**: HTTP 200 com placeholders `"—"` e `"A conferir"`.
   - **Responsável**: `src/app/operador/fechamento/page.tsx:19-20`.

10. **[01.04] Métricas "Em acordo" e "Perdas registradas" ausentes em `/operador/vencidas` e `/operador/cobranca-hoje`**
    - **Módulo**: Cobrança · **Papel**: `operator`
    - **Passos**: Abrir `/operador/vencidas` e `/operador/cobranca-hoje`.
    - **Esperado**: Totais reais de parcelas em acordo e perdas registradas.
    - **Obtido**: Exibem `"—"` com nota fixa `"indisponível nesta fila"`.
    - **Evidência**: HTTP 200 contendo `"indisponível nesta fila"`.
    - **Responsável**: `src/app/operador/vencidas/page.tsx:76`; `src/app/operador/cobranca-hoje/page.tsx:68`.

### UNCLEAR

11. **[03.05] Botões decorativos sem ação na cobrança (`Maior atraso primeiro`, `Priorizar para hoje`)**
    - **Módulo**: Cobrança · **Papel**: `operator`
    - **Passos**: Abrir `/operador/cobranca-hoje`, `/operador/vencidas` ou `/operador/cobrancas`.
    - **Esperado**: Botões executam a ação anunciada ou não são exibidos como clicáveis.
    - **Obtido**: `<button type="button">Maior atraso primeiro</button>` e `<button type="button">Priorizar para hoje</button>` não possuem handler nem formulário; a tabela fica num `<form>` sem `action` nem submit. Em `/operador/cobranca-hoje`, a aba "Todas as parcelas" ainda mostra `count: rows.length` (fila de hoje).
    - **Evidência**: HTTP 200 com `MaiorAtraso=true`, `PriorizarHoje=true`.
    - **Responsável**: `src/components/op/collection-proto.tsx:108-109`; `src/app/operador/cobranca-hoje/page.tsx:69-70`.

### BLOCKED (esperados no sandbox — provedores não configurados, sem simulação)
- **Asaas — Boletos e Webhook** (`01.09`, `01.10`): `POST /api/cron/boletos` → HTTP 503 (`issued=0`, `failed>=1`); `POST /api/webhooks/asaas` → HTTP 503 `not_configured`.
- **Asaas — Transferência de repasses/antecipações** (`04.05`): `POST /api/cron/repasses` → HTTP 503 `not_configured`.
- **WhatsApp (Evolution) e E-mail (Resend)** (`03.04`): `POST /api/cron/notificacoes` → `note: "no_channel_available"`, `sent: 0`.
