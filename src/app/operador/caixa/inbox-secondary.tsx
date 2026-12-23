import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { AdminPanel } from "@/components/operator/admin-ui";
import { toggleRoutine } from "@/app/actions/inbox";
import { type InboxView, ROUTINE } from "./inbox-view";

export function InboxSecondary({ view }: { view: InboxView }) {
  const {
    failedPayouts,
    advances,
    storesWithoutAccount,
    routineDone,
    money,
    backHref,
    ages,
    moneyWaiting,
    jobProblems,
    routineCounts,
    routineLeft,
  } = view;
  return (
    <>
      <div className="a2-inbox-secondary">
        <AdminPanel title="Rotina do dia" description={`${routineLeft ? `${routineLeft} de ${ROUTINE.length} por fazer` : "Concluída"}`}>
          <ul className="a2-inbox-routine">
            {ROUTINE.map((row) => {
              const doneItem = routineDone.has(row.item);
              return (
                <li key={row.item}>
                  <form action={toggleRoutine}>
                    <input type="hidden" name="item" value={row.item} />
                    <input type="hidden" name="back" value={backHref} />
                    <button
                      type="submit"
                      className="a2-inbox-routine-toggle"
                      aria-pressed={doneItem}
                      aria-label={`${doneItem ? "Desmarcar" : "Marcar como feito"}: ${row.label}`}
                    >
                      {doneItem && <CheckCircle2 size={15} aria-hidden="true" />}
                    </button>
                  </form>
                  <Link href={row.href} prefetch={false}>
                    <strong>
                      {row.label}
                      {routineCounts[row.item] ? ` · ${routineCounts[row.item]}` : ""}
                    </strong>
                    <small>{row.hint}</small>
                  </Link>
                </li>
              );
            })}
          </ul>
        </AdminPanel>
        <AdminPanel
          title="Sistema e recebimentos"
          actions={
            <Link className="a2-text-link" href="/operador/saude">
              Abrir saúde
            </Link>
          }
        >
          <ul className="a2-inbox-system">
            <li>
              <Link href="/operador/saude">
                <span>{jobProblems.length ? "Atenção" : "Em dia"}</span>
                <strong>{jobProblems.length ? `${jobProblems.length} rotina(s) com problema` : "Rotinas automáticas"}</strong>
                <small>
                  {jobProblems.length
                    ? jobProblems
                        .slice(0, 2)
                        .map((row) => `${row.label}: ${row.problem}`)
                        .join(" · ")
                    : "Lembretes, backup e verificações"}
                </small>
              </Link>
            </li>
            <li>
              <Link href="/operador/lojas?filtro=incompleto">
                <span>{storesWithoutAccount ? "Atenção" : "Em dia"}</span>
                <strong>{storesWithoutAccount ? `${storesWithoutAccount} loja(s) sem conta de recebimento` : "Contas das lojas"}</strong>
                <small>{storesWithoutAccount ? "Antecipações travadas até o cadastro" : "Antecipações podem ser enviadas"}</small>
              </Link>
            </li>
            <li>
              <Link href="/operador/repasses">
                <span>Em análise</span>
                <strong>{money(moneyWaiting)} · dinheiro aguardando</strong>
                <small>
                  {(advances ?? []).length} antecipação(ões) a aprovar · {(failedPayouts ?? []).length} com falha
                </small>
              </Link>
            </li>
          </ul>
        </AdminPanel>
        <details className="a2-panel a2-inbox-details">
          <summary>Idade dos itens e atalhos de teclado</summary>
          <ul>
            {ages.map((age) => (
              <li key={age.key}>
                <span>{age.label}</span>
                <strong>{age.value}</strong>
              </li>
            ))}
          </ul>
          <p className="a2-helptext">
            Atalhos: <kbd>J</kbd>/<kbd>K</kbd> percorrem a lista, <kbd>Enter</kbd> abre o item e <kbd>/</kbd> foca a busca.
          </p>
        </details>
      </div>
    </>
  );
}
