import type { Metadata } from "next";
import { PublicHome } from "@/components/public-home";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "CredCompras | Credi\u00e1rio para sua loja",
  description: "Credi\u00e1rio parcelado por boleto, com acompanhamento de vendas e antecipa\u00e7\u00f5es aprovadas.",
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
};

export default function PublicHomePage() {
  return <PublicHome />;
}
