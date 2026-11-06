"use client";

/** Inputs are associated to the batch form without nesting the individual action forms. */
export function NotificationSelection({ formId }: { formId: string }) {
  const select = (checked: boolean) => {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    for (const element of form.elements) if (element instanceof HTMLInputElement && element.type === "checkbox" && element.name === "ids") element.checked = checked;
  };
  return <div className="inline-actions"><button type="button" className="button-secondary" onClick={() => select(true)}>Selecionar exibidas</button><button type="button" className="button-secondary" onClick={() => select(false)}>Limpar seleção</button></div>;
}
