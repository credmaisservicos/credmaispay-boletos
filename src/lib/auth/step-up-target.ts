const STEP_UP_PATH = /^\/(loja|operador|unidades\/(?:equipe|financeiro\/mensalidades))(\/|\?|$)/;

export function stepUpReturnPath(value: unknown) {
  if (typeof value !== "string" || value.length > 1800 || !STEP_UP_PATH.test(value) || /[\\\r\n]/.test(value)) return null;
  try {
    const origin = "https://step-up.invalid";
    const url = new URL(value, origin);
    return url.origin === origin && STEP_UP_PATH.test(url.pathname) ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch {
    return null;
  }
}

export function stepUpHref(returnTo: string) {
  return `/entrar/verificar?${new URLSearchParams({ confirmar: "1", voltar: stepUpReturnPath(returnTo) ?? "/operador" })}`;
}

export function fullCpfExportHref(href: string) {
  return `${href}${href.includes("?") ? "&" : "?"}cpf_completo=1`;
}
