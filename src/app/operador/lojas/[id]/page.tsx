import "./operator-store-detail.css";
import { AdminBadge, AdminHeading, AdminScreen } from "@/components/operator/admin-ui";
import Link from "next/link";
import { ArrowLeft, MessageCircle, Phone } from "lucide-react";
import { operatorCan } from "@/lib/operator/permissions";
import { type OperatorStoreDetailQuery } from "@/lib/operator/load-store";
import { storeDirectoryHref } from "@/lib/operator/store-directory.mjs";
import { StoreCustomers } from "./store-customers";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import { loadStoreView } from "./store-view";
import { OverviewTab } from "./overview-tab";
import { HistoryTab } from "./history-tab";
import { ConfigAccess } from "./config-access";
import { ConfigNetwork } from "./config-network";
import { ConfigTerms } from "./config-terms";
import { ConfigAccount } from "./config-account";

export default async function OperatorStoreDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<OperatorStoreDetailQuery>;
}) {
  const view = await loadStoreView({
    params,
    searchParams,
  });
  const {
    context,
    client,
    store,
    query,
    blocked,
    parentStore,
    registration,
    canAdmin,
    tab,
    errorMessage,
    customerPage,
    voltar,
    tabHref,
    parentHref,
    contactPhone,
    statusLabel,
    storeLocation,
  } = view;
  return (
    <AdminScreen>
      <div className="osd-page">
        <AdminHeading
          eyebrow={`Loja · ${store.slug}`}
          title={store.name}
          description={`${statusLabel}${storeLocation ? ` · ${storeLocation}` : ""}`}
          actions={
            <div className="head-actions osd-actions">
              {parentStore && parentHref && (
                <Link className="a2-button is-secondary" href={parentHref}>
                  Matriz: {parentStore.name}
                </Link>
              )}
              <details className="osd-contact">
                <summary className="a2-button is-secondary">Contato</summary>
                <div>
                  <strong>{registration?.responsible_name ?? "Responsável não informado"}</strong>
                  {contactPhone ? (
                    <span>
                      <a href={`tel:+${contactPhone}`}>
                        <Phone size={14} aria-hidden="true" /> Ligar
                      </a>
                      <a href={`https://wa.me/${contactPhone}`} target="_blank" rel="noreferrer">
                        <MessageCircle size={14} aria-hidden="true" /> WhatsApp
                      </a>
                    </span>
                  ) : (
                    <small>Sem celular cadastrado</small>
                  )}
                  <Link href={`/operador/suporte?loja=${store.id}#novo`}>Abrir chamado</Link>
                </div>
              </details>
              <Link className="a2-button is-secondary" href={storeDirectoryHref(voltar, store.id)}>
                <ArrowLeft size={15} aria-hidden="true" /> Voltar às lojas
              </Link>
            </div>
          }
        />
        <div className="osd-status">
          <AdminBadge tone={!store.active || blocked === true ? "danger" : "success"}>{statusLabel}</AdminBadge>
          {registration?.responsible_name && <span>Responsável: {registration.responsible_name}</span>}
          {registration?.email && <span>{registration.email}</span>}
        </div>
        <nav className="osd-tabs" aria-label="Seções da loja">
          {(
            [
              ["visao", "Visão geral"],
              ["clientes", "Clientes"],
              ["historico", "Histórico"],
              ["config", "Configurações"],
            ] as const
          ).map(([name, label]) => (
            <Link key={name} href={tabHref(name)} aria-current={tab === name ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        {query.erro === "documento" && (
          <div className="form-error" role="alert">
            Loja desativada. A exclusão do cartão CNPJ ainda precisa ser confirmada; refaça a limpeza em{" "}
            <Link className="font-bold underline" href="/operador/lojas/cadastros">
              Cadastros de lojas
            </Link>
            .
          </div>
        )}
        {query.criada && query.convite && (
          <div className="info-banner" role="status">
            Loja aprovada e acesso vinculado. O responsável entra com o e-mail do cadastro. No primeiro acesso, use o convite para criar a
            senha.{" "}
            {query.pix === "1" ? (
              "A chave Pix informada no cadastro já é a conta de recebimento das antecipações."
            ) : (
              <>
                Confira a{" "}
                <a className="underline" href={`${tabHref("config")}#conta`}>
                  conta de recebimento das antecipações
                </a>
                .
              </>
            )}
          </div>
        )}
        {query.pix === "erro" && (
          <div className="form-error" role="alert">
            A chave Pix do cadastro não foi aceita como conta de recebimento. Confira e cadastre em Configurações.
          </div>
        )}
        {query.pix === "pendente" && (
          <div className="form-error" role="alert">
            A titularidade da chave Pix do cadastro ficou pendente. O recebimento por essa chave ainda está indisponível.
          </div>
        )}
        {query.criada && query.unidade && (
          <div className="info-banner" role="status">
            Unidade aprovada e vinculada ao acesso do dono, sem convite novo.{" "}
            {query.pix === "1"
              ? "A chave Pix do cadastro já é a conta de recebimento."
              : "Cadastre a conta de recebimento das antecipações."}{" "}
            A cobrança (taxa de adesão e mensalidade) segue a data de início desta unidade, sem alterar as outras.
          </div>
        )}
        {query.criada && !query.convite && !query.unidade && (
          <div className="info-banner" role="status">
            Loja cadastrada. Confira o{" "}
            <a className="underline" href="#convite-do-cadastro">
              acesso do responsável cadastrado
            </a>
            {query.pix !== "1" && (
              <>
                {" "}
                e a{" "}
                <a className="underline" href="#conta">
                  conta de recebimento
                </a>
              </>
            )}
            .
          </div>
        )}
        {query.convite && !query.criada && (
          <div className="info-banner" role="status">
            Acesso atribuído. Se a pessoa ainda não tinha conta ou ainda não aceitou o convite anterior, ela recebe um e-mail de convite
            para criar a senha.
          </div>
        )}
        {query.loja && <div className="info-banner">Status da loja atualizado.</div>}
        {query.usuario && <div className="info-banner">Acesso do usuário atualizado.</div>}
        {query.cadastro && (
          <div className="info-banner" role="status">
            Cadastro da loja atualizado.
          </div>
        )}
        {query.desbloqueio && (
          <div className="info-banner" role="status">
            {query.desbloqueio === "fim"
              ? "Desbloqueio temporário encerrado."
              : "Loja desbloqueada temporariamente. Ela volta a operar até a data informada."}
          </div>
        )}
        {query.notas && (
          <div className="info-banner" role="status">
            Notas internas salvas.
          </div>
        )}
        {query.erro === "desbloqueio" && (
          <div className="form-error" role="alert">
            Informe uma data entre hoje e 30 dias e o motivo do desbloqueio.
          </div>
        )}
        <OverviewTab view={view} />
        {tab === "clientes" && (
          <section className="osd-card">
            <StoreCustomers
              client={client}
              canReadCpf={operatorCan(context.membership.operator_role, "credit")}
              storeId={store.id}
              search={searchTerm(query, "q", 80)}
              page={customerPage}
              voltar={voltar}
            />
          </section>
        )}
        <HistoryTab view={view} />
        {errorMessage && query.erro !== "repasse" && (
          <div className="form-error mb-4" role="alert">
            {errorMessage}
          </div>
        )}
        {query.condicoes && (
          <div className="info-banner" role="status">
            Condições da loja salvas. A comissão vale para as próximas vendas; a mensalidade, a partir de hoje.
          </div>
        )}
        {query.comissao_preco && (
          <div className="info-banner" role="status">
            Opção de comissão no preço do cliente atualizada. Vale para as próximas solicitações.
          </div>
        )}
        {query.erro === "comissao-preco" && (
          <div className="form-error mb-4" role="alert">
            Não foi possível mudar a comissão no preço do cliente. Confirme a verificação em duas etapas e tente de novo.
          </div>
        )}
        {query.erro === "condicoes" && (
          <div className="form-error mb-4" role="alert">
            Confira a comissão (0% a 100%, até duas casas) e a mensalidade em reais. Deixe vazio para usar o padrão.
          </div>
        )}
        {query.sessoes && (
          <div className="info-banner" role="status">
            Sessões encerradas. A pessoa precisa entrar de novo em até cerca de 1 hora (o acesso já aberto vale até expirar).
          </div>
        )}
        {query.erro === "sessoes" && (
          <div className="form-error mb-4" role="alert">
            Não foi possível encerrar as sessões.
          </div>
        )}

        {tab === "config" && (
          <>
            <nav className="osd-links fc-jump" aria-label="Ir para a seção">
              {(
                [
                  ["conta", "Conta de recebimento"],
                  ["condicoes", "Condições"],
                  ["carteira", "Teto da carteira"],
                  ["mensalidade", "Mensalidade"],
                  ["usuarios", "Usuários"],
                  ["cadastro", "Dados cadastrais"],
                  ["credenciamento", "Credenciamento"],
                  ["filiais", "Acessos externos"],
                  ["notas", "Notas"],
                  ["status", "Status"],
                ] as const
              )
                .filter(([anchor]) => anchor !== "carteira" || canAdmin)
                .map(([anchor, label]) => (
                  <a key={anchor} className="a2-button is-secondary" href={`#${anchor}`}>
                    {label}
                  </a>
                ))}
            </nav>
            <div className="detail-main store-detail-layout fc-config">
              <div className="grid gap-3">
                <ConfigAccess view={view} />
                <ConfigNetwork view={view} />
              </div>

              <aside className="grid gap-3">
                <ConfigTerms view={view} />
                <ConfigAccount view={view} />
              </aside>
            </div>
          </>
        )}
      </div>
    </AdminScreen>
  );
}
