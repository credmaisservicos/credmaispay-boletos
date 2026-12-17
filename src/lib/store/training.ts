export const TRAINING_QUIZ: Record<string, { question: string; options: string[]; answer: number }[]> = {
  ficha: [
    { question: "Os dados da ficha devem ser…", options: ["Como o cliente lembrar", "Iguais aos do documento", "Só o nome e o CPF"], answer: 1 },
    { question: "Quantos meses de extrato enviar?", options: ["1", "3", "12"], answer: 1 },
  ],
  venda: [
    { question: "Antes do aceite no balcão é preciso…", options: ["Confirmar o código do cliente", "Imprimir o carnê", "Nada"], answer: 0 },
    { question: "A aprovação…", options: ["Vale para sempre", "Tem validade", "Vale só no dia"], answer: 1 },
  ],
  cobranca: [
    { question: "Quem cobra as parcelas?", options: ["A loja", "A CredCompras", "O vendedor"], answer: 1 },
    { question: "Cliente atrasou. O que orientar?", options: ["Pagar no caixa da loja", "Pagar pelo app ou pedir acordo", "Esperar"], answer: 1 },
  ],
};

export function trainingScore(module: string, answers: number[]) {
  if (!Object.hasOwn(TRAINING_QUIZ, module)) return null;
  const questions = TRAINING_QUIZ[module];
  if (!Array.isArray(answers) || answers.length !== questions.length || answers.some((answer, index) => !Number.isInteger(answer) || answer < 0 || answer >= questions[index].options.length)) return null;
  return Math.round(questions.filter((question, index) => answers[index] === question.answer).length / questions.length * 100);
}
