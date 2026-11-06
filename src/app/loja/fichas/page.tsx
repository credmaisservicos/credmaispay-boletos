import { ActionMenu } from "@/components/action-menu";
import Link from "next/link";
import { Camera, ClipboardList, Megaphone } from "lucide-react";
import { restorePreApplication } from "@/app/actions/store-edits";
import { setPreApplicationStatus } from "@/app/actions/store-tools";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireStore } from "@/lib/store/context";
import { formatCents, formatCpf, formatDateTime } from "@/lib/ui/labels";

type PreApplication = { id: string; status: string; full_name: string; cpf: string; phone: string; product: string | null; amount_cents: number | null; created_at: string; upload_session_id: string | null; source: string | null; preferred_visit: string | null };

/** Day N days ago (YYYY-MM-DD). */
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** Where the form came from, in plain words (the link's ?ref= is free text chosen by the store). */
const sourceLabel = (source: string) => ({ equipe_rua: "equipe de rua", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", qr: "cartaz (QR code)", cartaz: "cartaz" } as Record<string, string>)[source] ?? source.replace(/[-_]/g, " ");

const STATUS: Record<string, { label: string; tone: string }> = {
  new: { label: "Nova", tone: "status-pending" }, opened: { label: "Em atendimento", tone: "status-review" },
  converted: { label: "Virou solicitação", tone: "status-approved" }, discarded: { label: "Descartada", tone: "status-cancelled" },
};

/** Forms filled by customers on the store's public page (data + document photos). */
export default async function StoreSelfServiceFormsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; erro?: string; restaurada?: string }> }) {
  const { client, storeId, storeName } = await requireStore();
  const params = await searchParams;
  const filter = ["abertas", "todas", "descartadas"].includes(params.filtro ?? "") ? params.filtro! : "abertas";
  const page = Math.max(1,Math.floor(Number(params.pagina)) || 1);
  const PAGE = 50;
  let query = client.from("pre_applications").select("id, status, full_name, cpf, phone, product, amount_cents, created_at, upload_session_id, source, preferred_visit", {count:"exact"}).eq("store_id", storeId).order("created_at", { ascending: false }).order("id").range((page-1)*PAGE,page*PAGE-1);
  if (filter === "abertas") query = query.in("status", ["new", "opened"]);
  if (filter === "descartadas") query = query.eq("status", "discarded");
  const [{ data, error, count }, { data: visitRows }] = await Promise.all([
    query,
    client.from("store_page_visits").select("source, visits").gte("day", daysAgo(30)),
  ]);
  const rows = (data ?? []) as PreApplication[];
  const pages = Math.max(1,Math.ceil((count ?? 0)/PAGE));
  const pageLink = (n:number) => `/loja/fichas?${new URLSearchParams({filtro:filter,pagina:String(n)})}`;
  const visits = new Map<string, number>();
  for (const row of visitRows ?? []) visits.set(row.source || "direto", (visits.get(row.source || "direto") ?? 0) + Number(row.visits));
  const totalVisits = [...visits.values()].reduce((sum, value) => sum + value, 0);
  const sessions = rows.flatMap((row) => row.upload_session_id ? [row.upload_session_id] : []);
  const cpfs = [...new Set(rows.map((row) => row.cpf))];
  const [{ data: files }, { data: customers }, { data: referrals }] = await Promise.all([
    sessions.length ? client.from("upload_session_files").select("session_id, slot").in("session_id", sessions) : Promise.resolve({ data: [] as { session_id: string; slot: string }[] }),
    cpfs.length ? client.from("customers").select("id, cpf").in("cpf", cpfs) : Promise.resolve({ data: [] as { id: string; cpf: string }[] }),
    rows.length ? client.from("referrals").select("pre_application_id, referrer_first_name").in("pre_application_id", rows.map((row) => row.id)) : Promise.resolve({ data: [] as { pre_application_id: string; referrer_first_name: string }[] }),
  ]);
  const referrerOf = new Map((referrals ?? []).map((row) => [row.pre_application_id, row.referrer_first_name]));
  const photoSlots = new Map<string, Set<string>>();
  for (const file of files ?? []) {
    const slots = photoSlots.get(file.session_id) ?? new Set<string>();
    slots.add(file.slot);
    photoSlots.set(file.session_id, slots);
  }
  // A form becomes "converted" once this CPF has an application sent after the form was received.
  const customerIds = (customers ?? []).map((row) => row.id);
  const { data: applications } = customerIds.length
    ? await client.from("applications").select("id, customer_id, submitted_at").in("customer_id", customerIds).not("submitted_at", "is", null)
    : { data: [] as { id: string; customer_id: string; submitted_at: string }[] };
  const cpfOfCustomer = new Map((customers ?? []).map((row) => [row.id, row.cpf]));
  const applicationFor = (row: PreApplication) => (applications ?? []).find((app) => cpfOfCustomer.get(app.customer_id) === row.cpf && app.submitted_at >= row.created_at);

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Área da loja</p><h1>Fichas recebidas</h1><p>Clientes que preencheram a ficha pelo link da loja. Abra, confira e envie para análise.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/divulgacao"><Megaphone size={14} /> Link e cartaz da loja</Link></div>
    </div>
    {params.erro && <ErrorNote>Não foi possível atualizar a ficha.</ErrorNote>}
    {params.restaurada && <div className="info-banner" role="status">Ficha restaurada. Ela voltou para “Para atender”.</div>}
    <p className="status-explainer mb-3">Últimos 30 dias: <strong>{totalVisits}</strong> visita(s) à sua ficha online{visits.size ? ` (${[...visits.entries()].sort((a, b) => b[1] - a[1]).map(([source, count]) => `${source}: ${count}`).join(" · ")})` : ""}. Crie links com origem em Link e cartaz (ex.: por vendedor ou por material).</p>
    <FilterChips active={filter} items={[{ key: "abertas", label: "Para atender", href: "/loja/fichas" }, { key: "todas", label: "Todas", href: "/loja/fichas?filtro=todas" }, { key: "descartadas", label: "Descartadas", href: "/loja/fichas?filtro=descartadas" }]} />
    {error && <ErrorNote>Não foi possível carregar as fichas.</ErrorNote>}
    {!error && rows.length === 0 && <div className="empty-state"><ClipboardList size={20} /><p>Nenhuma ficha {filter === "abertas" ? "para atender" : "recebida"}. Divulgue o link da loja para os clientes preencherem de casa.</p><Link className="button-primary" href="/loja/divulgacao">Ver link e cartaz</Link></div>}
    <div className="grid gap-3">{rows.map((row) => {
      const application = applicationFor(row);
      const status = application && row.status !== "discarded" ? STATUS.converted : STATUS[row.status];
      const photos = row.upload_session_id ? photoSlots.get(row.upload_session_id)?.size ?? 0 : 0;
      const phone = row.phone.replace(/\D/g, "");
      return <section key={row.id} className="detail-card">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h2>{row.full_name}</h2><p className="mt-1 text-[12px] text-muted">CPF {formatCpf(row.cpf)} · {formatDateTime(row.created_at)}{row.product ? ` · ${row.product}` : ""}{row.amount_cents ? ` · ${formatCents(Number(row.amount_cents))}` : ""}</p></div>
          <span className="inline-actions">{referrerOf.has(row.id) && <span className="status-pill status-review" title={`Indicação de ${referrerOf.get(row.id)}`}>Indicação</span>}<span className={`status-pill ${status.tone}`}>{status.label}</span></span>
        </div>
        {(row.source || row.preferred_visit) && <p className="mt-1 text-[12px] text-muted">{row.source ? `Veio por: ${sourceLabel(row.source)}` : ""}{row.source && row.preferred_visit ? " · " : ""}{row.preferred_visit ? `Quer ir à loja: ${row.preferred_visit}` : ""}</p>}
        <p className="mt-2 text-[12px]"><Camera size={13} className="mr-1 inline" />{photos ? `${photos} de 6 fotos de documento enviadas${photos < 4 ? " (faltam documentos: peça pelo WhatsApp ou na loja)" : ""}` : "O cliente ainda não enviou fotos dos documentos: peça pelo WhatsApp ou tire na loja ao abrir a solicitação"}</p>
        <div className="inline-actions mt-3">
          {application ? <Link className="button-primary" href={`/loja/solicitacoes/${application.id}`}>Ver solicitação</Link>
            : row.status !== "discarded" && <form action={setPreApplicationStatus}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="status" value="opened" /><button className="button-primary" type="submit">Abrir na nova solicitação</button></form>}
          <ActionMenu title="Ações da ficha">{phone.length >= 10 && <a className="button-secondary" href={`https://wa.me/55${phone}?text=${encodeURIComponent(`Olá, ${row.full_name.split(" ")[0]}! Aqui é da ${storeName}. Recebemos sua ficha do crediário. ${photos ? "Quando pode vir à loja para concluirmos?" : "Para seguir, precisamos das fotos dos documentos (RG ou CNH, comprovante de endereço e de renda). Pode mandar por aqui ou trazer na loja?"}`)}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>}
          {!application && row.status !== "discarded" && <details><summary className="button-secondary cursor-pointer">Descartar</summary><form action={setPreApplicationStatus} className="mt-2"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="status" value="discarded" /><button className="button-secondary" type="submit">Confirmar: descartar a ficha de {row.full_name.split(" ")[0]}</button></form></details>}
          {row.status === "discarded" && <form action={restorePreApplication}><input type="hidden" name="id" value={row.id} /><button className="button-secondary" type="submit">Restaurar</button></form>}</ActionMenu>
        </div>
      </section>;
    })}</div>
    {pages > 1 && <nav className="audit-pager" aria-label="Páginas das fichas">{page > 1 ? <Link className="button-secondary" href={pageLink(page-1)}>Anterior</Link> : <span/>}<span>Página {page} de {pages} · {count} ficha(s)</span>{page < pages ? <Link className="button-secondary" href={pageLink(page+1)}>Próxima</Link> : <span/>}</nav>}
  </div>;
}
