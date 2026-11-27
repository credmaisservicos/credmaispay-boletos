"use client";

import type { ComponentPropsWithoutRef } from "react";
import { parseMoneyCents } from "@/lib/ui/money";

function validateMoney(input: HTMLInputElement) {
  const invalid = input.value.trim() !== "" && Number.isNaN(parseMoneyCents(input.value));
  input.setCustomValidity(invalid ? "Informe um valor em reais, por exemplo 1.500,00." : "");
}

export function MoneyInput({ onChange, ...props }: Omit<ComponentPropsWithoutRef<"input">, "type" | "inputMode">) {
  return <input
    autoComplete="off"
    {...props}
    type="text"
    inputMode="decimal"
    ref={(input) => { if (input) validateMoney(input); }}
    onChange={(event) => {
      validateMoney(event.currentTarget);
      onChange?.(event);
    }}
  />;
}
