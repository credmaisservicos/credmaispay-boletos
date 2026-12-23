import Link from "next/link";
import { LifeBuoy } from "lucide-react";
import { ApplicationChat, type ApplicationMessage } from "@/components/application-chat";
import { TaskQuickAdd } from "@/components/operator/task-quick-add";
import { type DetailView } from "./detail-view";

export function ConversationTab({ view }: { view: DetailView }) {
  const { application, customer, store, sale, canCredit, tab, replies, messageRows, erro } = view;
  return (
    <>
      {tab === "conversa" && (
        <div className="sd-grid">
          <div className="sd-col">
            {application.status !== "draft" && (
              <ApplicationChat
                applicationId={application.id}
                messages={(messageRows ?? []) as ApplicationMessage[]}
                side="operator"
                back={`/operador/solicitacoes/${application.id}`}
                error={erro === "mensagem"}
                replies={replies ?? []}
                replyVars={{ nome: customer.full_name, loja: store?.name, protocolo: application.protocol }}
                filesAllowed={canCredit}
              />
            )}
            {application.status === "draft" && (
              <section className="detail-card" id="conversa">
                <h2>Conversa com a loja</h2>
                <p className="status-explainer">A conversa abre quando a loja envia a solicitação.</p>
              </section>
            )}
          </div>
          <aside className="sd-col">
            <Link href={`/operador/suporte?solicitacao=${application.id}#novo`} className="a2-button is-secondary">
              <LifeBuoy size={14} /> Abrir chamado com a loja sobre esta solicitação
            </Link>
            {store && (
              <Link href={`/operador/lojas/${store.id}`} className="panel-more !border-0">
                Ver cadastro da loja {store.name}
              </Link>
            )}
            <TaskQuickAdd applicationId={application.id} saleId={sale?.id} back={`/operador/solicitacoes/${application.id}?aba=conversa`} />
          </aside>
        </div>
      )}
    </>
  );
}
