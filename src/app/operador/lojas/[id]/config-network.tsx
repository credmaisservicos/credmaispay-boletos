import { grantBranchAccess, revokeBranchAccess } from "@/app/actions/wave6";
import { setStoreNetworkAdmin } from "@/app/actions/operator-store-network";
import { ConfirmAction } from "@/components/confirm-action";
import { formatDateTime } from "@/lib/ui/labels";
import { saveStoreNotes } from "@/app/actions/improvements";
import { type StoreView } from "./store-view";

export function ConfigNetwork({ view }: { view: StoreView }) {
  const {
    id,
    store,
    query,
    branches,
    networkAdmin,
    controls,
    canAdmin,
    branchLinks,
    BRANCH_MESSAGES,
    emailById,
    networkCandidates,
    canSetNetworkAdmin,
  } = view;
  return (
    <>
      {canAdmin && !store.parent_store_id && (networkAdmin.data || (branches ?? []).length > 0) && (
        <section className="osd-card" id="gestao-da-rede">
          <h2>Administração da matriz e filiais</h2>
          <p>Conceda à conta responsável da matriz a visão consolidada e a gestão de equipe das filiais vinculadas.</p>
          {query.rede && (
            <p role="status" className={query.rede === "erro" ? "form-error" : "info-banner"}>
              {query.rede === "ativada"
                ? "Administração da rede ativada."
                : query.rede === "desativada"
                  ? "Administração da rede desativada."
                  : "Não foi possível alterar a administração da rede."}
            </p>
          )}
          {networkAdmin.error ? (
            <p className="form-error" role="alert">
              Não foi possível consultar a conta responsável pela rede.
            </p>
          ) : (
            <>
              {networkAdmin.data && (
                <p>
                  Conta autorizada <strong>{emailById.get(String(networkAdmin.data)) ?? "Conta da matriz"}</strong>
                </p>
              )}
              {canSetNetworkAdmin && (
                <form action={setStoreNetworkAdmin} className="target-form">
                  <input type="hidden" name="store_id" value={id} />
                  <label htmlFor="network-admin">Conta da matriz</label>
                  <select id="network-admin" name="user_id" defaultValue={String(networkAdmin.data ?? "")} required>
                    <option value="">Escolha uma conta</option>
                    {networkCandidates.map((member) => (
                      <option key={member.user_id} value={member.user_id}>
                        {emailById.get(member.user_id)}
                      </option>
                    ))}
                  </select>
                  <button className="a2-button is-secondary" type="submit">
                    Salvar administração da rede
                  </button>
                </form>
              )}
              {networkAdmin.data && (
                <ConfirmAction
                  action={setStoreNetworkAdmin}
                  hidden={{ store_id: id, remove: "yes" }}
                  label="Desativar gestão da rede"
                  warning="A conta da matriz perde a administração herdada das filiais."
                  confirmLabel="Confirmo a desativação"
                />
              )}
            </>
          )}
        </section>
      )}
      <section className="osd-card" id="filiais">
        <h2>Acesso de usuários de outras lojas</h2>
        <p>Dono ou gerente de mais de uma loja: libere esta loja para o usuário dele. Ele troca de loja em “Minha conta”.</p>
        {query.filial && (
          <p className={query.filial === "ok" || query.filial === "removida" ? "info-banner" : "form-error"} role="status">
            {BRANCH_MESSAGES[query.filial] ?? "Não foi possível salvar."}
          </p>
        )}
        <ul className="action-list">
          {branchLinks.map((link) => (
            <li key={link.user_id} className="action-item">
              <div className="min-w-0">
                <strong>{link.email}</strong>
                <small>
                  {link.role === "store_admin" ? "Responsável" : "Funcionário"} · usando agora: {link.current_store ?? "—"}
                </small>
              </div>
              {canAdmin && (
                <ConfirmAction
                  action={revokeBranchAccess}
                  hidden={{ store_id: id, user_id: link.user_id }}
                  label="Remover"
                  warning="O usuário perde o acesso a esta loja."
                  confirmLabel="Confirmo a remoção do acesso"
                />
              )}
            </li>
          ))}
        </ul>
        {!canAdmin ? (
          <p className="osd-muted">Só administradores liberam ou removem acessos.</p>
        ) : (
          <form action={grantBranchAccess} className="target-form mt-2">
            <input type="hidden" name="store_id" value={id} />
            <input name="email" type="email" required placeholder="E-mail do usuário de outra loja" aria-label="E-mail" />
            <select name="role" defaultValue="store_admin" aria-label="Papel nesta loja">
              <option value="store_admin">Responsável</option>
              <option value="store_staff">Funcionário</option>
            </select>
            <button className="a2-button is-secondary" type="submit">
              Liberar acesso
            </button>
          </form>
        )}
      </section>
      <section className="osd-card" id="notas">
        <h2>Notas internas</h2>
        <p>
          Visíveis só para a CredCompras (combinados, contatos, alertas).
          {controls?.updated_at ? ` Atualizado em ${formatDateTime(controls.updated_at)}.` : ""}
        </p>
        <form action={saveStoreNotes} className="osd-form">
          <input type="hidden" name="store_id" value={store.id} />
          <div className="form-field">
            <label htmlFor="store-notes" className="screen-reader-only">
              Notas
            </label>
            <textarea id="store-notes" name="notes" rows={4} maxLength={4000} defaultValue={controls?.internal_notes ?? ""} />
          </div>
          <div>
            <button className="a2-button is-secondary" type="submit">
              Salvar notas
            </button>
          </div>
        </form>
      </section>
    </>
  );
}
