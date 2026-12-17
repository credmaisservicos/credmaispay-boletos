import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import Link from "next/link";
import { BULK_IMPORT_MAX_ROWS, IMPORT_COLUMN_FIELDS, IMPORT_MAX_ROWS, type ImportKind } from "@/lib/store/import-file";
import { IMPORT_EXAMPLES, IMPORT_FIELDS_HELP, IMPORT_TEMPLATES } from "@/lib/store/import-guide";
import { NFE_IMPORT_PATH, NFE_MAX_FILES } from "@/lib/store/nfe-import";
import styles from "../../crediario-digital/site.module.css";

export const metadata: Metadata = {
  title: "Guia de importação por arquivo · CredCompras",
  description: "Modelos CSV e Excel, campos e passos para importar clientes PF, produtos e NF-e no painel da loja.",
};

const categories = [
  { kind: "customers", title: "Clientes pessoa física", slug: "clientes", panel: "/loja/clientes/importar", description: "Use CPF para localizar a ficha da unidade. A loja confirma a base legal antes de gerar a prévia." },
  { kind: "products", title: "Catálogo de produtos", slug: "produtos", panel: "/loja/produtos/importar", description: "O catálogo procura primeiro pelo SKU, depois pelo código de barras e, por fim, por nome e marca." },
] as const satisfies readonly { kind: ImportKind; title: string; slug: string; panel: string; description: string }[];

const corrections = [
  ["CPF ou código perdeu zeros", "No Excel, formate a coluna como Texto antes de preencher. Confira o valor na prévia."],
  ["Campo não reconhecido", "Em Ligar colunas, escolha o campo correto ou marque Ignorar coluna. Use Salvar modelo para repetir a configuração na unidade."],
  ["Identificador duplicado", "Mantenha uma linha por CPF ou produto em cada lote. Quando SKU e código de barras apontarem para itens diferentes, confira o catálogo antes de importar."],
  ["Dados de contato protegidos", "Mantenha o telefone e o e-mail atuais. Use a recuperação de contato da conta se precisar alterá-los."],
  ["Preço controlado pela Matriz", "Mantenha o preço atual na planilha. O modo padrão completa campos vazios e preserva preços já preenchidos."],
  ["Planilha com fórmulas ou mais de uma aba", "Cole os valores em uma aba de dados. Salve a versão para importação em .xlsx ou CSV."],
] as const;

