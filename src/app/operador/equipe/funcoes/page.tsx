import Link from "next/link";
import { z } from "zod";
import { AdminAlert, AdminEmpty, AdminHeading, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { OPERATOR_FUNCTION_LABELS } from "@/lib/operator/function-roles";
import { isPreviewMode } from "@/lib/preview/client";
import { changeOperatorFunction, inviteOperatorFunction } from "./actions";

const teamSchema = z.array(z.object({ user_id: z.uuid(), email: z.string(), operator_function: z.enum(["collection", "support", "auditor"]), active: z.boolean() }));
const errors: Record<string, string> = {
  dados: "Confira o e-mail e a função.", vinculo: "Esta conta já está vinculada a outro painel ou perfil. Use outra conta.",
  convite: "Não foi possível conceder o acesso. Confira os dados e tente novamente.", alteracao: "Não foi possível alterar o acesso.", previa: "A prévia não altera os acessos.",
};
function FunctionOptions() { return Object.entries(OPERATOR_FUNCTION_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>); }

export default async function OperatorFunctionTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const data = preview ? null : await client.rpc("operator_function_team");
  const team = teamSchema.safeParse(data?.data);
  return <AdminScreen>
    <AdminHeading eyebrow="Equipe · Permissões" title="Acessos por função" description="Convide pessoas para cobranças, suporte às lojas ou consulta de auditoria." actions={<Link className="a2-button" href="/operador/equipe">Voltar à equipe</Link>} />
    {params.salvo === "1" && <AdminAlert tone="success">Acesso atualizado.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{Object.hasOwn(errors, params.erro) ? errors[params.erro] : errors.alteracao}</AdminAlert>}
    <AdminPanel title="Adicionar pessoa" description="O convite usa o e-mail informado e concede somente a função selecionada.">
      {preview ? <AdminAlert tone="info">Entre na conta da operação para gerenciar os acessos.</AdminAlert> : <form action={inviteOperatorFunction} className="a2-filter-form">
        <label className="a2-field" htmlFor="function-email"><span>E-mail</span><input id="function-email" type="email" name="email" autoComplete="email" maxLength={254} required /></label>
        <label className="a2-field" htmlFor="function-role"><span>Função</span><select id="function-role" name="funcao"><FunctionOptions /></select></label>
        <button className="a2-button is-primary" type="submit">Enviar convite</button>
      </form>}
      <p className="a2-muted">Cobrança registra contatos e promessas. Atendimento responde chamados operacionais. Auditoria consulta eventos e documentos.</p>
    </AdminPanel>
    {!preview && <AdminPanel title="Equipe por função" description={team.success ? `${team.data.length} conta(s) com acesso por função.` : "A lista mostra os acessos vinculados a estas funções."}>
      {!team.success ? <AdminAlert tone="danger">Não foi possível consultar a equipe.</AdminAlert> : team.data.length === 0 ? <AdminEmpty title="Nenhuma pessoa com acesso por função" /> : <AdminTable label="Equipe com acesso por função"><thead><tr><th>Pessoa</th><th>Função</th><th>Acesso</th><th>Salvar</th></tr></thead><tbody>{team.data.map((member) => <tr key={member.user_id}>
        <td>{member.email}</td><td colSpan={3}><form action={changeOperatorFunction} className="a2-row-edit"><input type="hidden" name="user_id" value={member.user_id} />
          <label className="a2-field"><span className="screen-reader-only">Função de {member.email}</span><select name="funcao" defaultValue={member.operator_function}><FunctionOptions /></select></label>
          <label className="a2-field"><span className="screen-reader-only">Situação do acesso de {member.email}</span><select name="ativo" defaultValue={member.active ? "sim" : "nao"}><option value="sim">Ativo</option><option value="nao">Desativado</option></select></label>
          <button className="a2-button" type="submit">Salvar acesso</button>
        </form></td>
      </tr>)}</tbody></AdminTable>}
    </AdminPanel>}
  </AdminScreen>;
}
