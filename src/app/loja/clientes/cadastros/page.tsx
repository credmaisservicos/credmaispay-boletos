import { PageHeader } from "@/components/chronicle/page-header";
import { StoreCrumb } from "@/components/store/store-crumb";
import { MessageCircle, UserRound } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone } from "@/lib/store/list-filters";
import { storeCan } from "@/lib/store/permissions";
import { publicStoreLink } from "@/lib/store/public-link";
import { formatDateTime } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";
import { formatCnpj } from "@/lib/validation/cnpj";
import "../clientes.css";

const pageSize = 20;

export default async function StoreCustomerRegistrationsPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const [{ client, storeId, storeName, membership }, { pagina }] = await Promise.all([
    requireStoreCan(["clientes_ler", "propostas_unidade"]), searchParams,
  ]);
  const canShare = storeCan(membership, "clientes_editar");
  const canOffer = storeCan(membership, "propostas_criar");
  const page = positivePage(pagina);
  const from = (page - 1) * pageSize;
  const [store, registrations] = await Promise.all([
    canShare || canOffer ? client.from("stores").select("slug").eq("id", storeId).maybeSingle() : null,
    client.from("customer_registrations").select("id, full_name, cpf, email, phone, cnpj, created_at", { count: "exact" })
      .eq("store_id", storeId).order("created_at", { ascending: false }).order("id").range(from, from + pageSize - 1),
  ]);
  const signupLink = publicStoreLink("cliente/cadastro", store?.data?.slug);
  const creditLink = publicStoreLink("ficha", store?.data?.slug);
  const invite = `Cadastre-se na ${storeName} e acesse o app CredCompras antes de fazer uma compra: ${signupLink}`;
  const offer = `Olá! Aqui é da ${storeName}. Se quiser conhecer as condições de crédito, envie sua ficha para análise: ${creditLink}`;

  return <div className="chronicle-page customers-module store-list-page cl-page">
    <PageHeader title="Cadastro de clientes pelo link" description={`Cadastros confirmados pela unidade ${storeName}.`}
      lead={<StoreCrumb parent="Clientes" href="/loja/clientes">Cadastros pelo link</StoreCrumb>} />
    {canShare && <section className="chronicle-widget cl-panel" aria-labelledby="store-registration-share">
      <div className="chronicle-widget-header"><div><h2 id="store-registration-share">Link de cadastro da unidade</h2><p>O cliente informa os contatos, confirma o e-mail e já pode entrar no app.</p></div></div>
      {signupLink ? <>
        <label className="store-filter-field" htmlFor="registration-link">Endereço público<input id="registration-link" type="url" readOnly value={signupLink} /></label>
        <div className="chronicle-header-actions"><CopyButton value={signupLink} label="Copiar link" className="chronicle-button" />
          <a className="chronicle-button" href={`https://wa.me/?text=${encodeURIComponent(invite)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Compartilhar no WhatsApp</a></div>
      </> : <ErrorNote retry>O endereço de cadastro desta unidade está indisponível.</ErrorNote>}
    </section>}
    <section className="chronicle-widget cl-panel" aria-labelledby="store-registration-list">
      <div className="chronicle-widget-header"><div><h2 id="store-registration-list">Clientes cadastrados pelo link</h2><p>Use o contato registrado para convidar o cliente a preencher uma ficha de crédito.</p></div></div>
      {registrations.error ? <ErrorNote retry>Não foi possível carregar os cadastros desta unidade.</ErrorNote> : <>
        {!registrations.data?.length && <p className="ob-ghost">Nenhum cadastro confirmado nesta página.</p>}
        <ul className="customer-results">{registrations.data?.map((row) => {
          const phone = storeContactPhone(row.phone);
          return <li className="customer-result-row" key={row.id}>
            <span className="customer-result-icon"><UserRound size={16} aria-hidden /></span>
            <div className="min-w-0 [overflow-wrap:anywhere]"><strong>{row.full_name}</strong>
              <div>{row.cnpj ? `Pessoa jurídica · CNPJ ${formatCnpj(row.cnpj)}` : row.cpf ? `Pessoa física · CPF ${hideCpf(row.cpf)}` : "Pessoa física"}</div>
              <div>{row.email} · {row.phone}</div>
              <small>E-mail confirmado em {formatDateTime(row.created_at)}</small></div>
            {canOffer && creditLink && phone && <a className="chronicle-button" href={`https://wa.me/${phone}?text=${encodeURIComponent(offer)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Convidar para análise</a>}
          </li>;
        })}</ul>
        <ListPagination page={page} count={registrations.count ?? 0} pageSize={pageSize} href={(n) => n > 1 ? `/loja/clientes/cadastros?pagina=${n}` : "/loja/clientes/cadastros"} />
      </>}
    </section>
  </div>;
}
