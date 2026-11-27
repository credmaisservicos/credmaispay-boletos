"use client";

import { PublicRouteError } from "@/components/route-states";
import "./globals.css";

export default function GlobalError({ retry }: { retry: () => void }) {
  return <html lang="pt-BR">
    <body>
      <PublicRouteError retry={retry} />
    </body>
  </html>;
}
