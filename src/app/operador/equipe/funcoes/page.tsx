import Link from "next/link";
import { z } from "zod";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { OPERATOR_FUNCTION_LABELS } from "@/lib/operator/function-roles";
import { isPreviewMode } from "@/lib/preview/client";
import { changeOperatorFunction, inviteOperatorFunction } from "./actions";

const teamSchema = z.array(z.object({ user_id: z.uuid(), email: z.string(), operator_function: z.enum(["collection", "support", "auditor"]), active: z.boolean() }));
const errors: Record<string, string> = {
  dados: "Confira o e-mail e a função.", vinculo: "Esta conta já está vinculada a outro painel ou papel. Use outra conta.",
  convite: "Não foi possível conceder o acesso agora. Confira os dados e tente novamente.",
  alteracao: "Não foi possível alterar o acesso.", previa: "A prévia não altera os acessos.",
};

export default async function OperatorFunctionTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const data = preview ? null : await client.rpc("operator_function_team");
  const team = teamSchema.safeParse(data?.data);
  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Equipe</p><h1>Acessos por função</h1></div><Link className="ob-chip" href="/operador/equipe">Voltar à equipe</Link></header>
    {params.salvo === "1" && <p className="info-banner" role="status">Acesso atualizado.</p>}
    {params.erro && <ErrorNote>{Object.hasOwn(errors, params.erro) ? errors[params.erro] : errors.alteracao}</ErrorNote>}
    <section className="ob-card"><h2>Adicionar pessoa</h2><p>Cobrança registra contatos e promessas. Atendimento responde chamados operacionais. Auditoria consulta eventos e documentos.</p>
      {preview ? <p className="ob-quiet">Entre na conta da operação para gerenciar os acessos.</p> : <form action={inviteOperatorFunction} className="decision-form">
        <label>E-mail<input type="email" name="email" autoComplete="email" maxLength={254} required /></label>
        <label>Função<select name="funcao"><RoleOptions /></select></label>
        <PendingSubmit className="button-primary">Convidar</PendingSubmit>
      </form>}
    </section>
    {!preview && <section className="ob-card"><h2>Equipe por função</h2>
      {!team.success ? <ErrorNote retry>Não foi possível consultar a equipe.</ErrorNote> : team.data.length === 0 ? <p className="ob-ghost">Nenhuma pessoa com acesso por função.</p> :
        <ul className="ob-list">{team.data.map(member => <li key={member.user_id}><section>
          <strong>{member.email}</strong>
          <form action={changeOperatorFunction} className="decision-form">
            <input type="hidden" name="user_id" value={member.user_id} />
            <label>Função<select name="funcao" defaultValue={member.operator_function}><RoleOptions /></select></label>
            <label>Acesso<select name="ativo" defaultValue={member.active ? "sim" : "nao"}><option value="sim">Ativo</option><option value="nao">Desativado</option></select></label>
            <PendingSubmit className="button-secondary">Salvar acesso</PendingSubmit>
          </form>
        </section></li>)}</ul>}
    </section>}
  </div>;
}

function RoleOptions() {
  return Object.entries(OPERATOR_FUNCTION_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>);
}
