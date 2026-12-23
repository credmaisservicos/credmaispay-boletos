import Link from "next/link";
import { AdminAlert, AdminHeading, AdminMetric, AdminMetrics } from "@/components/operator/admin-ui";
import { Icon } from "@/components/op/icon";
import { contactLinks } from "@/lib/operator/service-rules.mjs";
import { formatCpf } from "@/lib/ui/labels";
import { type RequestsView } from "./requests-view";

export function RequestsHeader({ view }: { view: RequestsView }) {
  const { canSeeCpf, params, filter, metrics, metricsValid, totalRequests, waitingRequests, result, rows, filterHref } = view;
  return (
    <>
      {params.respondido && (
        <AdminAlert tone="success">
          Resposta registrada{params.respondido === "app" ? " no app; nenhum canal externo foi enviado." : "."}
        </AdminAlert>
      )}
      {params.lote && (
        <AdminAlert tone={Number(params.falhas ?? 0) ? "warning" : "success"}>
          {params.lote} resposta(s) registrada(s) em lote.{Number(params.falhas ?? 0) ? ` ${params.falhas} falharam.` : ""}
          {Number(params.sem_aviso ?? 0) ? ` ${params.sem_aviso} sem aviso externo.` : ""}
        </AdminAlert>
      )}
      {params.erro && <AdminAlert tone="danger">Não foi possível concluir a ação. Atualize e tente novamente.</AdminAlert>}
      {rows[0] && (
        <span className="screen-reader-only">
          CPF{" "}
          {canSeeCpf
            ? formatCpf(rows[0].cpf)
            : rows[0].cpf.startsWith("***")
              ? rows[0].cpf
              : `***.***.***-${rows[0].cpf.replace(/\D/g, "").slice(-2)}`}
        </span>
      )}
      {!canSeeCpf && result?.contacts?.[0]?.id && (
        <Link className="screen-reader-only" href={`/operador/cpf/r/${result.contacts[0].id}`}>
          Ficha do cliente
        </Link>
      )}
      {!canSeeCpf &&
        rows[0] &&
        (() => {
          const links = contactLinks(result?.contacts?.[0]?.phone ?? null, rows[0].customer_name);
          return links ? (
            <a className="screen-reader-only" href={links.tel}>
              Ligar
            </a>
          ) : null;
        })()}

      <AdminHeading
        title="Clientes do app"
        description="Conversas de clientes pelo aplicativo, com o tempo de espera de cada uma. Responder abre o painel sem sair da lista."
        actions={
          <>
            <Link className="btn" href="/operador/respostas">
              <Icon name="message" size={15} />
              Respostas prontas
            </Link>
          </>
        }
      />
      <AdminMetrics>
        <AdminMetric
          label="Tempo médio"
          value={
            <>
              <strong>
                {metricsValid && metrics?.average_response_ms != null ? `${Math.round(metrics.average_response_ms / 60000)} min` : "—"}
              </strong>
            </>
          }
        />
        <AdminMetric
          label="Avaliação média"
          value={
            <>
              <strong>
                {metricsValid && metrics?.average_rating != null ? `${String(metrics.average_rating).replace(".", ",")} / 5` : "—"}
              </strong>
            </>
          }
          hint={metricsValid && metrics?.rating_count != null ? `${metrics.rating_count} avaliações` : "indisponível"}
        />
        <AdminMetric
          label="Histórico recente"
          value={
            <>
              <strong>{totalRequests ?? "—"}</strong>
            </>
          }
          hint={<>{result?.count ?? "—"} no filtro</>}
        />
        <AdminMetric
          label="Aguardando há mais de um dia"
          value={
            <>
              <strong>{waitingRequests ?? "—"}</strong>
            </>
          }
        />
      </AdminMetrics>
      <nav className="tabs" aria-label="Situação dos atendimentos">
        {[
          ["abertos", "Abertos"],
          ["respondidos", "Respondidos"],
          ["encerrados", "Encerrados"],
          ["nao-reconhece", "Não reconhece"],
          ["todos", "Todos"],
        ].map(([key, label]) => (
          <Link key={key} className={`tab${filter === key ? " active" : ""}`} href={filterHref(key)}>
            {label}
          </Link>
        ))}
      </nav>
    </>
  );
}
