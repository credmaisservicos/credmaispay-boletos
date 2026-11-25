/**
 * Store niches for the products and inventory module: categories, attribute fields and variant axes
 * per niche. The database checks only the niche key (store_products.niche); the server action
 * validates attributes and variants against these definitions.
 */

export const NICHE_KEYS = [
  "otica", "moveis", "colchoes", "eletro", "celulares", "informatica", "roupas", "calcados", "joias", "cosmeticos",
  "materiais_construcao", "motos_bicicletas", "auto_pecas", "oficina", "pneus", "esportes", "instrumentos", "pet", "saude", "beleza", "educacao", "servicos",
] as const;
export type NicheKey = (typeof NICHE_KEYS)[number];
export type ProductKind = "product" | "service";

export type AttributeField = {
  key: string;
  label: string;
  type: "select" | "multiselect" | "number" | "text";
  options?: readonly string[];
  /** Shown after number inputs (cm, kg, min). */
  suffix?: string;
  min?: number;
  max?: number;
};
export type VariantAxis = { key: string; label: string; options: readonly string[] };
export type Niche = {
  label: string;
  /** Default kind; both kinds can always be chosen. */
  kind: ProductKind;
  unit: ProductUnit;
  categories: readonly string[];
  fields: readonly AttributeField[];
  variantAxes: readonly VariantAxis[];
  /** Suggestions for the brand field (free text with a list). */
  brands?: readonly string[];
};

export const PRODUCT_UNITS = {
  un: "Unidade", par: "Par", kit: "Kit", m: "Metro", m2: "m²", kg: "Quilo (kg)", caixa: "Caixa", saco: "Saco", lata: "Lata",
  litro: "Litro", sessao: "Sessão", hora: "Hora", mes: "Mês",
} as const;
export type ProductUnit = keyof typeof PRODUCT_UNITS;
export const UNIT_KEYS = Object.keys(PRODUCT_UNITS) as ProductUnit[];

const COLORS = ["Preto", "Branco", "Cinza", "Grafite", "Prata", "Dourado", "Rosé", "Azul", "Azul-marinho", "Vermelho", "Vinho", "Verde", "Amarelo", "Laranja", "Rosa", "Roxo", "Marrom", "Bege", "Nude", "Estampado", "Multicolorido", "Transparente"] as const;
const WARRANTY = ["Sem garantia", "3 meses", "6 meses", "12 meses", "18 meses", "24 meses", "36 meses"] as const;
const GENDER = ["Masculino", "Feminino", "Unissex", "Infantil"] as const;
const DURATION_MIN = ["15", "30", "45", "60", "90", "120", "180", "240"] as const;
const CLOTHING_SIZES = ["PP", "P", "M", "G", "GG", "XG", "XGG", "34", "36", "38", "40", "42", "44", "46", "48", "50", "52", "54", "Único"] as const;
const SHOE_SIZES = Array.from({ length: 14 }, (_, index) => String(33 + index));
const RING_SIZES = Array.from({ length: 21 }, (_, index) => String(10 + index));

const color: AttributeField = { key: "cor", label: "Cor", type: "select", options: COLORS };
const warranty: AttributeField = { key: "garantia", label: "Garantia", type: "select", options: WARRANTY };
const gender: AttributeField = { key: "genero", label: "Gênero", type: "select", options: GENDER };
const condition: AttributeField = { key: "estado", label: "Estado", type: "select", options: ["Novo", "Seminovo", "Recondicionado", "Mostruário"] };
const voltage: AttributeField = { key: "voltagem", label: "Voltagem", type: "select", options: ["110V", "220V", "Bivolt", "Bateria / sem fio", "Não se aplica"] };
const duration: AttributeField = { key: "duracao_min", label: "Duração (minutos)", type: "select", options: DURATION_MIN };
const sessions: AttributeField = { key: "sessoes", label: "Número de sessões", type: "number", min: 1, max: 100 };
const professional: AttributeField = { key: "profissional", label: "Profissional responsável", type: "text" };
const cm = (key: string, label: string): AttributeField => ({ key, label, type: "number", suffix: "cm", min: 0, max: 10000 });
const colorAxis: VariantAxis = { key: "cor", label: "Cor", options: COLORS };

export const TIRE_APPLICATIONS = ["Passeio", "Utilitários", "Caminhões e ônibus", "Motocicletas", "Agrícola", "Industrial"];

