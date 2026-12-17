import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { archiveNetworkNotice, sendNetworkNotice } from "@/app/actions/network-notices";
import { ModalAction } from "@/components/modal-action";
import { ConfirmAction } from "@/components/confirm-action";
import { PageHeader } from "@/components/chronicle/page-header";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { requireRole } from "@/lib/auth/access";
import { formatDateTime } from "@/lib/ui/labels";
import { NetworkNavigation, networkUnitLabel, type NetworkUnit } from "../network-overview";

export const metadata: Metadata = { title: "Recados para as unidades · CredCompras" };

type Notice = { id: string; title: string; body: string; created_at: string; archived_at: string | null; targets: { store_id: string; read_at: string | null }[] };
const ERRORS: Record<string, string> = {
  dados: "Escreva um título (3 a 120 caracteres), o recado e escolha pelo menos uma unidade.",
  acesso: "Uma das unidades não está na rede que você administra.",
  enviar: "Não foi possível enviar o recado. Tente de novo.",
  arquivar: "Não foi possível arquivar o recado.",
  previa: "O envio está disponível após entrar na sua conta.",
};

/** Notices from the network administration to its units, with read confirmation per unit. */
export default async function NetworkNoticesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const [params, { data: network, error: networkError }] = await Promise.all([searchParams, client.rpc("my_store_network")]);
  const units = ((network ?? []) as NetworkUnit[]).filter((unit) => unit.active);
  const { data, error } = units.length ? await client.rpc("network_notices_overview", { p_page: 1 }) : { data: null, error: null };
  const notices = ((data as { items?: Notice[] } | null)?.items ?? []);
  const name = new Map(units.map((unit) => [unit.store_id, networkUnitLabel(unit)]));
  const errorText = typeof params.erro === "string" && Object.hasOwn(ERRORS, params.erro) ? ERRORS[params.erro] : null;

  return <div className="chronicle-page units-main">
    <PageHeader title="Recados para as unidades" description="Envie avisos internos às unidades e acompanhe quem já leu."
      actions={units.length > 0 && <ModalAction key={randomUUID()} label="Novo recado" triggerClassName="chronicle-button settings-primary-action"
        defaultOpen={Boolean(errorText) && params.erro !== "arquivar"} wide>
        {errorText && <p className="form-error" role="alert">{errorText}</p>}
        <form action={sendNetworkNotice} className="form-grid">
          <div className="form-field form-field-wide"><label htmlFor="notice-title">Título</label><input id="notice-title" name="titulo" required minLength={3} maxLength={120} /></div>
          <div className="form-field form-field-wide"><label htmlFor="notice-body">Recado</label><textarea id="notice-body" name="texto" required minLength={3} maxLength={4000} rows={4} /></div>
          <fieldset className="form-field form-field-wide"><legend>Para quais unidades</legend>
            {units.map((unit) => <label key={unit.store_id} className="checkbox-row"><input type="checkbox" name="unidade" value={unit.store_id} defaultChecked={!unit.is_head_office} /> {name.get(unit.store_id)}</label>)}
          </fieldset>
          <div className="inline-actions"><PendingSubmit className="button-primary" pendingLabel="Enviando…">Enviar recado</PendingSubmit></div>
        </form>
      </ModalAction>} />
    {units.length > 0 && <NetworkNavigation current="recados" />}
    {networkError && <p className="panel-error" role="alert">Não foi possível confirmar a administração da rede. <RetryButton /></p>}
    {!networkError && units.length === 0 && <section className="units-panel" role="status"><h2>Disponível para a administração da rede</h2>
      <p>Os recados para as filiais ficam com a conta autorizada pela CredCompras a administrar a rede.</p>
      <p><Link className="button-primary" href="/unidades">Voltar para Minhas unidades</Link></p></section>}
    {errorText && <p className="form-error" role="alert">{errorText}</p>}
    {params.enviado && <p className="info-banner" role="status">Recado enviado. Cada unidade vê o aviso em Comunicados.</p>}
    {params.arquivado && <p className="info-banner" role="status">Recado arquivado. Ele deixa de aparecer nas unidades.</p>}

    {units.length > 0 &&
      <section className="units-panel" aria-labelledby="notice-list-title"><h2 id="notice-list-title">Recados enviados</h2>
        {error ? <p className="panel-error" role="alert">Não foi possível carregar os recados. <RetryButton /></p>
          : notices.length === 0 ? <p>Nenhum recado enviado ainda.</p>
          : <ul className="store-result-list">{notices.map((notice) => {
            const read = notice.targets.filter((target) => target.read_at).length;
            return <li key={notice.id}>
              <h3>{notice.title}{notice.archived_at ? <small> · arquivado</small> : null}</h3>
              <p className="status-explainer">{formatDateTime(notice.created_at)} · lido por {read} de {notice.targets.length} unidade(s)</p>
              <p>{notice.body}</p>
              <ul>{notice.targets.map((target) => <li key={target.store_id}>{name.get(target.store_id) ?? "Unidade"}: {target.read_at ? `lido em ${formatDateTime(target.read_at)}` : "ainda não lido"}</li>)}</ul>
              {!notice.archived_at && <ConfirmAction action={archiveNetworkNotice} hidden={{ id: notice.id }} label="Arquivar" confirmLabel="Arquivar recado"
                warning="O recado deixa de aparecer nas unidades. O registro de leitura fica guardado." />}
            </li>;
          })}</ul>}
      </section>}
  </div>;
}
