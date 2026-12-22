import { addHoliday, removeHoliday } from "@/app/actions/wave2";
import { editHoliday } from "@/app/actions/admin-management";
import { AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import { ProtoCard, ProtoHead } from "@/components/op/proto-primitives";

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const canEdit = operatorCan(membership.operator_role, "admin");
  const [params, result] = await Promise.all([
    searchParams,
    client.from("holidays").select("day, name").gte("day", todayInBrazil(-30)).order("day").limit(200),
  ]);
  if (result.error) throw new Error("Não foi possível carregar os feriados.");
  const holidays = result.data ?? [];
  return (
    <AdminScreen>
      <ProtoHead
        eyebrow="Configurações"
        title="Feriados"
        lede="Dias em que vencimentos e envios automáticos são empurrados para o próximo dia útil."
        actions={
          canEdit ? (
            <details className="op-menu">
              <summary className="btn btn-primary">Adicionar feriado</summary>
              <div className="menu">
                <AdminSettingsForm formKey="add-holiday" action={addHoliday} className="a2-form">
                  <label className="a2-field">
                    Data
                    <input name="day" type="date" required />
                  </label>
                  <label className="a2-field">
                    Nome
                    <input name="name" required minLength={2} maxLength={80} />
                  </label>
                  <AdminSubmit>Adicionar</AdminSubmit>
                </AdminSettingsForm>
              </div>
            </details>
          ) : undefined
        }
      />
      {params.salvo && <p className="notice success">Feriados atualizados.</p>}
      {params.erro && <p className="notice danger">Não foi possível salvar. Confira a data e o nome.</p>}
      <ProtoCard>
        {!holidays.length ? (
          <p className="empty-state">Nenhum feriado cadastrado neste período.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Feriado</th>
                  <th>Tipo</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {holidays.map((row) => (
                  <tr key={row.day}>
                    <td className="cell-main nowrap">{formatDay(row.day)}</td>
                    <td>{row.name}</td>
                    <td>
                      <span className="badge b-navy">Nacional</span>
                    </td>
                    <td>
                      {canEdit ? (
                        <div className="row-actions">
                          <details className="op-menu">
                            <summary className="btn btn-sm">Mais</summary>
                            <div className="menu">
                              <details>
                                <summary>Editar</summary>
                                <AdminSettingsForm formKey={`edit-holiday-${row.day}`} action={editHoliday}>
                                  <input type="hidden" name="original_day" value={row.day} />
                                  <input name="day" type="date" defaultValue={row.day} required />
                                  <input name="name" defaultValue={row.name} required />
                                  <AdminSubmit>Salvar</AdminSubmit>
                                </AdminSettingsForm>
                              </details>
                              <div className="menu-sep" />
                              <form action={removeHoliday}>
                                <input type="hidden" name="day" value={row.day} />
                                <button type="submit">Remover</button>
                              </form>
                            </div>
                          </details>
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ProtoCard>
    </AdminScreen>
  );
}