export const NICHES: Record<NicheKey, Niche> = {
  otica: {
    label: "Ótica", kind: "product", unit: "un",
    categories: ["Óculos completo (armação + lentes)", "Armação de grau", "Lente de grau", "Óculos de sol", "Lente de contato", "Óculos de leitura", "Infantil", "Acessórios e estojos"],
    fields: [
      { key: "tipo", label: "Tipo", type: "select", options: ["Armação", "Lente", "Óculos completo", "Óculos de sol", "Lente de contato"] },
      { key: "material", label: "Material da armação", type: "select", options: ["Acetato", "Metal", "Titânio", "TR90", "Nylon", "Misto", "Não se aplica"] },
      { key: "formato", label: "Formato", type: "select", options: ["Redondo", "Quadrado", "Retangular", "Gatinho", "Aviador", "Hexagonal", "Oval", "Geométrico"] },
      { key: "tipo_lente", label: "Tipo de lente", type: "select", options: ["Visão simples", "Multifocal", "Bifocal", "Ocupacional", "Sem grau"] },
      { key: "indice_lente", label: "Índice da lente", type: "select", options: ["1.50", "1.56", "1.59 (policarbonato)", "1.61", "1.67", "1.74"] },
      { key: "tratamentos", label: "Tratamentos", type: "multiselect", options: ["Antirreflexo", "Filtro de luz azul", "Fotossensível", "Proteção UV", "Antirrisco", "Hidrofóbico", "Polarizado"] },
      { key: "lente_contato", label: "Lente de contato", type: "select", options: ["Diária", "Quinzenal", "Mensal", "Anual", "Colorida", "Tórica", "Não se aplica"] },
      gender, color, warranty,
    ],
    variantAxes: [],
    brands: ["Ray-Ban", "Oakley", "Chilli Beans", "Ana Hickmann", "Vogue", "Prada", "Essilor", "Zeiss", "Hoya", "Acuvue"],
  },
  moveis: {
    label: "Móveis e decoração", kind: "product", unit: "un",
    categories: ["Sofá", "Poltrona", "Cama", "Guarda-roupa", "Cômoda", "Rack e painel", "Estante", "Mesa de jantar", "Cadeira", "Cozinha modulada", "Armário", "Escrivaninha", "Móveis de escritório", "Decoração", "Infantil"],
    fields: [
      { key: "material", label: "Material", type: "select", options: ["MDF", "MDP", "Madeira maciça", "Metal", "Vidro", "Tecido", "Suede", "Linho", "Couro sintético", "Couro", "Rattan"] },
      color, cm("largura_cm", "Largura"), cm("altura_cm", "Altura"), cm("profundidade_cm", "Profundidade"),
      { key: "lugares", label: "Lugares", type: "select", options: ["1", "2", "3", "4", "5", "6", "8", "Não se aplica"] },
      { key: "portas", label: "Portas", type: "select", options: ["Sem portas", "1", "2", "3", "4", "6", "Correr"] },
      { key: "montagem", label: "Montagem", type: "select", options: ["Montado", "Desmontado com montagem grátis", "Desmontado (montagem paga)", "Desmontado (cliente monta)"] },
      warranty,
    ],
    variantAxes: [colorAxis],
    brands: ["Madesa", "Bartira", "Kappesberg", "Henn", "Politorno", "Itatiaia", "Tok&Stok"],
  },
  colchoes: {
    label: "Colchões e cama", kind: "product", unit: "un",
    categories: ["Colchão", "Cama box (conjunto)", "Base box", "Cabeceira", "Travesseiro", "Protetor de colchão", "Jogo de lençol", "Colchão infantil e berço", "Colchão inflável"],
    fields: [
      { key: "tamanho", label: "Tamanho", type: "select", options: ["Berço (60x130)", "Solteiro (88x188)", "Solteiro king (96x203)", "Viúvo (128x188)", "Casal (138x188)", "Queen (158x198)", "King (193x203)", "Super king (193x203+)"] },
      { key: "tipo", label: "Tipo", type: "select", options: ["Espuma", "Molas ensacadas", "Molas Bonnel", "Látex", "Viscoelástico", "Híbrido"] },
      { key: "densidade", label: "Densidade", type: "select", options: ["D20", "D23", "D26", "D28", "D33", "D45", "Não se aplica"] },
      { key: "firmeza", label: "Firmeza", type: "select", options: ["Macio", "Médio", "Firme", "Extra firme"] },
      { key: "pillow", label: "Pillow top", type: "select", options: ["Sem pillow", "One side", "Double side", "Euro pillow"] },
      cm("altura_cm", "Altura"),
      { key: "peso_max_kg", label: "Peso suportado por pessoa", type: "number", suffix: "kg", min: 0, max: 500 },
      warranty,
    ],
    variantAxes: [{ key: "tamanho", label: "Tamanho", options: ["Berço", "Solteiro", "Solteiro king", "Viúvo", "Casal", "Queen", "King"] }],
    brands: ["Ortobom", "Castor", "Probel", "Herval", "Sealy", "Simmons", "Plumatex"],
  },
  eletro: {
    label: "Eletrodomésticos e eletrônicos", kind: "product", unit: "un",
    categories: ["Geladeira", "Freezer", "Fogão", "Cooktop e forno", "Máquina de lavar", "Lava e seca", "Micro-ondas", "Lava-louças", "TV", "Ar-condicionado", "Ventilador e climatizador", "Som e caixa de som", "Aspirador", "Pequenos eletrodomésticos"],
    fields: [
      voltage,
      { key: "garantia_meses", label: "Garantia (meses)", type: "select", options: ["3", "6", "12", "18", "24", "36"] },
      { key: "capacidade", label: "Capacidade", type: "text" },
      { key: "potencia_w", label: "Potência", type: "number", suffix: "W", min: 0, max: 100000 },
      { key: "tela_pol", label: "Tela (polegadas)", type: "number", suffix: "\"", min: 0, max: 150 },
      { key: "eficiencia", label: "Selo Procel", type: "select", options: ["A", "B", "C", "D", "E", "Não se aplica"] },
      { key: "cor", label: "Cor", type: "select", options: ["Branco", "Inox", "Preto", "Prata", "Vermelho", "Grafite"] },
      condition,
    ],
    variantAxes: [{ key: "voltagem", label: "Voltagem", options: ["110V", "220V", "Bivolt"] }],
    brands: ["Brastemp", "Consul", "Electrolux", "Samsung", "LG", "Philco", "Midea", "Mondial", "Britânia", "Panasonic", "Philips", "Arno"],
  },
  celulares: {
    label: "Celulares e acessórios", kind: "product", unit: "un",
    categories: ["Smartphone", "Celular básico", "Tablet", "Smartwatch", "Fone de ouvido", "Caixa de som Bluetooth", "Carregador e cabo", "Capa e película", "Power bank", "Assistência técnica"],
    fields: [
      { key: "armazenamento", label: "Armazenamento", type: "select", options: ["32 GB", "64 GB", "128 GB", "256 GB", "512 GB", "1 TB"] },
      { key: "ram", label: "Memória RAM", type: "select", options: ["2 GB", "3 GB", "4 GB", "6 GB", "8 GB", "12 GB", "16 GB"] },
      color,
      { key: "estado", label: "Estado", type: "select", options: ["Novo", "Seminovo", "Recondicionado", "Vitrine"] },
      warranty,
      { key: "chip", label: "Chip", type: "select", options: ["Dual chip", "Chip único", "Chip + eSIM", "Só eSIM"] },
      { key: "rede", label: "Rede", type: "select", options: ["4G", "5G"] },
      { key: "tela_pol", label: "Tela (polegadas)", type: "number", suffix: "\"", min: 0, max: 15 },
      { key: "bateria", label: "Saúde da bateria (seminovo)", type: "select", options: ["100%", "90% ou mais", "80% a 89%", "Abaixo de 80%", "Não se aplica"] },
    ],
    variantAxes: [{ key: "armazenamento", label: "Armazenamento", options: ["32 GB", "64 GB", "128 GB", "256 GB", "512 GB", "1 TB"] }, colorAxis],
    brands: ["Samsung", "Apple", "Motorola", "Xiaomi", "Realme", "Infinix", "Positivo", "Multilaser", "JBL"],
  },
  informatica: {
    label: "Informática", kind: "product", unit: "un",
    categories: ["Notebook", "Computador (desktop)", "Monitor", "Impressora", "Tablet", "Teclado e mouse", "HD, SSD e pendrive", "Rede e roteador", "Componentes", "Gamer", "Software e licença", "Assistência técnica"],
    fields: [
      { key: "processador", label: "Processador", type: "select", options: ["Intel Celeron / Pentium", "Intel Core i3", "Intel Core i5", "Intel Core i7", "Intel Core i9", "Intel Core Ultra", "AMD Ryzen 3", "AMD Ryzen 5", "AMD Ryzen 7", "AMD Ryzen 9", "Apple M1", "Apple M2", "Apple M3", "Apple M4", "MediaTek / ARM", "Não se aplica"] },
      { key: "ram", label: "Memória RAM", type: "select", options: ["4 GB", "8 GB", "16 GB", "32 GB", "64 GB"] },
      { key: "armazenamento", label: "Armazenamento", type: "select", options: ["SSD 128 GB", "SSD 256 GB", "SSD 512 GB", "SSD 1 TB", "SSD 2 TB", "HD 500 GB", "HD 1 TB", "HD 2 TB", "eMMC 64 GB"] },
      { key: "tela_pol", label: "Tela (polegadas)", type: "number", suffix: "\"", min: 0, max: 60 },
      { key: "sistema", label: "Sistema", type: "select", options: ["Windows 11", "Windows 10", "Linux", "macOS", "ChromeOS", "Sem sistema"] },
      { key: "placa_video", label: "Placa de vídeo", type: "select", options: ["Integrada", "Dedicada até 4 GB", "Dedicada 6 a 8 GB", "Dedicada 12 GB ou mais"] },
      condition, warranty, voltage,
    ],
    variantAxes: [],
    brands: ["Dell", "Lenovo", "Acer", "Asus", "HP", "Samsung", "Positivo", "Apple", "Logitech", "Epson", "Multilaser"],
  },
  roupas: {
    label: "Roupas e moda", kind: "product", unit: "un",
    categories: ["Camiseta", "Camisa", "Blusa", "Calça", "Bermuda e short", "Vestido", "Saia", "Jaqueta e casaco", "Moletom", "Conjunto", "Moda íntima", "Pijama", "Moda praia", "Uniforme", "Infantil"],
    fields: [
      { key: "genero", label: "Público", type: "select", options: ["Masculino", "Feminino", "Unissex", "Infantil menino", "Infantil menina", "Bebê", "Plus size"] },
      { key: "tecido", label: "Tecido", type: "select", options: ["Algodão", "Poliéster", "Viscose", "Jeans", "Linho", "Malha", "Moletom", "Elastano", "Seda", "Tricô", "Couro sintético", "Dry fit"] },
      { key: "modelagem", label: "Modelagem", type: "select", options: ["Slim", "Regular", "Oversized", "Reta", "Skinny", "Ampla", "Cropped"] },
      { key: "manga", label: "Manga", type: "select", options: ["Sem manga", "Curta", "3/4", "Longa", "Não se aplica"] },
      { key: "estacao", label: "Estação", type: "select", options: ["Verão", "Inverno", "Meia-estação", "Ano todo"] },
      { key: "ocasiao", label: "Ocasião", type: "select", options: ["Casual", "Trabalho", "Festa", "Esporte", "Praia", "Dormir"] },
      { key: "colecao", label: "Coleção", type: "text" },
    ],
    variantAxes: [{ key: "tamanho", label: "Tamanho", options: CLOTHING_SIZES }, colorAxis],
  },
  calcados: {
    label: "Calçados", kind: "product", unit: "par",
    categories: ["Tênis", "Sapato social", "Sapatênis", "Sandália", "Rasteira", "Chinelo", "Bota", "Sapatilha", "Scarpin", "Tamanco e mule", "Esportivo", "Infantil", "Segurança (EPI)"],
    fields: [
      gender,
      { key: "material", label: "Material", type: "select", options: ["Couro", "Couro sintético", "Tecido", "Camurça", "Borracha", "EVA", "Lona", "Verniz"] },
      { key: "solado", label: "Solado", type: "select", options: ["Borracha", "EVA", "PU", "Couro", "TR"] },
      { key: "ocasiao", label: "Ocasião", type: "select", options: ["Casual", "Social", "Esportivo", "Festa", "Trabalho / EPI"] },
      { key: "salto", label: "Salto", type: "select", options: ["Sem salto", "Baixo (até 3 cm)", "Médio (4 a 7 cm)", "Alto (8 cm ou mais)", "Plataforma"] },
      { key: "fechamento", label: "Fechamento", type: "select", options: ["Cadarço", "Velcro", "Elástico", "Fivela", "Zíper", "Sem fechamento"] },
    ],
    variantAxes: [{ key: "tamanho", label: "Numeração", options: SHOE_SIZES }, colorAxis],
    brands: ["Nike", "Adidas", "Olympikus", "Mizuno", "Vizzano", "Moleca", "Beira Rio", "Ramarim", "Havaianas", "Pegada"],
  },
  joias: {
    label: "Joias, relógios e semijoias", kind: "product", unit: "un",
    categories: ["Anel", "Aliança", "Colar e corrente", "Pingente", "Brinco", "Pulseira", "Tornozeleira", "Relógio", "Semijoia", "Conjunto", "Piercing"],
    fields: [
      { key: "metal", label: "Metal", type: "select", options: ["Ouro amarelo", "Ouro branco", "Ouro rosé", "Prata 925", "Aço inoxidável", "Folheado a ouro", "Folheado a prata", "Titânio", "Não se aplica"] },
      { key: "quilate", label: "Quilate do ouro", type: "select", options: ["10k", "14k", "16k", "18k", "24k", "Não se aplica"] },
      { key: "pedra", label: "Pedra", type: "select", options: ["Sem pedra", "Diamante", "Brilhante", "Zircônia", "Esmeralda", "Rubi", "Safira", "Pérola", "Topázio", "Ametista", "Cristal"] },
      { key: "peso_g", label: "Peso", type: "number", suffix: "g", min: 0, max: 10000 },
      gender,
      { key: "certificado", label: "Certificado", type: "select", options: ["Com certificado", "Sem certificado"] },
      warranty,
    ],
    variantAxes: [{ key: "aro", label: "Aro / tamanho", options: [...RING_SIZES, "Ajustável", "Único"] }],
    brands: ["Vivara", "Rommanel", "Pandora", "Technos", "Casio", "Orient", "Champion"],
  },
  cosmeticos: {
    label: "Perfumaria e cosméticos", kind: "product", unit: "un",
    categories: ["Perfume", "Desodorante", "Maquiagem", "Skincare", "Cabelos", "Corpo e banho", "Unhas", "Barba", "Kit presente", "Infantil"],
    fields: [
      gender,
      { key: "volume_ml", label: "Volume", type: "number", suffix: "ml", min: 0, max: 10000 },
      { key: "concentracao", label: "Concentração (perfume)", type: "select", options: ["Parfum", "Eau de Parfum", "Eau de Toilette", "Eau de Cologne", "Body splash", "Não se aplica"] },
      { key: "familia", label: "Família olfativa", type: "select", options: ["Floral", "Amadeirado", "Cítrico", "Oriental", "Frutado", "Fougère", "Gourmand", "Aquático", "Não se aplica"] },
      { key: "tipo_pele", label: "Tipo de pele / cabelo", type: "select", options: ["Todos", "Oleosa", "Seca", "Mista", "Sensível", "Cacheado", "Liso", "Crespo"] },
      { key: "origem", label: "Origem", type: "select", options: ["Nacional", "Importado"] },
      { key: "selos", label: "Selos", type: "multiselect", options: ["Vegano", "Cruelty free", "Sem parabenos", "Hipoalergênico", "Dermatologicamente testado"] },
    ],
    variantAxes: [],
    brands: ["Natura", "O Boticário", "Eudora", "Avon", "Jequiti", "Mary Kay", "L'Oréal", "Nivea", "Vult", "Ruby Rose"],
  },
  materiais_construcao: {
    label: "Materiais de construção", kind: "product", unit: "un",
    categories: ["Cimento e argamassa", "Tijolo e bloco", "Areia e pedra", "Piso e revestimento", "Tinta", "Elétrica", "Hidráulica", "Louças e metais", "Portas e janelas", "Telha e cobertura", "Madeira", "Ferragens", "Ferramentas", "Iluminação"],
    fields: [
      { key: "embalagem", label: "Embalagem", type: "select", options: ["Saco 20 kg", "Saco 25 kg", "Saco 50 kg", "Lata 3,6 L", "Lata 18 L", "Galão 3,6 L", "Caixa", "Rolo", "Barra 6 m", "Peça", "m³"] },
      { key: "dimensoes", label: "Dimensões", type: "text" },
      { key: "acabamento", label: "Acabamento", type: "select", options: ["Fosco", "Acetinado", "Semibrilho", "Brilhante", "Polido", "Natural", "Não se aplica"] },
      color,
      { key: "uso", label: "Uso", type: "select", options: ["Interno", "Externo", "Interno e externo"] },
      { key: "pei", label: "PEI (piso)", type: "select", options: ["PEI 1", "PEI 2", "PEI 3", "PEI 4", "PEI 5", "Não se aplica"] },
      { key: "rendimento", label: "Rendimento", type: "text" },
      voltage,
    ],
    variantAxes: [],
    brands: ["Votorantim", "Quartzolit", "Suvinil", "Coral", "Tigre", "Amanco", "Deca", "Portobello", "Eliane", "Tramontina"],
  },
  motos_bicicletas: {
    label: "Motos e bicicletas", kind: "product", unit: "un",
    categories: ["Motocicleta", "Bicicleta", "Bicicleta elétrica", "Patinete elétrico", "Capacete", "Peças", "Pneus e câmaras", "Acessórios", "Vestuário", "Revisão e manutenção"],
    fields: [
      { key: "estado", label: "Estado", type: "select", options: ["Nova", "Seminova", "Usada"] },
      { key: "ano", label: "Ano", type: "number", min: 1950, max: 2100 },
      { key: "cilindrada", label: "Cilindrada", type: "select", options: ["50 cc", "110 cc", "125 cc", "150 cc", "160 cc", "250 cc", "300 cc", "500 cc ou mais", "Elétrica", "Não se aplica"] },
      { key: "aro", label: "Aro", type: "select", options: ["12", "16", "20", "24", "26", "27,5", "29", "700c", "Não se aplica"] },
      { key: "marchas", label: "Marchas", type: "select", options: ["Sem marchas", "7", "18", "21", "24", "27", "Não se aplica"] },
      { key: "quadro", label: "Quadro", type: "select", options: ["Aço", "Alumínio", "Carbono", "Não se aplica"] },
      { key: "freio", label: "Freio", type: "select", options: ["Disco hidráulico", "Disco mecânico", "V-brake", "Tambor", "ABS", "CBS"] },
      color, warranty,
    ],
    variantAxes: [{ key: "tamanho_quadro", label: "Tamanho do quadro", options: ["13", "15", "17", "19", "21", "Único"] }],
    brands: ["Honda", "Yamaha", "Shineray", "Suzuki", "Caloi", "Houston", "Oggi", "Sense", "Pro Tork"],
  },
  auto_pecas: {
    label: "Autopeças e oficina", kind: "product", unit: "un",
    categories: ["Pneus", "Rodas", "Baterias", "Óleo e lubrificantes", "Filtros", "Freios", "Suspensão", "Peças de motor", "Iluminação", "Som automotivo", "Acessórios", "Serviço de oficina"],
    fields: [
      { key: "montadora", label: "Montadora", type: "select", options: ["Universal", "Chevrolet", "Fiat", "Volkswagen", "Ford", "Toyota", "Honda", "Hyundai", "Renault", "Jeep", "Nissan", "Peugeot / Citroën", "Mitsubishi", "Caoa Chery"] },
      { key: "modelo_veiculo", label: "Modelo do veículo", type: "text" },
      { key: "ano_inicio", label: "Ano inicial", type: "number", min: 1950, max: 2100 },
      { key: "ano_fim", label: "Ano final", type: "number", min: 1950, max: 2100 },
      { key: "aro", label: "Aro", type: "select", options: ["13", "14", "15", "16", "17", "18", "19", "20", "Não se aplica"] },
      { key: "medida_pneu", label: "Medida do pneu", type: "text" },
      { key: "amperagem", label: "Amperagem (bateria)", type: "number", suffix: "Ah", min: 0, max: 500 },
      { key: "estado", label: "Estado", type: "select", options: ["Novo", "Recondicionado", "Usado"] },
      warranty,
    ],
    variantAxes: [],
    brands: ["Bosch", "Moura", "Heliar", "Pirelli", "Goodyear", "Michelin", "Cofap", "Mobil", "Castrol", "Fras-le"],
  },
  oficina: {
    label: "Oficina mecânica", kind: "service", unit: "un",
    categories: ["Revisão e manutenção", "Troca de óleo", "Freios", "Suspensão", "Diagnóstico", "Mão de obra", "Peças"],
    fields: [{ key: "modelo_veiculo", label: "Modelo do veículo", type: "text" }, warranty],
    variantAxes: [],
  },
  pneus: {
    label: "Loja de pneus", kind: "product", unit: "un",
    categories: ["Pneus", "Rodas", "Montagem", "Alinhamento", "Balanceamento", "Acessórios"],
    fields: [
      { key: "medida_pneu", label: "Medida do pneu (ex.: 205/55 R16)", type: "text" },
      { key: "aro", label: "Aro", type: "text" },
      { key: "aplicacao", label: "Aplicação do pneu", type: "select", options: TIRE_APPLICATIONS },
      { key: "indice_carga_velocidade", label: "Índice de carga e velocidade (ex.: 91V)", type: "text" },
      { key: "compatibilidade", label: "Compatibilidade de veículo ou frota", type: "text" },
      warranty,
    ],
    variantAxes: [],
  },
  esportes: {
    label: "Esporte e fitness", kind: "product", unit: "un",
    categories: ["Musculação e academia", "Esteira e ergométrica", "Corrida", "Ciclismo", "Futebol", "Lutas", "Natação", "Yoga e pilates", "Camping e trilha", "Suplementos", "Roupas esportivas", "Calçados esportivos"],
    fields: [
      { key: "modalidade", label: "Modalidade", type: "select", options: ["Musculação", "Corrida", "Futebol", "Ciclismo", "Natação", "Lutas", "Yoga / pilates", "Camping / trilha", "Tênis e raquetes", "Vários"] },
      gender,
      { key: "material", label: "Material", type: "select", options: ["Aço", "Ferro fundido", "Borracha", "Neoprene", "Poliéster", "Dry fit", "Couro", "Plástico", "Não se aplica"] },
      { key: "peso_kg", label: "Peso", type: "number", suffix: "kg", min: 0, max: 1000 },
      { key: "carga_max_kg", label: "Carga máxima", type: "number", suffix: "kg", min: 0, max: 1000 },
      voltage, warranty,
    ],
    variantAxes: [{ key: "tamanho", label: "Tamanho", options: ["PP", "P", "M", "G", "GG", "XG", ...SHOE_SIZES, "Único"] }],
    brands: ["Nike", "Adidas", "Penalty", "Mizuno", "Kikos", "Polimet", "Movement", "Growth", "Max Titanium", "Speedo"],
  },
  instrumentos: {
    label: "Instrumentos musicais", kind: "product", unit: "un",
    categories: ["Violão", "Guitarra", "Contrabaixo", "Ukulele", "Teclado e piano", "Bateria e percussão", "Sopro", "Outras cordas", "Amplificador", "Microfone e áudio", "Acessórios", "Aulas"],
    fields: [
      { key: "tipo", label: "Tipo", type: "select", options: ["Acústico", "Elétrico", "Eletroacústico", "Digital"] },
      { key: "cordas", label: "Cordas", type: "select", options: ["Aço", "Nylon", "Não se aplica"] },
      { key: "madeira", label: "Madeira / material", type: "select", options: ["Abeto", "Cedro", "Mogno", "Basswood", "Maple", "Laminado", "Sintético", "Metal", "Não se aplica"] },
      { key: "nivel", label: "Nível", type: "select", options: ["Iniciante", "Intermediário", "Profissional"] },
      { key: "mao", label: "Mão", type: "select", options: ["Destro", "Canhoto", "Não se aplica"] },
      { key: "teclas", label: "Teclas", type: "select", options: ["49", "61", "76", "88", "Não se aplica"] },
      { key: "acompanha", label: "Acompanha", type: "multiselect", options: ["Capa / bag", "Cabo", "Afinador", "Palheta", "Correia", "Suporte", "Fonte", "Método / aulas"] },
      warranty,
    ],
    variantAxes: [],
    brands: ["Yamaha", "Giannini", "Tagima", "Fender", "Gibson", "Casio", "Roland", "Michael", "Strinberg", "Shure"],
  },
  pet: {
    label: "Pet shop", kind: "product", unit: "un",
    categories: ["Ração", "Petiscos", "Higiene", "Antipulgas e medicamentos", "Brinquedos", "Cama e casinha", "Coleira e guia", "Comedouro e bebedouro", "Transporte", "Aquarismo", "Pássaros", "Banho e tosa", "Veterinário"],
    fields: [
      { key: "especie", label: "Espécie", type: "select", options: ["Cão", "Gato", "Pássaro", "Peixe", "Roedor", "Réptil", "Todos"] },
      { key: "idade", label: "Idade", type: "select", options: ["Filhote", "Adulto", "Sênior", "Todas"] },
      { key: "embalagem", label: "Embalagem", type: "select", options: ["500 g", "1 kg", "3 kg", "7 kg", "10,1 kg", "15 kg", "20 kg", "Unidade", "Não se aplica"] },
      { key: "sabor", label: "Sabor", type: "select", options: ["Carne", "Frango", "Peixe", "Cordeiro", "Salmão", "Vegetais", "Misto", "Não se aplica"] },
      { key: "linha", label: "Linha", type: "select", options: ["Standard", "Premium", "Super premium", "Natural", "Medicamentosa"] },
      { key: "duracao_min", label: "Duração do serviço (minutos)", type: "select", options: DURATION_MIN },
    ],
    variantAxes: [{ key: "porte", label: "Porte", options: ["Mini", "Pequeno", "Médio", "Grande", "Gigante", "Todos"] }],
    brands: ["Premier", "Golden", "Royal Canin", "Pedigree", "Whiskas", "Purina", "Guabi", "Bravecto", "NexGard"],
  },
  saude: {
    label: "Saúde (odontologia, clínicas)", kind: "service", unit: "sessao",
    categories: ["Consulta", "Limpeza e prevenção", "Restauração", "Tratamento de canal", "Extração", "Prótese", "Implante", "Ortodontia (aparelho)", "Clareamento", "Exames", "Fisioterapia", "Estética facial", "Plano de tratamento"],
    fields: [
      { key: "especialidade", label: "Especialidade", type: "select", options: ["Odontologia", "Clínica geral", "Fisioterapia", "Psicologia", "Nutrição", "Fonoaudiologia", "Dermatologia", "Oftalmologia", "Exames laboratoriais", "Estética"] },
      duration, sessions, professional,
      { key: "modalidade", label: "Modalidade", type: "select", options: ["Presencial", "Online", "Domiciliar"] },
      { key: "retorno", label: "Retorno", type: "select", options: ["Sem retorno", "Retorno em 15 dias incluso", "Retorno em 30 dias incluso", "Manutenção mensal"] },
      { key: "garantia", label: "Garantia do procedimento", type: "select", options: ["Sem garantia", "3 meses", "6 meses", "12 meses", "24 meses", "5 anos"] },
    ],
    variantAxes: [],
  },
  beleza: {
    label: "Beleza e estética", kind: "service", unit: "sessao",
    categories: ["Corte", "Coloração e mechas", "Escova e progressiva", "Tratamento capilar", "Manicure e pedicure", "Unhas em gel", "Depilação", "Sobrancelha e cílios", "Maquiagem", "Estética facial", "Estética corporal", "Massagem", "Pacote mensal", "Produtos"],
    fields: [
      duration, sessions, professional,
      { key: "modalidade", label: "Onde", type: "select", options: ["No salão", "Em domicílio"] },
      { key: "publico", label: "Público", type: "select", options: ["Feminino", "Masculino", "Unissex", "Infantil"] },
      { key: "cabelo", label: "Tipo de cabelo", type: "select", options: ["Todos", "Liso", "Ondulado", "Cacheado", "Crespo", "Não se aplica"] },
      { key: "periodicidade", label: "Periodicidade", type: "select", options: ["Avulso", "Semanal", "Quinzenal", "Mensal"] },
    ],
    variantAxes: [],
  },
  educacao: {
    label: "Cursos e educação", kind: "service", unit: "mes",
    categories: ["Curso livre", "Profissionalizante", "Curso técnico", "Idiomas", "Informática", "Preparatório (concurso / vestibular)", "Graduação", "Pós-graduação", "Reforço escolar", "Música", "Autoescola", "Material didático"],
    fields: [
      { key: "modalidade", label: "Modalidade", type: "select", options: ["Presencial", "Online ao vivo", "Online gravado", "Híbrido"] },
      { key: "carga_horaria", label: "Carga horária", type: "number", suffix: "h", min: 1, max: 10000 },
      { key: "duracao_meses", label: "Duração", type: "number", suffix: "meses", min: 1, max: 120 },
      { key: "turno", label: "Turno", type: "select", options: ["Manhã", "Tarde", "Noite", "Sábado", "Flexível"] },
      { key: "nivel", label: "Nível", type: "select", options: ["Iniciante", "Intermediário", "Avançado", "Todos"] },
      { key: "certificado", label: "Certificado", type: "select", options: ["Com certificado", "Sem certificado", "Diploma reconhecido pelo MEC"] },
      { key: "material", label: "Material didático", type: "select", options: ["Incluso", "Não incluso", "Digital incluso"] },
      { key: "professor", label: "Professor / instituição", type: "text" },
    ],
    variantAxes: [],
  },
  servicos: {
    label: "Serviços", kind: "service", unit: "un",
    categories: ["Instalação", "Manutenção e conserto", "Assistência técnica", "Reforma e construção", "Pintura", "Limpeza", "Mudança e frete", "Eventos e festas", "Fotografia e vídeo", "Funilaria e pintura automotiva", "Consultoria", "Plano mensal"],
    fields: [
      { key: "duracao", label: "Duração", type: "select", options: ["Até 1 hora", "2 a 4 horas", "Meio período", "1 dia", "2 a 3 dias", "1 semana", "Mais de 1 semana", "Sob orçamento"] },
      { key: "modalidade", label: "Onde", type: "select", options: ["No local do cliente", "Na loja", "Online"] },
      professional, sessions,
      { key: "garantia", label: "Garantia do serviço", type: "select", options: ["Sem garantia", "30 dias", "90 dias", "6 meses", "12 meses"] },
      { key: "material", label: "Material", type: "select", options: ["Incluso", "Não incluso", "Parcial"] },
      { key: "agendamento", label: "Atendimento", type: "select", options: ["Com hora marcada", "Por ordem de chegada", "Combinado com o cliente"] },
    ],
    variantAxes: [],
  },
};

