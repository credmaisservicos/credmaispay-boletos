import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import Link from "next/link";
import { API_COLLECTION_PATH, API_PDF_PATH, apiExample, apiGuideSections, webhookGuide } from "@/lib/store/api-guide";
import { API_CONTRACT_PATH, API_VERSION, apiOperations } from "@/lib/store/api-openapi";
import styles from "../crediario-digital/site.module.css";
import "./developers.css";

export const metadata: Metadata = {
  title: "Documentação da API · CredCompras",
  description: "Autenticação, consultas e importações por unidade no crediário CredCompras.",
  robots: { index: true, follow: true },
  alternates: { canonical: "/desenvolvedores" },
};

export default function DeveloperGuidePage() {
  return <div className={`${styles.site} api-developer-page`}>
    <header className={`${styles.top} api-guide-controls`}>
      <Link href="/" aria-label="CredCompras, página inicial">
        <CredComprasIdentity size="md" />
      </Link>
      <nav className="api-guide-controls" aria-label="Atalhos públicos e da integração">
        <Link href="/loja/integracoes" className={styles.secondary}>Chaves da unidade</Link>
        <Link href="/termos" className={styles.secondary}>Termos de uso</Link>
        <Link href="/privacidade" className={styles.secondary}>Privacidade e LGPD</Link>
      </nav>
    </header>
    <main className={`${styles.main} space-y-10 py-10 sm:py-14`}>
      <header className="max-w-3xl space-y-4">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">API CredCompras</h1>
        <p className="text-lg leading-relaxed text-[var(--muted)]">Versão {API_VERSION}. Consulte o catálogo, vendas e antecipações ou importe produtos e clientes na unidade autorizada.</p>
        <nav aria-label="Formatos da documentação" className={`${styles.actions} api-guide-controls`}>
          <a className={styles.primary} href={API_CONTRACT_PATH}>OpenAPI</a>
          <a className={styles.secondary} href={API_PDF_PATH} download>Baixar PDF</a>
          <a className={styles.secondary} href={API_COLLECTION_PATH} download>Baixar coleção</a>
          <Link className={styles.secondary} href="/desenvolvedores/importacao">Importação por arquivo</Link>
          <a className={styles.secondary} href="#webhooks">Webhooks</a>
        </nav>
      </header>
      <section className="grid gap-4 md:grid-cols-2" aria-label="Orientações de integração">
        {apiGuideSections.map(section => <div key={section.title} className="rounded-2xl border border-[var(--line)] bg-white p-5">
          <h2 className="text-xl font-semibold">{section.title}</h2>
          {section.paragraphs.map(text => <p className="mt-2 leading-relaxed text-[var(--muted)]" key={text}>{text}</p>)}
        </div>)}
      </section>
      <section aria-labelledby="operacoes-api" className="space-y-4">
        <h2 id="operacoes-api" className="text-2xl font-semibold">Operações</h2>
        <nav className={`${styles.actions} api-guide-controls`} aria-label="Operações disponíveis">
          {apiOperations.map(operation => <a className={styles.secondary} key={operation.id} href={`#${operation.id}`}>{operation.name}</a>)}
        </nav>
        {apiOperations.map(operation => {
          const example = apiExample(operation);
          return <article id={operation.id} key={operation.id} className="api-guide-operation min-w-0 space-y-3 rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-6">
            <h3 className="text-xl font-semibold">{operation.name}</h3>
            <p className="break-all font-mono text-sm"><strong>{example.method}</strong> {operation.path}</p>
            <p className="text-[var(--muted)]">{operation.description} Escopo <code>{operation.scope}</code>.</p>
            <div className="grid min-w-0 gap-3 lg:grid-cols-2">
              {[{ label: "curl", body: example.curl }, { label: "JavaScript", body: example.javascript }].map(code => <div key={code.label} className="min-w-0">
                <h4 className="mb-1 font-medium">{code.label}</h4>
                <pre className="api-guide-code rounded-xl bg-[var(--surface-2)] p-3 text-sm"><code>{code.body}</code></pre>
              </div>)}
            </div>
            <h4 className="font-medium">Resposta de exemplo</h4>
            <pre className="api-guide-code rounded-xl bg-[var(--surface-2)] p-3 text-sm"><code>{JSON.stringify(operation.responseExample, null, 2)}</code></pre>
          </article>;
        })}
      </section>
      <section className="api-guide-operation min-w-0 space-y-3 rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-6" aria-labelledby="webhooks">
        <h2 id="webhooks" className="text-2xl font-semibold">Webhooks de saída</h2>
        {webhookGuide.paragraphs.map(text => <p className="leading-relaxed text-[var(--muted)]" key={text}>{text}</p>)}
        <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Eventos de saída">
          {webhookGuide.types.map(type => <li key={type}><code>{type}</code></li>)}
        </ul>
        <h3 className="font-medium">Evento de exemplo</h3>
        <pre className="api-guide-code rounded-xl bg-[var(--surface-2)] p-3 text-sm"><code>{JSON.stringify(webhookGuide.example, null, 2)}</code></pre>
        <h3 className="font-medium">Verificação em JavaScript</h3>
        <pre className="api-guide-code rounded-xl bg-[var(--surface-2)] p-3 text-sm"><code>{webhookGuide.verification}</code></pre>
      </section>
    </main>
  </div>;
}
