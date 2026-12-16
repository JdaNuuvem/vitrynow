import type { Prisma, PrismaClient } from "@meucardapio/db";
import { isSoldOutNow, type SoldOutState } from "./soldOut";

// P12 (auditoria de exceções, D4: "o estoque zerado zera o produto sozinho"). FONTE ÚNICA do esgotado PELO ESTOQUE.
// Regra: o produto está esgotado pelo estoque quando um insumo da ficha técnica dele está ATIVO, CONTROLADO e com saldo <= 0.
// "Controlado" (`Ingredient.stockControlled`) = já teve compra ou contagem: a loja acompanha aquele saldo. Insumo só cadastrado para
// calcular o custo (nunca comprado nem contado) vive negativo e NÃO esgota nada; senão a loja que só usa a ficha para o lucro veria
// o cardápio inteiro esgotado. Não é gravado no produto: é calculado na leitura (cardápio, pedido, painel), então nunca fica para trás
// do saldo. A vitrine (cache) é refeita quando um insumo controlado cruza o zero (`applyMovement`).
// O esgotado MANUAL (`soldOut`/`soldOutUntil`) continua à parte: um não desfaz o outro.

type Db = Prisma.TransactionClient | PrismaClient;

/** Produtos esgotados pelo estoque → nomes dos insumos zerados (ordem alfabética). Sem `productIds`, a loja inteira. */
export async function stockOutByProduct(db: Db, storeId: string, productIds?: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (productIds && productIds.length === 0) return map;
  const rows = await db.recipeItem.findMany({
    where: {
      storeId,
      ...(productIds ? { productId: { in: [...new Set(productIds)] } } : {}),
      ingredient: { active: true, stockControlled: true, stockQty: { lte: 0 } },
    },
    select: { productId: true, ingredient: { select: { name: true } } },
    orderBy: { ingredient: { name: "asc" } },
  });
  for (const row of rows) map.set(row.productId, [...(map.get(row.productId) ?? []), row.ingredient.name]);
  return map;
}

/** Insumo esgota produto? (controlado, ativo e sem saldo). Usada para saber se o cruzamento do zero muda o cardápio. */
export const ingredientOut = (ingredient: { active: boolean; stockControlled: boolean; stockQty: number }) =>
  ingredient.active && ingredient.stockControlled && ingredient.stockQty <= 0;

/** Os produtos esgotados AGORA, pelo manual ou pelo estoque, na ordem recebida. Mesma regra para todos os canais de pedido. */
export async function soldOutNow<P extends { id: string } & SoldOutState>(db: Db, storeId: string, products: P[], now: Date): Promise<P[]> {
  const byStock = await stockOutByProduct(db, storeId, products.map((product) => product.id));
  return products.filter((product) => isSoldOutNow(product, now) || byStock.has(product.id));
}
