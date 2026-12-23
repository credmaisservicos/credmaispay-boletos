import { AdminEmpty, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { formatDateTime } from "@/lib/ui/labels";
import { type HealthView } from "./health-view";

export function HealthQueues({ view }: { view: HealthView }) {
  const { byJob, alertChannels } = view;
  return (
    <>
      <AdminPanel
        title="Avisos do sistema"
        description={`Último envio: ${typeof byJob.get("alerta")?.details?.sent_at === "string" ? formatDateTime(byJob.get("alerta")!.details!.sent_at as string) : "ainda não registrado"}`}
      >
        {alertChannels.length ? (
          <AdminTable label="Canais de aviso">
            <thead>
              <tr>
                <th>Canal</th>
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {alertChannels.map(({ key, label, state }) => (
                <tr key={key}>
                  <td>{label}</td>
                  <td>
                    {state === "sent"
                      ? "Enviado"
                      : state === "partial"
                        ? "Envio parcial"
                        : state === "failed"
                          ? "Falhou"
                          : state === "unavailable"
                            ? "Canal ou destino indisponível"
                            : String(state)}
                  </td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
        ) : (
          <AdminEmpty title="Nenhum envio de aviso registrado" />
        )}
        <p className="a2-muted">
          Falhas, atrasos e filas marcadas como alerta geram avisos pelos canais configurados. O sistema reavalia o aviso após seis horas
          quando algum envio é confirmado.
        </p>
      </AdminPanel>
    </>
  );
}
