import { Icon } from "@/components/op/icon";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, waitLabel } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";

const STATUS_LABELS: Record<string, string> = { new: "Nova", opened: "Em atendimento" };

export default async function OperatorOnlineFormsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { client } = await requireOperatorPermission("credit");
  const params = await searchParams;
  const query = (params.q ?? "").trim().toLocaleLowerCase("pt-BR");
  const { data: forms, error } = await client
    .from("pre_applications")
    .select("id, store_id, full_name, cpf, phone, product, amount_cents, status, created_at")
    .in("status", ["new", "opened"])
    .order("created_at", { ascending: false })
    .limit(100);
  const storeIds = [...new Set((forms ?? []).map((form) => form.store_id))];
  const { data: stores } = storeIds.length
    ? await client.from("stores").select("id, name").in("id", storeIds)
    : { data: [] as { id: string; name: string }[] };
  const storeNames = new Map((stores ?? []).map((store) => [store.id, store.name]));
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
      <div className="screen-head">
        <div className="titles">
          <h1>Fichas online</h1>
          <div className="lede">
            Formulários em que o cliente ainda precisa terminar de enviar os documentos. Quando a documentação fica completa, a ficha é
            enviada automaticamente para a fila de análise.
          </div>
        </div>
      </div>
      {error ? (
        <div className="card">
          <div className="empty">
            <h3>Não foi possível carregar as fichas</h3>
            <p>Atualize a página para tentar novamente.</p>
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="card">
          <div className="empty">
            <Icon name="checkCircle" size={26} />
            <h3>Nenhuma ficha aguardando documentos</h3>
            <p>As fichas completas seguem automaticamente para a fila de análise.</p>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="toolbar">
            <form className="search-box" method="get">
              <Icon name="search" size={15} />
              <input
                className="input"
                type="search"
                name="q"
                defaultValue={params.q ?? ""}
                placeholder="Cliente ou origem"
                aria-label="Buscar cliente ou origem"
              />
            </form>
            <span style={{ flex: 1 }} />
            <span className="muted small">{visible.length} aguardando o cliente</span>
          </div>
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Fichas online aguardando documentos do cliente</caption>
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
                        {STATUS_LABELS[form.status] ?? form.status}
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
            </table>
          </div>
          <div className="table-foot">
            <span>Documentos incompletos ficam aguardando o cliente; a loja não precisa enviar a proposta.</span>
          </div>
        </div>
      )}
    </>
  );
}
