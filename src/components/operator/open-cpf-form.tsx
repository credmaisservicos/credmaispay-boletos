"use client";

import { useRouter } from "next/navigation";

/** Opens the all-stores file of a CPF; the pattern accepts the CPF with or without dots and dash. */
export function OpenCpfForm() {
  const router = useRouter();
  return <form className="search-form" role="search" onSubmit={(event) => {
    event.preventDefault();
    const digits = String(new FormData(event.currentTarget).get("cpf") ?? "").replace(/\D/g, "");
    if (digits.length === 11) router.push(`/operador/cpf/${digits}`);
  }}>
    <label className="screen-reader-only" htmlFor="open-cpf">CPF para abrir a ficha</label>
    <input id="open-cpf" name="cpf" required inputMode="numeric" autoComplete="off" pattern="\d{3}\.?\d{3}\.?\d{3}-?\d{2}" title="CPF com 11 números" placeholder="CPF (11 números)" />
    <button className="button-secondary" type="submit">Abrir CPF</button>
  </form>;
}
