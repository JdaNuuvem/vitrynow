export type Additional = { id?: string; name: string; priceCents: number };
export type ProductAvailability = "AVAILABLE" | "TODAY" | "MANUAL";

export type Product = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  priceCents: number;
  promoCents?: number | null;
  promoStartsAt?: string | null;
  promoEndsAt?: string | null;
  sellAlone?: boolean;
  active: boolean;
  soldOut?: boolean;
  soldOutUntil?: string | null;
  // P12 (auditoria de exceções, D4): esgotado PELO ESTOQUE (algum insumo da ficha zerou), à parte do esgotado manual. Volta sozinho
  // quando o insumo entra de novo. Traz os insumos zerados. A API antiga não manda: sem o campo, nada aparece.
  stockOut?: { ingredients: string[] } | null;
  featured: boolean;
  additionals: Additional[];
} & ProductOptions;

export type Category = { id: string; name: string; icon: string | null; products: Product[] };

export type ProductInput = {
  categoryId: string;
  name: string;
  description?: string;
  imageUrl?: string;
  priceCents: number;
  featured: boolean;
  active: boolean;
  additionals: Additional[];
};
import type { ProductOptions } from "./storefront";

