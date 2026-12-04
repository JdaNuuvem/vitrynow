import type { Category, Product } from "@/core/domain/storefront";

function normalized(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
}

export function searchProducts(categories: Category[], term: string): Product[] {
  const query = normalized(term.trim());
  if (!query) return [];
  return categories.flatMap((category) =>
    category.products.filter(
      (product) => normalized(product.name).includes(query) || normalized(product.description ?? "").includes(query),
    ),
  );
}
