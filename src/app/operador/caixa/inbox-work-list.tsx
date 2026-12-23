import Link from "next/link";
import { ArrowRight, Clock3 } from "lucide-react";
import { AdminBadge, AdminPagination, AdminPanel } from "@/components/operator/admin-ui";
import { remindInboxItem, snoozeInboxItem, takeInboxItem, wakeInboxItem } from "@/app/actions/inbox";
import { QUICK_TIMES } from "@/lib/operator/quick-times";
import { formatDateTime, waitLabel } from "@/lib/ui/labels";
import { type InboxView, GROUPS, PAGE_SIZE, EMPTY_COLUMN } from "./inbox-view";

export function InboxWorkList({ view }: { view: InboxView }) {
  const {
    group,
    search,
    newest,
    storeFilter,
    atStore,
    showSnoozed,
    snoozed,
    active,
    filtered,
    page,
    href,
    activeFilters,
    backHref,
    sections,
    waitTone,
    groupCounts,
    storeOptions,
  } = view;
  return (
    <>
      <AdminPanel
        title="Lista de trabalho"
        description={`${group ? `${GROUPS[group]} · ` : ""}${filtered.length} ${filtered.length === 1 ? "item" : "itens"}`}
      >
        <nav className="a2-inbox-tabs" aria-label="Filtrar por área">
          {[{ key: "", label: "Todas", count: active.length }, ...groupCounts].map((tab) => (
            <Link key={tab.key || "all"} href={href(tab.key)} aria-current={tab.key === group ? "page" : undefined}>
              {tab.label}
              <span>{tab.count}</span>
            </Link>
          ))}
        </nav>
        <form action="/operador/caixa" method="get" role="search" aria-label="Filtrar lista de trabalho" className="a2-inbox-filters">
          <input type="hidden" name="lista" value="1" />
          <input type="hidden" name="tipo" value={group} />
          <label className="a2-field">
            <span>Buscar</span>
            <input
              id="a2-inbox-search"
              type="search"
              name="q"
              defaultValue={search}
              maxLength={160}
              placeholder="Cliente, loja, protocolo ou assunto"
              autoComplete="off"
            />
          </label>
          <label className="a2-field">
            <span>Ordenar</span>
            <select name="ordem" defaultValue={newest ? "recentes" : ""}>
              <option value="">Mais antigos</option>
              <option value="recentes">Mais recentes</option>
            </select>
          </label>
          <label className="a2-field">
            <span>Loja</span>
            <select name="loja" defaultValue={storeFilter}>
              <option value="">Todas as lojas</option>
              {storeOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="a2-inbox-check">
            <input type="checkbox" name="naloja" value="1" defaultChecked={atStore} /> Cliente aguardando na loja
          </label>
          <label className="a2-inbox-check">
            <input type="checkbox" name="adiados" value="1" defaultChecked={showSnoozed} /> Mostrar itens adiados ({snoozed.size})
          </label>
          <button type="submit" className="a2-button is-primary">
            Aplicar filtros
          </button>
          {activeFilters && (
            <Link className="a2-text-link" href="/operador/caixa">
              Limpar filtros
            </Link>
          )}
        </form>
        <div className="a2-inbox-columns">
          {sections
            .filter((section) => section.items.length > 0 || sections.every((other) => other.items.length === 0))
            .map((section) => (
              <section key={section.key} aria-labelledby={`inbox-${section.key}`}>
                <header>
                  <h3 id={`inbox-${section.key}`}>{section.title}</h3>
                  <AdminBadge>{section.items.length}</AdminBadge>
                </header>
                {section.items.length === 0 ? (
                  <p className="a2-helptext">{activeFilters ? "Nada com esses filtros." : EMPTY_COLUMN[section.key]}</p>
                ) : (
                  <ul>
                    {section.items.map((item) => (
                      <li key={item.key}>
                        <Link
                          href={item.href}
                          prefetch={false}
                          aria-label={`${item.action}: ${item.title}`}
                          className={`a2-inbox-row ${waitTone(item)}`}
                        >
                          <span className="a2-inbox-icon">{item.icon}</span>
                          <span className="a2-inbox-copy">
                            <small>
                              {item.kind} · {GROUPS[item.group]}
                            </small>
                            <strong>{item.title}</strong>
                            {item.owner && <small>Responsável: {item.owner}</small>}
                            {item.deadline && <small>Prazo: {item.deadline}</small>}
                            {item.detail && <small>{item.detail}</small>}
                            <small className="a2-inbox-meta">
                              <Clock3 size={12} aria-hidden="true" />
                              <time dateTime={item.at} title={formatDateTime(item.at)}>
                                {waitLabel(item.at)}
                              </time>
                            </small>
                            <span className="a2-inbox-go">
                              {item.action} <ArrowRight size={13} aria-hidden="true" />
                            </span>
                          </span>
                        </Link>
                        <div className="a2-inbox-item-actions">
                          {/^(a|r|t)-/.test(item.key) && !showSnoozed && (
                            <form action={takeInboxItem}>
                              <input type="hidden" name="item_key" value={item.key} />
                              <input type="hidden" name="back" value={backHref} />
                              <button type="submit" className="a2-button">
                                Pegar para mim
                              </button>
                            </form>
                          )}
                          {showSnoozed ? (
                            <form action={wakeInboxItem}>
                              <input type="hidden" name="item_key" value={item.key} />
                              <input type="hidden" name="back" value={backHref} />
                              <button type="submit" className="a2-button">
                                Trazer de volta{snoozed.get(item.key) ? ` · ${formatDateTime(snoozed.get(item.key)!)}` : ""}
                              </button>
                            </form>
                          ) : (
                            <details className="a2-inbox-later">
                              <summary className="a2-button is-secondary">Adiar</summary>
                              <div>
                                <p className="a2-inbox-later-label">Tirar da lista até</p>
                                {(["1h", "tarde", "amanha", "segunda"] as const).map((option) => (
                                  <form key={option} action={snoozeInboxItem}>
                                    <input type="hidden" name="item_key" value={item.key} />
                                    <input type="hidden" name="until" value={option} />
                                    <input type="hidden" name="back" value={backHref} />
                                    <button type="submit">{QUICK_TIMES[option]}</button>
                                  </form>
                                ))}
                                <p className="a2-inbox-later-label">Criar lembrete para</p>
                                {(["1h", "amanha", "segunda"] as const).map((option) => (
                                  <form key={option} action={remindInboxItem}>
                                    <input type="hidden" name="title" value={item.title} />
                                    <input type="hidden" name="until" value={option} />
                                    {item.applicationId && <input type="hidden" name="application_id" value={item.applicationId} />}
                                    <input type="hidden" name="back" value={backHref} />
                                    <button type="submit">{QUICK_TIMES[option]}</button>
                                  </form>
                                ))}
                              </div>
                            </details>
                          )}
                          {showSnoozed && (
                            <details>
                              <summary className="a2-button">Lembrar depois</summary>
                              <div>
                                {(["1h", "amanha", "segunda"] as const).map((option) => (
                                  <form key={option} action={remindInboxItem}>
                                    <input type="hidden" name="title" value={item.title} />
                                    <input type="hidden" name="until" value={option} />
                                    {item.applicationId && <input type="hidden" name="application_id" value={item.applicationId} />}
                                    <input type="hidden" name="back" value={backHref} />
                                    <button type="submit">{QUICK_TIMES[option]}</button>
                                  </form>
                                ))}
                              </div>
                            </details>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
        </div>
        <AdminPagination
          page={page}
          count={filtered.length}
          pageSize={PAGE_SIZE}
          href={(n) => href(group, n)}
          label="Páginas da caixa de entrada"
        />
      </AdminPanel>
    </>
  );
}
