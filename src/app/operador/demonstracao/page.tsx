import { MessageCircle } from "lucide-react";
import { createDemoLink } from "@/app/actions/demo";
import { AdminCopyButton } from "@/components/operator/admin-copy-button";
import { AdminAlert, AdminEmpty, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { requireOperator } from "@/lib/operator/context";
import { DEMO_LINK_DAYS, demoTokenSecondsLeft } from "@/lib/preview/demo-link";
import { formatDateTime } from "@/lib/ui/labels";

const TILES = ["Início da loja", "Cadastro de cliente", "Venda e contrato", "Antecipações" ];

export default async function DemoLinkPage({ searchParams }: { searchParams: Promise<{ link?: string; erro?: string }> }) {
  await requireOperator();
  const params = await searchParams;
  const remainingSeconds = demoTokenSecondsLeft(params.link);
  const host = process.env.STORE_HOST ?? "crediario.sejacredmais.com";
  const url = remainingSeconds ? `https://${host}/previa?link=${params.link}` : null;
  const message = url ? `Olá! Veja como funciona o crediário CredMaisPay para a sua loja. É uma demonstração com dados fictícios: ${url}` : "";
  const hoursLeft = Math.floor(remainingSeconds / 3600);
  const expires = url ? formatDateTime(new Date(Number(params.link?.split(".")[0]) * 1000).toISOString()) : null;

  return <AdminScreen width="readable">
    <AdminHeading title="Link de demonstração" description="Envie um acesso temporário ao painel da loja com dados fictícios e operações desativadas." />
    {params.erro && <AdminAlert tone="danger">Não foi possível gerar o link agora. Tente novamente.</AdminAlert>}
    {params.link && !url && <AdminAlert tone="warning">O link expirou ou é inválido. Gere outro para continuar.</AdminAlert>}
    <AdminPanel title="1. Escolher validade" description="O acesso expira automaticamente ao final do período.">
      <form action={createDemoLink} className="a2-option-row">{DEMO_LINK_DAYS.map((days) => <AdminSubmit key={days} className={days === 3 ? "" : "is-secondary"} name="days" value={days}>{`Válido por ${days} ${days === 1 ? "dia" : "dias"}`}</AdminSubmit>)}</form>
      <p className="a2-helptext">Para revogar os links ativos, o administrador troca a chave da demonstração.</p>
    </AdminPanel>
    <AdminPanel title="2. Compartilhar acesso" description={expires ? `Válido até ${expires}${hoursLeft ? ` · restam cerca de ${hoursLeft >= 24 ? `${Math.floor(hoursLeft / 24)} dia(s)` : `${hoursLeft} h`}` : ""}.` : "Gere o link para copiar ou enviar à loja."}>
      {url ? <>
        <label className="a2-field"><span>Link temporário</span><input readOnly value={url} /></label>
        <div className="a2-option-row"><AdminCopyButton value={url} /><a className="a2-button is-secondary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><MessageCircle size={15} /> Enviar pelo WhatsApp</a><a className="a2-text-link" href={url} target="_blank" rel="noreferrer">Abrir prévia</a></div>
        <blockquote className="a2-demo-message">{message}</blockquote>
      </> : <AdminEmpty title="Nenhum link ativo" description="Escolha uma validade acima para gerar um acesso de demonstração." />}
    </AdminPanel>
    <AdminPanel title="O que a loja vai ver">
      <ul className="a2-demo-contents">{TILES.map((tile) => <li key={tile}>{tile}</li>)}</ul>
      <p className="a2-helptext">A faixa de demonstração fica visível durante o acesso. Nenhum dado real é exibido ou gravado.</p>
    </AdminPanel>
  </AdminScreen>;
}
