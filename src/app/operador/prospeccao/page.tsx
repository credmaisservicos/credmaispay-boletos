import Link from "next/link";
import { MessageCircle, Phone, UserPlus } from "lucide-react";
import { moveOperatorProspect } from "@/app/actions/operator-modules";
import {
  AdminAlert,
  AdminBadge,
  AdminEmpty,
  AdminHeading,
  AdminPagination,
  AdminPanel,
  AdminScreen,
  AdminTable,
} from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import {
  COMMERCIAL_PAGE_SIZE,
  commercialHiddenParams,
  commercialParams,
  commercialRange,
  commercialSearch,
  commercialUuid,
  commercialDate,
} from "@/lib/commercial-reporting";
import { moduleExportHref } from "@/lib/module-exports";
import { PROSPECT_STAGES, prospectStep, type OperatorProspect } from "@/lib/operator-modules";
import { phoneDigits } from "@/lib/store/health";
import { addDays } from "@/lib/ui/dates";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import { ProspectForm, type CommercialOwner } from "./prospect-form";
import "./operator-prospects.css";

const COLUMNS = [
  ["new", "Primeiro contato"],
  ["contacted", "Aguardando retorno"],
  ["negotiating", "Combine taxa e prazo"],
  ["forwarded", "Pronto para cadastro"],
] as const;
const phoneIn = (contact: string) => phoneDigits(contact.match(/\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}/)?.[0]);

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { client, user } = await requireOperatorPermission("admin");
  const params = commercialParams(await searchParams);
  const closed = ["encerrados", "closed", "lost"].includes(params.filtro ?? "");
  const range = commercialRange(params.pagina);
  let query = client
    .from("operator_prospects")
    .select("id,name,contact,owner_id,stage,next_contact_on,notes", { count: "exact" })
    .order("next_contact_on", { nullsFirst: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (params.filtro && params.filtro in PROSPECT_STAGES) query = query.eq("stage", params.filtro);
  else query = closed ? query.in("stage", ["closed", "lost"]) : query.not("stage", "in", "(closed,lost)");
  if (params.q) query = query.ilike("name", `%${commercialSearch(params.q)}%`);
  if (commercialUuid(params.responsavel)) query = query.eq("owner_id", params.responsavel!);
  if (commercialDate(params.de)) query = query.gte("next_contact_on", params.de!);
  if (commercialDate(params.ate)) query = query.lte("next_contact_on", params.ate!);
  const [{ data, error, count }, team, selectedResult] = await Promise.all([
    query.range(range.from, range.to),
    client.rpc("operator_team"),
    commercialUuid(params.editar)
      ? client
          .from("operator_prospects")
          .select("id,name,contact,owner_id,stage,next_contact_on,notes")
          .eq("id", params.editar!)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const prospects = (data ?? []) as OperatorProspect[];
  const allOwners = (team.data ?? []) as CommercialOwner[];
  const owners = allOwners.filter((owner) => owner.active && owner.operator_role === "admin");
  const filterOwners = allOwners.filter((owner) => owner.operator_role === "admin");
  const today = todayInBrazil();
  const week = addDays(today, 7);
  const selected = selectedResult.data as OperatorProspect | null;
  const hidden = commercialHiddenParams(params, ["editar"]);
  const ownerEmail = (id: string) => owners.find((owner) => owner.user_id === id)?.email;
  const late = prospects.filter((item) => item.next_contact_on && item.next_contact_on < today).length;
  const dueToday = prospects.filter((item) => item.next_contact_on === today).length;
  const thisWeek = prospects.filter((item) => item.next_contact_on && item.next_contact_on > today && item.next_contact_on <= week).length;
  const noReturn = prospects.filter((item) => !item.next_contact_on).length;
  const hasFilter = ["q", "filtro", "de", "ate", "responsavel"].some((key) => params[key]);
  const hrefFor = (extra: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({
      q: params.q ?? "",
      filtro: params.filtro ?? "",
      de: params.de ?? "",
      ate: params.ate ?? "",
      responsavel: params.responsavel ?? "",
      ...extra,
    }))
      if (value) search.set(key, value);
    return search.size ? `/operador/prospeccao?${search}` : "/operador/prospeccao";
  };
  const move = (id: string, fields: Record<string, string>, label: string, primary = false) => (
    <form action={moveOperatorProspect} key={`${id}:${label}`}>
      {hidden.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <input type="hidden" name="id" value={id} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button className={`a2-button${primary ? " is-primary" : ""}`} type="submit">
        {label}
      </button>
    </form>
  );
  const card = (prospect: OperatorProspect) => {
    const overdue = Boolean(prospect.next_contact_on && prospect.next_contact_on < today);
    const phone = phoneIn(prospect.contact);
    const nextStage = prospectStep(prospect.stage, 1);
    return (
      <li key={prospect.id} className={`a2-prospect-card${overdue ? " is-late" : ""}`}>
        <header>
          <AdminBadge tone={overdue ? "danger" : prospect.next_contact_on === today ? "warning" : "neutral"}>
            {prospect.next_contact_on
              ? overdue
                ? `Atrasado · ${formatDay(prospect.next_contact_on)}`
                : prospect.next_contact_on === today
                  ? "Retorno hoje"
                  : formatDay(prospect.next_contact_on)
              : "Sem retorno"}
          </AdminBadge>
          <span>{ownerEmail(prospect.owner_id) ?? "Responsável inativo"}</span>
        </header>
        <h3>{prospect.name}</h3>
        <p>{prospect.contact}</p>
        {prospect.notes && (
          <details className="a2-prospect-notes">
            <summary>Notas comerciais</summary>
            <p>{prospect.notes}</p>
          </details>
        )}
        {phone && (
          <div className="a2-prospect-links">
            <a className="a2-button" href={`tel:+${phone}`}>
              <Phone size={14} aria-hidden="true" />
              Ligar
            </a>
            <a className="a2-button" href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer">
              <MessageCircle size={14} aria-hidden="true" />
              WhatsApp
            </a>
          </div>
        )}
        <div className="a2-prospect-actions">
          {prospect.stage === "forwarded" ? (
            <Link className="a2-button is-primary" href="/operador/lojas/cadastros?ver=links#novo-link">
              Enviar cadastro
            </Link>
          ) : (
            nextStage && move(prospect.id, { stage: nextStage }, `Avançar · ${PROSPECT_STAGES[nextStage]}`, true)
          )}
          <Link className="a2-button" href={`${hrefFor({})}&editar=${prospect.id}#contato`}>
            Editar
          </Link>
        </div>
        <div className="a2-prospect-actions" aria-label={`Adiar retorno de ${prospect.name}`}>
          <span>Adiar retorno</span>
          {([1, 3, 7] as const).map((days) => move(prospect.id, { snooze_days: String(days) }, `+${days} d`))}
        </div>
        {!closed && (
          <div className="a2-prospect-actions">
            {prospectStep(prospect.stage, -1) && move(prospect.id, { stage: prospectStep(prospect.stage, -1)! }, "Voltar etapa")}
            {move(prospect.id, { stage: "closed" }, "Encerrar")}
            {move(prospect.id, { stage: "lost" }, "Perdido")}
          </div>
        )}
      </li>
    );
  };

  return (
    <AdminScreen>
      <AdminHeading
        eyebrow="Comercial · Lojas"
        title="Prospecção"
        description="Acompanhe contatos, combine o próximo retorno e encaminhe a loja para o cadastro completo."
        actions={
          <>
            <Link className="a2-button" href="/operador/lojas/nova">
              Cadastro completo
            </Link>
            <a className="a2-button is-primary" href="#contato">
              <UserPlus size={14} aria-hidden="true" />
              Novo contato
            </a>
          </>
        }
      />
      {params.salvo && <AdminAlert tone="success">Acompanhamento salvo.</AdminAlert>}
      {params.erro && (
        <AdminAlert tone="danger">
          {params.erro === "preview"
            ? "Prévia: contatos não são gravados."
            : params.erro === "dados"
              ? "Confira nome comercial, contato, responsável e data."
              : "Não foi possível salvar. Se o responsável perdeu acesso, escolha outro administrador ativo."}
        </AdminAlert>
      )}
      <AdminPanel
        title="Acompanhamento"
        description={`${count ?? 0} contatos · nesta página: ${late} atrasados, ${dueToday} para hoje, ${thisWeek} nos próximos sete dias, ${noReturn} sem retorno agendado`}
      >
        <nav className="a2-prospect-tabs" aria-label="Situação dos contatos">
          <Link className="a2-button" aria-current={!closed ? "page" : undefined} href={hrefFor({ filtro: "" })}>
            Em acompanhamento
          </Link>
          <Link className="a2-button" aria-current={closed ? "page" : undefined} href={hrefFor({ filtro: "encerrados" })}>
            Encerrados e perdidos
          </Link>
          <a className="a2-text-link" href={moduleExportHref("operador", "prospeccao", params)}>
            Exportar CSV
          </a>
        </nav>
        <form method="get" className="a2-prospect-filters">
          <label>
            Filtrar nesta lista
            <input type="search" name="q" defaultValue={params.q ?? ""} placeholder="Nome da loja" />
          </label>
          <label>
            Responsável
            <select name="responsavel" defaultValue={params.responsavel ?? ""}>
              <option value="">Todos</option>
              {filterOwners.map((owner) => (
                <option key={owner.user_id} value={owner.user_id}>
                  {owner.email}
                </option>
              ))}
            </select>
          </label>
          <label>
            Retorno desde
            <input type="date" name="de" defaultValue={params.de ?? ""} />
          </label>
          <label>
            Até
            <input type="date" name="ate" defaultValue={params.ate ?? ""} />
          </label>
          <input type="hidden" name="filtro" value={closed ? "encerrados" : (params.filtro ?? "")} />
          <button className="a2-button is-primary" type="submit">
            Filtrar
          </button>
          {hasFilter && (
            <Link className="a2-button" href={closed ? "/operador/prospeccao?filtro=encerrados" : "/operador/prospeccao"}>
              Limpar
            </Link>
          )}
        </form>
        {error ? (
          <AdminAlert tone="danger">Não foi possível carregar os contatos comerciais.</AdminAlert>
        ) : closed ? (
          prospects.length === 0 ? (
            <AdminEmpty
              title="Nenhum contato encerrado"
              description="Contatos encerrados e perdidos ficam guardados aqui com seu histórico."
            />
          ) : (
            <AdminTable label="Contatos encerrados">
              <thead>
                <tr>
                  <th>Loja</th>
                  <th>Contato</th>
                  <th>Situação</th>
                  <th>Responsável</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {prospects.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.name}</strong>
                    </td>
                    <td>{item.contact}</td>
                    <td>{PROSPECT_STAGES[item.stage]}</td>
                    <td>{ownerEmail(item.owner_id) ?? "Sem acesso ativo"}</td>
                    <td>
                      <div className="a2-prospect-actions">
                        <Link className="a2-button" href={`${hrefFor({})}&editar=${item.id}#contato`}>
                          Editar
                        </Link>
                        {move(item.id, { stage: "new" }, "Reabrir")}
                        {item.stage === "closed" && (
                          <Link className="a2-button" href="/operador/lojas/cadastros?ver=links#novo-link">
                            Enviar cadastro
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </AdminTable>
          )
        ) : (
          <div className="a2-prospect-board">
            {COLUMNS.map(([stage, helper]) => {
              const stageCards = prospects.filter((item) => item.stage === stage);
              return (
                <AdminPanel
                  key={stage}
                  className="a2-prospect-lane"
                  title={PROSPECT_STAGES[stage]}
                  description={`${stageCards.length} · ${helper}`}
                >
                  {stageCards.length ? (
                    <ul>{stageCards.map(card)}</ul>
                  ) : (
                    <AdminEmpty
                      title="Etapa vazia"
                      description={
                        stage === "new"
                          ? "Cadastre o primeiro contato comercial."
                          : "Os contatos avançam para cá conforme o acompanhamento."
                      }
                    />
                  )}
                </AdminPanel>
              );
            })}
          </div>
        )}
        {!error && (
          <AdminPagination
            page={range.page}
            count={count ?? 0}
            pageSize={COMMERCIAL_PAGE_SIZE}
            label="Contatos"
            href={(page) => hrefFor({ pagina: String(page) })}
          />
        )}
      </AdminPanel>
      {params.editar && (!selected || selectedResult.error) && <AdminAlert tone="warning">Contato indisponível para edição.</AdminAlert>}
      <AdminPanel
        title={selected ? `Editar contato · ${selected.name}` : "Novo contato comercial"}
        description="Guarde apenas os dados comerciais. Para CPF, documentos ou dados bancários, use o cadastro completo."
        className="a2-prospect-form-panel"
      >
        {selected && (
          <p>
            <Link className="a2-text-link" href={hrefFor({})}>
              Cancelar edição
            </Link>
          </p>
        )}
        {team.error ? (
          <AdminAlert tone="danger">Não foi possível carregar os responsáveis. Atualize a página antes de cadastrar.</AdminAlert>
        ) : owners.length === 0 ? (
          <AdminAlert tone="warning">Nenhum administrador ativo está disponível como responsável.</AdminAlert>
        ) : (
          <ProspectForm
            key={`${user.id}:${selected?.id ?? "new"}`}
            returnParams={params}
            owners={owners}
            prospect={selected ?? undefined}
            currentUser={user.id}
          />
        )}
      </AdminPanel>
    </AdminScreen>
  );
}
