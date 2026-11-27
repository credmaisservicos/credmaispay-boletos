export const NFE_IMPORT_PATH = "/loja/produtos/importar/nfe";
export const NFE_MAX_FILES = 10;
export const NFE_MAX_ITEMS = 500;
const maxXmlBytes = 4 * 1024 * 1024;
const namespace = "http://www.portalfiscal.inf.br/nfe";

export type NfeCatalogItem = {
  name: string; supplier_code: string; barcode: string | null; ncm: string; unit: string;
  quantity: string; unit_cost: string; key_hash: string; item: number;
};

type XmlElement = {
  localName: string; namespaceURI: string | null; children: ArrayLike<XmlElement>; textContent: string | null;
  getAttribute(name: string): string | null;
};

const elements = (parent: XmlElement, name: string) => Array.from(parent.children).filter(child => child.localName === name && child.namespaceURI === namespace);
const child = (parent: XmlElement | undefined, name: string) => parent ? elements(parent, name)[0] : undefined;
const value = (parent: XmlElement | undefined, name: string) => child(parent, name)?.textContent?.trim() ?? "";

export function readNfeMarginBps(value: FormDataEntryValue | null) {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}

export function formatNfeMarginInput(marginBps: number | null) {
  return marginBps === null ? "" : (marginBps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

function validAccessKey(key: string) {
  if (!/^\d{44}$/.test(key)) return false;
  let sum = 0;
  for (let offset = 0; offset < 43; offset += 1) sum += Number(key[42 - offset]) * (2 + offset % 8);
  const remainder = sum % 11;
  return Number(key[43]) === (remainder < 2 ? 0 : 11 - remainder);
}

async function keyDigest(key: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function parseNfeCatalogXml(xml: string, parse = (source: string): XmlElement => new DOMParser().parseFromString(source, "application/xml").documentElement) {
  if (/<\s*!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error("O XML contém uma declaração que a NF-e não usa.");
  const root = parse(xml);
  if (root.namespaceURI !== namespace) throw new Error("Selecione um XML de NF-e com o leiaute oficial.");
  const invoice = root.localName === "NFe" ? root : root.localName === "nfeProc" ? child(root, "NFe") : undefined;
  const info = child(invoice, "infNFe");
  if (!info || info.getAttribute("versao") !== "4.00" || value(child(info, "ide"), "mod") !== "55") {
    throw new Error("Use um XML de NF-e modelo 55, versão 4.00.");
  }
  const key = /^NFe(\d{44})$/.exec(info.getAttribute("Id") ?? "")?.[1];
  if (!key || !validAccessKey(key)) throw new Error("A chave de acesso no XML está inválida.");
  const key_hash = await keyDigest(key);
  const rows: NfeCatalogItem[] = [];
  for (const detail of elements(info, "det")) {
    const product = child(detail, "prod");
    const item = detail.getAttribute("nItem") ?? "";
    if (!product || !/^[1-9]\d{0,2}$/.test(item) || Number(item) > 990) throw new Error("Um item da NF-e está sem número ou dados de produto.");
    const barcode = value(product, "cEAN");
    rows.push({ name: value(product, "xProd"), supplier_code: value(product, "cProd"), barcode: barcode && barcode !== "SEM GTIN" ? barcode : null,
      ncm: value(product, "NCM"), unit: value(product, "uCom"), quantity: value(product, "qCom"), unit_cost: value(product, "vUnCom"), key_hash, item: Number(item) });
  }
  if (!rows.length) throw new Error("Nenhum item de produto foi encontrado na NF-e.");
  return rows;
}

export async function readNfeCatalogFiles(files: File[], parse?: Parameters<typeof parseNfeCatalogXml>[1]) {
  if (!files.length || files.length > NFE_MAX_FILES || files.some(file => !/\.xml$/i.test(file.name))) throw new Error("Selecione até 10 arquivos XML de NF-e.");
  if (files.reduce((total, file) => total + file.size, 0) > maxXmlBytes) throw new Error("Os XML deste lote precisam somar até 4 MB.");
  const rows: NfeCatalogItem[] = [];
  for (const file of files) {
    let xml: string;
    try { xml = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error("Os arquivos XML precisam estar em UTF-8."); }
    rows.push(...await parseNfeCatalogXml(xml, parse));
    if (rows.length > NFE_MAX_ITEMS) throw new Error("Divida as NF-e em lotes de até 500 itens.");
  }
  return rows;
}
