import { ModalAction } from "@/components/modal-action";
import { PackageCheck } from "lucide-react";
import { saveDelivery } from "@/app/actions/wave2";
import { formatDay } from "@/lib/ui/labels";

export type Delivery = { product_serial: string | null; delivered_on: string | null; scheduled_on: string | null; warranty_months: number | null; checklist: Record<string, boolean>; notes: string | null };
const CHECKS: [string, string][] = [["conferido", "Produto conferido com o cliente"], ["funcionando", "Testado e funcionando"], ["manual", "Manual e acessórios entregues"], ["nota_fiscal", "Nota fiscal entregue"]];

/** Delivery data of the product sold: serial, scheduled/delivered date, warranty and checklist. */
export function DeliveryCard({ saleId, delivery, back }: { saleId: string; delivery: Delivery | null; back: string }) {
  const warrantyEnd = delivery?.delivered_on && delivery.warranty_months ? (() => { const date = new Date(`${delivery.delivered_on}T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + delivery.warranty_months!); return date.toISOString().slice(0, 10); })() : null;
  const fieldId = (name: string) => `delivery-${saleId}-${name}`;
  return <section className="detail-card" id="entrega">
    <div className="form-panel-heading"><span className="form-step"><PackageCheck size={15} /></span><div><h2>Entrega do produto</h2><p>{delivery?.delivered_on ? `Entregue em ${formatDay(delivery.delivered_on)}${warrantyEnd ? ` · garantia até ${formatDay(warrantyEnd)}` : ""}` : delivery?.scheduled_on ? `Entrega agendada para ${formatDay(delivery.scheduled_on)}` : "Registre a entrega, o número de série e a garantia."}</p></div></div>
    <ModalAction label={delivery ? "Editar dados da entrega" : "Registrar entrega"} title="Entrega do produto">
      <form action={saveDelivery} className="decision-form mt-2">
        <input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="back" value={back} />
        <div className="form-grid">
          <div className="form-field"><label htmlFor={fieldId("product_serial")}>Número de série / modelo</label><input id={fieldId("product_serial")} name="product_serial" maxLength={120} defaultValue={delivery?.product_serial ?? ""} /></div>
          <div className="form-field"><label htmlFor={fieldId("warranty_months")}>Garantia (meses)</label><input id={fieldId("warranty_months")} name="warranty_months" type="number" min={0} max={120} defaultValue={delivery?.warranty_months ?? ""} /></div>
          <div className="form-field"><label htmlFor={fieldId("scheduled_on")}>Entrega agendada</label><input id={fieldId("scheduled_on")} name="scheduled_on" type="date" defaultValue={delivery?.scheduled_on ?? ""} /></div>
          <div className="form-field"><label htmlFor={fieldId("delivered_on")}>Entregue em</label><input id={fieldId("delivered_on")} name="delivered_on" type="date" defaultValue={delivery?.delivered_on ?? ""} /></div>
        </div>
        <fieldset className="grid gap-1">{CHECKS.map(([key, label]) => <label key={key} className="cancel-confirm"><input type="checkbox" name={`check_${key}`} value="yes" defaultChecked={Boolean(delivery?.checklist?.[key])} /> {label}</label>)}</fieldset>
        <div className="form-field"><label htmlFor={fieldId("notes")}>Observações</label><textarea id={fieldId("notes")} name="notes" rows={2} maxLength={1000} defaultValue={delivery?.notes ?? ""} /></div>
        <button className="button-primary" type="submit">Salvar entrega</button>
      </form>
    </ModalAction>
  </section>;
}
