"use client";

import { Printer } from "lucide-react";

export function PrintCarnetButton() {
  return <button className="button-primary" type="button" onClick={() => window.print()}>
    <Printer size={15} /> Imprimir ou salvar PDF
  </button>;
}
