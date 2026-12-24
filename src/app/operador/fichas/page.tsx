import { Icon } from "@/components/op/icon";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, waitLabel } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";
import { AdminBar, AdminHeading, AdminPanel, AdminTable } from "@/components/operator/admin-ui";

const STATUS_LABELS: Record<string, string> = { new: "Nova", opened: "Em atendimento" };

export default async function OperatorOnlineFormsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { client } = await requireOperatorPermission("credit");
  const params = await searchParams;
  const query = (params.q ?? "").trim().toLocaleLowerCase("pt-BR");
  const { data: forms, error } = await client
    .from("pre_applications")
    .select("id, store_id, upload_session_id, full_name, cpf, phone, product, amount_cents, status, created_at")
    .in("status", ["new", "opened"])
    .order("created_at", { ascending: false })
    .limit(100);
  const storeIds = [...new Set((forms ?? []).map((form) => form.store_id))];
  const { data: stores } = storeIds.length
    ? await client.from("stores").select("id, name").in("id", storeIds)
    : { data: [] as { id: string; name: string }[] };
  const storeNames = new Map((stores ?? []).map((store) => [store.id, store.name]));
  const sessionIds = [...new Set((forms ?? []).map((form) => form.upload_session_id).filter((id): id is string => Boolean(id)))];
  const { data: uploadFiles } = sessionIds.length
    ? await client.from("upload_session_files").select("session_id, slot").in("session_id", sessionIds)
    : { data: [] as { session_id: string; slot: string }[] };
  const uploadedBySession = new Map<string, Set<string>>();
  for (const file of uploadFiles ?? []) {
    const slots = uploadedBySession.get(file.session_id) ?? new Set<string>();
    slots.add(file.slot);
    uploadedBySession.set(file.session_id, slots);
  }
  const missingDocuments = (form: NonNullable<typeof forms>[number]) => {
    const slots = uploadedBySession.get(form.upload_session_id ?? "") ?? new Set<string>();
    return !slots.has("identity") || !slots.has("address") || !["bank_statement_1", "bank_statement_2", "bank_statement_3"].every((slot) => slots.has(slot)) || (!slots.has("payslip") && !slots.has("other_income"));
  };
  const visible = (forms ?? []).filter(
    (form) =>
      !query ||
      [form.full_name, form.phone, form.product, storeNames.get(form.store_id)].some((value) =>
        String(value ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(query),
      ),
  );
  return (
    <>
      <AdminHeading
        title="Fichas online"
        description="Fichas que aguardam a loja ou o envio dos documentos. Quando a documentação fica completa, a ficha é enviada automaticamente para análise se houver valor informado. Sem valor, a loja precisa definir as condições e enviar a proposta."
      />
      {error ? (
        <AdminPanel className="is-flush">
          <div className="empty">
            <h3>Não foi possível carregar as fichas</h3>
            <p>Atualize a página para tentar novamente.</p>
          </div>
        </AdminPanel>
      ) : visible.length === 0 ? (
        <AdminPanel className="is-flush">
          <div className="empty">
            <Icon name="checkCircle" size={26} />
            <h3>Nenhuma ficha pendente</h3>
            <p>As propostas enviadas ficam na fila de análise.</p>
          </div>
        </AdminPanel>
      ) : (
        <AdminPanel className="is-flush">
          <AdminBar>
            <form className="search-box" method="get">
              <Icon name="search" size={15} />
              <input
                className="input"
                type="search"
                name="q"
                defaultValue={params.q ?? ""}
                placeholder="Cliente ou origem"
                aria-label="Filtrar nesta lista"
              />
            </form>
            <span style={{ flex: 1 }} />
            <span className="muted small">{visible.length} pendente(s)</span>
          </AdminBar>
          <AdminTable label="Fichas online pendentes" scroll>
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Origem</th>
                <th className="r">Valor pretendido</th>
                <th>Etapa</th>
                <th>Contato</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((form) => (
                <tr key={form.id}>
                  <td>
                    <div className="cell-main">{form.full_name}</div>
                    <div className="cell-sub">CPF {form.cpf ? hideCpf(form.cpf) : "—"}</div>
                  </td>
                  <td>
                    <div>{storeNames.get(form.store_id) ?? "Loja"}</div>
                    <div className="cell-sub">{form.product || "Produto não informado"}</div>
                  </td>
                  <td className="r money">{form.amount_cents != null ? formatCents(Number(form.amount_cents)) : "—"}</td>
                  <td>
                    <span className={`badge ${form.status === "opened" ? "b-orange" : "b-blue"}`}>
                      {form.amount_cents == null && missingDocuments(form) ? "Falta valor e documentos" : form.amount_cents == null ? "Falta valor" : missingDocuments(form) ? "Faltam documentos" : (STATUS_LABELS[form.status] ?? form.status)}
                    </span>
                    <div style={{ marginTop: 4 }}>
                      <span className="sla sla-ok">
                        <Icon name="clock" size={12} />
                        começou {waitLabel(form.created_at)}
                      </span>
                    </div>
                  </td>
                  <td>{form.phone || "—"}</td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
          <div className="table-foot">
            <span>Valor e documentos aparecem separadamente para orientar a próxima ação da loja.</span>
          </div>
        </AdminPanel>
      )}
    </>
  );
}
