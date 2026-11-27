export const IMPORT_GUIDE_PATH = "/desenvolvedores/importacao";

export const IMPORT_TEMPLATES = {
  customers: { csv: "/modelos/importacao/clientes.csv", xlsx: "/modelos/importacao/clientes.xlsx" },
  products: { csv: "/modelos/importacao/produtos.csv", xlsx: "/modelos/importacao/produtos.xlsx" },
} as const;

export const IMPORT_FIELDS_HELP = {
  customers: {
    full_name: "Nome completo. Informe ao criar uma ficha.",
    cpf: "Documento da pessoa física. Guarde os onze dígitos como texto para preservar zeros.",
    phone: "Telefone com DDD, de dez ou onze dígitos. Informe ao criar uma ficha.",
    email: "Opcional. Use um endereço válido ou deixe a célula vazia.",
    birth_date: "Opcional. Use DD/MM/AAAA ou AAAA-MM-DD.",
    postal_code: "CEP com oito dígitos. Guarde a coluna como texto.",
    address_line: "Logradouro.", address_number: "Número do endereço, como texto.", address_complement: "Complemento do endereço.",
    neighborhood: "Bairro.", city: "Cidade.", state: "Sigla da UF com duas letras.", occupation: "Profissão.",
    monthly_income_cents: "Renda mensal em centavos inteiros. Para R$ 2.500,00, use 250000.",
    person_type: "Use pf ou deixe vazio. O assistente sinaliza linhas de pessoa jurídica para conferência.",
    cnpj: "Identifica uma linha de pessoa jurídica para conferência, sem criar uma ficha PF.",
    observation: "Até 1.000 caracteres. Com permissão de leitura e edição, entra como nota na ficha e preserva o histórico.",
  },
  products: {
    name: "Nome do produto. Informe para cadastrar um item novo.", brand: "Marca opcional. Ajuda a localizar pelo nome quando faltam SKU e código de barras.",
    sku: "Código interno, guardado como texto. Primeiro identificador consultado no catálogo.",
    barcode: "Código de barras, guardado como texto para preservar zeros.", description: "Descrição do item com até 2.000 caracteres.",
    price_cents: "Preço positivo em centavos inteiros. Para R$ 129,90, use 12990. Informe ao cadastrar um item novo.",
    cost_cents: "Custo opcional em centavos inteiros. Para R$ 85,00, use 8500.",
  },
} as const;

export const IMPORT_EXAMPLES = {
  customers: [{ full_name: "Cliente exemplo", cpf: "00000000000", phone: "11900000000", email: null, birth_date: "1990-02-01" }],
  products: [{ name: "Armação exemplo", sku: "EX-001", barcode: "00001234", price_cents: 12990, cost_cents: 8500 }],
} as const;
