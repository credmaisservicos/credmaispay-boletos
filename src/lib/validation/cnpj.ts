export function isValidCnpj(input: string) {
  const cnpj = input.replace(/\D/g, "");
  if (!/^\d{14}$/.test(cnpj) || /^([0-9])\1+$/.test(cnpj)) return false;
  const checkDigit = (length: number, weights: number[]) => {
    const sum = cnpj.slice(0, length).split("").reduce((total, digit, index) => total + Number(digit) * weights[index], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const first = checkDigit(12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit(13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === Number(cnpj[12]) && second === Number(cnpj[13]);
}
