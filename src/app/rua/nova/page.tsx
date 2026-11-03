import Link from "next/link";
import { Camera, CheckCircle2 } from "lucide-react";
import { submitFieldForm } from "@/app/actions/field";
import { requireRole } from "@/lib/auth/access";
import { CepInput } from "./cep-input";

const ERRORS: Record<string, string> = {
  full_name: "Escreva o nome completo (nome e sobrenome).", cpf: "Confira o CPF.", phone: "Confira o celular com DDD.", email: "Confira o e-mail.",
  birth_date: "Confira a data de nascimento.", store: "Escolha a loja.", consent: "O cliente precisa autorizar o uso dos dados.",
  invalid_cpf: "CPF inválido.", store_not_found: "Loja não encontrada ou inativa.", too_many: "Muitas fichas seguidas. Espere um pouco e tente de novo.",
};

/** Field agent fills the credit form with the customer and sends it to a partner store. */
export default async function NewFieldForm({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string; loja?: string; fotos?: string }> }) {
  const { client } = await requireRole(["field_agent"]);
  const params = await searchParams;
  if (params.ok && params.fotos && /^[A-Za-z0-9_-]{40,60}$/.test(params.fotos)) return <section className="capp-card capp-done">
    <CheckCircle2 size={40} />
    <h2>Ficha de {params.ok} enviada{params.loja ? ` para a ${params.loja}` : ""}!</h2>
    <p className="capp-muted">Agora tire as fotos dos documentos do cliente (RG ou CNH, comprovante de endereço e de renda). O link vale por 3 dias.</p>
    <a className="capp-button" href={`/enviar/${params.fotos}`}><Camera size={18} /> Tirar fotos dos documentos</a>
    <Link className="capp-button is-secondary" href="/rua/nova">Nova ficha</Link>
    <Link className="capp-button is-secondary" href="/rua">Voltar ao painel</Link>
  </section>;
  const { data } = await client.rpc("field_store_list");
  const stores = (data ?? []) as { slug: string; name: string; city: string | null; state: string | null }[];

  return <form action={submitFieldForm} className="capp-card capp-form">
    <Link href="/rua" className="capp-back">Voltar</Link>
    <h2 className="capp-form-title">Loja parceira</h2>
    <label htmlFor="f-store">Onde o cliente vai comprar</label>
    <select id="f-store" name="store" required defaultValue=""><option value="" disabled>Escolha a loja</option>
      {stores.map((store) => <option key={store.slug} value={store.slug}>{store.name}{store.city ? ` · ${store.city}${store.state ? `/${store.state}` : ""}` : ""}</option>)}</select>

    <h2 className="capp-form-title">Dados do cliente</h2>
    <label htmlFor="f-name">Nome completo</label>
    <input id="f-name" name="full_name" required minLength={5} maxLength={180} />
    <label htmlFor="f-cpf">CPF</label>
    <input id="f-cpf" name="cpf" inputMode="numeric" placeholder="000.000.000-00" required minLength={11} maxLength={14} />
    <div className="capp-form-row">
      <div><label htmlFor="f-birth">Nascimento</label><input id="f-birth" name="birth_date" type="date" /></div>
      <div><label htmlFor="f-phone">Celular (WhatsApp)</label><input id="f-phone" name="phone" type="tel" inputMode="tel" placeholder="(11) 99999-9999" required /></div>
    </div>
    <label htmlFor="f-email">E-mail</label>
    <input id="f-email" name="email" type="email" />

    <h2 className="capp-form-title">Endereço</h2>
    <div className="capp-form-row">
      <div><label htmlFor="f-cep">CEP (preenche o endereço)</label><CepInput /></div>
      <div><label htmlFor="f-number">Número</label><input id="f-number" name="address_number" maxLength={30} /></div>
    </div>
    <label htmlFor="f-street">Rua</label>
    <input id="f-street" name="address_line" maxLength={180} />
    <label htmlFor="f-complement">Complemento</label>
    <input id="f-complement" name="address_complement" maxLength={100} />
    <label htmlFor="f-neighborhood">Bairro</label>
    <input id="f-neighborhood" name="neighborhood" maxLength={100} />
    <div className="capp-form-row">
      <div><label htmlFor="f-city">Cidade</label><input id="f-city" name="city" maxLength={100} /></div>
      <div><label htmlFor="f-state">UF</label><input id="f-state" name="state" maxLength={2} placeholder="SP" /></div>
    </div>

    <h2 className="capp-form-title">Renda e compra</h2>
    <div className="capp-form-row">
      <div><label htmlFor="f-job">Profissão</label><input id="f-job" name="occupation" maxLength={120} /></div>
      <div><label htmlFor="f-income">Renda mensal (R$)</label><input id="f-income" name="monthly_income" inputMode="decimal" placeholder="2.500,00" /></div>
    </div>
    <div className="capp-form-row">
      <div><label htmlFor="f-product">O que quer comprar</label><input id="f-product" name="product" maxLength={200} /></div>
      <div><label htmlFor="f-amount">Valor aproximado (R$)</label><input id="f-amount" name="amount" inputMode="decimal" placeholder="1.200,00" /></div>
    </div>
    <label className="capp-check"><input type="checkbox" name="consent" value="yes" required /> O cliente autorizou a loja e a CredMaisPay a usar estes dados para analisar o crédito.</label>
    {params.erro && <p className="capp-toast is-bad" role="alert">{ERRORS[params.erro] ?? "Não foi possível enviar agora. Tente de novo."}</p>}
    <button className="capp-button" type="submit">Enviar ficha para a loja</button>
  </form>;
}
