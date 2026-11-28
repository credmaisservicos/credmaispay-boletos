export const RETAIL_CATALOG_PAGE_SIZE = 12;
export const RETAIL_CATALOG_QUERY_LIMIT = 120;

export type RetailVariant = {
  id: string;
  sku: string | null;
  attributes: Record<string, string>;
  price_cents: number | null;
  stock_qty: number;
};

export type RetailCatalogProduct = {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  price_cents: number;
  track_stock: boolean;
  stock_qty: number;
};

export type RetailProduct = RetailCatalogProduct & { variants: RetailVariant[] };
export type RetailCatalogMatch = RetailCatalogProduct & { variant: RetailVariant | null; exact: boolean };
export type RetailCatalogPage = { matches: RetailCatalogMatch[]; hasMore: boolean };
