import type { Store } from "@meucardapio/db";
import { prisma } from "@meucardapio/db";
import { isSoldOutNow } from "./soldOut";
import { stockOutByProduct } from "./stockOut";
import { promoActive } from "./productPrice";
import { fromPriceCents, unavailableGroups, type GroupRow } from "../modules/optionGroups/optionGroups.domain";
import { PrismaOptionGroupsRepository } from "../modules/optionGroups/optionGroups.repository";
import { publicCampaign } from "../modules/campaign/campaign.service";
import { publicCategory, publicStore } from "./publicDto";
import { getEntitlements } from "./subscription";
import { reelsEnabled } from "./reelConfig";

// Cardapio publico da loja (mesmo formato no link da loja e no QR da mesa). So produto ATIVO e DESTA loja (SEC-11).
// Lote 2: junta API-22 (builder unico para o link e o QR), API-17 (`soldOut` EFETIVO agora; com "esconder esgotados" o produto
// nem aparece) e SEC-18 (resposta so pela lista de permissao de `lib/publicDto.ts`, tambem no QR da mesa).
export async function buildMenuView(store: Store) {
  const categories = await prisma.category.findMany({
    where: { storeId: store.id },
    orderBy: { position: "asc" },
    include: {
      products: {
        where: { active: true, storeId: store.id },
        orderBy: { position: "asc" },
        include: { additionals: true },
      },
    },
  });
  const groupsByProduct = await new PrismaOptionGroupsRepository(prisma).groupsForProducts(store.id, categories.flatMap((c) => c.products.map((p) => p.id)));
  const now = new Date();
  const stockOut = await stockOutByProduct(prisma, store.id); // P12 (D4): esgotado pelo estoque vale igual ao manual
  const visibleCategories = categories.map(({ products, ...category }) => ({
    ...category,
    products: products
      .map(({ soldOut, soldOutUntil, ...product }) => {
        // O espelho LEGACY_ADDITIONALS ja sai em `additionals`; aqui so os grupos reais (sem duplicar a escolha).
        const real: GroupRow[] = (groupsByProduct.get(product.id) ?? []).filter((g) => g.source !== "LEGACY_ADDITIONALS");
        return { ...product, soldOut: isSoldOutNow({ soldOut, soldOutUntil }, now) || stockOut.has(product.id), optionGroups: real, unavailable: unavailableGroups(real).length > 0, fromPriceCents: fromPriceCents(real), promoActiveNow: promoActive(product, now) };
      })
      .filter((product) => product.sellAlone) // adicional que não vende sozinho nunca aparece na vitrine (RN-PD-11/16)
      .filter((product) => !(store.hideSoldOutProducts && product.soldOut)),
  }));
  // API-40: `scheduling` diz só se a loja ACEITA pedido agendado (a vitrine mostra o seletor); nunca cita plano (RN-A-02).
  const { features } = await getEntitlements(store.id, now);
  // REELS: só diz SE há vídeo publicado (a vitrine busca a lista à parte, e só quando há). Sem chave geral ou sem plano = false.
  const hasReels = reelsEnabled() && features.includes("reels") && (await prisma.reel.count({ where: { storeId: store.id, status: "PUBLISHED", takedownAt: null } })) > 0;
  return {
    // SALÃO 3D: `reservations` = o cliente pode PEDIR reserva pelo link (chave do dono + recurso do plano); nunca cita plano.
    store: { ...publicStore(store), campaign: await publicCampaign(store.id), scheduling: features.includes("scheduled_orders"), hasReels, reservations: store.tableEnabled && store.reservationsOnline && features.includes("floor_3d") },
    categories: visibleCategories.map(publicCategory),
  };
}
