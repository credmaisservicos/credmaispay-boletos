import { Percent, ReceiptText, Save, Megaphone, Clock3, History, Sparkles, Banknote, Handshake } from "lucide-react";
import { saveDefaultAddonRate } from "@/app/actions/applications";
import { saveBeneficiaryContact, saveCollectionPolicy, savePlatformFees } from "@/app/actions/fees";
import { saveContractTemplate } from "@/app/actions/contracts";
import { savePlatformNotice, saveServiceHours } from "@/app/actions/improvements";
import { saveApprovalValidity, saveAutoApproval } from "@/app/actions/flow";
import { saveAgreementMaxDiscount } from "@/app/actions/compliance";
import { saveAgreementOfferRules, savePayoutBatching } from "@/app/actions/ux-payments";
import { CONTRACT_PLACEHOLDERS, DEFAULT_CONTRACT_TEMPLATE } from "@/lib/contracts/template";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { BureauSettingsSection } from "@/components/operator/bureau-settings";
import { ReferralSettingsSection } from "@/components/operator/referral-settings";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { SETTING_LABELS, settingValue } from "@/lib/operator/setting-labels";

const EXAMPLE = { saleAmountCents: 100_000, entryCents: 0, count: 10 };
const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function OperatorSettingsPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string; tarifas?: string; contato?: string; cobranca?: string; contrato?: string; aviso?: string; horario?: string; validade?: string; desconto?: string; automatica?: string; bureau?: string; repasse?: string; ofertas?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings }, params, { data: templates }, { data: changes }, { data: team }] = await Promise.all([
    client.from("platform_settings").select("auto_approve_enabled, auto_approve_max_cents, auto_approve_min_paid, agreement_max_discount_bps, payout_daily_batch, payout_batch_min_cents, agreement_offers_enabled, agreement_offer_max_installments, agreement_offer_min_part_cents, agreement_offer_max_overdue_days, agreement_offer_discount_bps, approval_valid_days, notice_text, notice_until, hours_start, hours_end, hours_days, require_operator_mfa, default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, commission_rate_bps, monthly_fee_cents, setup_fee_cents, trial_days, setup_block_days, beneficiary_legal_name, beneficiary_cnpj, support_phone, support_email, late_fee_bps, late_interest_monthly_bps, reminder_days_before, overdue_reminder_days, updated_at").eq("singleton", true).maybeSingle(),
    searchParams,
    client.from("contract_templates").select("version, body, created_at").order("version", { ascending: false }).limit(1),
    client.from("security_events").select("id, actor_id, details, created_at").eq("event_type", "settings.changed").order("created_at", { ascending: false }).limit(30),
    client.rpc("operator_team"),
  ]);
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const template = templates?.[0];
  const rates: Record<PaymentFrequency, number> = {
    monthly: settings?.default_addon_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.monthly,
    weekly: settings?.default_weekly_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.weekly,
    fortnightly: settings?.default_fortnightly_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.fortnightly,
  };
  const fields: Record<PaymentFrequency, string> = { monthly: "monthly_percent", weekly: "weekly_percent", fortnightly: "fortnightly_percent" };

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Configurações</h1><p>Taxas, cobrança, contrato e avisos. Cada quadro salva separado.</p></div></div>
    <nav className="chip-row section-chips" aria-label="Seções das configurações">
      {[["taxas", "Taxas"], ["tarifas", "Comissão e mensalidade"], ["cobranca", "Régua de cobrança"], ["carne", "Contato no carnê"], ["validade", "Validade"], ["automatica", "Aprovação automática"], ["desconto", "Desconto em acordos"], ["ofertas", "Ofertas de acordo"], ["repasse", "Repasse agrupado"], ["bureau", "Consultas de crédito"], ["aviso", "Aviso nos painéis"], ["horario", "Atendimento e segurança"], ["contrato", "Contrato"], ["historico", "Histórico"]].map(([id, label]) => <a key={id} className="filter-chip" href={`#${id}`}>{label}</a>)}
    </nav>
    {params.salvo && <div className="info-banner" role="status">Taxas padrão atualizadas. Os novos valores serão sugeridos nas análises daqui em diante.</div>}
    {params.tarifas && <div className="info-banner" role="status">Comissão e mensalidade atualizadas. A comissão vale para as vendas concluídas daqui em diante; setup e mensalidade, para as próximas cobranças.</div>}
    {params.erro === "tarifas" && <div className="form-error mb-4" role="alert">Confira a comissão (0% a 100%), os valores em reais (ex.: 99,90), os dias grátis (0 a 365) e os dias para bloqueio (0 a 90).</div>}
    {params.validade && <div className="info-banner" role="status">Validade padrão da aprovação salva.</div>}
    {params.erro === "validade" && <div className="form-error" role="alert">Use de 1 a 30 dias.</div>}
    {params.aviso && <div className="info-banner" role="status">Aviso atualizado. Ele aparece no topo dos dois painéis.</div>}
    {params.horario && <div className="info-banner" role="status">Horário de atendimento e regra de 2FA salvos.</div>}
    {params.erro === "aviso" && <div className="form-error" role="alert">O aviso pode ter até 300 caracteres.</div>}
    {params.erro === "horario" && <div className="form-error" role="alert">Confira o horário (fim depois do início). Para exigir 2FA de todos, ative a 2FA na sua conta e entre com ela antes.</div>}
    {params.contrato && <div className="info-banner" role="status">Modelo de contrato salvo como nova versão. Vale para as vendas concluídas daqui em diante.</div>}
    {params.erro === "contrato" && <div className="form-error mb-4" role="alert">O modelo precisa ter entre 50 e 50.000 caracteres.</div>}
    {params.cobranca && <div className="info-banner" role="status">Régua de cobrança atualizada. Vale para os próximos lembretes e para as baixas daqui em diante.</div>}
    {params.erro === "cobranca" && <div className="form-error mb-4" role="alert">Confira a multa (0% a 2%), os juros (0% a 1% ao mês), o lembrete antes (0 a 10 dias) e até 5 lembretes após (1 a 60 dias).</div>}
    {params.automatica && <div className="info-banner" role="status">Aprovação automática salva.</div>}
    {params.erro === "automatica" && <div className="form-error" role="alert">Use um valor de R$ 0,00 a R$ 100.000,00 e de 1 a 100 parcelas pagas.</div>}
    {params.desconto && <div className="info-banner" role="status">Desconto máximo em acordos salvo.</div>}
    {params.erro === "desconto" && <div className="form-error" role="alert">Informe um percentual entre 0% e 100%, com até duas casas decimais.</div>}
    {params.repasse && <div className="info-banner" role="status">Repasse agrupado salvo. Vale a partir da próxima rodada dos repasses.</div>}
    {params.erro === "repasse" && <div className="form-error" role="alert">Informe um valor mínimo de R$ 0,00 a R$ 100.000,00.</div>}
    {params.ofertas && <div className="info-banner" role="status">Regras das ofertas de acordo salvas.</div>}
    {params.erro === "ofertas" && <div className="form-error" role="alert">Use de 2 a 24 parcelas, parcela mínima de R$ 1,00 a R$ 100.000,00, atraso de 1 a 720 dias e desconto de 0% a 100%.</div>}
    {params.contato && <div className="info-banner" role="status">Contato da CredMaisPay atualizado. Os carnês já mostram os novos dados.</div>}
    {params.erro === "contato" && <div className="form-error mb-4" role="alert">Confira o CNPJ (14 dígitos válidos) e o e-mail de atendimento.</div>}
    {params.erro && !["tarifas", "contato", "cobranca", "contrato", "aviso", "horario", "validade", "desconto", "automatica", "bureau", "repasse", "ofertas"].includes(params.erro) && <div className="form-error mb-4" role="alert">Não foi possível salvar as taxas. Informe percentuais entre 0% e 100%, com até duas casas decimais.</div>}

    <div className="detail-main mb-3">
      <section className="detail-card" id="taxas">
        <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Taxas padrão por frequência</h2><p>Acréscimo por parcela sobre o valor integral aprovado.</p></div></div>
        <form action={saveDefaultAddonRate} className="decision-form">
          <div className="rates-grid">
            {PAYMENT_FREQUENCIES.map((frequency) => <div className="form-field" key={frequency}>
              <label htmlFor={fields[frequency]}>{PAYMENT_FREQUENCY_LABELS[frequency]}</label>
              <div className="percent-input"><input id={fields[frequency]} name={fields[frequency]} inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(rates[frequency])} required /><span>%</span></div>
            </div>)}
          </div>
          <p className="form-microcopy">O operador pode ajustar a taxa em cada análise. A decisão guarda uma cópia da taxa e do total aprovados.</p>
          <div><button className="button-primary" type="submit"><Save size={14} /> Salvar taxas</button></div>
        </form>
        <p className="status-explainer">Última atualização: {settings?.updated_at ? formatDateTime(settings.updated_at) : "ainda não atualizada"}.</p>
      </section>

      <section className="detail-card">
        <h2>Simulação com as taxas atuais</h2>
        <p>Venda de {formatCents(EXAMPLE.saleAmountCents)}, sem entrada, em {EXAMPLE.count} parcelas. A entrada reduz só o principal; o acréscimo usa o valor integral.</p>
        <table className="installment-table">
          <thead><tr><th>Frequência</th><th>Taxa</th><th>Parcela</th><th>Total</th></tr></thead>
          <tbody>{PAYMENT_FREQUENCIES.map((frequency) => {
            const terms = calculateInstallmentTerms({ ...EXAMPLE, rateBps: rates[frequency] });
            return <tr key={frequency}><td>{PAYMENT_FREQUENCY_LABELS[frequency]}</td><td>{percent(rates[frequency])}%</td><td className="font-bold">{formatCents(terms.installmentCents)}</td><td>{formatCents(terms.totalCents)}</td></tr>;
          })}</tbody>
        </table>
      </section>
    </div>
    <div className="settings-columns">
    <section className="detail-card" id="tarifas">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Comissão e mensalidade das lojas</h2><p>Receitas da CredMaisPay sobre as lojas.</p></div></div>
      <form action={savePlatformFees} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="commission_percent">Comissão sobre o valor do produto</label><div className="percent-input"><input id="commission_percent" name="commission_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.commission_rate_bps ?? 500)} required /><span>%</span></div><small className="form-microcopy">Descontada dos repasses da venda. Ex.: venda de {formatCents(100_000)} → comissão de {formatCents(Math.round(100_000 * (settings?.commission_rate_bps ?? 500) / 10000))}.</small></div>
          <div className="form-field"><label htmlFor="trial_days">Dias grátis após o cadastro</label><input id="trial_days" name="trial_days" type="number" min={0} max={365} defaultValue={settings?.trial_days ?? 30} required /><small className="form-microcopy">Depois deles cobra o setup e começa a mensalidade.</small></div>
          <div className="form-field"><label htmlFor="setup_fee">Setup (R$, cobrado uma vez)</label><input id="setup_fee" name="setup_fee" inputMode="decimal" placeholder="ex.: 99,90" defaultValue={((settings?.setup_fee_cents ?? 9990) / 100).toFixed(2).replace(".", ",")} required /><small className="form-microcopy">Vence no fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="monthly_fee">Mensalidade (R$)</label><input id="monthly_fee" name="monthly_fee" inputMode="decimal" placeholder="ex.: 99,90" defaultValue={((settings?.monthly_fee_cents ?? 9990) / 100).toFixed(2).replace(".", ",")} required /><small className="form-microcopy">Todo mês no mesmo dia, a partir do fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="setup_block_days">Bloquear a loja após (dias de setup em atraso)</label><input id="setup_block_days" name="setup_block_days" type="number" min={0} max={90} defaultValue={settings?.setup_block_days ?? 7} required /><small className="form-microcopy">Bloqueada, a loja só acessa Mensalidade e Minha conta até pagar.</small></div>
        </div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar comissão e mensalidade</button></div>
      </form>
    </section>

    <section className="detail-card" id="cobranca">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Régua de cobrança, multa e juros</h2><p>Encargos de atraso ficam com a CredMaisPay; o repasse da loja não muda.</p></div></div>
      <form action={saveCollectionPolicy} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="late_fee_percent">Multa por atraso (uma vez)</label><div className="percent-input"><input id="late_fee_percent" name="late_fee_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.late_fee_bps ?? 200)} required /><span>%</span></div><small className="form-microcopy">Até 2% (Código de Defesa do Consumidor).</small></div>
          <div className="form-field"><label htmlFor="late_interest_percent">Juros de mora ao mês</label><div className="percent-input"><input id="late_interest_percent" name="late_interest_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.late_interest_monthly_bps ?? 100)} required /><span>%</span></div><small className="form-microcopy">Até 1% ao mês, proporcional aos dias de atraso.</small></div>
          <div className="form-field"><label htmlFor="reminder_days_before">Lembrete antes do vencimento (dias)</label><input id="reminder_days_before" name="reminder_days_before" type="number" min={0} max={10} defaultValue={settings?.reminder_days_before ?? 0} /><small className="form-microcopy">0 = só no dia do vencimento.</small></div>
          <div className="form-field"><label htmlFor="overdue_reminder_days">Lembretes após o vencimento (dias)</label><input id="overdue_reminder_days" name="overdue_reminder_days" defaultValue={((settings?.overdue_reminder_days ?? [3, 7]) as number[]).join(", ")} placeholder="3, 7, 15" /><small className="form-microcopy">Até 5 valores entre 1 e 60, separados por vírgula.</small></div>
        </div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar régua de cobrança</button></div>
      </form>
    </section>

    <section className="detail-card" id="carne">
      <div className="form-panel-heading"><span className="form-step"><ReceiptText size={15} /></span><div><h2>Contato no carnê</h2><p>Dados da CredMaisPay (administradora do crediário) impressos no carnê e no contrato do cliente. Campos vazios não aparecem.</p></div></div>
      <form action={saveBeneficiaryContact} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="beneficiary_legal_name">Razão social</label><input id="beneficiary_legal_name" name="legal_name" maxLength={180} defaultValue={settings?.beneficiary_legal_name ?? ""} /></div>
          <div className="form-field"><label htmlFor="beneficiary_cnpj">CNPJ</label><input id="beneficiary_cnpj" name="cnpj" autoCapitalize="characters" maxLength={18} placeholder="00.000.000/0000-00" defaultValue={settings?.beneficiary_cnpj ?? ""} /></div>
          <div className="form-field"><label htmlFor="support_phone">Telefone de atendimento</label><input id="support_phone" name="phone" type="tel" maxLength={30} defaultValue={settings?.support_phone ?? ""} /></div>
          <div className="form-field"><label htmlFor="support_email">E-mail de atendimento</label><input id="support_email" name="email" type="email" maxLength={254} defaultValue={settings?.support_email ?? ""} /></div>
        </div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar contato</button></div>
      </form>
    </section>

    <section className="detail-card" id="validade">
      <div className="form-panel-heading"><span className="form-step"><Clock3 size={15} /></span><div><h2>Validade da aprovação</h2><p>Prazo padrão para a loja concluir a venda depois de aprovada. O analista pode mudar em cada decisão.</p></div></div>
      <form action={saveApprovalValidity} className="decision-form">
        <div className="form-field"><label htmlFor="approval-days">Dias</label><input id="approval-days" name="approval_valid_days" type="number" min={1} max={30} defaultValue={settings?.approval_valid_days ?? 7} required /></div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar validade</button></div>
      </form>
    </section>
    <section className="detail-card" id="automatica">
      <div className="form-panel-heading"><span className="form-step"><Sparkles size={15} /></span><div><h2>Aprovação automática (IA)</h2><p>A IA dá um parecer em cada ficha nova. Com a opção ligada, a ficha é aprovada sem analista só quando a IA recomenda aprovar e todas as regras abaixo passam. Recusas e pedidos de documentos são sempre de uma pessoa.</p></div></div>
      <form action={saveAutoApproval} className="decision-form">
        <label className="cancel-confirm"><input type="checkbox" name="auto_enabled" defaultChecked={settings?.auto_approve_enabled ?? false} /> Aprovar automaticamente os casos fáceis</label>
        <div className="form-field"><label htmlFor="auto-max">Valor financiado máximo (R$, sem a entrada)</label><input id="auto-max" name="auto_max_reais" inputMode="decimal" placeholder="ex.: 500,00" defaultValue={(Number(settings?.auto_approve_max_cents ?? 50000) / 100).toFixed(2).replace(".", ",")} required /></div>
        <div className="form-field"><label htmlFor="auto-paid">Parcelas já pagas pelo CPF, no mínimo</label><input id="auto-paid" name="auto_min_paid" type="number" min={1} max={100} step={1} defaultValue={settings?.auto_approve_min_paid ?? 3} required /></div>
        <small className="form-microcopy">Também precisa: nenhuma parcela paga com atraso, vencida, em acordo ou baixada; nenhum sinal de atenção (restrição, renda comprometida acima de 30%, outras lojas, menor de idade); nenhum documento marcado com problema.</small>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar aprovação automática</button></div>
      </form>
    </section>
    <section className="detail-card" id="desconto">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Desconto máximo em acordos (sobre juros e multa)</h2><p>Limite para analistas e financeiro ao criar acordos e propostas. Administradores não têm limite.</p></div></div>
      <form action={saveAgreementMaxDiscount} className="decision-form">
        <div className="form-field"><label htmlFor="max-discount">Desconto máximo</label><div className="percent-input"><input id="max-discount" name="max_discount_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.agreement_max_discount_bps ?? 10000)} required /><span>%</span></div><small className="form-microcopy">100% = pode perdoar toda a multa e os juros; 0% = sem desconto.</small></div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar desconto máximo</button></div>
      </form>
    </section>
    <section className="detail-card" id="ofertas">
      <div className="form-panel-heading"><span className="form-step"><Handshake size={15} /></span><div><h2>Ofertas de acordo no app do cliente</h2><p>Regras fixas: o cliente com parcelas vencidas vê as opções e pede uma com um toque. O pedido cai em Cobrança do dia e uma pessoa do financeiro confirma; nada é aprovado sozinho.</p></div></div>
      <form action={saveAgreementOfferRules} className="decision-form">
        <label className="cancel-confirm"><input type="checkbox" name="enabled" defaultChecked={settings?.agreement_offers_enabled ?? false} /> Mostrar ofertas de acordo no app</label>
        <div className="settings-fields">
          <div className="form-field"><label htmlFor="offer-max">Parcelas no máximo</label><input id="offer-max" name="max_installments" type="number" min={2} max={24} defaultValue={settings?.agreement_offer_max_installments ?? 3} required /></div>
          <div className="form-field"><label htmlFor="offer-min">Parcela mínima (R$)</label><input id="offer-min" name="min_part_reais" inputMode="decimal" defaultValue={(Number(settings?.agreement_offer_min_part_cents ?? 5000) / 100).toFixed(2).replace(".", ",")} required /></div>
          <div className="form-field"><label htmlFor="offer-days">Atraso máximo (dias)</label><input id="offer-days" name="max_overdue_days" type="number" min={1} max={720} defaultValue={settings?.agreement_offer_max_overdue_days ?? 90} required /></div>
          <div className="form-field"><label htmlFor="offer-discount">Desconto na multa e nos juros</label><div className="percent-input"><input id="offer-discount" name="discount_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.agreement_offer_discount_bps ?? 0)} required /><span>%</span></div></div>
        </div>
        <small className="form-microcopy">Sem juros novos: o total é o valor das parcelas vencidas + multa e juros até hoje − o desconto (limitado ao desconto máximo em acordos). Primeiro vencimento em 7 dias, sem entrada.</small>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar ofertas</button></div>
      </form>
    </section>
    <section className="detail-card" id="repasse">
      <div className="form-panel-heading"><span className="form-step"><Banknote size={15} /></span><div><h2>Repasse diário agrupado</h2><p>Ligado, cada loja recebe uma transferência por dia com a soma dos repasses pendentes, em vez de uma por pagamento. Desligado, nada muda.</p></div></div>
      <form action={savePayoutBatching} className="decision-form">
        <label className="cancel-confirm"><input type="checkbox" name="enabled" defaultChecked={settings?.payout_daily_batch ?? false} /> Agrupar os repasses de cada loja em uma transferência por dia</label>
        <div className="form-field"><label htmlFor="batch-min">Valor mínimo da transferência (R$)</label><input id="batch-min" name="min_reais" inputMode="decimal" defaultValue={(Number(settings?.payout_batch_min_cents ?? 0) / 100).toFixed(2).replace(".", ",")} /><small className="form-microcopy">Abaixo do mínimo os repasses esperam e somam no dia seguinte. R$ 0,00 = sem mínimo.</small></div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar repasse agrupado</button></div>
      </form>
    </section>
    <BureauSettingsSection client={client} saved={Boolean(params.bureau)} error={params.erro === "bureau"} />
    <ReferralSettingsSection client={client} status={(params as { indicacao?: string }).indicacao} />
    <section className="detail-card" id="aviso">
      <div className="form-panel-heading"><span className="form-step"><Megaphone size={15} /></span><div><h2>Aviso nos painéis</h2><p>Manutenção programada, feriado ou instabilidade do banco. Aparece no topo para lojas e operadores.</p></div></div>
      <form action={savePlatformNotice} className="decision-form">
        <div className="form-field"><label htmlFor="notice-text">Texto (vazio remove)</label><textarea id="notice-text" name="notice_text" rows={2} maxLength={300} defaultValue={settings?.notice_text ?? ""} placeholder="Ex.: Manutenção no sábado, das 22h às 23h. As análises seguem normalmente." /></div>
        <div className="form-field"><label htmlFor="notice-until">Mostrar até (opcional)</label><input id="notice-until" name="notice_until" type="date" defaultValue={settings?.notice_until ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(settings.notice_until)) : ""} /></div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar aviso</button></div>
      </form>
    </section>
    <section className="detail-card" id="horario">
      <div className="form-panel-heading"><span className="form-step"><Clock3 size={15} /></span><div><h2>Atendimento e segurança</h2><p>Horário de análise (Brasília) mostrado na fila, e a exigência de 2FA para operadores.</p></div></div>
      <form action={saveServiceHours} className="decision-form">
        <div className="settings-fields">
          <div className="form-field"><label htmlFor="hours-start">Início (hora)</label><input id="hours-start" name="hours_start" type="number" min={0} max={23} defaultValue={settings?.hours_start ?? 9} required /></div>
          <div className="form-field"><label htmlFor="hours-end">Fim (hora)</label><input id="hours-end" name="hours_end" type="number" min={1} max={24} defaultValue={settings?.hours_end ?? 18} required /></div>
        </div>
        <fieldset className="weekday-picker"><legend>Dias de atendimento</legend>{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((label, index) => <label key={label}><input type="checkbox" name="hours_days" value={index} defaultChecked={((settings?.hours_days ?? [1, 2, 3, 4, 5]) as number[]).includes(index)} /> {label}</label>)}</fieldset>
        <label className="checklist-item"><input type="checkbox" name="require_mfa" value="1" defaultChecked={Boolean(settings?.require_operator_mfa)} /> Exigir verificação em duas etapas de todos os operadores (quem não tiver fica bloqueado até ativar)</label>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar</button></div>
      </form>
    </section>
    <section className="detail-card is-wide" id="contrato">
      <div className="form-panel-heading"><span className="form-step"><ReceiptText size={15} /></span><div><h2>Contrato do cliente</h2><p>{template ? `Versão ${template.version} em uso desde ${formatDateTime(template.created_at)}.` : "Nenhum modelo cadastrado: as vendas ficam sem contrato até você salvar um."} Cada venda nova gera o contrato com este texto; o cliente aceita pelo link do cliente.</p></div></div>
      <form action={saveContractTemplate} className="decision-form">
        <div className="form-field"><label htmlFor="contract-body">Texto do modelo</label><textarea id="contract-body" name="body" rows={16} defaultValue={template?.body ?? DEFAULT_CONTRACT_TEMPLATE} minLength={50} maxLength={50000} required /></div>
        <p className="form-microcopy">Campos preenchidos automaticamente: {CONTRACT_PLACEHOLDERS.map((item) => `${item.key} (${item.label})`).join(" · ")}.</p>
        {!template && <p className="decision-error">O texto inicial é só um modelo. Revise com o jurídico antes de salvar e usar com clientes.</p>}
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar nova versão do contrato</button></div>
      </form>
    </section>
    <section className="detail-card is-wide" id="historico">
      <div className="form-panel-heading"><span className="form-step"><History size={15} /></span><div><h2>Histórico de mudanças</h2><p>Últimas 30 alterações nas configurações da plataforma, com o valor anterior e o novo.</p></div></div>
      {(changes ?? []).length === 0 ? <p className="status-explainer">Nenhuma alteração registrada ainda.</p>
        : <ol className="timeline">{(changes ?? []).map((change) => <li key={change.id}>
          <strong>{change.actor_id ? emailById.get(change.actor_id) ?? `Usuário …${String(change.actor_id).slice(-6)}` : "Sistema"}</strong>
          {Object.entries((change.details ?? {}) as Record<string, { de?: unknown; para?: unknown }>).map(([key, value]) => <span key={key}>{SETTING_LABELS[key] ?? key}: {settingValue(key, value?.de)} → {settingValue(key, value?.para)}</span>)}
          <small>{formatDateTime(change.created_at)}</small>
        </li>)}</ol>}
    </section>

    </div>
  </div>;
}
