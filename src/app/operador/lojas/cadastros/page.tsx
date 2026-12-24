import Link from "next/link";
import { Link2 } from "lucide-react";
import { revokeStoreSignupInvite } from "@/app/actions/store-signup";
import { ErrorNote } from "@/components/ui";
import { AdminBar, AdminHeading, AdminPagination, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { positivePage } from "@/components/list-pagination";
import { requireOperatorPermission } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatDateTime } from "@/lib/ui/labels";
import { SIGNUP_CHECKS as CHECKS, SIGNUP_COLUMNS, originLabel, type SignupRequest } from "./signup-data";
import { OperatorSignupInvite } from "./operator-signup-invite";

type Params = { erro?: string; ver?: string; pagina?: string; matriz?: string; voltar?: string };
type Invite = {
  id: string;
  label: string | null;
  target_email: string | null;
  segment: string | null;
  parent_store_id: string | null;
  created_at: string;
  expires_at: string;
};

export default async function StoreSignupsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const view = ["decididos", "links", "filiais"].includes(params.ver ?? "") ? params.ver! : "pendentes";
  const page = positivePage(params.pagina);
  const size = 50;
  const start = (page - 1) * size;
  const showInvites = view === "links";
  let inviteQuery = client
    .from("store_signup_invites")
    .select("id, label, target_email, segment, parent_store_id, created_at, expires_at", { count: "exact", head: !showInvites })
    .is("used_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString());
  if (params.matriz) inviteQuery = inviteQuery.eq("parent_store_id", params.matriz);
  const [
    { data: pendingRows, count: pendingCount, error },
    { data: decidedRows },
    { data: inviteRows, count: inviteCount, error: inviteError },
    { data: stores },
  ] = await Promise.all([
    client
      .from("store_signup_requests")
      .select(SIGNUP_COLUMNS, { count: "exact" })
      .eq("status", "pending")
      .order("submitted_at", { ascending: true })
      .order("id", { ascending: true })
      .range(view === "pendentes" ? start : 0, view === "pendentes" ? start + size - 1 : size - 1),
    client
      .from("store_signup_requests")
      .select(SIGNUP_COLUMNS)
      .neq("status", "pending")
      .order("submitted_at", { ascending: false })
      .limit(20),
    showInvites
      ? inviteQuery
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(start, start + size - 1)
      : inviteQuery,
    client.from("stores").select("id, name").eq("active", true).eq("segment", "otica").is("parent_store_id", null).order("name"),
  ]);
  const pending = (pendingRows ?? []) as SignupRequest[];
  const decided = (decidedRows ?? []) as SignupRequest[];
  const invites = (inviteRows ?? []) as Invite[];
  const linkHref = (next: number) =>
    `/operador/lojas/cadastros?ver=links${params.matriz ? `&matriz=${encodeURIComponent(params.matriz)}` : ""}${params.voltar ? `&voltar=${encodeURIComponent(params.voltar)}` : ""}${next > 1 ? `&pagina=${next}` : ""}#convites-abertos`;
  const signupRows = pending.map((request) => {
    const done = CHECKS.filter(([, test]) => test(request.data)).length;
    return (
      <tr key={request.id}>
        <td>
          <Link href={`/operador/lojas/cadastros/${request.id}`}>
            <div className="cell-main">{String(request.data.name ?? "Loja")}</div>
            <div className="cell-sub">
              {originLabel(request)}
              {request.data.city ? ` · ${String(request.data.city)}` : ""}
            </div>
          </Link>
        </td>
        <td>{formatDateTime(request.submitted_at)}</td>
        <td>
          <span className={`badge ${done === CHECKS.length ? "b-green" : "b-orange"}`}>
            {done}/{CHECKS.length} conferidos
          </span>
        </td>
        <td>
          <div className="row-actions">
            <Link className="btn btn-sm btn-primary" href={`/operador/lojas/cadastros/${request.id}`}>
              Analisar
            </Link>
            <Link className="btn btn-sm" href={`/operador/lojas/cadastros/${request.id}#decisao`}>
              Decisão
            </Link>
          </div>
        </td>
      </tr>
    );
  });
  return (
    <AdminScreen>
      <nav className="tabs" aria-label="Visões de cadastros">
        <Link className={view === "pendentes" ? "tab active" : "tab"} href="/operador/lojas/cadastros">
          Pendentes
        </Link>
        <Link className={view === "links" ? "tab active" : "tab"} href="/operador/lojas/cadastros?ver=links">
          Links
        </Link>
        <Link className={view === "decididos" ? "tab active" : "tab"} href="/operador/lojas/cadastros?ver=decididos">
          Decididos
        </Link>
        <Link className={view === "filiais" ? "tab active" : "tab"} href="/operador/lojas/cadastros?ver=filiais">
          Filiais
        </Link>
      </nav>
      <AdminHeading
        title="Cadastros de lojas"
        description="Lojas novas pedindo para entrar na rede. Aprovar cria a loja e manda o acesso para o responsável."
        actions={
          <>
            <Link className="btn btn-primary" href="/operador/lojas/cadastros?ver=links#novo-link">
              <Link2 size={15} aria-hidden="true" />
              Gerar link
            </Link>
          </>
        }
      />
      {params.erro && <ErrorNote>Não foi possível concluir. Confira os dados e tente de novo.</ErrorNote>}
      <AdminPanel className="is-flush">
        <span className="sr-only">Links enviados ({inviteCount ?? "—"})</span>
        {view === "pendentes" &&
          (error ? (
            <ErrorNote retry>Não foi possível carregar os cadastros.</ErrorNote>
          ) : pending.length ? (
            <AdminTable label="Cadastros de loja pendentes" scroll>
              <thead>
                <tr>
                  <th>Loja</th>
                  <th>Pedido</th>
                  <th>Documentos</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>{signupRows}</tbody>
            </AdminTable>
          ) : (
            <div className="empty">
              <h3>Nenhum cadastro esperando</h3>
              <p>Quando uma loja enviar o cadastro, ele aparece aqui.</p>
            </div>
          ))}
        {view === "pendentes" && (
          <div className="table-foot">
            <span>{pendingCount ?? 0} aguardando análise</span>
          </div>
        )}
        {view === "pendentes" && (
          <section className="a2-panel is-flush" style={{ marginTop: 14 }}>
            <AdminBar>
              <h2 className="section-title" style={{ flex: 1 }}>
                Links de cadastro ativos
              </h2>
              <span className="small muted">valem por 7 dias</span>
            </AdminBar>
            <div className="empty">
              <p>Gere um link de cadastro para enviar a uma loja nova.</p>
              <Link className="btn btn-primary" href="/operador/lojas/cadastros?ver=links#novo-link">
                Gerar link de cadastro
              </Link>
            </div>
          </section>
        )}
        {view === "links" && (
          <>
            <AdminPanel className="is-pad" id="novo-link">
              <h2 className="section-title">Novo link de cadastro</h2>
              <p className="section-sub">Cada link serve para um cadastro e expira na data escolhida.</p>
              <OperatorSignupInvite stores={stores ?? []} />
            </AdminPanel>
            <AdminPanel className="is-pad" id="convites-abertos">
              <h2 className="section-title">
                {params.matriz ? (
                  <>
                    Convites abertos da matriz<span className="sr-only">Convites abertos da matriz</span>
                  </>
                ) : (
                  "Links abertos"
                )}
              </h2>
              {inviteError ? (
                <ErrorNote retry>Não foi possível consultar os convites abertos.</ErrorNote>
              ) : invites.length ? (
                <ul className="mini-list">
                  {invites.map((invite) => (
                    <li className="mini-row" key={invite.id}>
                      <span style={{ flex: 1 }}>
                        <strong>{invite.label ?? "Sem identificação"}</strong>
                        <span className="cell-sub">
                          {invite.target_email ?? "Sem e-mail"} · {STORE_SEGMENTS[invite.segment ?? "otica"] ?? invite.segment} · vale até{" "}
                          {formatDateTime(invite.expires_at)}
                        </span>
                      </span>
                      <span className="badge b-green">Ativo</span>
                      <form action={revokeStoreSignupInvite}>
                        <input type="hidden" name="invite_id" value={invite.id} />
                        <button className="btn btn-sm" type="submit">
                          Cancelar
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty">
                  <h3>Nenhum link aguardando cadastro</h3>
                </div>
              )}
              {inviteCount != null && (
                <AdminPagination page={page} count={inviteCount} pageSize={size} href={linkHref} label="Páginas de convites abertos" />
              )}
            </AdminPanel>
          </>
        )}
        {view === "filiais" && (
          <AdminPanel className="is-pad">
            <h2 className="section-title">Grupos e filiais</h2>
            <p>Contas, clientes, propostas e financeiro continuam separados por loja.</p>
            <div className="empty">
              <h3>Abra a ficha de uma loja para ver suas filiais</h3>
            </div>
          </AdminPanel>
        )}
        {view === "decididos" && (
          <AdminPanel className="is-pad">
            <h2 className="section-title">Decididos recentemente</h2>
            {decided.length ? (
              <ul className="mini-list">
                {decided.map((request) => (
                  <li className="mini-row" key={request.id}>
                    <span style={{ flex: 1 }}>
                      <b>{String(request.data.name ?? "Loja")}</b>
                      <span className="cell-sub">{request.reason ?? "Decisão registrada"}</span>
                    </span>
                    <Link className="btn btn-sm" href={`/operador/lojas/cadastros/${request.id}`}>
                      Ver cadastro
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty">
                <h3>Nenhuma decisão ainda</h3>
              </div>
            )}
          </AdminPanel>
        )}
      </AdminPanel>
    </AdminScreen>
  );
}
