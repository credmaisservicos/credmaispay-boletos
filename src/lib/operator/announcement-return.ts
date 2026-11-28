const PATH = "/operador/comunicados";

export function storeAnnouncementReturn(status: "erro=editar" | "erro=cancelar" | "erro=gestao" | "editado=1" | "cancelado=1", page: FormDataEntryValue | null = null) {
  const number = typeof page === "string" && /^[0-9]{1,6}$/.test(page) ? Number(page) : 1;
  const result = `${PATH}?${status}`;
  return number > 1 && number <= 100_000 ? `${result}&pagina=${number}#comunicados-enviados` : result;
}