export default function FileImportGuidePage() {
  return <div className={styles.site}>
    <header className={styles.top}>
      <Link href="/crediario-digital" aria-label="CredCompras, página inicial">
        <CredComprasIdentity size="md" />
      </Link>
      <Link href="/entrar" className={styles.secondary}>Painel da loja</Link>
    </header>
    <main className={`${styles.main} space-y-10 py-10 sm:py-14`}>
      <header className="max-w-3xl space-y-4">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Importar clientes e produtos</h1>
        <p className="text-lg leading-relaxed text-[var(--muted)]">Baixe um modelo, preencha os dados da sua unidade e confira a prévia antes de aplicar o lote.</p>
        <nav className={`${styles.actions} gap-y-1`} aria-label="Seções do guia">
          <a className={styles.secondary} href="#clientes">Clientes PF</a><a className={styles.secondary} href="#produtos">Produtos</a>
          <a className={styles.secondary} href="#nf-e">NF-e</a><a className={styles.secondary} href="#erros">Corrigir erros</a>
        </nav>
      </header>
      <section className="rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-7" aria-labelledby="como-importar">
        <h2 id="como-importar" className="mb-3 text-2xl font-semibold">Como importar</h2>
        <ol className="ml-5 list-decimal space-y-2 leading-relaxed">
          <li>Confira a unidade ativa e escolha o tipo de importação. Substitua todos os dados fictícios do modelo pelos dados que sua loja pode usar.</li>
          <li>Selecione CSV, Excel (.xlsx) ou JSON. Use até {IMPORT_MAX_ROWS} linhas e 256 KB. CSV aceita ponto e vírgula ou vírgula e texto em UTF-8 ou Latin-1.</li>
          <li>No CSV ou Excel, confira a ligação dos cabeçalhos em <strong>Ligar colunas</strong> e toque em <strong>Usar colunas</strong>.</li>
          <li>Gere a prévia e confira os campos que mudariam. O modo padrão cadastra novos registros e completa campos vazios. A opção <strong>Sobrescrever os campos informados</strong> altera também valores já preenchidos.</li>
          <li>Aplique apenas as linhas válidas. Use <strong>Baixar erros (CSV)</strong> para localizar as demais no arquivo original. As linhas de prévia ficam disponíveis por até 30 dias.</li>
        </ol>
        <p className="mt-4 leading-relaxed">Para arquivos de 501 a {BULK_IMPORT_MAX_ROWS.toLocaleString("pt-BR")} linhas, abra <strong>Importar de 501 a 20.000 linhas</strong> no painel. Depois de conferir e confirmar, acompanhe o progresso em <strong>Importações em segundo plano recentes</strong>. O painel avisa quando o lote terminar ou se precisar de atenção.</p>
      </section>
      {categories.map(({ kind, title, slug, description, panel }) => <section key={kind} id={slug} className="scroll-mt-4 space-y-4" aria-labelledby={`${slug}-titulo`}>
        <h2 id={`${slug}-titulo`} className="text-2xl font-semibold">{title}</h2><p className="text-[var(--muted)]">{description}</p>
        <div className={styles.actions}>
          <a className={styles.primary} href={IMPORT_TEMPLATES[kind].csv} download>Baixar modelo CSV</a>
          <a className={styles.secondary} href={IMPORT_TEMPLATES[kind].xlsx} download>Baixar modelo Excel</a>
          <Link className={styles.secondary} href={panel}>Abrir importação no painel</Link>
        </div>
        <details className="rounded-xl border border-[var(--line)] bg-white px-4 py-2" open>
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Dicionário de campos</summary>
          <dl className="divide-y divide-[var(--line)]">
            {Object.entries(IMPORT_FIELDS_HELP[kind]).map(([field, help]) => <div key={field} className="grid gap-1 py-3 sm:grid-cols-[minmax(13rem,1fr)_2fr] sm:gap-4">
              <dt className="font-medium">{IMPORT_COLUMN_FIELDS[kind][field]} <code className="block text-xs text-[var(--muted)]">{field}</code></dt><dd className="text-[var(--muted)]">{help}</dd>
            </div>)}
          </dl>
        </details>
        <details className="rounded-xl border border-[var(--line)] bg-white px-4 py-2">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Exemplo em JSON</summary>
          <pre className="overflow-x-auto rounded-lg bg-slate-100 p-4 text-sm"><code>{JSON.stringify(IMPORT_EXAMPLES[kind], null, 2)}</code></pre>
        </details>
      </section>)}
      <section id="nf-e" className="scroll-mt-4 space-y-3" aria-labelledby="nfe-titulo">
        <h2 id="nfe-titulo" className="text-2xl font-semibold">Importar produtos de NF-e</h2>
        <p>Na importação de produtos, escolha <strong>Importar NF-e</strong>. Selecione até {NFE_MAX_FILES} XML de compra, com até {IMPORT_MAX_ROWS} itens e 4 MB no total. Use o XML do modelo 55, versão 4.00.</p>
        <p>Informe a margem sobre o preço de venda para este lote. A sugestão parte do valor unitário comercial do XML. A prévia mostra nome, GTIN quando disponível, NCM, unidade, quantidade e custo.</p>
        <p>Quem tem permissão de movimentar estoque pode registrar a entrada com quantidade inteira e unidade compatível. O painel confere se o mesmo item da nota já entrou no estoque da unidade.</p>
        <div className={styles.actions}><Link className={styles.secondary} href={NFE_IMPORT_PATH}>Abrir importação por NF-e</Link>
          <a className={styles.secondary} href="https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/NFe_NFCe/Leiaute.html">Leiaute oficial da NF-e</a></div>
      </section>
      <section id="erros" className="scroll-mt-4 space-y-3" aria-labelledby="erros-titulo">
        <h2 id="erros-titulo" className="text-2xl font-semibold">Corrigir erros comuns</h2>
        <dl className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-white px-4">
          {corrections.map(([problem, solution]) => <div key={problem} className="space-y-1 py-4"><dt className="font-semibold">{problem}</dt><dd className="text-[var(--muted)]">{solution}</dd></div>)}
        </dl>
      </section>
    </main>
  </div>;
}