export const isNicheKey = (value: unknown): value is NicheKey => typeof value === "string" && (NICHE_KEYS as readonly string[]).includes(value);

export type AttributeValues = Record<string, string | number | string[]>;

function readTireAttributes(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const data = raw as Record<string, unknown>;
  const text = (key: string) => typeof data[key] === "string" ? data[key].trim() : undefined;
  return { measure: text("medida_pneu"), application: text("aplicacao"), loadIndex: text("indice_carga_velocidade") };
}

export function tireCatalogFacts(raw: unknown) {
  const { measure, application, loadIndex } = readTireAttributes(raw);
  return [measure, application, loadIndex].filter((value): value is string => Boolean(value));
}

/** Match familiar spelling differences such as 205/55 R16 and 20555R16. */
export function matchesTireCatalog(raw: unknown, measure: string, application: string) {
  const attrs = readTireAttributes(raw);
  const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const size = compact(measure);
  return (!measure || Boolean(size && attrs.measure && compact(attrs.measure).includes(size)))
    && (!application || attrs.application === application);
}

/**
 * Keeps only the fields of the niche with an allowed value (select options, numbers in range,
 * text up to 120 characters). Returns null when a value is not allowed.
 */
export function cleanAttributes(niche: NicheKey | null, raw: unknown): AttributeValues | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const fields = niche ? NICHES[niche].fields : [];
  if (Object.keys(input).some((key) => !fields.some((field) => field.key === key))) return null;
  const result: AttributeValues = {};
  for (const field of fields) {
    const value = input[field.key];
    if (value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) continue;
    if (field.type === "select") {
      if (typeof value !== "string" || !field.options?.includes(value)) return null;
      result[field.key] = value;
    } else if (field.type === "multiselect") {
      if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !field.options?.includes(item))) return null;
      result[field.key] = [...new Set(value as string[])];
    } else if (field.type === "number") {
      const number = typeof value === "number" ? value : Number(String(value).replace(",", "."));
      if (!Number.isFinite(number) || number < (field.min ?? 0) || number > (field.max ?? 1_000_000)) return null;
      result[field.key] = Math.round(number * 100) / 100;
    } else {
      if (typeof value !== "string" || value.trim().length > 120) return null;
      if (value.trim()) result[field.key] = value.trim();
    }
  }
  return result;
}

/** Variant attributes: every axis of the niche with one of its options, nothing else. */
export function cleanVariantAttributes(niche: NicheKey | null, raw: unknown): Record<string, string> | null {
  const axes = niche ? NICHES[niche].variantAxes : [];
  if (!axes.length || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  if (Object.keys(input).some((key) => !axes.some((axis) => axis.key === key))) return null;
  const result: Record<string, string> = {};
  for (const axis of axes) {
    const value = input[axis.key];
    if (value === undefined || value === "") continue;
    if (typeof value !== "string" || !axis.options.includes(value)) return null;
    result[axis.key] = value;
  }
  return Object.keys(result).length ? result : null;
}

/** Public URL of a photo in the product-photos bucket (public read; catalog images are not sensitive). */
export const productPhotoUrl = (path: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}/storage/v1/object/public/product-photos/${path}`;

export const variantLabel =(attributes: Record<string, unknown>) => Object.values(attributes).filter(Boolean).join(" · ") || "Variação";
