"use client";

import { useState } from "react";
import { Copy, MessageCircle, Share2 } from "lucide-react";

type Store = { slug: string; name: string; city: string | null };

/** Picks the partner store and shares its ficha link with the customer's referral code. */
export function ReferralShare({ stores, defaultSlug, code, base }: { stores: Store[]; defaultSlug: string; code: string; base: string }) {
  const [slug, setSlug] = useState(defaultSlug);
  const [copied, setCopied] = useState(false);
  const store = stores.find((item) => item.slug === slug);
  const link = `${base}/ficha/${slug}?indicacao=${code}`;
  const text = `Conheça a ${store?.name ?? "loja"}: dá para comprar no crediário CredCompras e pagar no carnê. Faça sua ficha pelo celular: `;
  // The link may be relative when STORE_HOST is not set (same host); share the absolute address.
  const absolute = () => new URL(link, window.location.href).href;

  return <div className="capp-form">
    <label htmlFor="referral-store">Loja para indicar</label>
    <select id="referral-store" value={slug} onChange={(event) => { setSlug(event.target.value); setCopied(false); }}>
      {stores.map((item) => <option key={item.slug} value={item.slug}>{item.name}{item.city ? ` · ${item.city}` : ""}</option>)}
    </select>
    <div className="capp-pay-actions">
      <button type="button" className="capp-button" onClick={async () => {
        try {
          if (navigator.share) await navigator.share({ title: "Indicação CredCompras", text, url: absolute() });
          else window.open(`https://wa.me/?text=${encodeURIComponent(text + absolute())}`, "_blank", "noopener");
        } catch { /* user cancelled */ }
      }}><Share2 size={16} /> Compartilhar</button>
      <button type="button" className="capp-button is-secondary" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(text + absolute())}`, "_blank", "noopener")}><MessageCircle size={16} /> WhatsApp</button>
      <button type="button" className="capp-link-copy" onClick={async () => {
        try { await navigator.clipboard.writeText(absolute()); setCopied(true); } catch { setCopied(false); }
      }}><Copy size={15} className="inline" /> Copiar link</button>
      {copied && <span className="capp-muted" role="status">Link copiado.</span>}
    </div>
  </div>;
}
