import { z } from "zod";
import { todayInBrazil } from "../format.ts";

export const calendarBirthDate = z.iso.date("Informe a data de nascimento.")
  .refine((value) => !value.startsWith("0000-"), "Informe uma data de nascimento válida.");

export const customerBirthDate = calendarBirthDate.refine(
  (value) => value >= "1900-01-01" && value < todayInBrazil(),
  "Informe uma data de nascimento válida.",
);
